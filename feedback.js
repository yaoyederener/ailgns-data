// 📮 问题反馈（#/feedback）：客户填钱包地址 + 文字 + 截图（可粘贴 / 拖进来 / 从相册选），提交后变成工单
// 站长后台（#/feedback/admin）：输入口令（FEEDBACK_KEY 或 BACKUP_KEY）看工单、看截图、写回复、标记处理中 / 已解决
(function () {
  "use strict";
  var A = window.AIL;
  var imgs = [], pasteOn = false;
  var ST = { new: ["待处理", "#e11d48"], doing: ["处理中", "#d97706"], done: ["已解决", "#16a34a"], skip: ["无效", "#9ca3af"], del: ["🗑 回收站", "#9ca3af"] };
  var LV = { 0: ["🚨 资金安全", "#b91c1c"], 1: ["🔴 交易故障", "#dc2626"], 2: ["🟠 功能问题", "#d97706"], 3: ["🟢 咨询建议", "#16a34a"] };
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function tm(t) { var d = new Date(t); return (d.getMonth() + 1) + "-" + d.getDate() + " " + String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0"); }
  function isAddr(a) { return /^0x[0-9a-fA-F]{40}$/.test(a || ""); }

  // 截图压缩：最长边 1400，JPEG 0.75（手机截图几 MB → 200KB 左右）。rawMax：原图原样交时最多多长（工单 1.45e6、后台回复图 6.9e5：比服务器的上限 1.5e6 / 7e5 小一点）
  function shrink(file, rawMax) { return shrinkImg(file, 1400, 0.75, typeof rawMax === "number" && rawMax > 1000 ? rawMax : 1.45e6); }
  // ⚠️ 2026-11-30 查到：工单 #451 #546 #563 收到的截图都是一张纯白图（高正好 1400、JPEG 0.75，安卓 WebView 压出来的）——
  //   图片尺寸读出来了，画到画布上却什么也没画上，只剩白底（客户看缩略图也是白的，不容易发现）。
  //   现在画完先看一眼：纯白就换条路子再画（createImageBitmap 直接解原文件 → 等解码完再画小一点）；
  //   还是白的、原图解得开又不太大，就原样交原图（客服在电脑上看得到）；都不行就请客户重截一张，不再把白图交上去。
  //   预言家领奖截图（oracle.js）、周报截图（weekly.js）是同一段代码的副本，三处一起改
  function shrinkImg(file, side, q, rawMax) {
    function paint(src, w, h, s) { // 画到白底画布上压成 JPEG；画出来一片纯白（没画上）就返回 ""
      var k = Math.min(1, s / Math.max(w, h)), c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
      var g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(src, 0, 0, c.width, c.height);
      try { // 缩成 40×80 看一眼：每个点都是纯白 = 没画上
        var t = document.createElement("canvas"); t.width = 40; t.height = 80;
        var tg = t.getContext("2d"); tg.drawImage(c, 0, 0, 40, 80);
        var d = tg.getImageData(0, 0, 40, 80).data, i = 0;
        while (i < d.length && d[i] > 249 && d[i + 1] > 249 && d[i + 2] > 249 && d[i + 3] > 249) i += 4;
        if (i >= d.length) return "";
      } catch (e) { /* 看不了就当画上了（和以前一样） */ }
      var u = c.toDataURL("image/jpeg", q);
      return /^data:image\/(jpeg|png|webp);base64,/.test(u) && u.length > 200 ? u : ""; // 画布太大时会给 "data:,"
    }
    function safe(f) { try { return f() || ""; } catch (e) { return ""; } }
    return new Promise(function (ok, bad) {
      var r = new FileReader();
      r.onload = function () {
        var raw = r.result, im = new Image(), broke = false;
        im.onload = function () {
          var u = safe(function () { return paint(im, im.width, im.height, side); });
          if (u) return ok(u);
          (window.createImageBitmap ? createImageBitmap(file) : Promise.reject(0))
            .then(function (b) { var v = safe(function () { return paint(b, b.width, b.height, side); }); try { b.close(); } catch (e) { /* 旧浏览器没有 close */ } return v; }, function () { return ""; })
            .then(function (v) {
              return v || (im.decode ? im.decode() : Promise.resolve()).then(function () { return safe(function () { return paint(im, im.naturalWidth, im.naturalHeight, Math.min(side, 1000)); }); }, function () { broke = true; return ""; });
            })
            .then(function (v) {
              if (v) return ok(v);
              if (!broke && /^data:image\/(jpeg|png|webp);base64,/.test(raw) && raw.length <= rawMax) return ok(raw); // 解得开、只是画不上：原图原样交
              var e = new Error("这张截图没读出来（变成了一张白图），请重新截一张图再选；还不行就换一张"); e.blank = 1; bad(e);
            }, function () { bad(new Error("这张图片打不开，请换一张")); });
        };
        im.onerror = function () { bad(new Error("这张图片打不开，请换一张")); };
        im.src = raw;
      };
      r.onerror = function () { bad(new Error("这张图片读不出来，请换一张")); };
      r.readAsDataURL(file);
    });
  }
  function isImgFile(f) {
    var t = String((f && f.type) || "").toLowerCase(), nm = String((f && f.name) || "");
    if (/^image\//.test(t)) return true;
    if ((!t || t === "application/octet-stream") && /\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i.test(nm)) return true;
    return false;
  }
  function isVidFile(f) {
    var t = String((f && f.type) || "").toLowerCase(), nm = String((f && f.name) || "");
    if (/^video\//.test(t)) return true;
    if ((!t || t === "application/octet-stream") && /\.(mp4|mov|m4v|webm|3gp|mkv)$/i.test(nm)) return true;
    return false;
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
  function addFiles(files, onDone) {
    var raw = Array.prototype.slice.call(files || []);
    var fs = raw.filter(function (f) {
      if (isImgFile(f)) return true;
      var t = String((f && f.type) || "").toLowerCase();
      return (!t || t === "application/octet-stream") && !isVidFile(f);
    });
    if (!fs.length) {
      if (raw.length) say("这个文件不是图片，请点「选照片」重新选");
      if (onDone) onDone();
      return;
    }
    var room = 4 - imgs.length;
    if (room <= 0) { if (onDone) onDone(); return say("截图最多 4 张"); }
    // 一张一张接住：一张读不出来，别的照常加上（2026-11-30 审查：以前一张失败整批都丢、也不说是哪张）
    var list = fs.slice(0, room);
    Promise.all(list.map(function (f) { return shrink(f).then(function (u) { return { u: u }; }, function (e) { return { e: e }; }); })).then(function (rs) {
      if (onDone) onDone();
      var good = rs.filter(function (x) { return x.u; }).map(function (x) { return x.u; }), bad = rs.filter(function (x) { return !x.u; });
      if (good.length) { imgs = imgs.concat(good); thumbs(); }
      if (!bad.length) return say("");
      if (rs.length === 1) return say(bad[0].e && bad[0].e.blank ? bad[0].e.message : "这张图片读不出来，请换一张");
      say(good.length ? "有 " + bad.length + " 张截图没读出来（变成了白图或打不开），没加上；请把这几张重新截一张再选，其余的已经加上了" : "选的 " + bad.length + " 张截图都没读出来（变成了白图或打不开），请重新截图再选；还不行就换几张");
    });
  }
  // ✏️ 图片标注画板：画圈 / 箭头 / 随手画，红色粗线，可撤销；完成后替换原图（白居易原则：手指一划就行，不用学）
  // ⚠️ 2026-11-30 审查：在「画不上图」的安卓 WebView 上（见 shrinkImg），画板也画不上底图——以前会把透明画布压成一张黑图（带红圈）
  //   换掉客户刚救回来的原图。现在打开前先试画一下：画不上就不开画板、原图不动；画板底下先铺白；没画任何东西点完成，原图不重压；
  //   交出去的图最长边 1400（原图原样交过来的可能更大），压出来不对或太大就保留原图
  function drawable(img) {
    var t = document.createElement("canvas"), g, d, i; t.width = 40; t.height = 80; g = t.getContext("2d");
    try { g.drawImage(img, 0, 0, 40, 80); } catch (e) { return false; }
    try { d = g.getImageData(0, 0, 40, 80).data; } catch (e) { return true; } // 读不了像素就照旧打开（和以前一样）
    for (i = 3; i < d.length; i += 4) if (d[i] > 0) return true; // 截图不透明：画上了就有不透明的点
    return false;
  }
  function markImg(src, done) {
    var im = new Image();
    im.onload = function () {
      if (!drawable(im)) return say("这张图在这台手机上没法标注，不标注也能照常提交，客服看得到原图");
      var ov = document.createElement("div"); ov.className = "fb-mk";
      ov.innerHTML = '<div class="fb-mkbar"><button type="button" data-t="circle" class="on">⭕ 画圈</button><button type="button" data-t="arrow">➡️ 箭头</button><button type="button" data-t="pen">✏️ 随手画</button><button type="button" id="fb-mkundo">↩️ 撤销</button></div>' +
        '<div class="fb-mkc"><canvas id="fb-mkcv"></canvas></div>' +
        '<p class="fb-mktip">在图上用手指（或鼠标）按住拖一下，就画出一个圈 / 箭头，标出有问题的地方</p>' +
        '<div class="fb-mkft"><button type="button" class="ghost" id="fb-mkx">取消</button><button type="button" class="nm-go" id="fb-mkok">✅ 完成标注</button></div>';
      document.body.appendChild(ov); document.body.style.overflow = "hidden";
      var cv = document.getElementById("fb-mkcv"), cx = cv.getContext("2d"), W = im.width, H = im.height, tool = "circle", shapes = [], cur = null;
      cv.width = W; cv.height = H;
      var lw = Math.max(4, Math.round(Math.max(W, H) / 180));
      function draw() {
        cx.clearRect(0, 0, W, H); cx.fillStyle = "#fff"; cx.fillRect(0, 0, W, H); cx.drawImage(im, 0, 0);
        cx.strokeStyle = "#ff2d2d"; cx.lineWidth = lw; cx.lineCap = "round"; cx.lineJoin = "round"; cx.shadowColor = "rgba(0,0,0,.35)"; cx.shadowBlur = 2;
        shapes.concat(cur ? [cur] : []).forEach(function (sh) {
          cx.beginPath();
          if (sh.t === "pen") { sh.p.forEach(function (q, i) { i ? cx.lineTo(q[0], q[1]) : cx.moveTo(q[0], q[1]); }); cx.stroke(); return; }
          var x0 = sh.p[0][0], y0 = sh.p[0][1], x1 = sh.p[1][0], y1 = sh.p[1][1];
          if (sh.t === "circle") { var rx = Math.max(6, Math.abs(x1 - x0) / 2), ry = Math.max(6, Math.abs(y1 - y0) / 2); cx.ellipse((x0 + x1) / 2, (y0 + y1) / 2, rx, ry, 0, 0, Math.PI * 2); cx.stroke(); return; }
          cx.moveTo(x0, y0); cx.lineTo(x1, y1); cx.stroke();
          var ang = Math.atan2(y1 - y0, x1 - x0), hl = lw * 4;
          cx.beginPath(); cx.moveTo(x1, y1); cx.lineTo(x1 - hl * Math.cos(ang - 0.5), y1 - hl * Math.sin(ang - 0.5)); cx.moveTo(x1, y1); cx.lineTo(x1 - hl * Math.cos(ang + 0.5), y1 - hl * Math.sin(ang + 0.5)); cx.stroke();
        });
      }
      function pt(e) { var r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * W / r.width, (e.clientY - r.top) * H / r.height]; }
      cv.onpointerdown = function (e) { e.preventDefault(); cv.setPointerCapture(e.pointerId); var q = pt(e); cur = { t: tool, p: tool === "pen" ? [q] : [q, q] }; draw(); };
      cv.onpointermove = function (e) { if (!cur) return; e.preventDefault(); var q = pt(e); if (cur.t === "pen") cur.p.push(q); else cur.p[1] = q; draw(); };
      cv.onpointerup = cv.onpointercancel = function (e) { if (!cur) return; var q = pt(e); if (cur.t !== "pen" && Math.abs(q[0] - cur.p[0][0]) < 4 && Math.abs(q[1] - cur.p[0][1]) < 4) { cur.p[1] = [q[0] + W / 12, q[1] + W / 12]; } shapes.push(cur); cur = null; draw(); };
      ov.querySelectorAll("[data-t]").forEach(function (b) { b.onclick = function () { tool = b.getAttribute("data-t"); ov.querySelectorAll("[data-t]").forEach(function (x) { x.classList.toggle("on", x === b); }); }; });
      document.getElementById("fb-mkundo").onclick = function () { shapes.pop(); draw(); };
      function close() { ov.remove(); document.body.style.overflow = ""; }
      document.getElementById("fb-mkx").onclick = close;
      document.getElementById("fb-mkok").onclick = function () {
        cur = null;
        if (!shapes.length) return close(); // 什么也没画：原图不动
        draw();
        var k = Math.min(1, 1400 / Math.max(W, H)), o = document.createElement("canvas"), og, u = "";
        o.width = Math.max(1, Math.round(W * k)); o.height = Math.max(1, Math.round(H * k));
        try { og = o.getContext("2d"); og.fillStyle = "#fff"; og.fillRect(0, 0, o.width, o.height); og.drawImage(cv, 0, 0, o.width, o.height); u = o.toDataURL("image/jpeg", 0.8); } catch (e) { u = ""; }
        close();
        if (!/^data:image\/(jpeg|png|webp);base64,/.test(u) || u.length < 200 || u.length > 1.45e6) return say("标注后的图片交不上，已保留原图；不标注也能照常提交");
        done(u);
      };
      draw();
    };
    im.src = src;
  }
  function thumbs() {
    var box = document.getElementById("fb-th"); if (!box) return;
    box.innerHTML = imgs.map(function (u, i) { return '<div class="fb-t"><img src="' + u + '" data-ed="' + i + '" title="点图片画圈标注"><button type="button" data-rm="' + i + '">✕</button><button type="button" class="fb-tmk" data-ed="' + i + '">✏️ 标注</button></div>'; }).join("") + (imgs.length ? '<p class="fb-mkhint">点图片上的「✏️ 标注」可以画圈、画箭头，标出有问题的地方</p>' : "");
    box.querySelectorAll("[data-rm]").forEach(function (b) { b.onclick = function () { imgs.splice(Number(b.getAttribute("data-rm")), 1); thumbs(); }; });
    box.querySelectorAll("[data-ed]").forEach(function (b) { b.onclick = function () { var i = Number(b.getAttribute("data-ed")); markImg(imgs[i], function (u) { imgs[i] = u; thumbs(); }); }; });
    var z = document.getElementById("fb-zone"); if (z) z.classList.toggle("has", imgs.length > 0);
  }
  function say(t, good) { var s = document.getElementById("fb-st"); if (s) { s.textContent = t; s.className = "fb-st" + (good ? " ok" : ""); } }

  function page(rid) {
    if (/feedback\/admin\/stats/.test(location.hash)) { location.replace("#/partner"); return; } // 旧数据面板网址已发给合伙人：不用先登工单后台，直接换成合伙人面板
    if (/feedback\/admin/.test(location.hash)) return admin(rid);
    imgs = []; mineDeep = 1; liveEl().textContent = ""; findLater = 0; mFocus = 0; mineA = ""; mineWant = ""; mineSeq++; findSeq++; // 上一次进这一页留下的状态清干净
    var prefill = ""; try { prefill = sessionStorage.getItem("fb:prefill") || ""; sessionStorage.removeItem("fb:prefill"); } catch (e) {} // 错误弹窗「报给客服」带过来的内容
    A.app.innerHTML = '<section class="card fb"><div class="card-head"><h2>📮 问题反馈</h2><span class="muted">⏳ 回复较慢，请耐心等</span></div>' +
      '<label class="fb-l"><b>① 你的钱包地址</b></label>' +
      '<div class="fb-row"><input id="fb-a" placeholder="0x…" autocomplete="off" autocapitalize="none" spellcheck="false"><button type="button" class="ghost" id="fb-pa">📋 粘贴</button></div>' +
      /* 站长 2026-12-01 选方案 B：截图和录屏合成一个框——「选截图」照旧（还是只收图片的那个选择器，手机上直接进相册），旁边加「🎬 选录屏」；
         截图缩略图和录屏放在同一排。没选东西时那一排不占地方（以前缩略图那一格借用了「我的反馈进度」卡片的样式，空着也显示一条白框） */
      /* 站长 2026-12-22：截图和录屏合成一个「选照片」虚线卡片。不写 accept（逗号拼接 image/*,video/* 和 multiple 会被安卓钱包吞文件，build.py upload 自检也不允许），
         选完在 onchange 里按类型分流：图片进 4 张截图格，视频进 1 段录屏格 */
      '<label class="fb-l"><b>② 照片 / 视频</b><small>最多 4 张图 + 1 个视频（≤100MB）</small></label>' +
      '<div class="fb-zone" id="fb-zone">' +
        '<div class="fb-picks fb-pick2"><label class="fb-pick up-lb" id="fb-pick"><input type="file" id="fb-f" class="up-ov" accept="image/*"><span class="fb-pk-s"><i aria-hidden="true">📷</i>选照片</span></label><label class="fb-pick fb-vpk up-lb" id="fb-vpick"><input type="file" id="fb-vf" class="up-ov" accept="video/*"><span class="fb-pk-s"><i aria-hidden="true">🎬</i>选视频</span></label></div>' +
        '<div class="adp-up-nf fb-up-nf" id="fb-up-nf" hidden></div>' +
        '<button type="button" class="ghost fb-pimg" id="fb-pimg">📋 粘贴截图</button>' +
        '<div class="fb-media"><div class="fb-th" id="fb-th"></div><div class="fb-vn" id="fb-vn"></div></div></div>' +
      '<label class="fb-l"><b>③ 问题描述</b></label>' +
      '<textarea id="fb-x" rows="5" maxlength="2000" placeholder="简单说说遇到的问题"></textarea>' +
      '<div class="fb-urg" id="fb-urg" hidden></div>' + // 🚨 加急：只有站长 / 产品优化员的设备才显示（urgCheck）
      '<button type="button" class="nm-go fb-go" id="fb-go">✅ 提交反馈</button><p class="fb-st" id="fb-st"></p>' +
      '<div class="fb-dbx"><p>🔔 绑定 DeBox 机器人，客服回复会私信你</p><div id="dbx-slot"></div></div>' +
      '<p class="muted fb-safe">🔒 请勿填写私钥 / 助记词；系统已启用全链路隐私脱敏，请勿在工单粘贴明文身份证号或完整银行卡号（涉及出金单仅需提供单号与卡号后 4 位）</p></section>' +
      '<section class="card"><div class="card-head"><h2>🧾 我的反馈进度</h2></div>' + findForm("fb-mf", "输入你的工单号，如 402", "在我的工单里按工单号找", true) + '<div id="fb-mmsg"></div><div id="fb-mfound"></div><div id="fb-mine"><p class="muted">填好钱包地址后显示你的工单</p></div></section>';
    var mf = document.getElementById("fb-mf"); if (mf) mf.onsubmit = function (e) { e.preventDefault(); mineFind(); };
    // 客服窗口带来的图片 / 视频（站长 2026-12-22）：放进本页原有的截图 / 录屏，提交仍走同一个 /api/feedback 工单存储
    try { var ca = window.AIL_CHAT_ATTACH; if (ca) { window.AIL_CHAT_ATTACH = null; var ci = (ca.imgs || []).filter(function (u) { return typeof u === "string" && /^data:image\/(jpeg|png|webp);base64,/.test(u); }).slice(0, 4); if (ci.length) { imgs = ci; thumbs(); } if (ca.video) takeVid(ca.video); } } catch (e) {}
    if (prefill) { var pf = document.getElementById("fb-x"); if (pf) { pf.value = prefill; pf.focus(); pf.setSelectionRange(pf.value.length, pf.value.length); } }
    if (A.otcKit && A.otcKit.deboxCard) A.otcKit.deboxCard(rid, { title: "绑定 DeBox 机器人，客服回复秒通知", on: "已绑定：工单处理好、客服回复了，机器人会私信你；OTC 成交也会通知你" });
    var inp = document.getElementById("fb-a");
    if (A.wallets && A.wallets.silent) A.wallets.silent().then(function (a) { if (a && !inp.value && A.isCurrent(rid)) { inp.value = String(a).toLowerCase(); mine(inp.value); urgCheck(); } }, function () {});
    inp.onchange = function () { var v = inp.value.trim(); if (isAddr(v)) mine(v.toLowerCase()); urgCheck(); };
    urgCheck();
    document.getElementById("fb-pa").onclick = function () {
      if (!navigator.clipboard || !navigator.clipboard.readText) return say("请长按输入框，选「粘贴」");
      navigator.clipboard.readText().then(function (t) { var m = String(t).match(/0x[0-9a-fA-F]{40}/); if (m) { inp.value = m[0].toLowerCase(); mine(inp.value); urgCheck(); say(""); } else say("剪贴板里没有钱包地址，请先在钱包里复制地址"); }, function () { say("请长按输入框，选「粘贴」"); });
    };
    var f = document.getElementById("fb-f"), anyIn = null, nfBox = document.getElementById("fb-up-nf");
    var upPend = null;
    function clearUpPend() { if (upPend) { clearTimeout(upPend.k); upPend = null; } }
    function hideNf() { if (nfBox) { nfBox.hidden = true; nfBox.innerHTML = ""; } }
    function showNf() {
      if (!nfBox || !document.contains(nfBox)) return;
      nfBox.hidden = false;
      nfBox.innerHTML = '<b>没收到你选的文件？</b><p>部分安卓钱包内置浏览器会拦住相册回传：请再点一次「选照片」，或者复制本页链接到手机自带浏览器 / OKX 钱包打开。</p><button type="button" class="adp-nf-cp" id="fb-nf-cp">📋 复制本页链接，去手机浏览器打开</button>';
      var cp = document.getElementById("fb-nf-cp");
      if (cp) cp.onclick = function () {
        var url = location.origin + "/#/feedback";
        var ok = function () { cp.textContent = "✅ 已复制，去手机浏览器粘贴打开"; };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(ok, function () { cp.textContent = "请手动复制网址：ailgns.dev/#/feedback"; });
        else cp.textContent = "请手动复制网址：ailgns.dev/#/feedback";
      };
    }
    function armUpPend(el) {
      clearUpPend(); hideNf();
      var p = { t: Date.now(), el: el, k: null };
      upPend = p;
      var check = function () {
        if (upPend !== p || Date.now() - p.t < 1500) return;
        clearTimeout(p.k);
        p.k = setTimeout(function () { if (upPend === p) { upPend = null; showNf(); } }, 3500);
      };
      window.addEventListener("focus", check, { once: true });
      document.addEventListener("visibilitychange", function onv() { if (!document.hidden) { document.removeEventListener("visibilitychange", onv); check(); } });
    }
    if (f) {
      f.onclick = function () { armUpPend(f); };
      f.onchange = function () { // 站长 2026-12-22：一个入口，图片进截图格、视频进录屏格（先图后视频或先视频后图都行）
        clearUpPend(); hideNf();
        var list = Array.prototype.slice.call(f.files || []);
        var vids = list.filter(isVidFile), ims = list.filter(function (x) { return !isVidFile(x); });
        var clr = function () { try { f.value = ""; } catch (e) {} };
        if (vids.length) takeVid(vids[0]);
        if (ims.length) addFiles(ims, clr); else clr();
      };
    }
    document.getElementById("fb-pimg").onclick = function () {
      if (!navigator.clipboard || !navigator.clipboard.read) return say("这个浏览器不支持一键粘贴图片，请用上面「选照片」");
      navigator.clipboard.read().then(function (items) {
        var ps = [];
        items.forEach(function (it) { it.types.forEach(function (ty) { if (/^image\//.test(ty)) ps.push(it.getType(ty).then(function (bl) { return new File([bl], "paste", { type: ty }); })); }); });
        if (!ps.length) return say("剪贴板里没有图片，请先截图或复制图片");
        Promise.all(ps).then(addFiles);
      }, function () { say("请用上面「选照片」，或者在电脑上按 Ctrl+V"); });
    };
    var z = document.getElementById("fb-zone");
    z.ondragover = function (e) { e.preventDefault(); z.classList.add("drag"); };
    z.ondragleave = function () { z.classList.remove("drag"); };
    z.ondrop = function (e) { // 图片、视频都能拖进来：视频交给录屏那一格（只收第一个），其余照旧当截图
      e.preventDefault(); z.classList.remove("drag");
      var all = Array.prototype.slice.call((e.dataTransfer && e.dataTransfer.files) || []), v = all.filter(isVidFile)[0], ims = all.filter(function (x) { return !isVidFile(x); });
      if (ims.length) addFiles(ims);
      if (v) takeVid(v);
    };
    if (!pasteOn) { // 整个页面任何地方 Ctrl+V 都能贴截图
      pasteOn = true;
      document.addEventListener("paste", function (e) {
        if (!document.getElementById("fb-zone")) return;
        var fs = [];
        Array.prototype.forEach.call((e.clipboardData && e.clipboardData.items) || [], function (it) { if (it.kind === "file" && /^image\//.test(it.type)) fs.push(it.getAsFile()); });
        if (fs.length) { e.preventDefault(); addFiles(fs); }
      });
    }
    // 视频：只收 1 个，先记在页面上，工单建好以后单独传（站长 2026-11-17）
    var vid = null, vIn = document.getElementById("fb-vf"), vTxt = document.getElementById("fb-vtxt"), vN = document.getElementById("fb-vn");
    function clearVidInputs() { try { if (f) f.value = ""; } catch (e) {} try { if (vIn) vIn.value = ""; } catch (e) {} }
    function vShow() { // 选好的录屏：和截图缩略图排在同一排，一格「▶ 录屏 · 38 MB」，右上角 ✕ 不传了
      if (!vN) return;
      vN.innerHTML = vid ? '<div class="fb-t fb-vt" title="' + esc(vid.name || "录屏") + '"><span class="fb-vp" aria-hidden="true">▶</span><span class="fb-vs">录屏 · ' + Math.max(1, Math.round(vid.size / 1048576)) + ' MB</span><button type="button" id="fb-vrm" aria-label="不传这个录屏">✕</button></div>' : "";
      var rm = document.getElementById("fb-vrm"); if (rm) rm.onclick = function () { vid = null; clearVidInputs(); vShow(); };
      var zz = document.getElementById("fb-zone"); if (zz) zz.classList.toggle("hasv", !!vid);
    }
    function takeVid(f) {
      if (!f) return;
      var t = String(f.type || "").toLowerCase();
      var ok = isVidFile(f) || ((!t || t === "application/octet-stream") && !isImgFile(f));
      if (!ok) return say("这个文件不是视频，请选手机里的录屏 / 视频");
      if (f.size > 100 * 1024 * 1024) return say("视频太大了（" + Math.round(f.size / 1048576) + " MB，最多 100 MB）。请录短一点，或者用手机自带的「录屏」（比用另一台手机拍小很多）");
      vid = f; vShow(); say("");
    }
    if (vIn) {
      vIn.onclick = function () { armUpPend(vIn); };
      vIn.onchange = function () { clearUpPend(); hideNf(); var f1 = vIn.files && vIn.files[0]; if (f1 && isImgFile(f1) && !isVidFile(f1)) addFiles([f1], function () { try { vIn.value = ""; } catch (e) {} }); else takeVid(f1); };
    }
    var go = document.getElementById("fb-go");
    go.onclick = function () {
      var a = inp.value.trim().toLowerCase(), x = document.getElementById("fb-x").value.trim();
      if (!isAddr(a)) { inp.focus(); return say("请填正确的钱包地址（0x 开头，42 位）"); }
      if (x.length < 2 && !imgs.length && !vid) return say("请写一下遇到的问题，或者贴一张截图 / 选一个视频");
      var nosigOk = urgPriv === a && !fbSig(a);
      if (nosigOk && !confirm(NOSIG_ASK)) return;
      go.disabled = true; say("提交中…");
      var uc = document.getElementById("fb-urgc"), urg = !!(uc && uc.checked && !document.getElementById("fb-urg").hidden), sg = fbSig(a) || (urg ? fbSig() : null); // 这台设备签过名的正是这个地址：一律带上签名，后台据此认「本人提交的」（站长 / 产品优化员的地址没签名的不算，见后台 nosig）
      var okMsg = function (id, extra) { return "✅ 提交成功！工单号 #" + id + (j0.urg ? "（🚨 已加急，排在后台最上面）" : "") + (extra || "") + "。回复会比较慢，请耐心等。进度在下面「我的反馈进度」里看"; }, j0 = {};
      var body = { a: a, txt: x || (vid ? "（见视频）" : ""), imgs: imgs, v: vid ? 1 : 0 };
      if (urg) body.urg = 1;
      if (sg) { body.pa = sg.a; body.pts = sg.ts; body.psig = sg.sig; }
      if (nosigOk) body.nosigOk = 1; // 上面问过、点了「确定」：照样提交（不算本人提交的）
      var send = function () { fetch("/api/feedback", { method: "POST", headers: Object.assign({ "content-type": "application/json" }, fbRtHdr(a)), body: JSON.stringify(body) })
        .then(function (r) { return r.json(); }).then(function (j) {
          if (j.error && j.sign && !body.nosigOk) { // 站长 / 产品优化员的地址、服务器认不出这个钱包的签名：当场问，不叫人刷新（刷新会丢掉写好的内容）
            urgPriv = a; urgCheck(); // 顺手把上面的「✍️ 签名」按钮叫出来
            if (confirm(NOSIG_ASK)) { body.nosigOk = 1; say("提交中…"); return send(); }
            go.disabled = false; return say("先用这个钱包签个名再提交：点上面的「✍️ 签名」，或者到 📬 收件箱登录一次（免费）。你写的内容都还在，签好再点「提交反馈」");
          }
          if (j.error) { go.disabled = false; return say(j.error); }
          if (j.rtok) saveFbRt(a, j.rtok);
          j0 = j; if (uc) uc.checked = false;
          imgs = []; thumbs(); document.getElementById("fb-x").value = "";
          var v = vid; vid = null; vShow();
          if (!v) { clearVidInputs(); go.disabled = false; say(okMsg(j.id), true); mineAgain(a); return; }
          /* 站长 2026-11-19「怎么方便客户怎么来」：视频切成 8MB 一段一段传（最多 100MB）。每段失败自动重试 3 次；还不行就停在那一段，给一个「接着传」按钮，不用从头再来 */
          var PART = 8 * 1024 * 1024, n = Math.max(1, Math.ceil(v.size / PART)), mb = Math.max(1, Math.round(v.size / 1048576));
          var sendFrom = function (i, tries) {
            if (i >= n) return Promise.resolve();
            say("工单 #" + j.id + " 已提交，正在上传视频（" + mb + " MB）：已传 " + Math.round(i / n * 100) + "%，请别关页面…");
            var vHdr = { "content-type": vidMime(v) };
            if (j.vtok) vHdr["x-vtok"] = j.vtok;
            return fetch("/api/feedback?video=1&id=" + j.id + "&a=" + a + "&i=" + i + "&n=" + n + "&size=" + v.size, { method: "POST", headers: vHdr, body: v.slice(i * PART, Math.min(v.size, (i + 1) * PART)) })
              .then(function (r) { return r.json(); })
              .then(function (k) {
                if (k.error && !k.retry) { var e = new Error(k.error); e.final = true; throw e; }
                if (k.error) throw new Error(k.error);
                return i + 1;
              })
              .then(function (next) { return sendFrom(next, 0); }, function (e) {
                if (e && e.final) throw e;
                if (tries < 3) return new Promise(function (ok) { setTimeout(ok, 2500 * (tries + 1)); }).then(function () { return sendFrom(i, tries + 1); });
                var x = new Error("net"); x.at = i; throw x;
              });
          };
          var run = function (from) {
            go.disabled = true;
            return sendFrom(from, 0).then(function () { clearVidInputs(); go.disabled = false; say(okMsg(j.id, "，视频也传好了"), true); mineAgain(a); }, function (e) {
              go.disabled = false;
              if (e && e.final) { say("工单 #" + j.id + " 已提交，但视频没传上去：" + e.message + "。文字和截图我们已经收到"); mineAgain(a); return; }
              var at = e && e.at != null ? e.at : from, s = document.getElementById("fb-st");
              say("工单 #" + j.id + " 已提交，文字和截图我们已经收到。视频传到 " + Math.round(at / n * 100) + "% 时网络断了。");
              if (s) { var b = document.createElement("button"); b.type = "button"; b.className = "ghost fb-vgo"; b.textContent = "🔁 接着传（不用从头再来）"; b.onclick = function () { run(at); }; s.appendChild(b); }
              mineAgain(a);
            });
          };
          return run(0);
        }, function () { go.disabled = false; say("网络不好，请再点一次"); }); };
      send();
    };
  }
  // 🔒 私密工单与防越权查看：优先带「收件箱登录」钱包签名（支持多钱包 ibAuths）；同设备刚提交的自动带本地只读凭证 rtok
  function fbSig(a) {
    var want = a ? String(a).toLowerCase() : "";
    try {
      var x = JSON.parse(localStorage.getItem("ibAuth") || "null");
      if (x && x.a && x.ts && x.sig && Date.now() - x.ts < 29 * 86400e3 && (!want || x.a === want)) return x;
      if (want) {
        var m = JSON.parse(localStorage.getItem("ibAuths") || "{}") || {};
        var y = m[want];
        if (y && y.a === want && y.ts && y.sig && Date.now() - y.ts < 29 * 86400e3) return y;
      }
    } catch (e) {}
    return null;
  }
  function fbPq(a) { var x = fbSig(a); return x ? "&pa=" + x.a + "&pts=" + x.ts + "&psig=" + encodeURIComponent(x.sig) : ""; }
  function fbRt(a) { try { return a ? (localStorage.getItem("fb:rt:" + String(a).toLowerCase()) || "") : ""; } catch (e) { return ""; } }
  function saveFbRt(a, tok) { if (a && tok) try { localStorage.setItem("fb:rt:" + String(a).toLowerCase(), String(tok)); } catch (e) {} }
  function fbRtHdr(a) { var rt = fbRt(a); return rt ? { "x-rtok": rt } : {}; }
  function fbImgAuthQ(a) { var pq = fbPq(a); if (pq) return pq; var rt = fbRt(a); return rt ? "&rt=" + encodeURIComponent(rt) : ""; }
  // 🚨 加急（站长 2026-11-27，工单 #504）：提交时可以勾「加急」，后台排最上面。只给站长 / 产品优化员：
  // 这台设备在收件箱签过名、签名的钱包是站长 / 产品优化员 → 显示开关；填的是站长 / 产品优化员的地址但还没签名 → 提示先签名；普通客户什么都不显示
  var urgSeq = 0, urgPriv = "", NOSIG_ASK = "这是站长 / 产品优化员的钱包地址，这台设备还没用它签名（或者签名过期了）。\n不签名提交的工单不算你本人提交的：后台不标「我」，你自己也删不掉。\n\n点「取消」，先用这个钱包签个名（上面的「✍️ 签名」，或者到 📬 收件箱登录一次，免费）；点「确定」，照样提交。"; // urgPriv：服务器说这个地址是站长 / 产品优化员的
  function urgCheck() {
    var box = document.getElementById("fb-urg"), inp = document.getElementById("fb-a"); if (!box || !inp) return;
    var a = inp.value.trim().toLowerCase(), my = ++urgSeq;
    fetch("/api/feedback?urgok=1&a=" + (isAddr(a) ? a : "") + fbPq()).then(function (r) { return r.json(); }).then(function (j) {
      if (my !== urgSeq || !document.getElementById("fb-urg")) return; // 地址又改了 / 已离开这一页
      var was = document.getElementById("fb-urgc"), on = !!(was && was.checked);
      urgPriv = j.priv ? a : "";
      if (j.can) {
        box.innerHTML = '<label class="fb-urgl"><input type="checkbox" id="fb-urgc"' + (on ? " checked" : "") + '><span><b>🚨 加急</b><small>有急事才勾：这张工单在后台排到最上面，并马上私信通知。只有站长 / 产品优化员能看到这个选项</small></span></label>';
      } else if (j.sign) {
        box.innerHTML = '<p class="fb-urgs">🚨 这个钱包可以给工单<b>加急</b>：先用它签个名，认一下是你本人（免费，不是交易，不花 Gas，一次管 30 天）。</p><button type="button" class="ghost" id="fb-urgsig">✍️ 签名，开启加急</button> <small id="ib-st" class="muted"></small>';
        var sb = document.getElementById("fb-urgsig");
        if (sb) sb.onclick = function () { if (!A.inbox || !A.inbox.login) return A.errTip && A.errTip("请先到 📬 收件箱用这个钱包登录一次，再回来", sb); Promise.resolve(A.inbox.login(sb)).then(urgCheck, urgCheck); };
      } else { box.hidden = true; box.innerHTML = ""; return; }
      box.hidden = false;
    }, function () {});
  }
  /* 🔎🗑 站长 2026-11-28（方案 A）：「我的反馈进度」能按工单号找自己的工单（老的、列表里没有的也行，别人的编号一律说没有）；
     站长 / 产品优化员签过名的话，每张工单多一个「删除」（只能删自己的，后台按签名认人；删了是放进回收站，能撤销 / 恢复） */
  var mArm = {}, mineA = "", mineWant = "", mineDeep = 0, findLater = 0, mineSeen = 0, mineSeq = 0, findSeq = 0, mFocus = 0; // mineWant：最后一次要看的地址（列表可能还在读）；mineDeep：#/feedback/<编号> 进来时，第一次画出那张才滚过去 // mFocus：撤销 / 恢复以后，焦点要放回哪一张 // mineA：下面列表是哪个地址的；mineSeq / findSeq：读列表、查找的请求序号，晚到的旧结果不画
  function mthread(t, a, seen, del) {
        var nosigMe = del && !!t.nosig; del = del && !t.nosig; // 填的是这个地址、提交时却没签名的（可能是别人冒填的）：不算本人提交的，不给删，写明原因
        var s = ST[t.st] || ST["new"], fresh = t.note && t.up > seen, more = t.st !== "done" || t.note;
        return '<div class="fb-th' + (fresh ? " fresh" : "") + '" id="fb-t' + t.id + '"><div class="fb-thh"><span class="fb-tag" style="background:' + s[1] + '">' + (t.st === "done" ? "✅ " : t.st === "doing" ? "⏳ " : "📮 ") + s[0] + '</span>' + (t.urg ? '<span class="fb-tag" style="background:#dc2626">🚨 加急</span>' : "") + '<b>工单 #' + t.id + '</b><small class="muted">' + tm(t.t) + "</small>" + (fresh ? '<i class="fb-new">新回复</i>' : "") + "</div>" +
          '<div class="fb-bub me"><small>我</small>' + esc(t.txt || "（截图 " + t.n + " 张）") + (t.n ? '<div class="fb-ims">' + Array.apply(null, Array(t.n)).map(function (_, i) { var u = "/api/feedback?mimg=" + t.id + ":" + i + "&a=" + a + fbImgAuthQ(a); return '<a href="' + u + '" target="_blank" rel="noopener"><img loading="lazy" src="' + u + '" alt="我的截图"></a>'; }).join("") + "</div>" : "") + "</div>" +
          (t.bot && !t.note ? '<div class="fb-bub bot"><small>🤖 机器人初步答复</small>' + esc(t.bot) + '<em>人工客服会再确认</em></div>' : "") +
          (t.note ? '<div class="fb-bub cs"><small>💬 客服' + (t.up ? " · " + tm(t.up) : "") + "</small>" + esc(t.note) + (t.rn ? '<div class="fb-ims">' + Array.apply(null, Array(t.rn)).map(function (_, i) { var u = "/api/feedback?rimg=" + t.id + ":" + i + "&a=" + a + fbImgAuthQ(a); return '<a href="' + u + '" target="_blank" rel="noopener"><img loading="lazy" src="' + u + '"></a>'; }).join("") + "</div>" : "") + "</div>" : '<div class="fb-wait">客服还没回复，会按轻重缓急处理；回复了这里会亮起来，页面右下角也会提醒</div>') +
          (more || del || nosigMe ? '<div class="fb-thf">' + (more ? '<button type="button" class="link fb-more" data-id="' + t.id + '">补充说明 / 追问</button>' : "") + (del ? '<span class="fb-delslot" data-mdel="' + t.id + '"></span>' : "") + (nosigMe ? '<small class="fb-nosig">提交时没有这个钱包的签名，不算你本人提交的，删不了；要处理请找站长</small>' : "") + "</div>" : "") + "</div>";
  }
  function mine(a) {
    var box = document.getElementById("fb-mine"); if (!box) return;
    mineWant = a;
    var my = ++mineSeq, wipe = function () { findSeq++; ["fb-mmsg", "fb-mfound"].forEach(function (k) { var x = document.getElementById(k); if (x) x.innerHTML = ""; }); };
    if (a !== mineA) wipe();
    fetch("/api/feedback?mine=" + a + fbPq(a), { headers: fbRtHdr(a) }).then(function (r) { return r.json(); }).then(function (j) {
      if (my !== mineSeq || !document.getElementById("fb-mine")) return;
      var mf = document.getElementById("fb-mf");
      if (j.lock) {
        mineA = ""; mineDel = false; findLater = 0; mFocus = 0; wipe(); if (mf) mf.hidden = true;
        box.innerHTML = '<p class="muted">🔒 为保护隐私，仅本人或提交设备可查看该钱包的工单与客服回复。点下方按钮用钱包免费签名确认身份（不花 Gas，30 天免重签），或到 <a href="#/inbox">📬 收件箱</a> 登录。</p><p><button type="button" class="ghost" id="fb-unlock-sig">✍️ 免费签名查看我的工单</button> <small id="fb-unlock-st" class="muted"></small></p>';
        var ub = document.getElementById("fb-unlock-sig");
        if (ub) ub.onclick = function () {
          if (!A.inbox || !A.inbox.login) { location.hash = "#/inbox"; return; }
          var reqA = a;
          Promise.resolve(A.inbox.login(ub)).then(function () {
            if (mineWant !== reqA || !document.getElementById("fb-mine")) return;
            if (!fbSig(reqA)) {
              var stEl = document.getElementById("fb-unlock-st");
              if (stEl) stEl.textContent = "当前签名的钱包与上面填写的地址不一致，请切换到对应钱包后再签名";
              return;
            }
            mine(reqA);
          }, function () {
            if (mineWant === reqA && document.getElementById("fb-mine")) mine(reqA);
          });
        };
        return;
      }
      var l = j.list || [], seen = 0; try { seen = Number(localStorage.getItem("fb:seen:" + a) || 0); } catch (e) {}
      if (a !== mineA) wipe(); // 换了地址：列表回来时再清一次（换地址到列表回来之间查找的结果，属于上一个地址）
      mineA = a; mineSeen = seen; mineDel = !!j.del;
      if (mf) mf.hidden = !(l.length || mineDel); // 站长 / 产品优化员（能删的）一直有查找框：最近 20 张全删了，也要能按编号把删掉的找回来
      var fd = document.getElementById("fb-mfound"), mm = document.getElementById("fb-mmsg"), dup = fd ? l.filter(function (t) { return fd.querySelector('[id="fb-t' + t.id + '"]'); })[0] : null, moved = !!(dup && fd.querySelector("[data-done]"));
      if (dup) { fd.innerHTML = ""; if (mm) mm.innerHTML = moved ? '<p class="fb-msg">✅ #' + dup.id + " 已恢复，在下面列表里</p>" : ""; } // 查找出来的那张现在列表里也有了：查找区清掉，一张不出现两次；刚恢复的，说一声它挪到哪了
      // 客户看进度：像聊天一样——左边我说的，右边客服回的；状态大字；新回复高亮
      box.innerHTML = l.length ? l.map(function (t) { return mthread(t, a, seen, mineDel); }).join("") + '<p class="fb-note300">这里只列你最近 20 张工单，更早的用上面的框按工单号找</p>' : '<p class="muted">' + (mineDel ? "这里没有要显示的工单：删掉的在回收站里，更早的不列在这里，都可以用上面的框按工单号找回来" : "这个地址还没有提交过反馈") + "</p>";
      try { var mx = Math.max.apply(null, [0].concat(l.map(function (t) { return t.up || 0; }))); if (mx) localStorage.setItem("fb:seen:" + a, String(mx)); } catch (e) {}
      var pill = document.getElementById("fb-pill"); if (pill) pill.remove();
      bindThreads(box);
      if (moved) showMoved(dup.id); // 刚恢复的那张挪进了列表：闪一下；焦点丢了才跳过去、把焦点放到它的「删除」上
      mFocus = 0; // 这次画完就清：没画到它就算了，免得以后不相干的重画把焦点拽过去
      if (findLater) { findLater = 0; mineFind(); } // 换地址时输入的编号：列表读完了，马上帮他找
      var h = location.hash.match(/feedback\/(\d+)/); if (h && mineDeep) { var el = document.getElementById("fb-t" + h[1]); if (el) { mineDeep = 0; setTimeout(function () { el.scrollIntoView({ behavior: "smooth", block: "center" }); el.classList.add("fresh"); }, 200); } } // 从回复气泡（#/feedback/<编号>）进来：只在第一次画出那张时滚过去（以前每次重画列表都把人拉回去）
    }, function () { // 读失败：换了地址的，旧地址的列表不能再挂着当新地址的；查找也别一直「正在读」
      if (my !== mineSeq || !document.getElementById("fb-mine")) return;
      var fl = findLater; mFocus = 0; findLater = 0;
      if (a !== mineA) { // 换了地址读失败：旧地址的列表不能挂着冒充新地址的
        mineA = ""; // mineWant 不清：还在路上的提交回来时（mineAgain）看得出地址换过了，不会去读旧地址
        var mf3 = document.getElementById("fb-mf"); if (mf3) mf3.hidden = true;
        var mm3 = document.getElementById("fb-mmsg"); if (mm3) mm3.innerHTML = "";
        box.innerHTML = '<p class="muted">这个地址的工单没读出来，网络不好。 <button type="button" class="fb-lnk" id="fb-mretry">🔁 重新读取</button></p>';
        var rt = document.getElementById("fb-mretry"); if (rt) rt.onclick = function () { mine(a); };
      } else if (fl) mineFind(); // 同一个地址刷新失败：列表还是对的，答应的查找照样做
    });
  }
  var mineDel = false;
  function bindThreads(root) {
    root.querySelectorAll(".fb-more").forEach(function (b) { b.onclick = function () { var x = document.getElementById("fb-x"); if (x) { x.value = "关于工单 #" + b.getAttribute("data-id") + "：" + x.value; x.focus(); x.scrollIntoView({ behavior: "smooth", block: "center" }); } }; });
    root.querySelectorAll("[data-mdel]").forEach(function (sl) {
      var id = Number(sl.getAttribute("data-mdel"));
      wireArm('[data-mdel="' + id + '"]', mArm, id, function () { return delReqMine(mineA, id, false); }, function () { mineGone(id); });
    });
    if (mFocus) { var rf = root.querySelector('[data-mdel="' + mFocus + '"] .fb-deltxt'); if (rf) { mFocus = 0; if (focusLost()) try { rf.focus({ preventScroll: true }); } catch (e) {} } } // 撤销 / 恢复以后这一张画出来了：焦点已经丢了（撤销按钮被重画掉）才放回它的「删除」，用户在别处打字就不抢
  }
  function focusLost() { var e = document.activeElement; return !e || e === document.body || !document.documentElement.contains(e); }
  function backTo(id) { live("#" + id + " 已恢复"); mFocus = id; }
  function mineAgain(a) { if (!mineWant || a === mineWant) mine(a); } // 提交完刷新列表：这期间换了地址就不读旧地址的（不然新地址的列表被作废） // 等这一张下次画出来时再放焦点（见 bindThreads），不按时间算
  function showMoved(id) {
    var el = document.getElementById("fb-t" + id); if (!el) return;
    if (focusLost()) { flashTk(el); var d0 = el.querySelector(".fb-deltxt"); if (d0) try { d0.focus({ preventScroll: true }); } catch (e) {} }
    else { el.classList.remove("fb-flash"); void el.offsetWidth; el.classList.add("fb-flash"); } // 用户在别处（比如在写补充说明）：只闪一下，不滚动、不抢焦点
  }
  // 删掉以后：这一张收成一行「已删除 #编号 · 撤销」；撤销 = 从回收站拿回来
  function mineGone(id) {
    var el = document.getElementById("fb-t" + id); if (!el) return;
    var a = mineA, inFd = !!el.closest("#fb-mfound"); // 删的是查找出来的那张（列表里没有它），还是列表里的
    el.outerHTML = '<div class="fb-gone" id="fb-t' + id + '"><span>已删除 <b>#' + id + '</b></span><button type="button" class="fb-lnk" data-mundo="' + id + '" aria-label="撤销删除 #' + id + '">↩️ 撤销</button></div>';
    var u = document.querySelector('[data-mundo="' + id + '"]'); if (!u) return;
    try { u.focus(); } catch (e) {}
    u.onclick = function () {
      if (a !== mineA || a !== mineWant) return; // 已经换了地址（或者正在换）
      u.disabled = true;
      delReqMine(a, id, true).then(function (j) {
        if (!j || !j.ok) { u.disabled = false; return A.errTip((j && j.error) || "没撤销成，请再点一次", u); }
        if (a !== mineA || a !== mineWant) return; // 撤销的时候换了地址：不去读旧地址的列表（以前会把新地址的列表作废）
        backTo(id);
        if (inFd) mineShow(a, id, "已恢复"); else mine(a); // 查找出来的：原地画回来（以前撤销后这张就不见了）；列表里的：重画列表，查找结果不动
      }, function () { u.disabled = false; A.errTip("网络不好，再点一次", u); });
    };
  }
  // 按工单号找自己的工单：在列表里就闪一下；不在就问服务器（只回这个地址自己的，别人的编号一律「没有找到」）
  function mineFind() {
    var a = mineA, q = document.getElementById("fb-mfq"), msg = document.getElementById("fb-mmsg"), fd = document.getElementById("fb-mfound");
    if (!a || !q || !msg || !fd) return;
    if (mineWant !== mineA) { findLater = 1; msg.innerHTML = '<p class="fb-msg">正在读这个地址的工单，读完马上帮你找</p>'; return; } // 刚换了地址、列表还没回来：用上一个地址去查会查错
    var id = idOf(q.value); findSeq++; msg.innerHTML = ""; fd.innerHTML = ""; // findSeq++：上一次还没回来的查找作废
    if (!id) { msg.innerHTML = '<p class="fb-msg no">工单号是数字，如 402</p>'; return; }
    var el = document.getElementById("fb-t" + id);
    if (el) { // 就在下面列表里：跳过去闪一下（不用「新回复」那个高亮，那个不会消失，看着像有新回复）
      flashTk(el);
      if (el.classList.contains("fb-gone")) msg.innerHTML = '<p class="fb-msg">#' + id + " 刚删除：点它右边的「撤销」就能拿回来</p>";
      return;
    }
    mineShow(a, id);
  }
  // 查找区里画出这一张（不在列表里的老工单、回收站里的）。done：刚做完什么（「已恢复」），写在上面
  function mineShow(a, id, done) {
    var q = document.getElementById("fb-mfq"), msg = document.getElementById("fb-mmsg"), fd = document.getElementById("fb-mfound"); if (!msg || !fd) return;
    var my = ++findSeq, clear = function () { findSeq++; msg.innerHTML = ""; fd.innerHTML = ""; if (q) { q.value = ""; try { q.focus(); } catch (e) {} } };
    msg.innerHTML = '<p class="fb-msg">查找中…</p>';
    fetch("/api/feedback?mine=" + a + "&tk=" + id + fbPq(a), { headers: fbRtHdr(a) }).then(function (r) { return r.json(); }).then(function (j) {
      if (my !== findSeq || a !== mineA || a !== mineWant) return; // 查的时候又查了别的号 / 换了地址：这个结果不要了
      var t = j.list && j.list[0], inList = t && t.st !== "del" && document.querySelector('#fb-mine [id="fb-t' + id + '"]');
      msg.innerHTML = ""; fd.innerHTML = "";
      if (inList) { // 查找结果回来时列表里已经有这一张（列表先读回来了）：不再画第二份，闪一下列表里那张
        if (done) { msg.innerHTML = '<p class="fb-msg">✅ #' + id + " 已恢复，在下面列表里</p>"; showMoved(id); } else flashTk(inList);
        return;
      }
      if (!t) { msg.innerHTML = '<p class="fb-msg no">没有找到你的 #' + id + (j.sign ? '。更早的工单要先到 <a href="#/inbox">📬 收件箱</a> 用这个钱包签个名（免费），才能按工单号找' : "") + ' <button type="button" class="fb-lnk" data-mclear="1">清除</button></p>'; } // sign：没签名，只能找最近 20 张
      else if (t.st === "del") {
        fd.innerHTML = '<div class="fb-gone"><span>你的 <b>#' + id + '</b> 已删除，在回收站里</span>' + (j.del ? '<button type="button" class="fb-lnk" data-mrestore="1">恢复</button>' : "") + '<button type="button" class="fb-lnk" data-mclear="1">清除</button></div>';
        var rb = fd.querySelector("[data-mrestore]");
        if (rb) rb.onclick = function () { rb.disabled = true; delReqMine(a, id, true).then(function (j2) { if (!j2 || !j2.ok) { rb.disabled = false; return A.errTip((j2 && j2.error) || "没恢复成，请再点一次", rb); } if (a === mineA && a === mineWant) { backTo(id); mineShow(a, id, "已恢复"); } }, function () { rb.disabled = false; A.errTip("网络不好，再点一次", rb); }); }; // 恢复以后原地画出这张（以前清空了，看不出成没成）
      } else {
        fd.innerHTML = '<div class="fb-found-h"' + (done ? ' data-done="1"' : "") + '><span>' + (done ? "✅ <b>#" + id + "</b> " + done : "找到你的 <b>#" + id + "</b>") + '</span><button type="button" class="fb-lnk" data-mclear="1">清除</button></div>' + mthread(t, a, mineSeen, !!j.del);
        bindThreads(fd); mFocus = 0;
        if (done) mine(a); // 恢复了：下面的列表也重新读（这张要是在最近 20 张里，会挪进列表，见 mine 里的 dup）
      }
      [msg, fd].forEach(function (x) { var c = x.querySelector("[data-mclear]"); if (c) c.onclick = clear; });
    }, function () { if (my === findSeq && a === mineA && a === mineWant) msg.innerHTML = '<p class="fb-msg no">网络不好，再点一次「查找」</p>'; });
  }
  // 全站：连过钱包的客户有新客服回复时，右下角弹一个漂亮的提醒气泡（60 秒查一次，看过就消失）
  var pillOff = false;
  function replyPill() {
    if (!A.wallets || !A.wallets.silent || /feedback/.test(location.hash)) return;
    A.wallets.silent().then(function (acc) {
      if (!acc) return; acc = String(acc).toLowerCase();
      var seen = 0; try { seen = Number(localStorage.getItem("fb:seen:" + acc) || 0); } catch (e) {}
      if (document.getElementById("fb-pill") || pillOff) return;
      // 先只问「最近一次客服回复是什么时候」（读一条），比我看过的新才去拿工单全文（站长 2026-11-27 省 KV 读取）
      return fetch("/api/feedback?mine=" + acc + "&peek=1" + fbPq(acc), { headers: fbRtHdr(acc) }).then(function (r) { return r.json(); }).then(function (pk) {
        if (!pk || !(Number(pk.up) > seen)) return;
        return fetch("/api/feedback?mine=" + acc + fbPq(acc), { headers: fbRtHdr(acc) }).then(function (r) { return r.json(); });
      }).then(function (j) {
        if (!j) return;
        var fresh = (j.list || []).filter(function (t) { return t.note && t.up > seen; });
        if (!fresh.length || document.getElementById("fb-pill") || pillOff) return;
        var t = fresh[0], el = document.createElement("a"); el.id = "fb-pill"; el.className = "fb-pill"; el.href = "#/feedback/" + t.id;
        el.innerHTML = '<span class="fb-pill-i">💬</span><span class="fb-pill-t"><b>客服回复了你的工单 #' + t.id + "</b><small>" + esc(String(t.note).slice(0, 40)) + (t.note.length > 40 ? "…" : "") + '</small></span><span class="fb-pill-go">查看 ›</span><span class="fb-pill-x" role="button" aria-label="关掉">✕</span>';
        document.body.appendChild(el);
        // 站长 2026-11-19：气泡要能直接关掉。点 ✕ = 这些回复都算看过了，不再弹；有新回复才会再出来
        var x = el.querySelector(".fb-pill-x");
        if (x) x.onclick = function (ev) {
          ev.preventDefault(); ev.stopPropagation(); pillOff = true; el.remove();
          try { var mx = Math.max.apply(null, [0].concat((j.list || []).map(function (q) { return q.up || 0; }))); if (mx) { localStorage.setItem("fb:seen:" + acc, String(mx)); pillOff = false; } } catch (e) { /* 本机存不上：这次打开期间不再弹 */ }
        };
      });
    }).catch(function () {});
  }
  setTimeout(replyPill, 3500); setInterval(replyPill, 60000);
  // ===== 站长后台 =====
  // #/feedback/admin          工单列表（每 20 秒自动刷新，有新工单响一声、标红）
  // #/feedback/admin/<编号>   单张工单：看截图 → 写回复 → 「确认已处理」→ 自动跳下一张待处理
  function key() { try { return localStorage.getItem("fbKey") || ""; } catch (e) { return ""; } }
  // 📲 这台设备接收站长提醒（2026-11-19）：iPhone 桌面 App 里没有钱包、OKX 钱包里弹不了通知，所以用后台口令给设备开。开过就不再显示这一行
  function pushRow() {
    var on = false; try { on = localStorage.getItem("fb:ownerpush") === "1"; } catch (e) { /* 读不到就当没开 */ }
    return on ? "" : '<p class="note" id="fb-pushrow">📲 想让这台设备弹出站长提醒（大奖、机器人断线、奖池不够、上线后体检出事）？<button type="button" class="link" id="fb-push">点这里开启</button></p>';
  }
  function ownerPush(btn) {
    var row = document.getElementById("fb-pushrow");
    var fail = function (m) { btn.disabled = false; btn.textContent = "点这里开启"; if (A.errTip) A.errTip(m, btn); else if (row) row.appendChild(document.createTextNode(" " + m)); };
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return fail(/iPhone|iPad/.test(navigator.userAgent) ? "iPhone 要从桌面的 App 图标进来才能开：先把本站「添加到主屏幕」，打开后在入口页的问客服框里输入「工单后台」" : "这个浏览器不支持通知，换 Chrome / Edge / Safari 试试");
    btn.disabled = true; btn.textContent = "开启中…";
    Notification.requestPermission().then(function (perm) {
      if (perm !== "granted") throw new Error("你没有允许通知。到手机「设置 → 通知」里允许 AiLGNS，再回来点一次");
      return navigator.serviceWorker.register("/sw.js").then(function () { return navigator.serviceWorker.ready; });
    }).then(function (reg) {
      return fetch("/api/push").then(function (r) { return r.json(); }).then(function (j) {
        if (!j.pub) throw new Error("服务器没准备好，稍后再试");
        var raw = atob(j.pub.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(j.pub.length / 4) * 4, "=")), k = new Uint8Array(raw.length); for (var i = 0; i < raw.length; i++) k[i] = raw.charCodeAt(i);
        return reg.pushManager.getSubscription().then(function (s) { return s || reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: k }); });
      });
    }).then(function (sub) {
      return fetch("/api/push", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: key(), sub: sub.toJSON() }) }).then(function (r) { return r.json(); });
    }).then(function (j) {
      if (j.error) throw new Error(j.error);
      try { localStorage.setItem("fb:ownerpush", "1"); } catch (e) { /* 存不上只是下次还显示这一行 */ }
      if (row) row.textContent = j.test && !j.test.ok ? "✅ 这台设备已登记，但测试通知没发出去（" + (j.test.status || j.test.err || "未知") + "），稍后再点一次试试" : "✅ 这台设备已开启站长提醒。刚发了一条测试通知，看看弹出来没有";
    }).catch(function (e) { fail(String((e && e.message) || e)); });
  }
  var adTimer = null, adSeen = null, nagTimer = null, titleTimer = null, baseTitle = document.title, adVis = null, lastPend = 0;
  /* 💰 省 KV 读取（站长 2026-11-27：Cloudflare 账单大头是 KV 读取）：工单后台列表每刷新一次要读 300 张工单。
     页面切到后台（看别的标签 / 手机锁屏）就不刷新列表，切回来马上刷新一次；铃铛在后台改成每分钟查一次，新工单照样响、照样弹通知 */
  document.addEventListener("visibilitychange", function () { if (!document.hidden && adVis) adVis(); });
  // 右上角铃铛：固定在页面右上角，显示待处理数；有 0/1 级没处理就按级别节奏响一声 + 标题闪烁 + 浏览器通知（站长开着这一页就够了，不用开新页）
  var NAG = { 0: 60e3, 1: 300e3, 2: 1800e3, 3: 6 * 3600e3 };
  function bellEl() {
    var b = document.getElementById("fb-bell");
    if (!b) { b = document.createElement("a"); b.id = "fb-bell"; b.className = "fb-bell"; b.href = "#/feedback/admin"; b.innerHTML = '<span class="fb-bi">🔔</span><i class="fb-bn" hidden></i>'; document.body.appendChild(b); b.onclick = bellGo; }
    return b;
  }
  // 工单 #324（2026-11-19）：「点了没反应这个铃铛」。铃铛原来只是一个指向 #/feedback/admin 的链接，人已经在后台这一页，点了网址不变，所以什么都不发生。
  // 现在：在后台点铃铛 = 切到「待处理」→ 滚到最紧急的那一张并闪一下；一张待处理都没有就说一声
  var lastP = null;
  function bellGo(e) {
    if (!/feedback\/admin/.test(location.hash)) return; // 不在后台：照常跳过去
    e.preventDefault();
    var top = lastP && lastP.top, id = top && top.id, tab = top && top.st === "doing" ? "doing" : "new"; // 最紧急那张在哪一栏（标了「处理中」的也算没处理完）
    var find = function (tries) { // 等列表换好、找到最紧急的那一张；实在没有才退回第一张（以前列表还没换好，就闪了旧列表的第一张）
      var el = id && document.querySelector('#fb-list .fb-tk[data-id="' + id + '"]:not(.fb-settled)');
      if (!el && tries > 0) return setTimeout(function () { find(tries - 1); }, 400);
      if (!el) el = document.querySelector("#fb-list .fb-tk[data-id]:not(.fb-settled)");
      // 直接跳过去，不用「慢慢滚」的动画：上线后核对时，带动画的滚动有一次根本没动（页面没在画面上时浏览器会把动画停掉），老的钱包浏览器也不一定认
      var jump = function (x) { try { x.scrollIntoView({ block: "center" }); } catch (e2) { x.scrollIntoView(); } };
      if (!el) { el = document.getElementById("fb-seg"); if (el) jump(el); return; }
      jump(el);
      el.classList.add("fb-flash"); setTimeout(function () { el.classList.remove("fb-flash"); }, 1800);
    };
    if (lastP && !lastP.n) { var b = document.getElementById("fb-bell"); if (b && A.errTip) A.errTip("现在没有待处理的工单", b); }
    var only = adOnly;
    if (only) { adOnly = false; try { localStorage.setItem("fb:only", "0"); } catch (e2) { /* 存不上也照样关 */ } } // 开着「只看我提交的」：最紧急的那张多半不是自己的，先关掉，不然找不到它（不管开关这会儿画没画出来：单张页、数据栏也一样）
    var seg = document.querySelector('#fb-seg button[data-s="' + tab + '"]');
    if (!seg) { location.hash = "#/feedback/admin"; return setTimeout(function () { var s2 = tab !== "new" && document.querySelector('#fb-seg button[data-s="' + tab + '"]'); if (s2) { s2.click(); return setTimeout(function () { find(10); }, 500); } find(10); }, 600); } // 在单张页：先回到列表再找（以前在单张页点铃铛只会闪当前这张）
    if (only || adQ || seg.className.indexOf("on") < 0) { seg.click(); setTimeout(function () { find(8); }, 500); } else find(8); // 正看着搜索结果也一样：回到「待处理」列表
  }
  function bellPaint(p) {
    lastP = p || null;
    var b = bellEl(), n = (p && p.n) || 0, lv = p && p.top ? (p.top.urg ? 0 : p.top.lv) : 3; // 🚨 最上面那张是加急的：按最高级提醒
    b.querySelector(".fb-bn").hidden = !n; b.querySelector(".fb-bn").textContent = n; b.className = "fb-bell" + (n ? " has lv" + lv : "");
    b.title = n ? "待处理 " + n + " 张，最紧急：" + (p.top.urg ? "🚨 加急 #" + p.top.id + " " : "") + (p.top.topic || "") : "没有待处理工单";
    clearInterval(titleTimer); document.title = baseTitle;
    if (n && lv <= 1) { var on = false; titleTimer = setInterval(function () { on = !on; document.title = on ? "（" + n + "）⚠️ 待处理工单" : baseTitle; }, 1000); }
  }
  var lastNag = 0, lastTop = 0;
  function nag(p) {
    if (!p || !p.n) return;
    var lv = p.top ? (p.top.urg ? 0 : p.top.lv) : 2, gap = NAG[lv] || NAG[2], now = Date.now();
    if (p.top && p.top.id !== lastTop) { lastTop = p.top.id; lastNag = 0; } // 来了更紧急的新单：立刻响
    if (now - lastNag < gap) return;
    lastNag = now; beep();
    if ("Notification" in window && Notification.permission === "granted") { try { new Notification("📮 待处理工单 " + p.n + " 张", { body: (p.top ? (p.top.urg ? "🚨 加急" : ["🚨 资金安全", "🔴 交易故障", "🟠 功能问题", "🟢 咨询建议"][lv]) + "：#" + p.top.id + " " + (p.top.topic || "") : ""), tag: "fb-nag" }); } catch (e) {}
    }
  }
  function pendingPoll() {
    var k = key();
    if (!k && !fbSig()) return;
    if (document.hidden && Date.now() - lastPend < 55e3) return; // 页面在后台：一分钟查一次就够
    lastPend = Date.now();
    fetch("/api/feedback?pending=1" + fbPq(), { headers: k ? { "x-key": k } : {} }).then(function (r) { return r.ok ? r.json() : null; }).then(function (p) { if (p && !p.error) { bellPaint(p); nag(p); } }).catch(function () {});
  }
  function startNag() { clearInterval(nagTimer); pendingPoll(); nagTimer = setInterval(pendingPoll, 30000); }
  if (/feedback\/admin/.test(location.hash)) setTimeout(startNag, 500);
  window.addEventListener("hashchange", function () { if (/feedback\/admin/.test(location.hash)) startNag(); else { clearInterval(nagTimer); clearInterval(titleTimer); if (/⚠️/.test(document.title)) document.title = baseTitle; /* 只在标题正闪着提醒时才还原；以前每次换页都还原，标签标题就一直停在第一个打开的页面上 */ var b = document.getElementById("fb-bell"); if (b) b.remove(); } });
  function beep() { try { var c = new (window.AudioContext || window.webkitAudioContext)(), o = c.createOscillator(), g = c.createGain(); o.frequency.value = 880; o.connect(g); g.connect(c.destination); g.gain.value = 0.08; o.start(); setTimeout(function () { o.stop(); c.close(); }, 250); } catch (e) {} }
  function api(q) { return fetch("/api/feedback?" + q + fbPq(), { headers: { "x-key": key() } }).then(function (r) { return r.json(); }); }
  function imgUrl(id, i) { return "/api/feedback?img=" + id + ":" + i + "&key=" + encodeURIComponent(key()) + fbPq(); }
  /* 🔎🙋🗑 站长 2026-11-28（方案 A）：「去掉删除别的工单的功能，只让产品体验官快速识别自己的工单并删除自己的工单」，站长自己也一样。
     · 认人：adMe = 这台设备签名的钱包（后台接口回的 me）。工单上的地址就是它 = 自己提交的：编号前一个小圆点、提交人写「我」、底下一个灰字「删除」。
       别人的工单没有删除，只能「标为无效」。产品优化员自己的工单是私密的，站长亲自处理：他这里只能看、只能删（后台也不让他回复、改状态）。
     · 删除：灰字「删除」→ 原位变成「保留」，旁边红色「确认删除 #编号」（连点两下只会点到「保留」；确认按钮出现后半秒内点它不算）；
       8 秒不点自动收回（手指按着、焦点在上面时重新计时）。删了是放进回收站：10 分钟内原地点「撤销」，之后到「回收站」栏恢复。
     · 后台每 20 秒刷新一次列表：正在确认删除时不刷新；刚删的工单刷新后挪到列表上方「刚删除的」里，照样能撤销
     · 搜索框、点开引用的工单是另一处（见下面 5960f28 那段），编号搜索按方案 A：在列表里就闪一下，不在就把那一张放到列表位置 */
  var adOwn = [], adArm = {}, adGoneAt = {}, adReload = null, adOnly = false, adLoadSeq = 0, adFocus = 0, adActAt = {}, adNextAt = 0, adSel = {}; // adActAt：每张工单最近一次点处理 / 恢复的时间（防连点）；adSel：批量勾选的工单编号
  try { adOnly = localStorage.getItem("fb:only") === "1"; } catch (e) { /* 读不到就是关 */ }
  function liveEl() { var l = document.getElementById("fb-live"); if (!l) { l = document.createElement("p"); l.id = "fb-live"; l.className = "fb-sr"; l.setAttribute("aria-live", "polite"); document.body.appendChild(l); } return l; } // 整个网站一个、常驻在 body 上（页面重画不换掉它）
  function live(msg) { var l = liveEl(); l.textContent = ""; setTimeout(function () { l.textContent = msg; }, 60); } // 写字前再找一次：单张页恢复以后整页重画，旧的播报区已经不在页面上了 // 读屏播报（页面上看不见）：删了、恢复了说一声
  function idOf(v) { var m = String(v || "").match(/\d{1,7}/); return m ? Number(m[0]) : 0; }
  function findForm(idp, ph, label, hide) { return '<form class="fb-find" id="' + idp + '" role="search"' + (hide ? " hidden" : "") + '><label class="pre" for="' + idp + 'q" aria-hidden="true">#</label><input id="' + idp + 'q" inputmode="numeric" enterkeyhint="search" autocomplete="off" placeholder="' + ph + '" aria-label="' + label + '"><button type="submit" class="ghost">查找</button></form>'; }
  function flashTk(el) { if (!el) return; el.classList.remove("fb-flash"); void el.offsetWidth; el.classList.add("fb-flash"); try { el.scrollIntoView({ block: "center" }); } catch (e) { el.scrollIntoView(); } }
  function postFb(body) { return fetch("/api/feedback", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then(function (r) { return r.json(); }); }
  function delReq(id, undo) { var sg = fbSig(), b = { key: key(), action: "del", id: id }; if (undo) b.undo = 1; if (sg) { b.pa = sg.a; b.pts = sg.ts; b.psig = sg.sig; } return postFb(b); }
  function delReqMine(a, id, undo) { var sg = fbSig(a), b = { action: "del", id: id }; if (undo) b.undo = 1; if (sg) { b.pa = sg.a; b.pts = sg.ts; b.psig = sg.sig; } return postFb(b); }
  function armHtml(arm, id) {
    var a = arm[id];
    if (!a) return '<button type="button" class="fb-deltxt" data-del="ask" aria-label="删除工单 #' + id + '">删除</button>';
    return '<span class="fb-arm" role="group" aria-label="确认删除工单 #' + id + '"><button type="button" class="ghost" data-del="keep"' + (a.busy ? " disabled" : "") + ">保留</button>" +
      '<button type="button" class="fb-delgo" data-del="go"' + (a.busy ? ' disabled aria-busy="true"' : "") + ">" + (a.busy ? "删除中…" : "确认删除 #" + id) + "</button>" +
      (a.busy ? "" : "<small>8 秒不点就不删</small>") +
      (a.err ? '<span class="fb-delerr" role="alert">' + esc(a.err) + (a.sign ? ' <a href="#/inbox">去 📬 收件箱签名</a>' : "") + "</span>" : "") + "</span>";
  }
  // sel：放删除按钮的那一小格（按选择器现找，列表重画了也找得到）；send() → 发删除请求；done() → 删成功以后
  function wireArm(sel, arm, id, send, done) {
    function tick() {
      var a = arm[id]; if (!a || a.busy) return;
      clearTimeout(a.tm);
      a.tm = setTimeout(function () { if (arm[id] && !arm[id].busy) { var sl = document.querySelector(sel), had = !!(sl && sl.contains(document.activeElement)); delete arm[id]; paint(had ? "ask" : ""); } }, 8000); // 8 秒收回：焦点原来在这一格里的，放回新的「删除」上
    }
    function paint(focus) {
      var slot = document.querySelector(sel); if (!slot) return;
      slot.innerHTML = armHtml(arm, id);
      slot.querySelectorAll("[data-del]").forEach(function (b) {
        b.onclick = function () {
          var k = b.getAttribute("data-del"), a = arm[id];
          if (k === "ask") { arm[id] = { at: Date.now() }; tick(); return paint("keep"); }
          if (k === "keep") { if (a) clearTimeout(a.tm); delete arm[id]; return paint("ask"); }
          if (k === "go" && a && !a.busy) {
            if (Date.now() - a.at < 500) return; // 确认按钮刚出来半秒内的点击不算（防连点）
            clearTimeout(a.tm); a.busy = true; a.err = ""; paint();
            send().then(function (j) {
              if (j && j.ok) { delete arm[id]; live("已删除 #" + id + "，可以撤销"); return done(j); }
              a.busy = false; a.err = (j && j.error) || "没删成，请再点一次"; a.sign = !!(j && j.sign); a.at = Date.now(); tick(); paint("keep");
            }, function () { a.busy = false; a.err = "网络不好，没删成，请再点一次"; a.sign = false; a.at = Date.now(); tick(); paint("keep"); });
          }
        };
      });
      var g = slot.querySelector(".fb-arm");
      if (g) { g.addEventListener("pointerdown", tick); g.addEventListener("focusin", tick); }
      if (focus) { var f = slot.querySelector('[data-del="' + focus + '"]'); if (f) try { f.focus({ preventScroll: true }); } catch (e) {} } // 不滚动：手机上一滚，「确认删除」可能正好挪到手指下面
    }
    paint();
  }
  function goneHtml(id) { return '<div class="fb-gone" data-gone="' + id + '"><span>已删除 <b>#' + id + '</b></span><button type="button" class="fb-lnk" data-undo="' + id + '" aria-label="撤销删除 #' + id + '">↩️ 撤销</button></div>'; }
  function wireUndo(id) {
    document.querySelectorAll('[data-undo="' + id + '"]').forEach(function (b) {
      b.onclick = function () {
        b.disabled = true;
        delReq(id, true).then(function (j) {
          if (!j || !j.ok) { b.disabled = false; return A.errTip((j && j.error) || "没撤销成，请再点一次", b); }
          delete adGoneAt[id]; adFocus = id; live("#" + id + " 已恢复"); paintGone(); // 重画以后焦点放回这一张（见 bindCards 最后）；「刚删除的」那一行先去掉
          if (adReload) adReload(id); else b.closest(".fb-gone").remove();
        }, function () { b.disabled = false; A.errTip("网络不好，再点一次", b); });
      };
    });
  }
  function adGone(id) {
    adGoneAt[id] = Date.now();
    document.querySelectorAll('.fb-tk[data-id="' + id + '"]').forEach(function (cd) { cd.outerHTML = goneHtml(id); });
    wireUndo(id);
    var u = document.querySelector('[data-undo="' + id + '"]'); if (u) try { u.focus(); } catch (e) {}
  }
  function paintGone() { // 刚删的（10 分钟内）：列表重画以后放在列表上方，照样能撤销（「回收站」栏里本来就列着它们，那一栏不重复放）
    var g = document.getElementById("fb-gone"); if (!g) return;
    var now = Date.now(), ids = Object.keys(adGoneAt).filter(function (k) { if (now - adGoneAt[k] > 600e3) { delete adGoneAt[k]; return false; } return adminSt !== "del"; });
    g.innerHTML = ids.length ? '<p class="fb-gone-h">刚删除的，10 分钟内能撤销（之后到「回收站」恢复）</p>' + ids.map(goneHtml).join("") : "";
    ids.forEach(wireUndo);
  }
  /* 站长 2026-12-01：「工单点完之后就消失比较好，现在停留不好」——以前处理完的这张原地换成同样高的一行「✅ #编号 已处理」，
     卡片长（带截图）的时候就是一大块空白，一直留到下次整张列表重画。现在：点完 0.22 秒收起、拿掉，结果在屏幕下方飘一行，2 秒后自己走。
     原来留占位是为了防误点（下面的卡片不挪，连点的第二下不会落到下一张的按钮上），这个保护换成：收起前后 0.9 秒内整个列表的按钮、链接都不认点击 */
  var adShiftAt = 0;
  function okTip(msg) { // 屏幕下方飘一行，2 秒后自己走；不挡点击（pointer-events: none）；读屏另外用 live() 播报
    var t = document.getElementById("fb-okt");
    if (!t) { t = document.createElement("div"); t.id = "fb-okt"; t.className = "fb-okt"; t.setAttribute("aria-hidden", "true"); document.body.appendChild(t); }
    t.textContent = msg; t.classList.remove("on"); void t.offsetWidth; t.classList.add("on");
    clearTimeout(okTip.tm); okTip.tm = setTimeout(function () { t.classList.remove("on"); }, 2000);
  }
  function shiftGuard(e) { // 装在列表外框上、捕获阶段：比按钮自己的 onclick 先拿到这一下
    if (!adShiftAt || Date.now() - adShiftAt > 900) return;
    var b = e.target && e.target.closest ? e.target.closest("button, a") : null;
    if (!b) return; // 点输入框、空白处照常
    e.preventDefault(); e.stopPropagation();
    okTip("上一张刚收起，下面的挪上来了，请再点一次");
  }
  function segBump(s, d) { // 上面「待处理 12」这类数字跟着改，不用等 20 秒刷新
    var b = document.querySelector('#fb-seg button[data-s="' + s + '"]'), m = b && b.textContent.match(/^(.*?)\s(\d+)$/);
    if (m) b.textContent = m[1] + " " + Math.max(0, Number(m[2]) + d);
  }
  function settle(cd, s, back) { // 处理完的这张：收起、拿掉（见上面站长 2026-12-01）
    var id = cd.getAttribute("data-id"), from = cd.getAttribute("data-st"), box = cd.parentNode, hadFocus = cd.contains(document.activeElement);
    var cb0 = cd.querySelector("input[data-sel]"); if (cb0) cb0.checked = false;
    delete adSel[id];
    var what = back ? "已恢复（放回「" + (ST[s] || ST["new"])[0] + "」）" : s === "done" ? "已处理" : s === "doing" ? "已标「处理中」" : s === "skip" ? "已标「无效」" : s === "new" ? "已放回「待处理」" : "已改好";
    okTip("✅ #" + id + " " + what); live("#" + id + " " + what);
    if (!box) return; // 等回复的时候列表已经整张重画过（20 秒刷新、换栏）：新画的列表按后台的最新状态，这里不再收起、不再改数字
    if (!back && from === s) { cd.classList.remove("fb-flash"); void cd.offsetWidth; cd.classList.add("fb-flash"); return; } // 状态没变（「已解决」栏里再回一次、「处理中」栏里再标处理中）：这张还属于这一栏，留着闪一下，不收起（收了 20 秒刷新又冒出来）；不滚动，免得按钮挪到手指下面
    if (box && !box._fbShift) { box._fbShift = 1; box.addEventListener("click", shiftGuard, true); }
    if (from) { segBump(from, -1); if (ST[s]) segBump(s, 1); }
    adShiftAt = Date.now();
    cd.classList.add("fb-settled"); // 铃铛找最紧急的、编号搜索闪一下（都用 :not(.fb-settled)）从这一刻起不再认它
    var over = false, gone = function () {
      if (over) return; over = true;
      adShiftAt = Date.now(); // 挪完以后再算 0.9 秒
      if (!cd.parentNode) return; // 收起的时候列表已经整张重画过了
      if (!box.querySelector(".fb-tk:not(.fb-settled)") && !box.querySelector(".fb-alldone")) cd.insertAdjacentHTML("beforebegin", '<p class="muted fb-alldone">这里的工单都处理完了 🎉</p>'); // 最后两张几乎同时处理完：只写一句
      cd.remove();
      syncBatchUi(box);
      if (hadFocus && focusLost()) { var nx = box.querySelector(".fb-tk:not(.fb-settled)"); if (nx) { nx.setAttribute("tabindex", "-1"); try { nx.focus({ preventScroll: true }); } catch (e) {} } } // 键盘操作的：焦点放到挪上来的下一张（不放到按钮上，免得回车连按点到它）
    };
    var h = cd.offsetHeight, still = false;
    try { still = window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) {}
    if (!h || still) return gone();
    cd.style.boxSizing = "border-box"; cd.style.height = h + "px"; cd.classList.add("fb-closing"); void cd.offsetHeight; cd.classList.add("fb-shut");
    cd.addEventListener("transitionend", function (e) { if (e.target === cd && e.propertyName === "height") gone(); });
    setTimeout(gone, 400); // 页面在后台、老 WebView 不一定发 transitionend
  }
  function paintTools(toggle, n) {
    var sw = document.getElementById("fb-only"); if (!sw) return;
    sw.hidden = !adMe; sw.setAttribute("aria-pressed", adOnly && adMe ? "true" : "false");
    sw.innerHTML = '<span class="trk" aria-hidden="true"></span>只看我提交的 ' + n; sw.onclick = toggle;
  }
  /* 站长 2026-11-28：
     ①「把删除按钮去掉」②「只给站长审核人员留删自己工单的权利」→ 后台只在「自己提交的工单」上显示 🗑 删除
        （这台设备在收件箱签名的钱包 = 工单上填的地址；后端 canDel 是同一条规矩，别人的工单只能标「无效」）
     ③「加一个后台搜索工单的地方，客户第二次回复会引用前面的工单，我要看下前面的工单是什么」
        → 上面加搜索框（编号 / 钱包地址 / 关键词）；工单里写的「#523」「关于工单 #523」能点开，直接在卡片里展开原工单和我们当时的回复 */
  var adMe = "", adBoss = false, adQ = "", refCache = {}, refOpen = {};
  var REF_RE = /(工单\s*#?\s*|#)(\d{1,7})/g;
  function refsOf(t) { var out = [], m, re = new RegExp(REF_RE.source, "g"); while ((m = re.exec(t.txt || ""))) { var r = Number(m[2]); if (r > 0 && r < t.id && out.indexOf(r) < 0) out.push(r); } return out.slice(0, 3); } // 只认比这张早的编号，最多 3 个
  function linkRefs(t) { // 先切开再转义：不在转义后的文字上找编号（免得把 &#39; 这类转义当成工单号）
    var s = t.txt || "（只有截图）", out = "", at = 0, m, re = new RegExp(REF_RE.source, "g");
    while ((m = re.exec(s))) { var n = Number(m[2]); if (!(n > 0 && n < t.id)) continue; out += esc(s.slice(at, m.index)) + '<a href="#/feedback/admin/' + n + '" class="fb-rl">' + esc(m[0]) + "</a>"; at = m.index + m[0].length; }
    return out + esc(s.slice(at));
  }
  function refBox(t, r) { // 一条引用：没展开是个按钮；展开了是原工单（客户当时写的 + 我们 / 机器人怎么回的）
    var x = refOpen[t.id + ":" + r] && refCache[r];
    if (!x) return '<button type="button" class="ghost fb-refgo" data-ref="1">📎 看引用的工单 #' + r + "</button>";
    if (x.none) return '<div class="fb-ref"><div class="fb-refh"><b>📎 工单 #' + r + '</b><span class="muted">没找到：可能超过 180 天已经清掉了</span><button type="button" class="fb-lk" data-refx="1">收起</button></div></div>';
    var s = ST[x.st] || ST["new"];
    return '<div class="fb-ref"><div class="fb-refh"><b>📎 引用的工单 #' + r + '</b><small class="muted">' + tm(x.t) + '</small><span class="fb-tag" style="background:' + s[1] + '">' + s[0] + '</span><a href="#/feedback/admin/' + r + '">打开 →</a><button type="button" class="fb-lk" data-refx="1">收起</button></div>' +
      (x.a && x.a !== t.a ? '<p class="fb-refw">⚠️ 不是同一个钱包提交的（那张是 ' + esc(x.a.slice(0, 6) + "…" + x.a.slice(-4)) + "）</p>" : "") +
      '<div class="fb-bub me"><small>客户当时写的</small>' + esc(x.txt || "（只有截图）") + (x.n ? "\n（附了 " + x.n + " 张截图，点「打开」看）" : "") + "</div>" +
      (x.note ? '<div class="fb-bub cs"><small>💬 我们的回复' + (x.up ? " · " + tm(x.up) : "") + "</small>" + esc(x.note) + "</div>"
        : x.bot ? '<div class="fb-bub bot"><small>🤖 机器人初步答复（人工还没回）</small>' + esc(x.bot) + "</div>" : '<p class="muted">这张还没有回复</p>') + "</div>";
  }
  function openRef(slot, tt, r, show) {
    var k = tt.id + ":" + r, draw = function () { slot.innerHTML = refBox(tt, r); bindRefs(slot); };
    if (!show) { delete refOpen[k]; return draw(); }
    refOpen[k] = 1;
    if (refCache[r]) return draw();
    slot.innerHTML = '<p class="muted">读取工单 #' + r + "…</p>";
    api("tk=" + r).then(function (j) { refCache[r] = j && j.t ? j.t : { none: 1 }; draw(); }, function () { delete refOpen[k]; draw(); A.errTip && A.errTip("网络不好，再点一次", slot); });
  }
  function bindRefs(root) {
    root.querySelectorAll("[data-ref],[data-refx]").forEach(function (b) {
      b.onclick = function () {
        var cd = b.closest(".fb-tk"), slot = b.closest("[data-refslot]"); if (!cd || !slot) return;
        openRef(slot, { id: Number(cd.getAttribute("data-id")), a: cd.getAttribute("data-a") }, Number(slot.getAttribute("data-refslot")), b.hasAttribute("data-ref"));
      };
    });
  }
  function card(t, one) {
    var ims = ""; for (var i = 0; i < t.n; i++) ims += '<a href="' + imgUrl(t.id, i) + '" target="_blank"><img loading="lazy" src="' + imgUrl(t.id, i) + '"></a>';
    if (t.v) ims += '<a class="fb-vbtn" href="/api/feedback?vid=' + t.id + "&key=" + encodeURIComponent(key()) + fbPq() + '" target="_blank" rel="noopener">▶ 看客户的视频' + (t.vs ? "（" + Math.max(1, Math.round(t.vs / 1048576)) + " MB）" : "") + "</a>"; // 站长 2026-11-17：客户随工单传的录屏，新开一页播放
    var s = ST[t.st] || ST["new"], tr = t.tri, isInvalid = t.st === "skip" || (tr && tr.ok === false), rawLv = tr ? Number(tr.lv) : 2, safeLv = [0, 1, 2, 3].indexOf(rawLv) >= 0 ? rawLv : 2, lv = (tr && !isInvalid) ? LV[safeLv] : null, lvCls = isInvalid ? 3 : safeLv, refs = refsOf(t);
    var myA = !!adMe && t.a === adMe, own = myA && !t.nosig, ro = myA && !adBoss && (!!t.vip || !!t.nosig);
    var delBtn = own && t.st !== "del" ? '<span class="fb-delslot" data-delslot="' + t.id + '"></span>' : "";
    var gone = t.st === "del", back = ST[t.st0] && t.st0 !== "del" ? t.st0 : "", act;
    if (ro) act = !own ? "" : gone ? '<button type="button" class="ghost" data-set="undo">↩️ 恢复（放回「' + ST[back || "new"][0] + '」）</button>' : delBtn;
    else if (gone) act = '<button type="button" class="nm-go" data-set="' + (back || "done") + '">↩️ 恢复（放回「' + ST[back || "done"][0] + '」）</button>';
    else act = '<button type="button" class="nm-go" data-set="done">✅ 确认已处理并回复</button><button type="button" class="ghost" data-set="doing">先标处理中</button><button type="button" class="ghost" data-set="save">只保存回复</button>' + (t.urg ? '<button type="button" class="ghost" data-unurg="1">取消加急</button>' : "") +
      (t.st === "skip" ? '<button type="button" class="ghost" data-set="new">恢复为待处理</button>' : '<button type="button" class="ghost" data-set="skip">标为无效</button>') + delBtn;
    var selChk = (!one && !ro && !gone) ? '<label class="fb-chk" title="勾选批量处理"><input type="checkbox" data-sel="' + t.id + '"' + (adSel[t.id] ? " checked" : "") + '><span></span></label>' : "";
    var safeA = esc(t.a || "");
    return '<div class="fb-tk lv' + lvCls + (t.vip ? " fb-vip" : "") + (t.urg ? " fb-urgk" : "") + (adSel[t.id] ? " fb-sel" : "") + '" data-id="' + t.id + '" data-a="' + safeA + '" data-st="' + esc(t.st) + '" data-up="' + (t.up || 0) + '"><div class="fb-tkh">' + selChk + (own ? '<i class="fb-own-dot" title="你提交的"></i>' : "") + '<b>#' + t.id + '</b> <small class="muted">' + tm(t.t) + '</small> ' + (t.urg ? '<span class="fb-tag fb-urgt" style="background:#dc2626">🚨 加急</span> ' : "") + (t.vip ? '<span class="fb-tag" style="background:#b45309">⭐ ' + esc(t.vip) + ' · 站长亲审</span> ' : "") + '<span class="fb-tag fb-stt" style="background:' + s[1] + '">' + s[0] + "</span>" + (lv ? '<span class="fb-tag" style="background:' + lv[1] + '">' + lv[0] + (tr.dup > 1 ? " · " + tr.dup + " 人同问" : "") + "</span>" : (!isInvalid ? '<span class="fb-tag" style="background:#9ca3af">分诊中</span>' : "")) +
      (one ? "" : ' <a href="#/feedback/admin/' + t.id + '">' + (ro ? "打开看看 →" : "打开处理 →") + "</a>") + "</div>" +
      (own ? '<div class="fb-addr">提交人 <b class="fb-me">我</b> <span class="mono muted">' + safeA + "</span></div>"
        : '<div class="fb-addr"><span class="mono">' + safeA + '</span> <button type="button" class="ghost" data-cp="' + safeA + '">复制</button>' + (isAddr(t.a) ? ' <a href="#/scan/' + safeA + '" target="_blank" rel="noopener">📒 看他的账本 ↗</a>' : "") + (t.nosig ? ' <small class="fb-nosig">' + (myA ? "⚠️ 填的是你的地址，但提交时没有签名，可能不是你本人提交的" : "⚠️ 提交时没有这个钱包的签名，可能是别人冒填的地址") + "</small>" : "") + "</div>") +
      (tr ? '<p class="fb-tri muted">🤖 ' + esc(tr.topic || "") + (tr.why ? " · " + esc(tr.why) : "") + "</p>" : "") +
      '<p class="fb-txt">' + linkRefs(t) + "</p>" + (refs.length ? '<div class="fb-refs">' + refs.map(function (r) { return '<div data-refslot="' + r + '">' + refBox(t, r) + "</div>"; }).join("") + "</div>" : "") +
      (ims ? '<div class="fb-ims">' + ims + "</div>" : "") + (t.bot ? '<p class="fb-reply fb-bot">🤖 机器人已初步答复：' + esc(t.bot) + "</p>" : "") +
      (ro || gone ? (t.note ? '<p class="fb-reply">💬 ' + (ro ? "站长回复：" : "之前的回复：") + esc(t.note) + "</p>" : "") + '<p class="fb-ownro">' + (!ro ? "这张在回收站里：先恢复，才能回复或改状态。" : !own ? "站长亲自处理：你这里只能看，不能回复、改状态，也不能删。" : gone ? "这张是你提交的，在回收站里。站长亲自处理：你这里只能恢复，不能回复或改状态。" : "这张是你提交的，站长亲自处理。你只能删除，不能回复或改状态。") + "</p>"
        : '<textarea rows="' + (one ? 4 : 2) + '" placeholder="回复客户（客户在反馈页面能看到；绑定了 DeBox 的还会收到私信）">' + esc(t.note || "") + "</textarea>" +
      '<div class="fb-rim"><label class="fb-rimpick up-lb"><input type="file" class="up-ov" accept="image/*" data-rfile><span>🖼️ ＋ 附图给客户</span></label><span class="muted">最多 4 张。截完图直接在回复框里粘贴（Ctrl / ⌘ + V）就行，也可以把图拖进来</span><div class="fb-ims fb-rimth" data-rth></div>' +
      (t.rn ? '<div class="fb-ims">' + Array.apply(null, Array(t.rn)).map(function (_, i) { return '<a href="' + imgUrl(t.id, "r" + i) + '" target="_blank"><img loading="lazy" src="' + imgUrl(t.id, "r" + i) + '" title="上次回复附的图"></a>'; }).join("") + "</div>" : "") + "</div>") +
      (act ? '<div class="fb-act">' + act + "</div>" : "") + "</div>";
  }
  function syncBatchUi(box) {
    var bar = document.getElementById("fb-batch"); if (!bar) return;
    var cbs = box ? Array.prototype.slice.call(box.querySelectorAll(".fb-tk:not(.fb-settled) input[data-sel]")) : [];
    var tot = cbs.length, on = 0, nextSel = {};
    cbs.forEach(function (c) {
      var id = String(c.getAttribute("data-sel") || ""), cd = c.closest(".fb-tk");
      if (c.checked && id) { on++; nextSel[id] = 1; if (cd) cd.classList.add("fb-sel"); }
      else if (cd) { cd.classList.remove("fb-sel"); }
    });
    // Prune ghost selections (e.g. tickets settled or moved out of tab) so 20s auto-refresh never stays stuck paused
    adSel = nextSel;
    if (!tot) { bar.hidden = true; bar.innerHTML = ""; return; }
    var cntEl = document.getElementById("fb-selcnt"); if (cntEl) cntEl.textContent = String(on);
    var totEl = document.getElementById("fb-seltot"); if (totEl) totEl.textContent = String(tot);
    var allCb = document.getElementById("fb-selall");
    if (allCb) { allCb.checked = tot > 0 && on === tot; allCb.indeterminate = on > 0 && on < tot; }
  }
  function bindBatchBar(box, st, reloadFn) {
    var bar = document.getElementById("fb-batch"); if (!bar) return;
    var cbs = Array.prototype.slice.call(box.querySelectorAll(".fb-tk:not(.fb-settled) input[data-sel]"));
    if (!cbs.length || st === "del") { adSel = {}; bar.hidden = true; bar.innerHTML = ""; return; }
    bar.hidden = false;
    var showAi = st !== "new";
    bar.innerHTML = '<label class="fb-b-all"><input type="checkbox" id="fb-selall"><span>全选本栏（已选 <b id="fb-selcnt">0</b> / <span id="fb-seltot">' + cbs.length + '</span>）</span></label>' +
      '<div class="fb-b-acts">' +
      (showAi ? '<button type="button" class="nm-go fb-b-ai" data-bact="new">🤖 批量交给 AI 全自动处理</button>' : "") +
      (st !== "done" ? '<button type="button" class="ghost" data-bact="done">✅ 批量标已解决</button>' : "") +
      (st !== "skip" ? '<button type="button" class="ghost" data-bact="skip">🗑 批量标无效</button>' : "") +
      "</div>";
    cbs.forEach(function (c) { c.onchange = function () { syncBatchUi(box); }; });
    var allCb = document.getElementById("fb-selall");
    if (allCb) allCb.onchange = function () {
      var chk = allCb.checked;
      box.querySelectorAll(".fb-tk:not(.fb-settled) input[data-sel]").forEach(function (c) { c.checked = chk; });
      syncBatchUi(box);
    };
    syncBatchUi(box);
    bar.querySelectorAll("button[data-bact]").forEach(function (btn) {
      btn.onclick = function () {
        var act = btn.getAttribute("data-bact");
        var checkedCbs = Array.prototype.slice.call(box.querySelectorAll(".fb-tk:not(.fb-settled) input[data-sel]:checked"));
        var allCbs = Array.prototype.slice.call(box.querySelectorAll(".fb-tk:not(.fb-settled) input[data-sel]"));
        var pickedCbs = checkedCbs;
        var alreadyConfirmed = false;
        if (!pickedCbs.length) {
          // Only allow zero-check quick requeue on a concrete non-search tab (never on mixed-status search results)
          if (act === "new" && st && ST[st] && !adQ && allCbs.length) {
            var nCap0 = Math.min(50, allCbs.length), rem0 = allCbs.length - nCap0;
            if (!confirm("未单独勾选，确认把本栏前 " + nCap0 + " 张工单" + (rem0 > 0 ? "（另有 " + rem0 + " 张请稍后再点一次）" : "") + "一起交给云端 AI 全自动处理（10–30 秒内陆续结单）？")) return;
            pickedCbs = allCbs.slice(0, 50);
            alreadyConfirmed = true;
          } else {
            return A.errTip ? A.errTip("请先勾选要批量处理的工单（或点「全选本栏」）", btn) : alert("请先勾选要批量处理的工单");
          }
        }
        var extraOver50 = Math.max(0, pickedCbs.length - 50);
        if (extraOver50 > 0) pickedCbs = pickedCbs.slice(0, 50);
        var picked = [], expectMap = {};
        pickedCbs.forEach(function (c) {
          var id = Number(c.getAttribute("data-sel")), cd = c.closest(".fb-tk");
          if (!id) return;
          picked.push(id);
          if (cd) {
            var cst = cd.getAttribute("data-st") || "", cup = cd.getAttribute("data-up");
            expectMap[String(id)] = { st: cst, up: cup != null ? Number(cup) : 0 };
          }
        });
        if (!picked.length) return;
        var capNote = extraOver50 > 0 ? "\n（单次上限 50 张，本次先处理前 50 张，剩余 " + extraOver50 + " 张可稍后再点一次）" : "";
        var body = { key: key(), action: "batch_set", ids: picked, st: act, expectMap: expectMap }, sg = fbSig();
        if (st && ST[st] && !adQ) body.expectSt = st;
        if (sg) { body.pa = sg.a; body.pts = sg.ts; body.psig = sg.sig; }
        if (act === "new") {
          if (!alreadyConfirmed && !confirm("确认把选中的 " + picked.length + " 张工单放回队列，交由云端 AI 24×7 引擎在 10–30 秒内全自动链上核查并结单？" + capNote)) return;
        } else if (act === "done") {
          var note = prompt("批量标记 " + picked.length + " 张为「已解决」：" + capNote + "\n· 直接点确定（留空）= 静默结单，不重发通知\n· 填写文字 = 统一发送给这批客户", "");
          if (note === null) return;
          note = note.trim();
          if (note) body.note = note; else body.silent = 1;
        } else if (act === "skip") {
          if (!confirm("确认将选中的 " + picked.length + " 张工单批量标为「无效」？" + capNote)) return;
          body.silent = 1;
        }
        var oldTxt = btn.textContent, reqSeq = adLoadSeq, reqTab = adminSt, reqQ = adQ;
        bar.querySelectorAll("button").forEach(function (x) { x.disabled = true; });
        btn.textContent = "处理中…";
        postFb(body).then(function (j) {
          if (document.body.contains(bar)) {
            bar.querySelectorAll("button").forEach(function (x) { x.disabled = false; });
            btn.textContent = oldTxt;
          }
          if (!j || j.error) return A.errTip ? A.errTip((j && j.error) || "批量操作失败，请重试", btn) : alert((j && j.error) || "批量操作失败");
          var nOk = (j.updated || []).length, nCf = (j.conflicts || []).length, nSk = (j.skipped || []).length, nFl = (j.failed || []).length;
          // Clear ALL submitted ids from adSel so conflicts/skipped/failed never leave ghost selections blocking auto-refresh
          picked.forEach(function (id) { delete adSel[String(id)]; });
          var extra = [];
          if (nCf) extra.push(nCf + " 张状态已变跳过");
          if (nSk) extra.push(nSk + " 张不可操作跳过");
          if (nFl) extra.push(nFl + " 张写入失败");
          if (extraOver50 > 0) extra.push("另有 " + extraOver50 + " 张未超限待续");
          var tail = extra.length ? "（" + extra.join("，") + "）" : "";
          var msg = act === "new"
            ? ("🤖 已将 " + nOk + " 张工单交给云端 AI 全自动处理（10–30 秒内陆续结单）" + tail)
            : ("✅ 批量完成 " + nOk + " 张" + tail);
          okTip(msg); live(msg);
          if (reloadFn && reqSeq === adLoadSeq && reqTab === adminSt && reqQ === adQ) reloadFn();
        }, function () {
          if (document.body.contains(bar)) {
            bar.querySelectorAll("button").forEach(function (x) { x.disabled = false; });
            btn.textContent = oldTxt;
          }
          A.errTip ? A.errTip("网络不好，请再点一次", btn) : alert("网络不好，请再点一次");
        });
      };
    });
  }
  function bindCards(box, after) {
    bindRefs(box);
    box.querySelectorAll("[data-delslot]").forEach(function (sl) {
      var id = Number(sl.getAttribute("data-delslot"));
      wireArm('[data-delslot="' + id + '"]', adArm, id, function () { return delReq(id, false); }, function () { adGone(id); });
    });
    box.querySelectorAll("[data-cp]").forEach(function (b) { b.onclick = function () { navigator.clipboard && navigator.clipboard.writeText(b.getAttribute("data-cp")); b.textContent = "已复制"; }; });
    // 回复附图：每张卡自己一组，选图后缩略图可删，发送时一起带上
    box.querySelectorAll("[data-rfile]").forEach(function (f) {
      var cd = f.closest(".fb-tk"), th = cd.querySelector("[data-rth]"); cd._rimgs = cd._rimgs || [];
      function draw() { th.innerHTML = cd._rimgs.map(function (u, i) { return '<div class="fb-t"><img src="' + u + '"><button type="button" data-rrm="' + i + '">✕</button></div>'; }).join(""); th.querySelectorAll("[data-rrm]").forEach(function (x) { x.onclick = function () { cd._rimgs.splice(Number(x.getAttribute("data-rrm")), 1); draw(); }; }); }
      function add(list, done) {
        var imgs0 = list.filter(function (x) { var t = String((x && x.type) || "").toLowerCase(); return isImgFile(x) || ((!t || t === "application/octet-stream") && !isVidFile(x)); });
        var room = 4 - cd._rimgs.length, fs = imgs0.slice(0, Math.max(0, room));
        if (!fs.length) { if (done) done(); return A.errTip(imgs0.length ? "最多 4 张" : "选的不是图片，请换一张", f); }
        Promise.all(fs.map(function (x) { return shrink(x, 6.9e5).then(function (u) { return { u: u }; }, function (e) { return { e: e }; }); })).then(function (rs) { // 一张一张接住，和客户那边一样
          if (done) done();
          var good = rs.filter(function (x) { return x.u; }).map(function (x) { return x.u; }), bad = rs.filter(function (x) { return !x.u; });
          if (good.length) { cd._rimgs = cd._rimgs.concat(good); draw(); }
          if (bad.length) A.errTip(rs.length === 1 ? (bad[0].e && bad[0].e.blank ? bad[0].e.message : "这张图片读不出来，请换一张") : "有 " + bad.length + " 张图片读不出来，没加上，请换一张", f);
        });
      }
      f.onchange = function () { var fs = Array.prototype.slice.call(f.files || []); add(fs, function () { try { f.value = ""; } catch (e) {} }); };
      // 站长 2026-11-16：电脑上截完图直接在这张工单的回复框里粘贴（Ctrl / ⌘ + V）就附上，不用先存到桌面再选文件；把图拖进这张卡也行
      function imgsOf(dt) {
        var out = [];
        try {
          Array.prototype.forEach.call((dt && dt.items) || [], function (it) { if (it.kind === "file" && /^image\//.test(it.type)) { var x = it.getAsFile(); if (x) out.push(x); } });
          if (!out.length) Array.prototype.forEach.call((dt && dt.files) || [], function (x) { if (/^image\//.test(x.type)) out.push(x); });
        } catch (e) {}
        return out;
      }
      cd.addEventListener("paste", function (e) { var fs = imgsOf(e.clipboardData); if (fs.length) { e.preventDefault(); add(fs); } }); // 粘贴的是文字就照常进输入框
      cd.addEventListener("dragover", function (e) { if (e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], "Files") >= 0) e.preventDefault(); });
      cd.addEventListener("drop", function (e) { var fs = imgsOf(e.dataTransfer); if (fs.length) { e.preventDefault(); add(fs); } });
    });
    // 🚨 取消加急：只动加急，不动回复内容和状态
    box.querySelectorAll("[data-unurg]").forEach(function (b) {
      b.onclick = function () {
        var cd = b.closest(".fb-tk"), tid = Number(cd.getAttribute("data-id")), body = { key: key(), action: "set", id: tid, urg: 0 }, sg = fbSig();
        if (adActAt[tid] && Date.now() - adActAt[tid] < 1500) { if (A.errTip) A.errTip("刚处理过这张，稍等一下再点", b); return; }
        if (sg) { body.pa = sg.a; body.pts = sg.ts; body.psig = sg.sig; }
        adActAt[tid] = Date.now(); b.disabled = true;
        fetch("/api/feedback", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then(function (r) { return r.json(); }).then(function (j2) {
          b.disabled = false;
          if (j2.error) { delete adActAt[tid]; return A.errTip(j2.error, b); }
          adActAt[tid] = Date.now(); // 界面要变了：从这一刻再续 1.5 秒
          cd.classList.remove("fb-urgk"); var tg = cd.querySelector(".fb-urgt"); if (tg) tg.style.visibility = "hidden"; // 标签不拿掉：拿掉了标题会重排，整张卡上下挪
          b.disabled = true; b.removeAttribute("data-unurg"); b.textContent = "已取消加急"; // 按钮原地变灰，不拿掉：后面的「标为无效」就不会挪到手指下面
        }, function () { b.disabled = false; delete adActAt[tid]; A.errTip("网络不好，再点一次", b); });
      };
    });
    box.querySelectorAll("[data-set]").forEach(function (b) {
      b.onclick = function () {
        var cd = b.closest(".fb-tk"), s = b.getAttribute("data-set"), ta = cd.querySelector("textarea"), note = ta ? ta.value.trim() : "", body = { key: key(), action: "set", id: Number(cd.getAttribute("data-id")), note: note }, sg = fbSig();
        var tid = body.id; // 防连点：同一张 1.5 秒内只认第一下（从第一下点击算起，重画出来时再续一次）。手机上第二下会落在重画出的同一个按钮上：客户收到两遍「已处理」、恢复的单被错标「已解决」
        if (s !== "save" && adActAt[tid] && Date.now() - adActAt[tid] < 1500) { if (A.errTip) A.errTip("刚处理过这张，稍等一下再点", b); return; }
        if (s === "undo") body = { key: key(), action: "del", id: body.id, undo: 1 }; // 自己提交的私密工单从回收站拿回来：走「删除 / 恢复自己的」那条接口
        if (sg) { body.pa = sg.a; body.pts = sg.ts; body.psig = sg.sig; }
        if (cd._rimgs && cd._rimgs.length && s !== "undo") body.rimgs = cd._rimgs;
        var back = cd.getAttribute("data-st") === "del"; // 从回收站恢复：原样放回去（不带回复、不再通知客户）
        if (back) { delete body.note; delete body.rimgs; }
        if (s === "done" && !back && !note && !confirm("还没写回复，确定直接标「已解决」吗？")) return;
        if (s !== "save" && s !== "undo") body.st = s;
        if (s !== "save") adActAt[tid] = Date.now();
        b.disabled = true;
        fetch("/api/feedback", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then(function (r) { return r.json(); }).then(function (j2) {
          b.disabled = false;
          if (j2.error) { delete adActAt[tid]; return A.errTip(j2.error, b); } // 没成：不挡他马上重试
          if (s === "save") { b.textContent = "已保存 ✓"; return; }
          if (back) { delete adGoneAt[body.id]; paintGone(); live("#" + body.id + " 已恢复"); } // 恢复了：上方「刚删除的」里那一行也去掉
          after(cd, s, back);
        }, function () { b.disabled = false; delete adActAt[tid]; A.errTip("网络不好，再点一次", b); });
      };
    });
    if (adFocus) { var c1 = box.querySelector('.fb-tk[data-id="' + adFocus + '"]'); adFocus = 0; if (c1 && focusLost()) { var rf = c1.querySelector(".fb-deltxt"); if (!rf) { c1.setAttribute("tabindex", "-1"); rf = c1; } try { rf.focus({ preventScroll: true }); } catch (e) {} } } // 撤销以后：焦点放回恢复回来的那张的「删除」（不然掉到页面最上面）
  }
  function login(rid, msg) {
    A.app.innerHTML = '<section class="card fb-login"><h2>📮 工单后台</h2><p class="muted">输入后台口令，只存在这台设备上，以后打开直接进。</p>' +
      '<div class="fb-row"><input id="fb-k" type="password" placeholder="粘贴口令" autocomplete="current-password" autocapitalize="off" spellcheck="false"><button type="button" class="ghost" id="fb-eye" aria-label="显示口令">👁</button><button type="button" class="nm-go" id="fb-kgo">进入</button></div>' +
      '<p id="fb-kmsg" class="fb-kmsg' + (msg ? " err" : "") + '">' + esc(msg || "") + "</p></section>";
    var inp = document.getElementById("fb-k"), go = document.getElementById("fb-kgo"), tip = document.getElementById("fb-kmsg");
    document.getElementById("fb-eye").onclick = function () { inp.type = inp.type === "password" ? "text" : "password"; inp.focus(); };
    function submit() {
      var k = inp.value.trim();
      if (!k) { tip.className = "fb-kmsg err"; tip.textContent = "口令是空的，先粘贴再点进入"; inp.focus(); return; }
      go.disabled = true; tip.className = "fb-kmsg"; tip.textContent = "核对中…";
      fetch("/api/feedback?list=1&st=new", { headers: { "x-key": k } }).then(function (r) { return r.json(); }).then(function (j) {
        go.disabled = false;
        if (j.error) { tip.className = "fb-kmsg err"; tip.textContent = "口令不对。后台认 Cloudflare 里的 FEEDBACK_KEY（或 BACKUP_KEY），请核对后整段粘贴。"; inp.select(); return; }
        try { localStorage.setItem("fbKey", k); } catch (e) {}
        admin(rid);
      }, function () { go.disabled = false; tip.className = "fb-kmsg err"; tip.textContent = "网络没通，再点一次"; });
    }
    go.onclick = submit;
    inp.onkeydown = function (e) { if (e.key === "Enter") { e.preventDefault(); submit(); } };
    setTimeout(function () { inp.focus(); }, 50);
  }
  function fm(v, d) { return Number(v || 0).toLocaleString("en-US", { minimumFractionDigits: d == null ? 2 : d, maximumFractionDigits: d == null ? 2 : d }); }
  function statsHtml(j) {
    var t = j.totals, rows = j.rows, td = rows[0] || {}, y = rows[1] || {};
    var pend = '<p class="muted">数据更新于 ' + tm(j.at || j.walletsAt) + '，每 5 分钟自动更新一次' + (j.pending ? '；还有 ' + j.pending + ' 天历史在后台补算' : "") + '</p>';
    var tile = function (k, v, sub, cls) { return '<div class="ad-tile' + (cls ? " " + cls : "") + '"><small>' + k + "</small><b>" + v + "</b>" + (sub ? "<span>" + sub + "</span>" : "") + "</div>"; };
    // 💰 留存口径（站长 2026-11-12：不要毛收入）：只算真留在谷歌社交账号钱包里的钱，三种币分开写、不折算；数据和合伙人面板同一份
    var K = j.keep || {}, KS = { dai: 0, ail: 0, lgns: 0 }, KN = 0, KP = 0;
    rows.forEach(function (r) { var P = K[r.day]; if (!P) return; KN++; KP += P.pool || 0; ["dai", "ail", "lgns"].forEach(function (k) { KS[k] += P.all[k] || 0; }); });
    var kd = function (o, k, d) { return o ? fm(o[k], d) : "—"; };
    var keepTile = function (name, o, cls) { return o ? tile(name, fm(o.dai, Math.abs(o.dai) >= 100 ? 0 : 2) + " DAI", "另有 " + fm(o.ail, 4) + " AiLGNS · " + fm(o.lgns, 0) + " LGNS", cls) : tile(name, "—", "正在从链上数", cls); };
    var h = pend + '<div class="ad-tiles">' +
      tile("今日成交额", fm(td.fillDai, 0) + " DAI", td.fills + " 笔 · 昨日 " + fm(y.fillDai, 0), "big") +
      keepTile("今日留存（真到钱包的）", K[td.day] && K[td.day].all, "big money") +
      keepTile("昨日留存", K[y.day] && K[y.day].all, "big money") +
      tile("今日域名销售", td.nmN + " 个", fm(td.nmDai, 0) + " DAI") +
      tile("今日新装 App", td.an + " 台", "桌面打开 " + td.a1 + " 次") +
      tile("今日访问", fm(td.v, 0) + " 次", td.v1 + " 人首次 · 查询 " + td.q + " 次") +
      keepTile("近 " + KN + " 天留存合计", KN ? KS : null, "money") +
      tile("近 " + KN + " 天已转奖池", fm(KP, 0) + " DAI", "域名的钱里转给预言家奖池 / 极速资金池的，不算留存", "money") +
      tile("总成交额", fm(t.fillDai, 0) + " DAI", t.fills + " 笔 · 挂单 " + t.orders + " 张") +
      tile("累计装机", t.installs + " 台", "最近 " + rows.length + " 天") + "</div>";
    h += '<h3 class="ad-h">🏦 钱托管在哪（链上实时，每 2 分钟刷新）</h3><div class="ad-wal">' + j.wallets.map(function (w) {
      var toks = Object.keys(w.tok).map(function (s) { return "<b>" + fm(w.tok[s], s === "LGNS" ? 0 : 2) + "</b> " + s; });
      if (w.gas) toks.unshift("<b>" + fm(w.gas) + "</b> DAI(Gas)");
      return '<div class="ad-w"><div><b>' + esc(w.name) + '</b> <small class="muted">' + esc(w.note) + '</small><br><a class="mono" href="#/scan/' + w.a + '">' + w.a.slice(0, 8) + "…" + w.a.slice(-6) + "</a></div><div class=\"ad-wb\">" + (toks.length ? toks.join(" · ") : '<span class="muted">0</span>') + "</div></div>";
    }).join("") + "</div>";
    h += '<h3 class="ad-h">📅 每日明细（北京时间，最近 ' + rows.length + ' 天）</h3><div class="ad-tw"><table class="ad-t"><thead><tr><th>日期</th><th>成交额</th><th>笔数</th><th>域名</th><th>留存 DAI</th><th>留存 AiLGNS</th><th>留存 LGNS</th><th>新装</th><th>访问</th><th>首次</th></tr></thead><tbody>' +
      rows.map(function (r) { if (r.pending) return "<tr><td>" + r.day.slice(5) + '</td><td colspan="9" class="muted">计算中…</td></tr>'; return "<tr><td>" + r.day.slice(5) + "</td><td>" + fm(r.fillDai, 0) + "</td><td>" + r.fills + "</td><td>" + r.nmN + "</td><td><b>" + kd(K[r.day] && K[r.day].all, "dai", 0) + "</b></td><td>" + kd(K[r.day] && K[r.day].all, "ail", 4) + "</td><td>" + kd(K[r.day] && K[r.day].all, "lgns", 0) + "</td><td>" + r.an + "</td><td>" + r.v + "</td><td>" + r.v1 + "</td></tr>"; }).join("") + "</tbody></table></div>" +
      '<p class="muted">成交额 = OTC 四个市场成交（DAI 计）。留存 = 真留在谷歌社交账号钱包里的钱，从链上一笔一笔数出来：OTC 手续费 + 域名的钱（减掉转给奖池的）+ 会员费 + 其它；收到什么币就写什么币，不折算、不估算，和合伙人面板是同一份数。显示「—」的日子还没从链上数。装机 = 第一次从手机桌面图标打开的设备数；访问 = 打开网站次数 / 当天首次打开的人数。</p>';
    return h;
  }
  var adminSt = "";
  function admin(rid, st) {
    clearInterval(adTimer); liveEl().textContent = ""; // 换页：读屏播报区里上一页的话清掉
    if (!key()) return login(rid);
    var m = location.hash.match(/feedback\/admin\/(\d+)/);
    if (m) return one(rid, Number(m[1]));
    if (/feedback\/admin\/stats/.test(location.hash)) { location.replace("#/partner"); return; } // 旧的数据面板网址已发给合伙人：直接换成合伙人面板（#/partner，用同一个口令也能进）
    st = st || "new"; adminSt = st; adQ = ""; refCache = {}; adSel = {}; // 换栏 / 重新进来：清掉上次的搜索与勾选；引用的老工单重新读（可能有了新回复）
    A.app.innerHTML ='<section class="card"><div class="card-head"><h2>📮 工单后台<span id="fb-nw"></span></h2><span>' + ("Notification" in window && Notification.permission !== "granted" ? '<button type="button" class="ghost" id="fb-notify">开启桌面通知</button> ' : "") + '<button type="button" class="ghost" id="fb-out">退出</button></span></div>' +
      A.adNav(st === "stats" ? "" : "feedback", { fbDataS: true }) +
      '<div id="fb-says-tip"></div>' + pushRow() + // 站长 2026-11-25：「中奖待认证」那一大块挡着看工单，挪到工单列表下面（见这一行末尾的 fb-says）
      '<p class="muted">🚨 站长 / 产品优化员提交时勾了「加急」的排最上面。云端 AI 已开启 24×7 秒级全自动核查结单，仅生死存亡级告警推送人工；支持下方勾选或一键批量交给 AI 重跑 / 批量结单。每 20 秒刷新，有新工单响一声。</p>' +
      '<div class="fb-row fb-q"><input id="fb-q" type="search" placeholder="搜工单：编号 / 钱包地址 / 关键词" autocapitalize="off" spellcheck="false" enterkeyhint="search"><button type="button" class="nm-go" id="fb-qgo">🔍 搜</button><button type="button" class="ghost fb-switch" id="fb-only" aria-pressed="false" hidden></button></div><div class="seg" id="fb-seg">' + ["new", "doing", "done", "skip", "del"].map(function (s2) { return '<button type="button" data-s="' + s2 + '"' + (s2 === st ? ' class="on"' : "") + ">" + ST[s2][0] + "</button>"; }).join("") + '<button type="button" data-s="err"' + (st === "err" ? ' class="on"' : "") + '>🐞 程序报错</button><button type="button" data-s="chat">💬 咨询</button><button type="button" data-s="kb">📚 知识</button><button type="button" data-s="stats"' + (st === "stats" ? ' class="on"' : "") + '>📊 数据</button></div><div id="fb-batch" class="fb-batch" hidden></div><div id="fb-gone"></div><div id="fb-list"><p class="muted">读取中…</p></div><div id="fb-says"></div></section>';
    document.querySelectorAll("#fb-seg button").forEach(function (b) { b.onclick = function () { admin(rid, b.getAttribute("data-s")); }; });
    document.querySelectorAll(".ad-nb[data-s]").forEach(function (b) { b.onclick = function (e) { e.preventDefault(); location.hash = b.getAttribute("href"); admin(rid, b.getAttribute("data-s")); }; });
    try {
      var ab = document.getElementById("ad-nb-airdrop");
      if (ab) fetch((/ailgns\.dev$|ailgnsotc\.cc$/i.test(location.hostname) ? "" : "https://ailgns.dev") + "/api/airdrop/status")
        .then(function (r) { return r.json(); })
        .then(function (j) { var n = j && j.stats && Number(j.stats.pendingCount || 0); if (n > 0 && document.body.contains(ab)) ab.textContent = "🎁 空投审核 (" + n + ")"; })
        .catch(function () {});
    } catch (e) {}
    document.getElementById("fb-out").onclick = function () { try { localStorage.removeItem("fbKey"); } catch (e) {} admin(rid); };
    var nb = document.getElementById("fb-notify"); if (nb) nb.onclick = function () { Notification.requestPermission().then(function () { admin(rid, st); }); };
    var pb = document.getElementById("fb-push"); if (pb) pb.onclick = function () { ownerPush(pb); };
    // 🔎 搜工单：填编号 → 直接打开那一张（列表里翻不到的老工单也行，后端按编号直接读）；
    //   填钱包地址 / 关键词 → 在最近 300 张里找（只有编号有直接读的接口，别的只能翻列表）。搜索结果显示着的时候，20 秒自动刷新先停
    function qHead(msg) { return '<div class="fb-qh"><span>🔎 ' + msg + '</span><button type="button" class="fb-lk" data-qx="1">✕ 清除搜索</button></div>'; }
    function bindQ(box) { var x = box.querySelector("[data-qx]"); if (x) x.onclick = function () { var qi = document.getElementById("fb-q"); if (qi) qi.value = ""; adQ = ""; load(true); }; }
    function search() { var qi = document.getElementById("fb-q"); if (qi) find(qi.value.trim()); }
    function find(q, done) { // done：刚对搜到的那张做了什么（「已恢复」「已处理」…），结果上面写一句
      var box = document.getElementById("fb-list"); if (!box) return;
      var n = q.replace(/^(工单\s*)?#?\s*/, ""), num = /^\d{1,7}$/.test(n);
      if (!q) { adQ = ""; return load(true); }
      var inl = num && !adQ && !done && document.querySelector('#fb-list .fb-tk[data-id="' + n + '"]:not(.fb-settled)');
      if (inl) return flashTk(inl); // 列表正显示着、这张就在里面：闪一下那张（方案 A）
      adQ = q.toLowerCase();
      var my = ++adLoadSeq, w = adQ, isA = /^0x[0-9a-f]{3,40}$/.test(w), again = function (what) { find(q, what); };
      adReload = function (uid) { again(num && uid === Number(n) ? "已恢复" : ""); }; // 搜索显示着时撤销：重搜一遍（撤销的正是搜的那张才写「已恢复」）
      if (num) {
        box.innerHTML = '<p class="muted">找工单 #' + n + "…</p>";
        return api("tk=" + n).then(function (j) {
          if (my !== adLoadSeq || !document.getElementById("fb-list")) return; // 搜索已经清掉 / 换了词 / 离开了这一页
          if (j && j.error) { try { localStorage.removeItem("fbKey"); } catch (e) {} return login(rid, "口令失效或不对，请重新输入"); }
          if (j && j.t) {
            adMe = j.me || ""; adBoss = !!j.boss;
            box.innerHTML = qHead((done ? "✅ #" + n + " " + done + " · 现在在「" : "找到 #" + n + "，在「") + (ST[j.t.st] || ST["new"])[0] + "」栏") + card(j.t, false);
            bindQ(box); bindCards(box, function (cd, s, back) { if (back) adFocus = Number(n); again(back ? "已恢复" : s === "done" ? "已处理" : "已改好"); }); // 处理、恢复以后重新读这一张：状态、按钮跟着变（以前这张直接不见了）
            var c0 = box.querySelector(".fb-tk"); if (done) adActAt[Number(n)] = Date.now(); else flashTk(c0); return; // 刚处理完重读的：不再居中（按钮会挪到手指下面），0.8 秒内不收点击
          }
          box.innerHTML = qHead("没有找到工单 #" + n + (j && j.seq ? "（现在最新的是 #" + j.seq + "）" : "") + "。可能超过 180 天的已经清掉了");
          bindQ(box);
        }, function () { if (my !== adLoadSeq) return; box.innerHTML = qHead("读取失败，网络不好，再搜一次"); bindQ(box); });
      }
      box.innerHTML = '<p class="muted">搜索中…</p>';
      api("list=1").then(function (j) {
        if (my !== adLoadSeq || !document.getElementById("fb-list")) return; // 搜索已经清掉 / 换了词 / 离开了这一页
        if (j.error) { try { localStorage.removeItem("fbKey"); } catch (e) {} return login(rid, "口令失效或不对，请重新输入"); }
        adMe = j.me || ""; adBoss = !!j.boss;
        var l = (j.list || []).filter(function (t) { return isA ? String(t.a).indexOf(w) >= 0 : [t.txt, t.note, t.bot, t.tri && t.tri.topic, t.a].join(" ").toLowerCase().indexOf(w) >= 0; }).sort(function (x, y) { return y.id - x.id; });
        box.innerHTML = qHead("「" + esc(q) + "」找到 " + l.length + " 张" + (l.length > 50 ? "，只显示最新 50 张" : "") + " · 只搜最近 300 张，更早的请按编号搜") + l.slice(0, 50).map(function (t) { return card(t, false); }).join("");
        bindQ(box); bindCards(box, settle); bindBatchBar(box, "", function () { find(q); });
      }, function () { if (my !== adLoadSeq) return; box.innerHTML = qHead("读取失败，网络不好，再搜一次"); bindQ(box); });
    }
    var qgo = document.getElementById("fb-qgo"), qin = document.getElementById("fb-q");
    if (qgo) qgo.onclick = search;
    if (qin) qin.onkeydown = function (e) { if (e.key === "Enter") { e.preventDefault(); search(); } };
    // 📣 预言家中奖待认证（站长 2026-11-14）：中奖人交了 DeBox 宣告帖 → 这里点「通过」→ 机器人才发奖
    function says() {
      var sb = document.getElementById("fb-says"); if (!sb) return;
      var KN = { king: "贡献王", closest: "天眼通", second: "地灵通", jackpot: "神算子大奖", daily: "每日前三", week: "OTC 周榜", bonus: "创世分红" };
      var postTo = function (url, o) { o.key = key(); return fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(o) }).then(function (r) { return r.json(); }); };
      var post = function (o) { o.key = key(); return fetch("/api/oracle", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(o) }).then(function (r) { return r.json(); }); };
      // 🏆 周榜的奖（站长 2026-11-22 超过 100 DAI 的，2026-11-23 起所有上榜的）也要交宣传截图 / 视频、等这里点「通过」：和预言家的并在一起显示（周榜那边读不到不影响预言家）
      // 🎁 创世分红（站长 2026-12-01）：AI 没审过、转人工的截图也在这里看、点「通过」；AI 已通过还没发的也列出来，看到不对可以撤回
      Promise.all([post({ action: "says" }), postTo("/api/weekly", { action: "says" }).catch(function () { return null; }), postTo("/api/bonus", { action: "says" }).catch(function () { return null; })]).then(function (rs) {
        var j = rs[0], L = ((j && j.list) || []).concat((rs[1] && rs[1].list) || [], (rs[2] && rs[2].list) || []);
        // 那一大块挪到工单下面以后，上面只留一行提醒：有几笔、几笔已提交在等你审核；点一下滚过去
        var tp = document.getElementById("fb-says-tip");
        if (tp) {
          var wait = L.filter(function (x) { return x.has && !x.ok && x.st !== "bad"; }).length;
          tp.innerHTML = L.length ? '<button type="button" class="ghost fb-says-go">🏆 中奖待审核 ' + L.length + " 笔" + (wait ? "，其中 <b>" + wait + " 笔已提交、等你人工审核</b>" : "") + " · 在工单下面 ↓</button>" : "";
          var gb = tp.querySelector(".fb-says-go"); if (gb) gb.onclick = function () { try { window.scrollTo(0, Math.max(0, sb.getBoundingClientRect().top + window.pageYOffset - 70)); } catch (e) { sb.scrollIntoView(); } }; // 直接跳过去：平滑滚动在有的环境里不动
        }
        if (!L.length) { sb.innerHTML = ""; return; }
        sb.innerHTML = '<div class="fb-say"><b>🏆 中奖待审核 · 预言家 / 周榜 / 创世分红（' + L.length + ' 笔）</b><small>20 DAI 及以下提交资料自动秒通过；大额填好有效邀请昵称无异常自动放行，检测到异常或 ≥100 DAI 自动拦截转站长人工复核（未设主域名的钱包系统会自动暂停发奖）。</small>' + L.map(function (x, i) {
          var burnOk = x.bn >= x.need, rejTail = (x.rej || x.why) ? "（原因：" + esc(x.rej || x.why) + "）" : "";
          var autoTag = x.auto ? " ⚡ 自动秒通过" : "";
          var stT = x.src === "bonus" ? (x.ok ? "✅ 已通过" + autoTag + "，机器人马上发" : x.st === "bad" ? "❌ 已退回待客户修改" + rejTail : "🔎 拦截待人工复核")
            : x.ok ? (burnOk ? "✅ 已通过" + autoTag + "，机器人马上发" : "✅ 已通过" + autoTag + "，等他烧够名字（" + x.bn + "/" + x.need + "）")
            : x.st === "bad" ? "❌ 已退回待客户修改" + rejTail
            : x.has ? (burnOk ? "🔎 拦截待人工复核" : "🔎 已提交待复核，名字还没烧够（" + x.bn + "/" + x.need + "）")
            : burnOk ? "👥 名字烧够了，等他填资料提交" : "⏳ 等他烧名字（" + x.bn + "/" + x.need + "）和提交领奖资料";
          var anomCard = x.anom
            ? '<div class="fb-say-inv" style="border-color:#fca5a5;background:#fef2f2;color:#b91c1c"><b>⚠️ 异常拦截：</b><span>' + esc(x.anom) + "</span></div>"
            : "";
          var invCard = (x.dbx || x.inv)
            ? '<div class="fb-say-inv"><div><b>👤 本人 DeBox：</b><span>' + esc(x.dbx || "未填") + '</span></div><div><b>👥 邀请昵称：</b><span>' + esc(x.inv || "未填") + '</span></div><div><button type="button" class="ghost fb-say-cp" data-cp="' + i + '">📋 复制好友名单去群里搜</button></div></div>'
            : "";
          return '<div class="fb-say-r"><span><b>' + esc(x.name) + "</b> · " + esc(x.day) + " · " + (KN[x.kind] || esc(x.kind)) + " · <b>" + Number(x.amt).toLocaleString("en-US") + " DAI</b></span><span>" + stT + "</span>" +
            anomCard + invCard +
            (x.shots || x.video ? '<span class="fb-say-pv">' + (x.shots ? Array.apply(null, Array(x.shots)).map(function (_, n) { return '<button type="button" class="ghost" data-pv="' + i + '" data-n="' + n + '">🖼 看截图 ' + (n + 1) + "</button>"; }).join("") : "") + (x.video ? '<button type="button" class="ghost" data-pv="' + i + '" data-v="1">▶ 看视频</button>' : "") + "</span>" : "") +
            (x.say && /^https?:\/\//i.test(String(x.say).trim()) ? '<a href="' + esc(x.say) + '" target="_blank" rel="noopener">👉 打开他的 DeBox 宣告帖 ↗</a>' : "") +
            (!burnOk && x.src !== "week" ? '<button type="button" class="ghost" data-fix="' + i + '">🩹 他用别的钱包烧的？补认销毁</button>' : "") +
            (x.ok ? '<div class="fb-say-acts"><button type="button" class="ghost" data-i="' + i + '" data-ok="0">撤回通过</button></div>'
              : x.has ? '<div class="fb-say-acts"><button type="button" class="nm-go" data-i="' + i + '" data-ok="1">✅ 通过，发奖</button><button type="button" class="ghost vdg-del" data-rej="' + i + '">❌ 退回重填</button></div>'
              : burnOk ? '<small>他还没在网站提交名单。如果你已在二群亲眼核实他邀请满 3 人，也可以直接通过：</small><div class="fb-say-acts"><button type="button" class="ghost" data-i="' + i + '" data-ok="1">🖐 已核实邀请满 3 人，手动通过</button></div>' : "") + "</div>";
        }).join("") + "</div>";
        sb.querySelectorAll("button[data-cp]").forEach(function (bt) {
          bt.onclick = function () {
            var x = L[Number(bt.getAttribute("data-cp"))], txt = x.inv || x.dbx || "", old = bt.textContent;
            if (!txt) return;
            var done = function () { bt.textContent = "✅ 已复制名单"; setTimeout(function () { bt.textContent = old; }, 2000); };
            var fb = function () { try { var ta = document.createElement("textarea"); ta.value = txt; ta.setAttribute("readonly", ""); ta.style.cssText = "position:fixed;left:-999px;opacity:0"; document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove(); done(); } catch (e) {} };
            try { navigator.clipboard.writeText(txt).then(done, fb); } catch (e) { fb(); }
          };
        });
        sb.querySelectorAll("button[data-rej]").forEach(function (bt) {
          bt.onclick = function () {
            var x = L[Number(bt.getAttribute("data-rej"))];
            var why = (prompt("填写退回原因（会站内信通知客户修改重交）：\n" + x.name + " · " + x.amt + " DAI", "群里暂未核对满 3 位受邀好友，请核对好友群昵称后重新提交") || "").trim();
            if (!why) return;
            bt.disabled = true;
            (x.src === "week" ? postTo("/api/weekly", { action: "reject", id: x.id, why: why }) : x.src === "bonus" ? postTo("/api/bonus", { action: "reject", id: x.id, why: why }) : post({ action: "reject", id: x.id, why: why })).then(function (r) { if (r && r.error) alert(r.error); says(); }, function () { bt.disabled = false; });
          };
        });
        // 🖼 / ▶ 看凭证：口令走请求正文，拿回来的图 / 视频放进一个盖在页面上的浮层里（后台每 20 秒刷新，浮层不受影响）
        sb.querySelectorAll("button[data-pv]").forEach(function (bt) {
          bt.onclick = function () {
            var x = L[Number(bt.getAttribute("data-pv"))], isV = bt.getAttribute("data-v") === "1", old = bt.textContent;
            bt.disabled = true; bt.textContent = "读取中…";
            var done = function () { bt.disabled = false; bt.textContent = old; };
            fetch(x.src === "bonus" ? "/api/bonus" : "/api/oracle-proof", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(isV ? { action: "view", key: key(), id: x.id, video: 1 } : { action: "view", key: key(), id: x.id, n: Number(bt.getAttribute("data-n")) }) })
              .then(function (r) { if (isV && r.ok && !/json/.test(r.headers.get("content-type") || "")) return r.blob().then(function (b) { return { url: URL.createObjectURL(b) }; }); return r.json(); })
              .then(function (j) {
                done();
                if (!j || j.error) return alert((j && j.error) || "没读出来，请再点一次");
                var o = document.getElementById("fb-pvo"); if (o) o.remove();
                o = document.createElement("div"); o.id = "fb-pvo"; o.className = "fb-pvo";
                o.innerHTML = '<div class="fb-pvb"><div class="fb-pvh"><b>' + esc(x.name) + " · " + esc(x.day) + " · " + Number(x.amt).toLocaleString("en-US") + ' DAI</b><button type="button" class="ghost" id="fb-pvx">关闭</button></div>' + (isV ? '<video controls playsinline autoplay src="' + j.url + '"></video>' : '<img alt="领奖凭证截图" src="' + j.img + '">') + "</div>";
                document.body.appendChild(o);
                var close = function () { if (isV) { try { URL.revokeObjectURL(j.url); } catch (e) {} } o.remove(); };
                document.getElementById("fb-pvx").onclick = close; o.onclick = function (e) { if (e.target === o) close(); };
              }, function () { done(); alert("没读出来，网络不好，请再点一次"); });
          };
        });
        // 🩹 补认销毁：中奖人拿别的钱包把名字烧了，系统只认中奖钱包烧的。填上「烧名字的那个钱包」→ 先让服务器查一遍给你看 → 你确认 → 记到这笔奖上（奖仍然只发到中奖钱包）
        sb.querySelectorAll("button[data-fix]").forEach(function (bt) {
          bt.onclick = function () {
            var x = L[Number(bt.getAttribute("data-fix"))], from = (prompt("他是用哪个钱包烧的名字？把那个钱包地址贴进来（0x 开头）\n" + x.name + " · " + x.amt + " DAI") || "").trim();
            if (!from) return;
            bt.disabled = true;
            post({ action: "burnfix", id: x.id, from: from }).then(function (r) {
              if (!r || r.error) { bt.disabled = false; return alert((r && r.error) || "没查出来，请再点一次"); }
              var what = (r.hit || []).map(function (h) { return h.no ? "创世 #" + h.no : "名字"; }).join("、");
              if (!confirm("查到了：这个钱包在开奖后烧了 " + what + "。\n把它记到「" + x.name + " · " + x.amt + " DAI」这笔奖上？\n\n· 奖仍然只发到中奖的那个钱包\n· 记上去以后，这枚名字不能再抵别的奖\n· 记上去改不回来")) { bt.disabled = false; return; }
              return post({ action: "burnfix", id: x.id, from: from, go: 1 }).then(function (r2) { alert(r2 && r2.ok ? "记好了（" + r2.n + "/" + r2.need + "）。" + (r2.st === "ready" ? "机器人马上发奖。" : "他上传截图 / 视频、通过以后机器人发奖。") : (r2 && r2.error) || "没记上，请再点一次"); says(); });
            }).catch(function () { bt.disabled = false; alert("网络不好，请再点一次"); });
          };
        });
        sb.querySelectorAll("button[data-i]").forEach(function (bt) {
          bt.onclick = function () {
            var x = L[Number(bt.getAttribute("data-i"))], ok = bt.getAttribute("data-ok") === "1";
            if (ok && !confirm((x.has ? "确认已在 DeBox 二群核对满 3 位受邀好友并通过？" : "他还没在网站提交名单。\n确认你已在二群亲眼核实他邀请满 3 人进群？") + "\n" + x.name + " · " + x.amt + " DAI" + (x.inv ? "\n受邀好友：" + x.inv : "") + "\n通过后机器人会自动把奖金发给他，发出去收不回。")) return;
            bt.disabled = true;
            (x.src === "week" ? postTo("/api/weekly", { action: "approve", id: x.id, ok: ok }) : x.src === "bonus" ? postTo("/api/bonus", { action: "approve", id: x.id, ok: ok }) : post({ action: "approve", id: x.id, ok: ok })).then(function (r) { if (r.error) alert(r.error); says(); }, function () { bt.disabled = false; });
          };
        });
      }, function () {});
    }
    try { says(); } catch (e) {}
    function load(first) {
      var box = document.getElementById("fb-list"); if (!box) return clearInterval(adTimer);
      if (!first && box.querySelector("textarea:focus")) return; // 正在写回复：不刷新
      if (!first && document.hidden) return; // 页面在后台：不刷新（切回来马上刷新，见 adVis）
      if (!first && adQ) return; // 正在看搜索结果：不刷新（不然 20 秒后搜索结果被列表盖掉）
      if (!first && Object.keys(adArm).length) return; // 正在确认删除：先不刷新（刷新会把「保留 / 确认删除」冲掉）
      if (!first && Object.keys(adSel).length) return; // 正在勾选批量操作：先不刷新（免得勾选状态丢失）
      var bbar0 = document.getElementById("fb-batch"); if (bbar0 && ["new", "doing", "done", "skip"].indexOf(st) < 0) { bbar0.hidden = true; bbar0.innerHTML = ""; }
      var my = ++adLoadSeq, sentAt = Date.now(); // 所有栏共用一个请求序号：换栏 / 又刷新以后，晚到的旧结果一律不画（以前晚到的列表会改掉数据栏的高亮、开关）
      if (st === "stats") { // 📊 站长数据面板：成交、域名、装机、访问、收入、钱包
        if (!first) return; // 不用 20 秒刷新
        fetch("/api/admin-stats?key=" + encodeURIComponent(key())).then(function (r) { return r.json(); }).then(function (j) {
          if (my !== adLoadSeq) return;
          if (j.error && /口令/.test(j.error)) { try { localStorage.removeItem("fbKey"); } catch (e) {} return login(rid, "口令失效或不对，请重新输入"); }
          if (j.error) { box.innerHTML = '<p class="nm-bad">' + esc(j.error) + "</p>"; return; }
          (document.getElementById("fb-seg") || {}).innerHTML = /* 已离开工单页时不报错 */ ["new", "doing", "done", "skip", "del"].map(function (s) { return '<button type="button" data-s="' + s + '">' + ST[s][0] + "</button>"; }).join("") + '<button type="button" data-s="err">🐞 程序报错</button><button type="button" data-s="chat">💬 咨询</button><button type="button" data-s="kb">📚 知识</button><button type="button" data-s="stats" class="on">📊 数据</button>';
          document.querySelectorAll("#fb-seg button").forEach(function (b) { b.onclick = function () { admin(rid, b.getAttribute("data-s")); }; });
          try { box.innerHTML = statsHtml(j); } catch (e) { box.innerHTML = '<p class="nm-bad">面板渲染出错：' + esc(e.message) + "</p>"; }

        }).catch(function (e) { if (my !== adLoadSeq) return; box.innerHTML = '<p class="nm-bad">数据读取失败：' + esc(e.message || e) + '，<a href="#/feedback/admin/stats" data-reload>点这里重试</a></p>'; });
        box.innerHTML = '<p class="muted">读取中…</p>';
        return;
      }
      if (st === "kb") { // 📚 知识补充（站长 2026-11-15）：这里写一条，AI 客服（两个模型）1 分钟内就知道
        if (document.getElementById("kbx-t")) return; /* 已经画好了：后台每 20 秒自动刷新，这一栏不跟着重画，免得把正在打的字清掉 */
        var kbDraw = function (j) {
          if (!document.getElementById("fb-seg")) return; /* 已离开工单页 */
          if (j.error && /口令/.test(j.error)) { try { localStorage.removeItem("fbKey"); } catch (e) {} return login(rid, "口令失效或不对，请重新输入"); }
          var l = j.list || [];
          box.innerHTML = '<div class="fb-tk"><p><b>📚 给 AI 客服补一条知识</b></p><p class="muted">写一条，客服 1 分钟内就会按它回答（大陆 / 香港和其它地区的客服都读同一份）。和原来的知识有出入时，以这里为准。<b>只写能公开的事</b>：这里的每一句，客服都可能原样说给客户。</p>' +
            '<textarea id="kbx-t" rows="3" maxlength="300" placeholder="例如：11 月 20 日起，预言家改成晚上 8 点揭晓。"></textarea>' +
            '<p><button type="button" class="nm-go" id="kbx-add">➕ 加这一条</button> <span id="kbx-st" class="muted">' + (j.error ? '<b class="nm-bad">' + esc(j.error) + "</b>" : "最多 " + (j.max || 40) + " 条，每条 " + (j.len || 300) + " 字；现在 " + l.length + " 条") + "</span></p></div>" +
            (l.length ? l.map(function (x) { return '<div class="fb-tk lv2"><div class="fb-tkh"><small class="muted">' + tm(x.t) + '</small> <button type="button" class="ghost" data-kbdel="' + x.t + '" style="float:right;padding:2px 10px">删除</button></div><p class="fb-txt">' + esc(x.text) + "</p></div>"; }).join("") : '<p class="muted">还没有补充。过时的记得删掉，免得客服拿旧话回答。</p>');
          var send = function (o) { o.key = key(); var s3 = document.getElementById("kbx-st"); if (s3) s3.textContent = "保存中…"; return fetch("/api/kb", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(o) }).then(function (r) { return r.json(); }).then(function (r) { if (r.error) { var s4 = document.getElementById("kbx-st"); if (s4) s4.innerHTML = '<b class="nm-bad">' + esc(r.error) + "</b>"; return; } kbDraw(r); }, function () { var s5 = document.getElementById("kbx-st"); if (s5) s5.innerHTML = '<b class="nm-bad">没保存上，网络不好，再点一次</b>'; }); };
          var ab = document.getElementById("kbx-add"); if (ab) ab.onclick = function () { var t = document.getElementById("kbx-t"); if (t && t.value.trim()) send({ add: t.value }); };
          box.querySelectorAll("[data-kbdel]").forEach(function (b) { b.onclick = function () { if (confirm("删掉这一条？客服就不再按它回答了。")) send({ del: b.getAttribute("data-kbdel") }); }; });
        };
        fetch("/api/kb?key=" + encodeURIComponent(key())).then(function (r) { return r.json(); }).then(function (j) { if (my === adLoadSeq) kbDraw(j); }).catch(function () { if (my === adLoadSeq) box.innerHTML = '<p class="muted">读取失败</p>'; });
        (document.getElementById("fb-seg") || {}).innerHTML = ["new", "doing", "done", "skip", "del"].map(function (s) { return '<button type="button" data-s="' + s + '">' + ST[s][0] + "</button>"; }).join("") + '<button type="button" data-s="err">🐞 程序报错</button><button type="button" data-s="chat">💬 咨询</button><button type="button" data-s="kb" class="on">📚 知识</button><button type="button" data-s="stats">📊 数据</button>';
        document.querySelectorAll("#fb-seg button").forEach(function (b) { b.onclick = function () { admin(rid, b.getAttribute("data-s")); }; });
        return;
      }
      if (st === "chat") { // 💬 客户和机器人的对话记录：客户都在问什么，按关键词统计
        fetch("/api/chat-log?key=" + encodeURIComponent(key())).then(function (r) { return r.json(); }).then(function (j) {
          if (my !== adLoadSeq) return;
          if (j.error) { try { localStorage.removeItem("fbKey"); } catch (e) {} return login(rid, "口令失效或不对，请重新输入"); }
          var l = j.list || [], KW = ["挂单", "撤单", "成交", "订单", "看不到", "域名", "主名字", "会员", "预言家", "奖池", "借贷", "钱包", "连接", "到账", "手续费", "App", "网址", "打不开", "价格", "卡牌", "扫单", "Gas", "转账", "退回", "报错", "人工"];
          var cnt = {}; l.forEach(function (x) { KW.forEach(function (k) { if ((x.q || "").toLowerCase().indexOf(k.toLowerCase()) >= 0) cnt[k] = (cnt[k] || 0) + 1; }); });
          var top = Object.keys(cnt).sort(function (a, b) { return cnt[b] - cnt[a]; }).slice(0, 15);
          var day0 = Date.now() - 86400e3, today = l.filter(function (x) { return x.t > day0; }).length, human = l.filter(function (x) { return x.h; }).length;
          box.innerHTML = '<div class="ad-tiles"><div class="ad-tile"><small>最近 24 小时咨询</small><b>' + today + ' 条</b></div><div class="ad-tile"><small>记录总数</small><b>' + l.length + ' 条</b><span>最多留 400 条</span></div><div class="ad-tile' + (human ? " warn" : "") + '"><small>点了「找人工」</small><b>' + human + ' 次</b></div></div>' +
            (top.length ? '<p class="muted">客户最常问（按关键词）：' + top.map(function (k) { return "<b>" + esc(k) + "</b> " + cnt[k]; }).join(" · ") + "</p>" : "") +
            (l.length ? l.slice(0, 150).map(function (x) { return '<div class="fb-tk lv' + (x.h ? "1" : "2") + '"><div class="fb-tkh"><small class="muted">' + tm(x.t) + " · " + esc(x.page || "/") + (x.c ? " · " + esc(x.c) : "") + (isAddr(x.w) ? ' · <a href="#/scan/' + esc(x.w) + '" target="_blank" rel="noopener">' + esc(x.w.slice(0, 6) + "…" + x.w.slice(-4)) + "</a>" : " · 没连钱包") + (x.h ? ' · <b style="color:#c6454a">要找人工</b>' : "") + '</small></div><div class="fb-bub me"><small>客户问</small>' + esc(x.q) + '</div>' + (x.a ? '<div class="fb-bub bot"><small>🤖 机器人答</small>' + esc(x.a) + "</div>" : "") + "</div>"; }).join("") : '<p class="muted">还没有咨询记录（从上线这功能起开始记）</p>');
          (document.getElementById("fb-seg") || {}).innerHTML = /* 已离开工单页时不报错 */ ["new", "doing", "done", "skip", "del"].map(function (s) { return '<button type="button" data-s="' + s + '">' + ST[s][0] + "</button>"; }).join("") + '<button type="button" data-s="err">🐞 程序报错</button><button type="button" data-s="chat" class="on">💬 咨询</button><button type="button" data-s="kb">📚 知识</button><button type="button" data-s="stats">📊 数据</button>';
          document.querySelectorAll("#fb-seg button").forEach(function (b) { b.onclick = function () { admin(rid, b.getAttribute("data-s")); }; });
        }).catch(function () { box.innerHTML = '<p class="muted">读取失败</p>'; });
        return;
      }
      if (st === "err") { // 前端自动上报的程序错误（客户看到英文报错时我们这边同步有记录）
        fetch("/api/err", { headers: { "x-key": key() } }).then(function (r) { return r.json(); }).then(function (j) {
          if (my !== adLoadSeq) return;
          if (j.error) { try { localStorage.removeItem("fbKey"); } catch (e) {} return login(rid, "口令失效或不对，请重新输入"); }
          var l = j.list || [];
          box.innerHTML = l.length ? l.map(function (x) { return '<div class="fb-tk lv2"><div class="fb-tkh"><b>' + esc(x.p || "") + '</b> <small class="muted">' + tm(x.t) + (x.n > 1 ? " · " + x.n + " 次" : "") + (x.v ? " · v" + esc(x.v) : "") + '</small></div><p class="fb-txt mono">' + esc(x.m) + '</p><p class="muted" style="font-size:11.5px">' + esc(x.ua) + "</p></div>"; }).join("") : '<p class="muted">没有程序报错 🎉</p>';
          (document.getElementById("fb-seg") || {}).innerHTML = /* 已离开工单页时不报错 */ ["new", "doing", "done", "skip", "del"].map(function (s) { return '<button type="button" data-s="' + s + '">' + ST[s][0] + "</button>"; }).join("") + '<button type="button" data-s="err" class="on">🐞 程序报错</button><button type="button" data-s="chat">💬 咨询</button><button type="button" data-s="kb">📚 知识</button><button type="button" data-s="stats">📊 数据</button>';
          document.querySelectorAll("#fb-seg button").forEach(function (b) { b.onclick = function () { admin(rid, b.getAttribute("data-s")); }; });
        }).catch(function () { box.innerHTML = '<p class="muted">读取失败</p>'; });
        return;
      }
      api("list=1&st=" + st).then(function (j) {
        if (my !== adLoadSeq || !document.getElementById("fb-list")) return; // 晚到的旧结果：后面又刷新过、换成了搜索结果，或者已经离开这一页
        if (j.error) { try { localStorage.removeItem("fbKey"); } catch (e) {} return login(rid, "口令失效或不对，请重新输入"); }
        var c = j.cnt || {}, maxId = (j.list || []).reduce(function (x, t) { return Math.max(x, t.id); }, 0);
        if (adSeen !== null && st === "new" && maxId > adSeen) { beep(); var nw = document.getElementById("fb-nw"); if (nw) nw.innerHTML = '<span class="fb-new">🔔 新工单</span>'; }
        if (st === "new") adSeen = Math.max(adSeen || 0, maxId);
        (document.getElementById("fb-seg") || {}).innerHTML = /* 已离开工单页时不报错 */ ["new", "doing", "done", "skip", "del"].map(function (s) { return '<button type="button" data-s="' + s + '"' + (s === st ? ' class="on"' : "") + ">" + ST[s][0] + " " + (c[s] || 0) + "</button>"; }).join("") + '<button type="button" data-s="err"' + (st === "err" ? ' class="on"' : "") + '>🐞 程序报错</button><button type="button" data-s="chat">💬 咨询</button><button type="button" data-s="kb">📚 知识</button><button type="button" data-s="stats">📊 数据</button>';
        document.querySelectorAll("#fb-seg button").forEach(function (b) { b.onclick = function () { admin(rid, b.getAttribute("data-s")); }; });
        adMe = j.me || ""; adBoss = !!j.boss; // 签名的钱包：认「我提交的」工单（只有这些能删）
        var bin = st === "del", keep = function (t) { var g = adGoneAt[t.id]; if (bin || !g) return true; if (g > sentAt) return false; delete adGoneAt[t.id]; return true; }; // 请求在删除之后发出却还带着它：已经在别处（我的反馈进度、别的设备、站长）恢复了，「刚删除的」里也去掉 // 刚删掉的：这次读到的就算还是删之前的样子（请求在删之前发出），也不画回列表——上方「刚删除的」里有它
        var all = (j.list || []).filter(keep), mineBin = all.filter(function (t) { return bin && t.a === adMe; });
        adOwn = (j.own || []).filter(keep);
        var only = adOnly && !!adMe, l = !only ? all : bin ? mineBin : adOwn; // 回收站栏：只看自己删掉的那几张（别的栏：自己提交的、各栏都算）
        paintTools(function () { adOnly = !adOnly; try { localStorage.setItem("fb:only", adOnly ? "1" : "0"); } catch (e) {} adQ = ""; var qi = document.getElementById("fb-q"); if (qi) qi.value = ""; load(true); }, bin ? mineBin.length : adOwn.length); // 正看着搜索结果时切开关：退出搜索、回到列表（不然 adQ 还在，20 秒自动刷新一直停着）
        adReload = function () { load(true); };
        if (adQ) { adQ = ""; var qx = document.getElementById("fb-q"); if (qx) qx.value = ""; } // 列表画出来了就不再处在搜索状态（不然 20 秒刷新一直停着）
        box.innerHTML = (only ? '<p class="fb-msg">' + (bin ? "只看你提交的、在回收站里的工单" : "只看你提交的工单（各栏都算，回收站里的不算）") + "</p>" : "") +
          (l.length ? l.map(function (t) { return card(t, false); }).join("") : '<p class="muted">' + (only ? (bin ? "回收站里没有你提交的工单" : "最近 300 张工单里没有你提交的") : "没有" + ST[st][0] + "的工单 🎉") + "</p>") +
          '<p class="fb-note300">列表只装最近 300 张工单，更早的用上面的框按编号搜</p>';
        bindCards(box, settle);
        bindBatchBar(box, st, function () { load(true); });
        paintGone();
        if (!j.me) box.insertAdjacentHTML("beforeend", '<p class="muted fb-privtip">💡 如需删除自己提交的工单，先在 <a href="#/inbox">📬 收件箱</a> 用自己的钱包登录一次再回来（别人的工单可标「无效」）。</p>');
      }, function () { if (my === adLoadSeq) box.innerHTML = '<p class="muted">读取失败</p>'; });
    }
    load(true);
    adTimer = setInterval(function () { if (!A.isCurrent(rid)) return clearInterval(adTimer); load(false); }, 20000);
    adVis = function () { if (!A.isCurrent(rid) || !/feedback\/admin/.test(location.hash)) { adVis = null; return; } load(false); pendingPoll(); }; // 切回这个标签：马上刷新列表和铃铛
  }
  function one(rid, id, hold) { // hold：刚处理 / 恢复完重画的，0.8 秒内不收点击（防连点）
    A.app.innerHTML = '<section class="card fb-one"><div class="fb-nav"><a href="#/feedback/admin">← 全部工单</a><span class="muted" id="fb-left"></span></div><div id="fb-1"><p class="muted">读取中…</p></div></section>';
    api("list=1").then(function (j) {
      var box = document.getElementById("fb-1"); if (!box || !A.isCurrent(rid)) return; // 读的时候已经回到列表 / 换了一张：什么都不动（以前晚到的结果会把列表页「撤销」以后要重画的改成这一张，还会报错）
      if (j.error) { try { localStorage.removeItem("fbKey"); } catch (e) {} return login(rid, "口令失效或不对，请重新输入"); }
      adMe = j.me || ""; adBoss = !!j.boss; adReload = function () { one(rid, id, true); };
      var l = j.list || [], t = l.filter(function (x) { return x.id === id; })[0];
      var todo = l.filter(function (x) { return x.st !== "done"; }).sort(function (a, b) { return a.id - b.id; });
      var left = document.getElementById("fb-left"); if (left) left.textContent = "还有 " + todo.length + " 张没处理完";
      var show = function (t) {
        if (!document.getElementById("fb-1") || !A.isCurrent(rid)) return; // 已经离开这一页
        box.innerHTML = card(t, true);
        if (hold || (adNextAt && Date.now() - adNextAt < 5000)) { adActAt[id] = Date.now(); adNextAt = 0; } // 刚处理 / 恢复完重画的、上一张处理完自动跳过来的：1.5 秒内不收点击（防连点）
        bindCards(box, function (cd, s, back) {
          if (back || s === "undo") adFocus = id; // 恢复以后焦点放回这一张
          if (s === "del" || s === "undo" || back) return one(rid, id, true); // 删除 / 从回收站恢复以后整张重画：按钮跟着变（恢复不算「已处理」，不跳下一张）
          if (s !== "done") { var tg = cd.querySelector(".fb-stt"); if (tg) tg.textContent = ST[s][0]; return; }
          var ta = cd.querySelector("textarea"), sent = !!(ta && ta.value.trim()), next = todo.filter(function (x) { return x.id !== id; })[0];
          box.innerHTML = '<p class="fb-st ok">✅ #' + id + (sent ? " 已处理，回复已发给客户" : " 已标「已解决」（没写回复）") + "</p>" + (next ? '<p class="muted">正在打开下一张 #' + next.id + "…</p>" : '<p class="muted">全部处理完了 🎉</p><a href="#/feedback/admin">← 回到工单列表</a>');
          if (next) { adNextAt = Date.now(); setTimeout(function () { location.hash = "#/feedback/admin/" + next.id; }, 900); }
        });
        box.querySelectorAll("[data-ref]").forEach(function (b) { b.click(); }); // 单张打开时，客户引用的前一张自动展开（站长 2026-11-28：要看前面那张是什么）
      };
      if (t) return show(t);
      // 列表里没有（很久以前的、回收站里的）：按编号直接读
      api("tk=" + id).then(function (j2) { if (!A.isCurrent(rid) || !document.getElementById("fb-1")) return; if (j2 && j2.t) show(j2.t); else box.innerHTML = '<p class="muted">找不到工单 #' + id + "</p>"; }, function () { if (A.isCurrent(rid) && document.getElementById("fb-1")) box.innerHTML = '<p class="muted">找不到工单 #' + id + "（网络不好，刷新再试）</p>"; });
    });
  }
  A.pages.feedback = page;
})();
