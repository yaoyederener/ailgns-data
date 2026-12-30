// 🎬 视频教程 #/videos：客户点开就能看操作视频；#/videos/admin：客服用工单口令上传 / 改名 / 排序 / 删除
// （站长 2026-11-24：老年客户建议把操作视频放网站上，比在群里一遍遍发有用）
(function () {
  "use strict";
  var A = window.AIL, PART = 8 * 1024 * 1024;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function key() { try { return localStorage.getItem("fbKey") || ""; } catch (e) { return ""; } }
  function mb(n) { return n >= 1048576 ? Math.round(n / 1048576) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB"; }
  function api(body) { return fetch("/api/tutorial", { method: "POST", headers: { "content-type": "application/json", "x-key": key() }, body: JSON.stringify(body) }).then(function (r) { return r.json(); }); }

  /* 🚀 上传前自动整理（站长 2026-11-24：客户反映视频打开很慢）。
     手机录的 mp4 / mov，「目录」（moov）常常在文件最末尾，播放器要先绕到末尾取目录才能开始放 → 点了半天不动。
     这里在上传前把目录挪到最前面：不重新压制、画面一点不变，只是换个位置，并把目录里记的「每段数据在哪」统一往后挪目录那么长。
     任何一步看不懂（文件结构特殊）就原样上传，绝不改坏视频。返回 { blob, secs（时长，读不到是 0）, moved } */
  function u32(d, o) { return d.getUint32(o); }
  function atomsOf(file, from, to) { // 读顶层的盒子：[{ type, start, size }]
    var out = [], off = from;
    function next() {
      if (off + 8 > to || out.length > 200) return Promise.resolve(out);
      return file.slice(off, off + 16).arrayBuffer().then(function (b) {
        var d = new DataView(b), n = u32(d, 0), t = String.fromCharCode(d.getUint8(4), d.getUint8(5), d.getUint8(6), d.getUint8(7));
        if (n === 1) { if (b.byteLength < 16 || u32(d, 8) !== 0) throw new Error("big"); n = u32(d, 12); }
        else if (n === 0) n = to - off;
        if (n < 8 || off + n > to) throw new Error("bad");
        out.push({ type: t, start: off, size: n }); off += n; return next();
      });
    }
    return next();
  }
  // 在目录里找出所有 stco / co64（记着每段数据位置的表），把里面的位置都加上 shift；顺手读出时长
  function patchMoov(buf, shift) {
    var d = new DataView(buf), secs = 0, bad = false;
    var BOX = { moov: 1, trak: 1, mdia: 1, minf: 1, stbl: 1, edts: 0, udta: 0 };
    (function walk(from, to) {
      var off = from;
      while (off + 8 <= to) {
        var n = u32(d, off), t = String.fromCharCode(d.getUint8(off + 4), d.getUint8(off + 5), d.getUint8(off + 6), d.getUint8(off + 7));
        if (n < 8 || off + n > to) { bad = true; return; }
        if (t === "cmov") { bad = true; return; } // 压缩过的目录：不动
        if (t === "mvhd") { var v = d.getUint8(off + 8); var ts = v === 1 ? u32(d, off + 28) : u32(d, off + 20), du = v === 1 ? u32(d, off + 32) * 4294967296 + u32(d, off + 36) : u32(d, off + 24); if (ts > 0) secs = du / ts; }
        else if (t === "stco") { var c = u32(d, off + 12); if (off + 16 + c * 4 > off + n) { bad = true; return; } for (var i = 0; i < c; i++) { var o = off + 16 + i * 4, nv = u32(d, o) + shift; if (nv > 4294967295) { bad = true; return; } d.setUint32(o, nv); } }
        else if (t === "co64") { var c2 = u32(d, off + 12); if (off + 16 + c2 * 8 > off + n) { bad = true; return; } for (var k = 0; k < c2; k++) { var o2 = off + 16 + k * 8, lo = u32(d, o2 + 4) + shift, hi = u32(d, o2); if (lo > 4294967295) { hi += 1; lo -= 4294967296; } d.setUint32(o2, hi); d.setUint32(o2 + 4, lo); } }
        else if (BOX[t]) walk(off + 8, off + n);
        off += n;
      }
    })(0, buf.byteLength);
    return bad ? null : { secs: secs };
  }
  function fastStart(file) {
    var keep = { blob: file, secs: 0, moved: false };
    return atomsOf(file, 0, file.size).then(function (as) {
      var mi = -1, di = -1;
      as.forEach(function (a, i) { if (a.type === "moov" && mi < 0) mi = i; if (a.type === "mdat" && di < 0) di = i; });
      if (mi < 0 || di < 0 || as[0].type !== "ftyp" || as[mi].size > 64 * 1024 * 1024) return keep;
      var m = as[mi];
      return file.slice(m.start, m.start + m.size).arrayBuffer().then(function (buf) {
        if (mi < di) { var r0 = patchMoov(buf.slice(0), 0); return { blob: file, secs: r0 ? r0.secs : 0, moved: false }; } // 目录本来就在前面：只读时长
        var r = patchMoov(buf, m.size);
        if (!r) return keep;
        var parts = [file.slice(0, as[0].size), buf];
        as.forEach(function (a, i) { if (i !== 0 && i !== mi) parts.push(file.slice(a.start, a.start + a.size)); });
        var out = new Blob(parts, { type: file.type });
        return out.size === file.size ? { blob: out, secs: r.secs, moved: true } : keep;
      });
    }).catch(function () { return keep; });
  }
  // 体积提醒：录屏教程每分钟 10MB 以内就很清楚了；超过这个客户打开会慢（不拦，只提醒）
  function heavy(size, secs) { return secs > 5 && size / secs > 10 * 1048576 / 60 * 1.5; }

  // 分类（站长 2026-11-26：「做一个简单的分类，有的是我们 otc 的操作，有的是官网的操作」）
  // 后台没选分类的，按标题猜：提到涡轮 / 卫星池 / 空投 / 质押 / LP / Helix / 排放 / 投票 / 挖矿 / 官网 的算官网操作，其余算本站操作
  var CATS = [["otc", "🏪 本站操作"], ["off", "🌀 官网操作"]];
  function catOf(x) { return x.cat === "otc" || x.cat === "off" ? x.cat : (/涡轮|卫星池|空投|质押|LP|helix|排放|投票|挖矿|官网|螺旋/i.test(x.title || "") ? "off" : "otc"); }
  function catName(c) { return c === "off" ? CATS[1][1] : CATS[0][1]; }
  function durTxt(sec) { var s = Math.max(0, Math.round(Number(sec) || 0)), m = Math.floor(s / 60), r = s % 60; return m + ":" + (r < 10 ? "0" + r : r); }
  function copyText(txt) {
    function legacy() {
      return new Promise(function (resolve, reject) {
        try {
          var ta = document.createElement("textarea"); ta.value = txt; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.top = "0"; ta.style.opacity = "0"; document.body.appendChild(ta);
          ta.focus(); ta.select(); try { ta.setSelectionRange(0, txt.length); } catch (e2) {}
          var ok = document.execCommand("copy"); document.body.removeChild(ta);
          ok ? resolve() : reject(new Error("copy"));
        } catch (e) { reject(e); }
      });
    }
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(txt).catch(legacy);
    return legacy();
  }
  /* 关键词（站长 2026-11-26 + 2026-11-30；2026-12-09 体验官 #686 精简为无符号短标签单行筛选条） */
  var KEYS = [
    ["新手", /总览|导览|新手/],
    ["App", /app|桌面|链接钱包|连钱包/i],
    ["工单", /工单|客服|反馈/],
    ["跨链桥", /跨链/],
    ["涡轮", /一键涡轮|涡轮助手/],
    ["斗地主", /斗地主/],
    ["农场", /农场/],
    ["域名", /域名/],
    ["预言家", /预言|预测|抽奖/],
    ["OTC", /otc|场外|盘口|买卖|交易/i]
  ];
  function keyOf(x) { if (catOf(x) !== "otc") return -1; for (var i = 0; i < KEYS.length; i++) if (KEYS[i][1].test((x.title || "") + " " + (x.topic || ""))) return i; return -1; }
  function keyMatch(x, idx) { return catOf(x) === "otc" && KEYS[idx] && KEYS[idx][1].test((x.title || "") + " " + (x.topic || "") + " " + (x.summary || "")); }

  // 🎙️ 会议视频全自动同步接口（优先走当前域名 /api/meetings，备用站回落 https://ailgns.dev/api/meetings）
  var MEET_BASE = /ailgns\.dev$|ailgnsotc\.cc$/i.test(location.hostname) ? "" : "https://ailgns.dev";
  var meetDetailCache = {};
  function fetchMeetings(refresh) {
    var q = refresh ? "?refresh=1&_=" + Date.now() : "";
    return fetch(MEET_BASE + "/api/meetings" + q)
      .then(function (r) { return r.ok ? r.json() : { ok: false, items: [] }; }, function () { return { ok: false, items: [] }; });
  }
  function fetchMeetingPlay(item) {
    if (!item) return Promise.resolve(null);
    if (item.audio) {
      return Promise.resolve({ ok: true, id: item.id, kind: "audio", audio: item.audio });
    }
    if (item.cfBase) {
      return Promise.resolve({ ok: true, id: item.id, kind: "stream", iframe: item.cfBase + "/iframe?autoplay=true&preload=true" });
    }
    if (item.video) {
      return Promise.resolve({ ok: true, id: item.id, kind: "mp4", video: item.video });
    }
    if (meetDetailCache[item.id]) return Promise.resolve(meetDetailCache[item.id]);
    return fetch(MEET_BASE + "/api/meetings?id=" + encodeURIComponent(item.id))
      .then(function (r) { return r.json(); })
      .then(function (j) { if (j && j.ok) meetDetailCache[item.id] = j; return j; })
      .catch(function () { return { ok: false, error: "读取播放地址失败，请重试" }; });
  }

  // 📺 本站自己的「全屏看」（工单 #620：vivo 手机上会议视频放大不了）。
  //   手机钱包、vivo 等浏览器里，嵌入播放器自带的全屏按钮常常点了没反应。
  //   做法：先用样式把播放框铺满整个屏幕（任何浏览器都行），竖着拿手机时把画面横过来；
  //   浏览器支持真全屏的，再顺手进真全屏（藏掉地址栏）并锁横屏，失败也不影响。
  //   不挪动播放器在页面里的位置：一挪 iframe 就会重新加载，视频从头放。
  var fullBox = null, fullPushed = false, fullReal = false;
  function fullLayout() {
    if (!fullBox) return;
    var w = window.innerWidth, h = window.innerHeight, rot = h > w * 1.05;
    fullBox.classList.toggle("vdm-rot", rot);
    fullBox.style.setProperty("--fw", w + "px");
    fullBox.style.setProperty("--fh", h + "px");
  }
  function fullKey(e) { if (e.key === "Escape" || e.key === "Esc") fullExit(); }
  function fullPop() { fullPushed = false; fullExit(); }
  function fullHash() { fullPushed = false; fullExit(); } // 已经换到别的页面了：不能再「返回」一步，否则会把客户退回上一页
  function fullChange() {
    var fe = document.fullscreenElement || document.webkitFullscreenElement;
    if (fe) { fullReal = true; return; }
    if (fullReal) { fullReal = false; fullExit(); } // 系统手势 / 返回键先退了真全屏：铺满也一起收起
  }
  function fullExit() {
    var b = fullBox; if (!b) return;
    fullBox = null;
    b.classList.remove("vdm-full", "vdm-rot");
    b.style.removeProperty("--fw"); b.style.removeProperty("--fh");
    document.documentElement.classList.remove("vdm-lock");
    window.removeEventListener("resize", fullLayout);
    window.removeEventListener("orientationchange", fullLayout);
    window.removeEventListener("popstate", fullPop);
    window.removeEventListener("hashchange", fullHash);
    document.removeEventListener("keydown", fullKey);
    document.removeEventListener("fullscreenchange", fullChange);
    document.removeEventListener("webkitfullscreenchange", fullChange);
    try { if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock(); } catch (e) {}
    if (document.fullscreenElement || document.webkitFullscreenElement) {
      try { var p = (document.exitFullscreen || document.webkitExitFullscreen).call(document); if (p && p.catch) p.catch(function () {}); } catch (e) {}
    }
    fullReal = false;
    if (fullPushed) { fullPushed = false; try { history.back(); } catch (e) {} } // 把进全屏时加的那一步「返回」还回去
  }
  function fullEnter(box) {
    if (!box || fullBox) return;
    fullBox = box;
    box.classList.add("vdm-full");
    document.documentElement.classList.add("vdm-lock");
    fullLayout();
    window.addEventListener("resize", fullLayout);
    window.addEventListener("orientationchange", fullLayout);
    window.addEventListener("hashchange", fullHash);
    document.addEventListener("keydown", fullKey);
    document.addEventListener("fullscreenchange", fullChange);
    document.addEventListener("webkitfullscreenchange", fullChange);
    // 手机的返回键 / 返回手势：先退出全屏，而不是离开这一页（地址不变，不会触发换页）
    try { history.pushState({ vdmFull: 1 }, "", location.href); fullPushed = true; window.addEventListener("popstate", fullPop); } catch (e) {}
    var rq = box.requestFullscreen || box.webkitRequestFullscreen;
    if (!rq) return;
    var lock = function () {
      if (fullBox !== box) return;
      try { var o = screen.orientation; if (o && o.lock) { var q = o.lock("landscape"); if (q && q.catch) q.catch(function () {}); } } catch (e) {}
    };
    try { var p = rq.call(box); if (p && p.then) p.then(lock, function () {}); else lock(); } catch (e) {}
  }
  // 🚚 教程视频不走香港中转（2026-12-06）：主站 ailgns.dev 和备用站 ailgnsotc.cc 都指向香港那台按流量计费的机器，
  //   教程视频占了它出站流量的六成（一个月 500GB 不够用，12-05 用完停过一次机）。
  //   所以在这两个域名上，视频改从 Cloudflare 上的同一套站点 ailgnsotc.com 直接取（同一份数据、同一个接口），不经过香港。
  //   取不到（报错），或者点了播放 8 秒还没读到视频信息，就自动换回本站地址（走香港），客户什么都不用做，最多换一次。
  //   预览站（*.pages.dev）没接数据库，本来放不了教程视频，也从 ailgnsotc.com 取，顺便能在预览站验证这条路。
  //   其它域名（ailgnsotc.com / .net / .org / .xyz）本来就不经过香港，照旧用本站地址。
  //   _headers 里 media-src 要有 https://ailgnsotc.com，不然浏览器会拦。
  var VID_HOST = /^(ailgns\.dev|ailgnsotc\.cc)$|\.pages\.dev$/i.test(location.hostname) ? "https://ailgnsotc.com" : "";
  function vidAttrs(id) {
    var own = "/api/tutorial?v=" + encodeURIComponent(id);
    return VID_HOST ? 'src="' + VID_HOST + own + '" data-alt="' + own + '"' : 'src="' + own + '"';
  }
  function vidGuard(v) {
    try {
      var alt = v.getAttribute("data-alt"); if (!alt) return;
      var timer = 0, done = false, wanted = false;
      var back = function () {
        if (done) return; done = true; clearTimeout(timer);
        try {
          var go = wanted && !v.paused;   // 客户点过播放、而且没按暂停，才接着放；没点过不自己放（load 会把它变回暂停，所以先记下）
          v.removeAttribute("data-alt");
          v.src = alt; v.load();
          if (go) { var p = v.play(); if (p && p.catch) p.catch(function () {}); }
        } catch (e) {}
      };
      v.addEventListener("error", back);
      v.addEventListener("play", function () {
        wanted = true;
        if (done || v.readyState >= 1) return;
        clearTimeout(timer);
        timer = setTimeout(function () { if (!done && v.readyState < 1) back(); }, 8000);
      });
      v.addEventListener("loadedmetadata", function () { clearTimeout(timer); });
    } catch (e) {}
  }

  // 分享某一集会议回放（站长 2026-12-22：别人看完想转给朋友，需要一个分享按钮）。
  // 链接用本站已有的直达地址 #/videos/m-<id>：别人打开会自动切到「会议回放」、打开这一集并滚到播放器。
  // 手机上优先调系统分享面板；不支持或调用失败就复制链接，按钮短暂变成「✓ 已复制」。用户自己关掉分享面板（AbortError）不算失败。
  function meetShareUrl(mid) { return "https://ailgns.dev/#/videos/m-" + encodeURIComponent(mid); }
  function tutShareUrl(tid) { return "https://ailgns.dev/#/videos/t-" + encodeURIComponent(tid); }
  function shareBtnHtml(it, cls) {
    return '<button type="button" class="vdm-share ' + cls + '" data-share="' + esc(it.id) + '" data-title="' + esc(it.title || "") + '" aria-label="分享" title="分享">↗ 分享</button>';
  }
  // 教程视频（本站操作 / 官网操作）的分享按钮：直达地址 #/videos/t-<id>
  function tutShareBtnHtml(it, cls) {
    return '<button type="button" class="vdm-share ' + cls + '" data-tshare="' + esc(it.id) + '" data-title="' + esc(it.title || "") + '" aria-label="分享" title="分享">↗ 分享</button>';
  }
  function flashCopied(b) {
    if (!b) return;
    if (b._shOld == null) b._shOld = b.innerHTML;
    clearTimeout(b._shT);
    b.textContent = "✓ 已复制"; b.classList.add("ok");
    b._shT = setTimeout(function () { b.innerHTML = b._shOld; b._shOld = null; b.classList.remove("ok"); }, 2000);
  }
  function shareMeeting(b) {
    var tid = b.getAttribute("data-tshare") || "";
    var mid = b.getAttribute("data-share") || ""; if (!mid && !tid) return;
    var title = b.getAttribute("data-title") || (tid ? "AiLGNS 视频教程" : "AiLGNS 会议回放");
    var url = tid ? tutShareUrl(tid) : meetShareUrl(mid);
    var copy = function () { copyText(url).then(function () { flashCopied(b); }, function () { flashCopied(b); }); };
    if (navigator.share) {
      try {
        var p = navigator.share({ title: title, text: title, url: url });
        if (p && p.then) { p.then(function () {}, function (err) { if (err && err.name === "AbortError") return; copy(); }); return; }
        return;
      } catch (e) { if (e && e.name === "AbortError") return; }
    }
    copy();
  }
  function bindShare(root) {
    Array.prototype.forEach.call(root.querySelectorAll("[data-share], [data-tshare]"), function (b) {
      b.onclick = function (e) { if (e) { e.preventDefault(); e.stopPropagation(); } shareMeeting(b); };
    });
  }

  function fullBtn(boxId) { return '<button type="button" class="ghost vdm-fs" data-fs="' + boxId + '">⛶ 全屏看</button>'; }
  var FULL_X = '<button type="button" class="vdm-fx" aria-label="退出全屏">✕ 退出全屏</button>';
  function bindFull(root) {
    Array.prototype.forEach.call(root.querySelectorAll("[data-fs]"), function (b) {
      b.onclick = function () { fullEnter(document.getElementById(b.getAttribute("data-fs"))); };
    });
    Array.prototype.forEach.call(root.querySelectorAll(".vdm-fx"), function (b) { b.onclick = function () { fullExit(); }; });
  }

  // ===== 客户看的页面 =====
  function page(id) {
    var seg = location.hash.split("/")[2] || "";
    if (seg === "admin") return admin(id);
    var initSeg = seg.split("?")[0] || "";
    A.app.innerHTML = '<section class="card vdg"><h2>🎬 视频教程</h2><p class="muted">不会操作的，点下面的视频跟着做；每日社区早会、午会、晚会音视频回放可在「🎙️ 会议回放」随时收听观看。看完还不会，点「📮 问题反馈」找客服。</p><div id="vdg-list"><p class="muted">读取中…</p></div></section>';
    Promise.all([
      fetchMeetings(false),
      fetch("/api/tutorial?list=1").then(function (r) { return r.json(); }, function () { return { list: [] }; })
    ]).then(function (res) {
      if (!A.isCurrent(id)) return;
      var el = document.getElementById("vdg-list");
      var meetBox = res[0] || { items: [] }, meetList = Array.isArray(meetBox.items) ? meetBox.items : [];
      var list = (res[1] && res[1].list) || [];
      if (!el) return;
      if (!meetList.length && !list.length) { el.innerHTML = '<p class="muted">教程视频正在录制，过几天再来看。着急的话点「📮 问题反馈」，客服教你。</p>'; return; }

      var cur = "", activeKey = -1, openVidId = "", activePlayId = "", activeMeetId = "", activePlay = null, playLoading = false, playErr = "", meetQuery = "", meetKind = "all", meetLimit = 24, refreshing = false, deepTut = "";
      void activePlayId;
      if (initSeg === "meetings" || initSeg === "meet") cur = "meet";
      else if (/^m-(?:a-)?\d+$/.test(initSeg)) { cur = "meet"; activeMeetId = initSeg.slice(2); }
      else if (/^t-[A-Za-z0-9_-]+$/.test(initSeg)) { openVidId = initSeg.slice(2); deepTut = openVidId; }

      function pauseOthers(except) {
        Array.prototype.forEach.call(el.querySelectorAll("video, audio"), function (v) {
          if (v !== except) { try { v.pause(); } catch (e) {} }
        });
      }
      function scrollToNode(node) {
        if (!node) return;
        var top = node.getBoundingClientRect().top + (window.pageYOffset || document.documentElement.scrollTop) - 140;
        try { window.scrollTo({ top: Math.max(0, top), behavior: "smooth" }); } catch (e) { window.scrollTo(0, Math.max(0, top)); }
      }
      function filteredMeetings() {
        var base = meetKind === "all" ? meetList : meetList.filter(function (x) {
          return meetKind === "audio" ? x.kind === "audio" : x.kind !== "audio";
        });
        if (!meetQuery) return base;
        var q = meetQuery.toLowerCase();
        return base.filter(function (x) {
          return String(x.title || "").toLowerCase().indexOf(q) >= 0 || String(x.date || "").indexOf(q) >= 0;
        });
      }
      function openMeeting(mid) {
        var item = null;
        for (var i = 0; i < meetList.length; i++) if (String(meetList[i].id) === String(mid)) { item = meetList[i]; break; }
        if (!item) return;
        pauseOthers(null);
        activeMeetId = String(item.id);
        activePlay = null;
        playErr = "";
        playLoading = true;
        draw();
        var st = document.getElementById("vdm-stage");
        if (st) scrollToNode(st);
        fetchMeetingPlay(item).then(function (p) {
          if (!A.isCurrent(id) || activeMeetId !== String(item.id)) return;
          playLoading = false;
          if (p && p.ok) { activePlay = p; playErr = ""; }
          else { activePlay = null; playErr = (p && p.error) || "播放地址暂时加载失败，请点重试"; }
          draw();
        });
      }

      function renderMeetStage(pool) {
        if (!activeMeetId) return "";
        var activeItem = null, activePos = -1;
        for (var i = 0; i < pool.length; i++) if (String(pool[i].id) === activeMeetId) { activeItem = pool[i]; activePos = i; break; }
        if (!activeItem) {
          for (var j = 0; j < meetList.length; j++) if (String(meetList[j].id) === activeMeetId) { activeItem = meetList[j]; activePos = j; pool = meetList; break; }
        }
        if (!activeItem) return "";
        var prevItem = activePos > 0 ? pool[activePos - 1] : null;
        var nextItem = activePos >= 0 && activePos + 1 < pool.length ? pool[activePos + 1] : null;
        var isAudio = activeItem.kind === "audio" || !!(activePlay && activePlay.audio);
        var playerHtml = "", canFull = false, audioUrl = "";
        if (playLoading) {
          playerHtml = '<div class="vdm-pbox" id="vdm-pbox"><div class="vdm-loading">⏳ 正在加载会议回放…</div></div>';
        } else if (playErr) {
          playerHtml = '<div class="vdm-pbox" id="vdm-pbox"><div class="vdm-loading"><span>⚠️ ' + esc(playErr) + '</span><button type="button" class="nm-go" id="vdm-retry">🔄 重试播放</button></div></div>';
        } else if (activePlay && activePlay.audio) {
          audioUrl = activePlay.audio;
          playerHtml = '<div class="vdm-abox">' +
            '<div class="vdm-ahead">' +
            (activeItem.thumb ? '<img class="vdm-acov" src="' + esc(activeItem.thumb) + '" alt="" referrerpolicy="no-referrer">' : '<div class="vdm-acov vdm-acov-fb" aria-hidden="true">🎧</div>') +
            '<div class="vdm-ainfo"><span class="vdm-atag">🎧 每日会议录音 · MP3</span>' +
            (activeItem.date ? '<span class="vdm-adate">' + esc(activeItem.date) + '</span>' : '') +
            '<p class="vdm-atip">支持熄屏后台收听与拖动进度条</p></div></div>' +
            '<audio class="vdm-aud" controls autoplay preload="metadata" src="' + esc(audioUrl) + '"></audio>' +
            '</div>';
        } else if (activePlay && activePlay.iframe) {
          canFull = true;
          playerHtml = '<div class="vdm-pbox" id="vdm-pbox"><iframe src="' + esc(activePlay.iframe) + '" allow="accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="no-referrer"></iframe>' + FULL_X + '</div>';
        } else if (activePlay && activePlay.video) {
          canFull = true;
          playerHtml = '<div class="vdm-pbox" id="vdm-pbox"><video controls autoplay playsinline src="' + esc(activePlay.video) + '"></video>' + FULL_X + '</div>';
        }
        return '<div class="vdm-stage" id="vdm-stage">' +
          '<div class="vdm-st-head"><div><span class="vdm-badge' + (isAudio ? ' au' : '') + '">' + (isAudio ? '🎧 会议音频' : '🎙️ 会议视频') + '</span>' +
          (activeItem.date ? '<span class="vdm-meta">📅 ' + esc(activeItem.date) + '</span>' : '') +
          (activeItem.views ? '<span class="vdm-meta">👁 ' + Number(activeItem.views).toLocaleString("en-US") + ' 次观看</span>' : '') + '</div>' +
          '<div class="vdm-st-acts">' + shareBtnHtml(activeItem, "vdm-hshare") + '<button type="button" class="ghost vdm-close" id="vdm-close">收起 ✕</button></div></div>' +
          '<h4 data-nobrand="1">' + esc(activeItem.title) + '</h4>' +
          playerHtml +
          '<div class="vdm-act">' +
          (canFull ? fullBtn("vdm-pbox") : '') +
          (audioUrl ? '<a class="ghost vdm-dlbtn" href="' + esc(audioUrl) + '" target="_blank" rel="noopener" download>⬇️ 下载音频</a>' : '') +
          (prevItem ? '<button type="button" class="ghost vdm-nav" data-mid="' + esc(prevItem.id) + '">◀ 上一集</button>' : '') +
          (nextItem ? '<button type="button" class="nm-go vdm-next" data-mid="' + esc(nextItem.id) + '">下一集 ▶</button>' : '') +
          shareBtnHtml(activeItem, "vdm-ashare") +
          '</div>' +
          (isAudio
            ? '<p class="vdm-dl">🎧 每日早会、午会、晚会音频每 10 分钟自动同步，点「⬇️ 下载音频」可保存到本地离线收听，想转给朋友点「↗ 分享」。</p>'
            : '<p class="vdm-dl">📥 会议视频存在 LGNS 官方的视频服务器上，官方没有开放下载，本站也下载不了；随时回这一页点开就能看，想转给朋友点「↗ 分享」。</p>') +
          '</div>';
      }

      function renderMeetCards(items) {
        return '<div class="vdm-grid">' + items.map(function (it) {
          var on = String(it.id) === activeMeetId;
          var isAu = it.kind === "audio";
          var tag = isAu ? "🎧 音频" : (it.kind === "bili" ? "B站精选" : "🎬 视频");
          var tagCls = isAu ? " au" : (it.kind === "bili" ? " bi" : "");
          return '<div class="vdm-cw">' + '<button type="button" class="vdm-card' + (on ? ' on' : '') + '" data-mid="' + esc(it.id) + '">' +
            '<div class="vdm-thumb">' +
            (it.thumb ? '<img src="' + esc(it.thumb) + '" alt="' + esc(it.title) + '" loading="lazy" referrerpolicy="no-referrer">' : '') +
            '<span class="vdm-play' + (isAu ? ' au' : '') + '" aria-hidden="true">' + (isAu ? '🎧' : '▶') + '</span>' +
            '<span class="vdm-tag' + tagCls + '">' + (on ? '🔊 播放中' : tag) + '</span>' +
            '</div>' +
            '<div class="vdm-cinfo"><b data-nobrand="1">' + esc(it.title) + '</b>' +
            (it.date || it.views ? '<small>' + (it.date ? esc(it.date) : '') + (it.date && it.views ? ' · ' : '') + (it.views ? '👁 ' + Number(it.views).toLocaleString("en-US") : '') + '</small>' : '') +
            '</div></button>' + '<div class="vdm-cfoot">' + shareBtnHtml(it, "vdm-cshare") + '</div></div>';
        }).join("") + '</div>';
      }

      function draw() {
        var baseShow = cur === "meet" ? [] : list.filter(function (x) { return !cur || catOf(x) === cur; });
        var show = activeKey >= 0 ? baseShow.filter(function (x) { return keyMatch(x, activeKey); }) : baseShow;
        var tabDefs = [
          ["", "全部", list.length + meetList.length],
          ["otc", "本站操作", list.filter(function (x) { return catOf(x) === "otc"; }).length],
          ["off", "官网操作", list.filter(function (x) { return catOf(x) === "off"; }).length],
          ["meet", "会议回放", meetList.length]
        ];
        var tabs = '<div class="vdc-tabs">' + tabDefs.map(function (c) {
          return '<button type="button" data-c="' + c[0] + '"' + (cur === c[0] ? ' class="on"' : "") + ">" + c[1] + "<small>" + c[2] + "</small></button>";
        }).join("") + "</div>";

        function renderMeetBody(fm) {
          var visible = fm.slice(0, meetLimit);
          var leftCnt = Math.max(0, fm.length - visible.length);
          return renderMeetStage(fm) +
            (visible.length ? renderMeetCards(visible) : '<p class="muted vdm-empty">没搜到相关会议回放，换个关键词试试。</p>') +
            (leftCnt > 0 ? '<div class="vdm-more"><button type="button" class="ghost" id="vdm-more">加载更多会议回放（还有 ' + leftCnt + ' 集）</button></div>' : '');
        }

        function bindMeetScope(root) {
          if (!root) return;
          bindFull(root);
          bindShare(root);
          Array.prototype.forEach.call(root.querySelectorAll("[data-mid]"), function (b) {
            b.onclick = function () { openMeeting(b.getAttribute("data-mid")); };
          });
          var cl = root.querySelector("#vdm-close");
          if (cl) cl.onclick = function () { activeMeetId = ""; activePlay = null; playErr = ""; draw(); };
          var rt = root.querySelector("#vdm-retry");
          if (rt) rt.onclick = function () { openMeeting(activeMeetId); };
          var moreBtn = root.querySelector("#vdm-more");
          if (moreBtn) moreBtn.onclick = function () {
            meetLimit += 24;
            var mb = document.getElementById("vdm-body");
            if (mb) {
              mb.innerHTML = renderMeetBody(filteredMeetings());
              bindMeetScope(mb);
            } else {
              draw();
            }
          };
          Array.prototype.forEach.call(root.querySelectorAll("video, audio"), function (v) {
            v.addEventListener("play", function () { pauseOthers(v); });
            if (v.tagName === "VIDEO") vidGuard(v);
          });
        }

        var meetHtml = "";
        if (cur === "meet") {
          var fm = filteredMeetings();
          var auTotal = meetList.filter(function (x) { return x.kind === "audio"; }).length;
          var vdTotal = meetList.length - auTotal;
          var subTabs = '<div class="vdm-subtabs">' +
            [["all", "全部回放", meetList.length], ["audio", "🎧 每日音频", auTotal], ["video", "🎬 精选视频", vdTotal]].map(function (t) {
              return '<button type="button" class="vdm-sub' + (meetKind === t[0] ? ' on' : '') + '" data-mk="' + t[0] + '">' + t[1] + ' <small>' + t[2] + '</small></button>';
            }).join("") + '</div>';
          meetHtml = '<div class="vdm-sec">' +
            '<div class="vdm-hd"><h3>🎙️ 社区会议回放<small id="vdm-cnt">' + fm.length + ' 集</small></h3>' +
            '<div class="vdm-hdr">' +
            '<span class="vdm-sync">⚡ 自动同步' + (meetBox.updatedAt ? ' · ' + esc(meetBox.updatedAt.slice(5)) : '') + '</span>' +
            '<button type="button" class="ghost vdm-ref" id="vdm-ref"' + (refreshing ? ' disabled' : '') + '>' + (refreshing ? '同步中…' : '🔄 同步最新') + '</button>' +
            '</div></div>' +
            subTabs +
            '<div class="vdm-search"><input type="search" id="vdm-q" value="' + esc(meetQuery) + '" placeholder="🔍 搜日期、讲师或主题（如：12月13日、午会、晚会、Helix）" autocomplete="off" spellcheck="false">' +
            '<button type="button" class="vdm-clr" id="vdm-clr" aria-label="清空"' + (meetQuery ? '' : ' hidden') + '>✕</button></div>' +
            '<div id="vdm-body">' + renderMeetBody(fm) + '</div>' +
            '</div>';
        } else if (cur === "" && meetList.length) {
          var preview = meetList.slice(0, 6);
          meetHtml = '<div class="vdm-sec vdm-below">' +
            '<div class="vdm-hd"><h3>🎙️ 最新会议回放<small>' + meetList.length + ' 集</small></h3>' +
            '<button type="button" class="nm-go vdm-all" id="vdm-all">查看全部 ' + meetList.length + ' 集 →</button></div>' +
            renderMeetStage(meetList) +
            renderMeetCards(preview) +
            '</div>';
        }

        var keyOrder = [0, 9, 3, 4, 5, 7, 8, 6, 1, 2];
        var keyIdx = cur === "meet" ? [] : keyOrder.filter(function (i) { return baseShow.some(function (x) { return keyMatch(x, i); }); });
        var idx = keyIdx.length ? '<div class="vdc-idx">' +
          '<button type="button" class="vdc-k' + (activeKey < 0 ? ' on' : '') + '" data-key="-1">全部</button>' +
          keyIdx.map(function (i) {
            return '<button type="button" class="vdc-k vdc-otc' + (activeKey === i ? ' on' : '') + '" data-key="' + i + '">' + KEYS[i][0] + "</button>";
          }).join("") + "</div>" : "";

        // 紧凑可展开教程目录：打开一屏一目了然，点击标题展开播放（体验官 #686）
        var n = 0, body = "";
        if (cur !== "meet") {
          CATS.forEach(function (c) {
            var g = show.filter(function (x) { return catOf(x) === c[0]; }); if (!g.length) return;
            body += '<h3 class="vdc-g">' + c[1] + "<small>" + g.length + "</small></h3><div class=\"vdg-catbox\">" + g.map(function (x) {
              n++;
              var vid = String(x.id), isOpen = openVidId === vid, bid = "vdg-box-" + esc(x.id);
              return '<div class="vdg-it compact' + (isOpen ? ' open' : '') + '" id="vd-' + esc(x.id) + '">' +
                '<div class="vdg-rline"><button type="button" class="vdg-rbtn" data-vidopen="' + esc(vid) + '">' +
                  '<span class="vdg-num">' + n + '</span>' +
                  '<span class="vdg-ttl" data-nobrand="1">' + esc(x.title) + '</span>' +
                  '<span class="vdg-act">' + (isOpen ? '收起 ▴' : '▶ 播放') + '</span>' +
                '</button>' + tutShareBtnHtml(x, "vdg-rshare") + '</div>' + '<div class="vdg-rsharebar">' + tutShareBtnHtml(x, "vdg-rshare vdg-rshare2") + '</div>' +
                (isOpen ? '<div class="vdg-playbox"><div class="vdg-vbox" id="' + bid + '"><video controls autoplay playsinline preload="metadata" ' + vidAttrs(x.id) + '></video>' + FULL_X + '</div><div class="vdg-fsrow">' + tutShareBtnHtml(x, "vdg-pshare") + fullBtn(bid) + '</div></div>' : '') +
              '</div>';
            }).join("") + "</div>";
          });
        }

        if (fullBox) fullExit(); // 重画会换掉播放框：先收起全屏，免得页面一直锁着不能滑
        el.innerHTML = tabs + idx + body + meetHtml;
        bindFull(el);
        bindShare(el);

        Array.prototype.forEach.call(el.querySelectorAll(".vdc-tabs button"), function (b) {
          b.onclick = function () { cur = b.getAttribute("data-c"); activeKey = -1; draw(); };
        });
        Array.prototype.forEach.call(el.querySelectorAll("[data-vidopen]"), function (b) {
          b.onclick = function () {
            var vid = b.getAttribute("data-vidopen");
            pauseOthers(null);
            openVidId = openVidId === vid ? "" : vid;
            draw();
            if (openVidId) {
              var it = document.getElementById("vd-" + openVidId);
              if (it) { it.classList.add("vdc-hit"); setTimeout(function () { it.classList.remove("vdc-hit"); }, 1200); }
            }
          };
        });
        var allBtn = document.getElementById("vdm-all");
        if (allBtn) allBtn.onclick = function () { cur = "meet"; draw(); };

        Array.prototype.forEach.call(el.querySelectorAll("[data-mk]"), function (b) {
          b.onclick = function () { meetKind = b.getAttribute("data-mk") || "all"; meetLimit = 24; draw(); };
        });
        var refBtn = document.getElementById("vdm-ref");
        if (refBtn) refBtn.onclick = function () {
          if (refreshing) return;
          refreshing = true; draw();
          fetchMeetings(true).then(function (j) {
            if (!A.isCurrent(id)) return;
            refreshing = false;
            if (j && Array.isArray(j.items) && j.items.length) { meetBox = j; meetList = j.items; }
            draw();
          });
        };
        var meetBody = document.getElementById("vdm-body");
        if (meetBody) {
          bindMeetScope(meetBody);
        } else {
          Array.prototype.forEach.call(el.querySelectorAll("[data-mid]"), function (b) {
            b.onclick = function () { openMeeting(b.getAttribute("data-mid")); };
          });
          var cl = document.getElementById("vdm-close");
          if (cl) cl.onclick = function () { activeMeetId = ""; activePlay = null; playErr = ""; draw(); };
          var rt = document.getElementById("vdm-retry");
          if (rt) rt.onclick = function () { openMeeting(activeMeetId); };
        }
        var qIn = document.getElementById("vdm-q");
        var qClr = document.getElementById("vdm-clr");
        if (qIn) {
          var meetComp = false;
          var applyMeetSearch = function () {
            meetQuery = qIn.value.trim();
            meetLimit = 24;
            var fm2 = filteredMeetings();
            var cntEl = document.getElementById("vdm-cnt");
            if (cntEl) cntEl.textContent = fm2.length + " 集";
            if (qClr) qClr.hidden = !meetQuery;
            var mb = document.getElementById("vdm-body");
            if (mb) {
              if (fullBox) fullExit();
              mb.innerHTML = renderMeetBody(fm2);
              bindMeetScope(mb);
            }
          };
          qIn.addEventListener("compositionstart", function () { meetComp = true; });
          qIn.addEventListener("compositionend", function () { meetComp = false; applyMeetSearch(); });
          qIn.addEventListener("input", function (e) {
            if (meetComp || (e && e.isComposing)) return;
            applyMeetSearch();
          });
          if (qClr) qClr.onclick = function () { qIn.value = ""; applyMeetSearch(); qIn.focus(); };
        } else if (qClr) {
          qClr.onclick = function () { meetQuery = ""; meetLimit = 24; draw(); };
        }

        Array.prototype.forEach.call(el.querySelectorAll("[data-key]"), function (b) {
          b.onclick = function () {
            var k = Number(b.getAttribute("data-key"));
            activeKey = k < 0 || activeKey === k ? -1 : k;
            openVidId = "";
            draw();
          };
        });

        var vs = el.querySelectorAll("video, audio");
        Array.prototype.forEach.call(vs, function (v) {
          if (meetBody && meetBody.contains(v)) return;
          v.addEventListener("play", function () { pauseOthers(v); });
          if (v.tagName === "VIDEO") vidGuard(v);
        });
      }
      draw();
      if (activeMeetId) openMeeting(activeMeetId);
      if (deepTut) { // 分享链接 #/videos/t-<id>：展开这一条教程并滚过去（视频带 autoplay）
        var dn = document.getElementById("vd-" + deepTut);
        if (dn) { scrollToNode(dn); dn.classList.add("vdc-hit"); setTimeout(function () { dn.classList.remove("vdc-hit"); }, 1600); }
        deepTut = "";
      }
    }).catch(function () { var el = document.getElementById("vdg-list"); if (el) el.innerHTML = '<p class="muted">没读出来，请刷新再试。</p>'; });
  }

  // ===== 后台：上传 / 管理 =====
  function login(id, msg) {
    A.app.innerHTML = '<section class="card vdg"><h2>🎬 视频教程后台</h2><p class="muted">输入工单后台的口令（和工单后台是同一个）。</p>' +
      '<input type="password" id="vdg-k" placeholder="口令" autocomplete="off"><button type="button" class="nm-go" id="vdg-in">进入</button><p class="muted" id="vdg-st">' + esc(msg || "") + "</p></section>";
    document.getElementById("vdg-in").onclick = function () {
      var k = document.getElementById("vdg-k").value.trim(); if (!k) return;
      try { localStorage.setItem("fbKey", k); } catch (e) { /* 存不下也能用这一次 */ }
      admin(id);
    };
  }
  function admin(id) {
    if (!key()) return login(id);
    A.app.innerHTML = '<section class="card vdg">' +
      A.adNav("videos") +
      '<div class="card-head"><h2>🎬 视频教程后台</h2><a href="#/videos">看客户页面 →</a></div>' +
      '<p class="muted">传上去客户马上就能在「视频教程」里看到。视频最大 200MB，用手机录屏的 mp4 / mov 就行。</p>' +
      '<div class="vdg-form"><input type="text" id="vdg-t" maxlength="40" placeholder="标题，例如：怎么买 AiLGNS">' +
      '<div class="vdc-pick" id="vdg-c" data-c="otc"><span class="muted">这是哪一类：</span><button type="button" class="on" data-c="otc">🏪 本站操作</button><button type="button" data-c="off">🌀 官网操作</button></div>' +
      '<div class="up-row"><label class="ghost up-lb" id="vdg-pick"><input type="file" id="vdg-f" class="up-ov" accept="video/*"><span>🎬 选视频</span></label><label class="up-alt-btn"><input type="file" id="vdg-f2" class="up-ov"><span>点不动？用备用文件通道</span></label></div><div class="muted" id="vdg-fn">还没选视频</div>' +
      '<button type="button" class="nm-go" id="vdg-up">上传</button><p class="muted" id="vdg-st"></p></div></section>' +
      '<section class="card vdg"><h2>已有的教程</h2><div id="vdg-adm"><p class="muted">读取中…</p></div></section>';
    var fi = document.getElementById("vdg-f"), fi2 = document.getElementById("vdg-f2"), st = document.getElementById("vdg-st"), busy = false, pickedVid = null;
    function say(t, bad) { st.textContent = t; st.className = bad ? "nm-bad" : "muted"; }
    function isVid(f) {
      var t = String((f && f.type) || "").toLowerCase(), nm = String((f && f.name) || "");
      if (/^video\//.test(t)) return true;
      if (/^image\//.test(t) || /\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i.test(nm)) return false;
      return !t || t === "application/octet-stream" || /\.(mp4|mov|m4v|webm|3gp|mkv)$/i.test(nm);
    }
    function vidMime(f) {
      var t = String((f && f.type) || "").split(";")[0].trim().toLowerCase();
      if (/^video\/(mp4|quicktime|webm|x-m4v|3gpp)$/.test(t)) return t;
      var nm = String((f && f.name) || "").toLowerCase();
      if (/\.mov$/.test(nm)) return "video/quicktime";
      if (/\.webm$/.test(nm)) return "video/webm";
      if (/\.m4v$/.test(nm)) return "video/x-m4v";
      if (/\.3gp$/.test(nm)) return "video/3gpp";
      return "video/mp4";
    }
    var cb = document.getElementById("vdg-c");
    Array.prototype.forEach.call(cb.querySelectorAll("button"), function (b) { b.onclick = function () { cb.setAttribute("data-c", b.getAttribute("data-c")); Array.prototype.forEach.call(cb.querySelectorAll("button"), function (o) { o.className = o === b ? "on" : ""; }); }; });
    function onPick(inp) {
      var f = inp.files && inp.files[0], fn = document.getElementById("vdg-fn");
      if (!f) return;
      pickedVid = f;
      fn.textContent = (f.name || "视频") + "（" + mb(f.size) + "）";
      fastStart(f).then(function (r) { // 选完就先看一眼：太大的提醒一句（不拦）
        if (pickedVid !== f || !heavy(f.size, r.secs)) return;
        fn.textContent = (f.name || "视频") + "（" + mb(f.size) + "，" + Math.round(r.secs) + " 秒）。⚠️ 这个视频偏大，客户打开会慢。能重录的话，录屏清晰度选 720p；不方便就照传，也能看。";
      });
    }
    fi.onchange = function () { onPick(fi); };
    if (fi2) fi2.onchange = function () { onPick(fi2); };
    document.getElementById("vdg-up").onclick = function () {
      if (busy) return;
      var f = pickedVid, title = document.getElementById("vdg-t").value.trim();
      if (!title) return say("请先写标题", true);
      if (!f) return say("请先选视频", true);
      if (!isVid(f)) return say("这个文件不是视频，请选手机里的录屏 / 视频", true);
      var mime = vidMime(f);
      busy = true; say("准备上传…");
      fastStart(f).then(function (fsr) {
        f = fsr.blob; // 目录挪到了前面的版本（没法挪就是原文件）；大小不变
        return api({ action: "new", title: title, size: f.size, type: mime, cat: cb.getAttribute("data-c") });
      }).then(function (j) {
        if (j.error) throw new Error(j.error);
        var i = 0, n = j.n, tries = 0;
        function next() {
          if (i >= n) return null;
          say("正在上传 " + Math.round(i / n * 100) + "%，请别关页面…");
          return fetch("/api/tutorial?up=1&id=" + encodeURIComponent(j.id) + "&i=" + i, { method: "POST", headers: { "content-type": mime, "x-key": key() }, body: f.slice(i * PART, Math.min(f.size, (i + 1) * PART)) })
            .then(function (r) { return r.json(); }, function () { return { error: "网络断了", retry: 1 }; })
            .then(function (r) {
              if (r.error) { if (r.retry && tries++ < 3) return next(); throw new Error(r.error); }
              tries = 0; i++; return next();
            });
        }
        return next();
      }).then(function () {
        busy = false; say("✅ 传好了，客户已经能看到。");
        document.getElementById("vdg-t").value = ""; pickedVid = null; try { fi.value = ""; } catch (e) {} try { if (fi2) fi2.value = ""; } catch (e) {} document.getElementById("vdg-fn").textContent = "还没选视频";
        load();
      }, function (e) {
        busy = false;
        if (/口令/.test(e.message)) { try { localStorage.removeItem("fbKey"); } catch (x) { /* 忽略 */ } return login(id, "口令失效或不对，请重新输入"); }
        say("没传成：" + e.message + "。没传完的那条在下面，删掉后重新传。", true); load();
      });
    };
    function load() {
      fetch("/api/tutorial?list=1&_=" + Date.now(), { headers: { "x-key": key() } }).then(function (r) { return r.json(); }).then(function (d) {
        if (!A.isCurrent(id)) return;
        if (d.error) { try { localStorage.removeItem("fbKey"); } catch (x) { /* 忽略 */ } return login(id, "口令失效或不对，请重新输入"); }
        var el = document.getElementById("vdg-adm"), list = d.list || []; if (!el) return;
        el.innerHTML = list.length ? list.map(function (x, i) {
          return '<div class="vdg-row" data-id="' + esc(x.id) + '"><div class="vdg-rt"><b>' + (i + 1) + ". " + esc(x.title) + "</b><small class=\"muted\">" + catName(catOf(x)) + " · " + mb(x.size) + (x.ok ? "" : " · ⚠️ 没传完，客户看不到，请删掉重传") + "</small></div>" +
            '<div class="vdg-btns"><button type="button" class="ghost" data-a="up"' + (i ? "" : " disabled") + '>上移</button><button type="button" class="ghost" data-a="down"' + (i < list.length - 1 ? "" : " disabled") + '>下移</button>' +
            '<button type="button" class="ghost" data-a="name">改标题</button><button type="button" class="ghost" data-a="cat" data-to="' + (catOf(x) === "off" ? "otc" : "off") + '">改成' + catName(catOf(x) === "off" ? "otc" : "off").replace(/^\S+\s/, "") + '</button><button type="button" class="ghost vdg-del" data-a="del">删除</button></div></div>';
        }).join("") : '<p class="muted">还没有教程，在上面传第一个。</p>';
        Array.prototype.forEach.call(el.querySelectorAll("button[data-a]"), function (b) {
          b.onclick = function () {
            var row = b.closest(".vdg-row"), vid = row.getAttribute("data-id"), a = b.getAttribute("data-a"), job;
            if (a === "del") {
              // 不用系统弹窗（有的钱包 App 不弹）：点第一次变成「再点一次确认」，3 秒不点就恢复
              if (!b._sure) { b._sure = true; b.textContent = "再点一次确认删除"; setTimeout(function () { b._sure = false; b.textContent = "删除"; }, 3000); return; }
              job = api({ action: "del", id: vid });
            } else if (a === "name") {
              var tb = row.querySelector(".vdg-rt"), old = tb.querySelector("b").textContent.replace(/^\d+\.\s/, "");
              tb.innerHTML = '<input type="text" maxlength="40" value="' + esc(old) + '"><button type="button" class="ghost">保存</button>';
              tb.querySelector("button").onclick = function () { var nv = tb.querySelector("input").value.trim(); if (!nv) return; api({ action: "set", id: vid, title: nv }).then(load, load); };
              return;
            } else if (a === "cat") job = api({ action: "set", id: vid, cat: b.getAttribute("data-to") });
            else job = api({ action: "set", id: vid, move: a === "up" ? -1 : 1 });
            job.then(load, load);
          };
        });
      }).catch(function () { var el = document.getElementById("vdg-adm"); if (el) el.innerHTML = '<p class="muted">没读出来，请刷新再试。</p>'; });
    }
    load();
  }
  A.pages.videos = page;
})();
