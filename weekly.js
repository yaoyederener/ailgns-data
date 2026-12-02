// 🏆 OTC 手续费周榜 #/weekly（站长 2026-11-15 定，试运行，入口在 ☰ 更多 → 交易）
// 大白话：这周谁在本站 OTC 付的手续费多，谁就排前面；前 10 名按占比分「奖金钱包」里实际有的钱。规则在 lib/weekly.js，这里只负责画。
// 秒开：先画手机里上次存的，再去 /api/weekly 取新的。
(function () {
  "use strict";
  var A = window.AIL, CACHE = "ailgns-weekly-cache-v1";
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function dai(v) { return Number(v || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function dayCn(d) { var p = String(d || "").split("-"); return p.length === 3 ? Number(p[1]) + "月" + Number(p[2]) + "日" : ""; }
  function pct(s) { var v = (s || 0) * 100; return (v >= 10 ? v.toFixed(0) : v.toFixed(1)) + "%"; }
  function left(ms) { var h = Math.max(0, Math.floor((ms - Date.now()) / 3600e3)); return h >= 24 ? Math.floor(h / 24) + " 天 " + (h % 24) + " 小时" : h + " 小时"; }
  function addrBox(a) { return '<div class="wkb-addr"><small>奖池托管地址（链上公开，点地址能看每一笔进出）</small><a href="#/scan/' + esc(a) + '">' + esc(a) + '</a><button type="button" class="wkb-cp" data-cp="' + esc(a) + '">复制</button></div>'; }
  var bindCopy = function (root) { /* 「复制」按钮：钱包 App 不让复制就换老办法，再不行提示长按 */
    Array.prototype.forEach.call(root.querySelectorAll(".wkb-cp"), function (b) {
      b.onclick = function () {
        var t = b.getAttribute("data-cp") || "", done = function () { b.textContent = "已复制"; };
        var old = function () { try { var x = document.createElement("textarea"); x.value = t; x.setAttribute("readonly", ""); x.style.cssText = "position:fixed;left:-999px;top:0;opacity:0"; document.body.appendChild(x); x.select(); var ok = document.execCommand("copy"); x.remove(); b.textContent = ok ? "已复制" : "请长按地址复制"; } catch (e) { b.textContent = "请长按地址复制"; } };
        try { navigator.clipboard.writeText(t).then(done, old); } catch (e) { old(); }
      };
    });
  };
  var ST = { wait: "⏳ 等烧创世名", say: "📣 等上传宣传截图", review: "🔎 凭证已交，等认证", ready: "🕐 机器人待发", sending: "🕐 发放中", paid: "✅ 已到账", forfeit: "已放弃" };
  // 📣 站长 2026-11-22：分到超过 100 DAI 的奖，除了烧 1 枚创世名，还要上传宣传截图 / 视频；传上来像样就自动通过、机器人直接发，异常的才由团队在工单后台手动通过（站长当晚定）。
  // 上传和预言家领奖用同一个接口（/api/oracle-proof，不用签名、不用连钱包：凭证只给团队看，奖只发到上榜的钱包，别人乱传领不走）。
  var DEBOX_GROUP = "https://m.debox.pro/group?id=pnydd9dc&code=xh7jo4gp";
  // 截图先压小再传（最长边 1400、JPEG 0.75）：feedback.js 的 shrinkImg 一模一样的副本。
  // ⚠️ 2026-11-30：安卓 WebView 偶尔画不上、压出一张纯白图（工单 #451 #546 #563）。画完先看是不是纯白，是就换条路子再画；
  //   还白、原图解得开又不太大就原样交原图（服务器 oracle-proof 每张上限 1.2e6 字）；都不行就请客户重截一张，不再交白图
  function wkShrink(file) {
    var side = 1400, q = 0.75, rawMax = 1.15e6;
    function paint(src, w, h, s) {
      var k = Math.min(1, s / Math.max(w, h)), c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
      var g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(src, 0, 0, c.width, c.height);
      try {
        var t = document.createElement("canvas"); t.width = 40; t.height = 80;
        var tg = t.getContext("2d"); tg.drawImage(c, 0, 0, 40, 80);
        var d = tg.getImageData(0, 0, 40, 80).data, i = 0;
        while (i < d.length && d[i] > 249 && d[i + 1] > 249 && d[i + 2] > 249 && d[i + 3] > 249) i += 4;
        if (i >= d.length) return "";
      } catch (e) { /* 看不了就当画上了 */ }
      var u = c.toDataURL("image/jpeg", q);
      return /^data:image\/(jpeg|png|webp);base64,/.test(u) && u.length > 200 ? u : "";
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
              if (!broke && /^data:image\/(jpeg|png|webp);base64,/.test(raw) && raw.length <= rawMax) return ok(raw);
              bad(new Error("这张截图没读出来（变成了一张白图），请重新截一张图再选；还不行就换一张"));
            }, function () { bad(new Error("这张图片打不开，请换一张")); });
        };
        im.onerror = function () { bad(new Error("这张图片打不开，请换一张")); };
        im.src = raw;
      };
      r.onerror = function () { bad(new Error("这张图片读不出来，请换一张")); };
      r.readAsDataURL(file);
    });
  }
  function upBox(x, i, min) { // 发放记录里「要交凭证、还没通过」的那一行下面的上传块
    if (!x.say || x.say.ok || (x.st !== "wait" && x.st !== "say" && x.st !== "review")) return "";
    var pst = "，再把我们的宣传海报发到你的 DeBox 朋友圈，把这条朋友圈截个图传到这里"; // 🖼 站长 2026-11-30：说完还要在 DeBox 朋友圈发我们的海报，截这条朋友圈上传；没发海报的不发奖（以前是「发群里时带上一张」）
    var tail = (x.say.has ? "" : '<p class="or-stp-warn">⚠️ 一定要在朋友圈发我们的海报：截图里看不到海报的，不发奖。</p><div class="pst-box" data-pst hidden></div><a class="wkb-upg" href="#/posters">🖼 下面没有海报？到宣传海报页去存</a>') + '<a class="wkb-upg" href="' + DEBOX_GROUP + '" target="_blank" rel="noopener">👉 打开 DeBox 的 Ailgns OTC2群（新群）↗</a>' +
      '<label class="nm-go wkb-upb up-lb"><input type="file" class="wkb-upf up-ov" data-i="' + i + '" accept="image/*"><span>' + (x.say.has ? "🔁 重新上传截图" : "📷 上传截图") + '</span></label>' +
      '<div class="up-alt"><label class="up-alt-btn"><input type="file" class="wkb-upf up-ov" data-i="' + i + '"><span>🎬 传视频 / 点不动用备用通道</span></label></div>' +
      '<p class="wkb-ups" data-i="' + i + '"></p><div class="or-say-nf" data-i="' + i + '" hidden></div></li>';
    // 📊 站长 2026-11-30 选方案 B：最上面一条进度，交完一眼看到「已收到」（样式和预言家领奖卡同一套 .or-prg）
    var pi = function (k, label, st, sub) { return '<div class="or-prg-i' + (st ? " " + st : "") + '"><b>' + (st === "ok" ? "✓" : k) + "</b><span>" + label + "</span><em>" + sub + "</em></div>"; };
    var has = !!x.say.has, burnt = x.st !== "wait", n = 0;
    var bar = '<div class="or-prg">' + (x.burn === false ? "" : pi(++n, "销毁名字", burnt ? "ok" : "now", burnt ? "已完成" : "还没烧")) +
      pi(++n, "截图", has ? "ok" : burnt ? "now" : "", has ? "已收到" : "还没收到") +
      pi(++n, "发奖", has && burnt ? "wait" : "", has ? (x.st === "review" ? "等团队看" : burnt ? "机器人发" : "名字烧够后发") : burnt || x.burn === false ? "传上来就发" : "前两步做完") + "</div>";
    if (x.burn === false) return '<li class="wkb-upl"><p>这笔不用销毁创世名，领奖一共两步。这一行是你的话，照着做：</p>' + bar + // 50 DAI 及以下（站长 2026-11-23）
      '<ol class="wkb-stp"><li class="' + (x.say.has ? "done" : "now") + '">第一步：到 DeBox 的 AiLGNS 群里说一声自己上了周榜' + pst + (x.say.has ? " ✅ 已上传" : " 👉 现在做这一步") + "</li>" +
      "<li>第二步：传上来机器人就自动发（看不清的，团队再看一眼）</li></ol>" + tail;
    return '<li class="wkb-upl"><p>这笔超过 ' + min + " DAI，领奖一共三步，三步都做完才发奖。这一行是你的话，照着做：</p>" + bar +
      '<ol class="wkb-stp"><li class="' + (x.st === "wait" ? "now" : "done") + '">第一步：销毁 1 枚创世名' + (x.st === "wait" ? " 👉 现在做这一步" : " ✅ 已完成") + "</li>" +
      '<li class="' + (x.say.has ? "done" : x.st === "wait" ? "" : "now") + '">第二步：到 DeBox 的 AiLGNS 群里说一声自己上了周榜' + pst + (x.say.has ? " ✅ 已上传" : x.st === "wait" ? "" : " 👉 现在做这一步") + "</li>" +
      "<li>第三步：传上来机器人就自动发（看不清的，团队再看一眼）</li></ol>" +
      (x.st === "wait" ? '<a class="nm-go wkb-upb" href="#/genesis">🔥 去销毁名字</a>' : "") + tail;
  }
  // 📭 选了图却没交回网页（站长 2026-11-30，和 oracle.js 同一个办法）：点了上传 → 回到这一页 → 2.5 秒还没收到文件，就明说没交上去，给两条能走通的路
  var upPend = null;
  function upBack(soft) { // 页面重新可见 / 拿回焦点后等 4 秒；只是手指碰了页面等 7 秒（和 oracle.js 一样）
    var p = upPend; if (!p || Date.now() - p.t < 1500) return;
    var due = Date.now() + (soft === true ? 7000 : 4000);
    if (p.k && p.due <= due) return;
    clearTimeout(p.k); p.due = due; p.k = setTimeout(function () { if (upPend === p) { upPend = null; p.show(); } }, due - Date.now());
  }
  if (!window.__wkUpBack) {
    window.__wkUpBack = 1;
    window.addEventListener("focus", function () { upBack(); }); document.addEventListener("visibilitychange", function () { if (!document.hidden) upBack(); });
    document.addEventListener("touchstart", function () { upBack(true); }, { passive: true }); document.addEventListener("pointerdown", function () { upBack(true); }, true);
  }
  function nfHtml() {
    return "<b>❌ 没收到你选的图片，还没交上去</b><p>如果你已经选了图片，说明这个钱包 App 没把图片交给网页（有些手机上的钱包会这样），不用反复试。换个办法：</p>" +
      '<ol><li>复制下面的周榜链接，打开手机自带的浏览器，粘贴打开，点自己的名字跳到那一行，再上传。不用连钱包。<br><button type="button" class="or-say-cp">📋 复制周榜链接</button><input class="or-say-lk" readonly hidden></li>' +
      "<li>在群里说过上了周榜就行：团队在群里看到你的消息，会直接帮你点「通过」（一般当天）。</li></ol>";
  }
  function bindUp(root, pays, reload) {
    if (A.posterBox && root.querySelector("[data-pst]")) A.posterBox(root); // 🖼 领奖那一步的宣传海报
    var busyMap = {};
    var vidMime = function (f) {
      var t = String((f && f.type) || "").split(";")[0].trim().toLowerCase();
      if (/^video\/(mp4|quicktime|webm|x-m4v|3gpp)$/.test(t)) return t;
      var nm = String((f && f.name) || "").toLowerCase();
      if (/\.mov$/.test(nm)) return "video/quicktime";
      if (/\.webm$/.test(nm)) return "video/webm";
      if (/\.m4v$/.test(nm)) return "video/x-m4v";
      if (/\.3gp$/.test(nm)) return "video/3gpp";
      return "video/mp4";
    };
    Array.prototype.forEach.call(root.querySelectorAll(".wkb-upf"), function (fi) {
      var idx = fi.getAttribute("data-i"), x = pays[Number(idx)];
      var say = function (t, bad) { var el = root.querySelector('.wkb-ups[data-i="' + idx + '"]'); if (el) { el.textContent = t; el.className = "wkb-ups" + (bad ? " bad" : bad === 0 ? " tip" : ""); } };
      var HELP2 = "在 DeBox 群里说一声自己中奖了、朋友圈发我们的海报，团队看到会手动通过。";
      var nf = root.querySelector('.or-say-nf[data-i="' + idx + '"]');
      var nfHide = function () { if (nf) { nf.hidden = true; nf.innerHTML = ""; } };
      var nfShow = function () {
        if (!nf || !document.contains(nf) || busyMap[idx]) return;
        if (x && x.say && x.say.has) { nf.innerHTML = "<b>这次没选到新图片</b><p>之前交的凭证还在，不用再传。</p>"; nf.hidden = false; return; } // 已经交过：多半是自己退出了相册
        say(""); nf.innerHTML = nfHtml(); nf.hidden = false;
        var b = nf.querySelector(".or-say-cp"), lk = nf.querySelector(".or-say-lk"), url = location.origin + "/#/weekly/claim"; // 现成的领奖深链：打开就滚到「🎁 中奖了在这里领奖」
        b.onclick = function () {
          var ok = function () { b.textContent = "✅ 已复制，去手机浏览器里粘贴打开"; };
          var hand = function () { lk.value = url; lk.hidden = false; try { lk.focus(); lk.select(); if (document.execCommand && document.execCommand("copy")) return ok(); } catch (e) { /* 老办法也不行 */ } b.textContent = "长按下面的链接，选「全选」再复制"; };
          (navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(url) : Promise.reject(0)).then(ok, hand);
        };
      };
      fi.onclick = function (e) { if (busyMap[idx]) { e.preventDefault(); return; } nfHide(); say("选好以后回到这一页，这里会显示上传进度。如果选完回来这里一直没变化，是这个钱包 App 没把图片交给网页。不用反复试：" + HELP2, 0); upPend = { t: Date.now(), fi: fi, show: nfShow }; };
      fi.onchange = function () {
        if (upPend && upPend.fi === fi) { clearTimeout(upPend.k); upPend = null; }
        nfHide();
        var files = [].slice.call(fi.files || []);
        var isRaw = function (f) { var t = String(f.type || "").toLowerCase(); return !t || t === "application/octet-stream"; };
        var isImg = function (f) { return /^image\//.test(f.type) || (isRaw(f) && /\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i.test(f.name || "")); };
        var isVid = function (f) { return /^video\//.test(f.type) || (isRaw(f) && /\.(mp4|mov|m4v|webm|3gp|mkv)$/i.test(f.name || "")); };
        var imgs = files.filter(isImg).slice(0, 3), vid = files.filter(isVid)[0];
        if (!imgs.length && !vid) imgs = files.filter(isRaw).slice(0, 3);
        var done = function () { busyMap[idx] = false; try { fi.value = ""; } catch (e) { /* 清不掉也不要紧 */ } };
        if (!x) { done(); return; }
        if (!imgs.length && !vid) { done(); return say(files.length ? "选的不是图片或视频，请再选一次" : "没选到图片或视频，请再选一次；还不行就" + HELP2, true); }
        if (vid && vid.size > 20 * 1024 * 1024) { done(); return say("这段视频有 " + Math.round(vid.size / 1048576) + "MB，太大了（最多 20MB）。请录短一点（20 秒以内），或者改传截图", true); }
        var jsonOf = function (r) { return r.json().catch(function () { return { error: "服务器没回正常的数据，请过几秒再试" }; }); };
        var within = function (p, ms, msg) { return new Promise(function (ok, bad) { var t = setTimeout(function () { bad(new Error(msg)); }, ms); p.then(function (v) { clearTimeout(t); ok(v); }, function (e) { clearTimeout(t); bad(e); }); }); };
        var step = Promise.resolve(), lastSt = "", sent = 0; busyMap[idx] = true;
        // 一张一张接住（2026-11-30，和 oracle.js 一样）：有一张读不出来别的照常交；一张都读不出来、又选了视频，就只传视频；都没有才报错
        if (imgs.length) step = step.then(function () { say("收到 " + imgs.length + " 张截图，正在处理…"); return within(Promise.all(imgs.map(function (f) { return wkShrink(f).then(null, function (e) { return { e: e }; }); })), 30000, "图片处理不动（可能太大了），请换成手机截图再试"); })
          .then(function (rs) {
            var us = rs.filter(function (u) { return typeof u === "string"; });
            if (!us.length) { if (vid) return null; throw rs.length > 1 ? new Error("选的 " + rs.length + " 张截图都没读出来（变成了白图或打不开），请重新截图再选") : (rs[0].e || new Error("这张图片读不出来，请换一张")); }
            sent = us.length;
            say("正在上传 " + us.length + " 张截图，请别关页面…"); return within(fetch("/api/oracle-proof", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "shots", a: x.a, id: x.id, imgs: us }) }).then(jsonOf), 90000, "传了一分半钟还没传完，网络太慢，请换个网络再试");
          })
          .then(function (j) { if (!j) return; if (j.error) throw new Error(j.error); lastSt = j.st; });
        if (vid) step = step.then(function () { return sent ? new Promise(function (ok) { setTimeout(ok, 9000); say("截图已交，马上接着上传视频，请别关页面…"); }) : null; })
          .then(function () { say("正在上传视频（" + Math.max(1, Math.round(vid.size / 1048576)) + "MB），网慢要等一会儿，请别关页面…"); return within(fetch("/api/oracle-proof?video=1&id=" + encodeURIComponent(x.id) + "&a=" + x.a, { method: "POST", headers: { "content-type": vidMime(vid) }, body: vid }).then(jsonOf), 240000, "视频传了 4 分钟还没传完，网络太慢。请改传截图"); })
          .then(function (j) { if (j.error) throw new Error(j.error); lastSt = j.st; });
        step.then(function () { done(); say(lastSt === "ready" ? "✅ 交上去了，已自动通过，机器人几分钟内发奖" : lastSt === "wait" ? "✅ 交上去了。销毁 1 枚创世名以后，机器人自动发奖" : "✅ 交上去了，等团队看一眼（一般当天）"); if (reload) setTimeout(reload, 1500); },
          function (e) { done(); say("没交上：" + ((e && e.message) || "网络不好，请再试一次") + "。再试一次；还不行就" + HELP2, true); });
      };
    });
  }

  function row(x, i, showAmt) {
    return '<li><i class="wkb-no' + (i < 3 ? " top" : "") + '">' + (i + 1) + '</i><div class="wkb-who"><b data-a="' + esc(x.a) + '">' + esc(x.name) + "</b><small>付手续费 " + dai(x.fee) + " DAI · 占 " + pct(x.share) + "</small></div>" +
      (showAmt ? '<em class="num">' + (x.amt > 0 ? "≈ " + dai(x.amt) : "—") + "<small>DAI</small></em>" : "") + "</li>";
  }
  // 上期中奖名单的一行（站长 2026-11-23）：每个人后面标领没领，还没领的整行标黄
  function lastRow(x, i, pay) {
    var st = pay ? pay.st : "", due = st === "wait" || st === "say";
    var tag = !pay ? "" : st === "paid" ? '<span class="wkb-lt ok">✅ 已发</span>'
      : due ? '<span class="wkb-lt due">⏰ 还没领' + (pay.due > Date.now() ? " · 还剩 " + left(pay.due) : "") + "</span>"
      : st === "forfeit" ? '<span class="wkb-lt off">已放弃</span>'
      : '<span class="wkb-lt">' + (st === "review" ? "🔎 审核中" : "🕐 发放中") + "</span>";
    return "<li" + (due ? ' class="wkb-due"' : "") + '><i class="wkb-no' + (i < 3 ? " top" : "") + '">' + (i + 1) + '</i><div class="wkb-who"><b data-a="' + esc(x.a) + '">' + esc(x.name) + "</b><small>付手续费 " + dai(x.fee) + " DAI · 占 " + pct(x.share) + "</small>" + tag + "</div>" +
      '<em class="num">' + (x.amt > 0 ? "≈ " + dai(x.amt) : "—") + "<small>DAI</small></em></li>";
  }
  function draw(d, state, reload) {
    if (!d) { A.app.innerHTML = '<section class="card"><p class="muted">' + (state === "fail" ? "读取失败，请稍后刷新再试。" : "读取中…") + "</p></section>"; return; }
    var p = d.pool, canPay = d.on && !d.pre && p && p.avail != null, html = "";
    if (d.demo) html += '<p class="wkb-demo">👀 这是预览站，下面全是<b>示例数据</b>，只为看页面长什么样。</p>';
    /* 🎁 领奖入口（站长 2026-11-24：「客户找不到领奖的地方」）：有人中了奖还没领，就在最上面放一张黄卡，点名字 / 点大按钮直接滑到「发放记录」里那一行（上传按钮就在那一行下面） */
    var due = [];
    (d.pays || []).forEach(function (x, pi) { if ((x.st === "wait" || x.st === "say") && x.due > Date.now()) due.push({ x: x, i: pi }); });
    if (due.length) html += '<section class="card wkb-claim" id="wkb-claim"><h2>🎁 中奖了在这里领奖</h2><p class="wkb-clp">还有 <b>' + due.length + "</b> 位没领。点自己的名字，直接跳到领奖的地方照着做。<b>过期算放弃</b></p>" +
      '<div class="wkb-clc">' + due.map(function (o) { return '<button type="button" class="wkb-clb" data-go="' + o.i + '"><b>' + esc(o.x.name) + "</b><small>" + dai(o.x.amt) + " DAI · 还剩 " + left(o.x.due) + "</small></button>"; }).join("") + "</div>" +
      '<button type="button" class="nm-go wkb-clgo" data-go="' + due[0].i + '">👉 我要领奖</button></section>';
    html += '<section class="card wkb-hero"><div class="wkb-tag">🏆 OTC 手续费周榜 · 试运行</div>' +
      (canPay ? '<div class="wkb-big"><b class="num">' + dai(p.avail) + '</b><small>DAI</small></div><div class="wkb-cap">奖金钱包里现在能分的钱 · 有多少分多少</div>'
        : '<div class="wkb-big wkb-soon"><b>' + (d.on && d.pre ? dayCn(d.rules.from) + "开始" : "准备中") + '</b></div><div class="wkb-cap">' + (d.on && d.pre ? "从这一周起，前 " + d.rules.top + " 名开始分奖金钱包里的钱" : "奖金钱包开放后，这里显示钱包里能分的钱") + "</div>") +
      /* 站长 2026-11-16：一长串托管地址不显示了，换成和荣耀榜一样的「查看奖池钱包」按钮（进账本能看每一笔进出、能复制地址） */
      (p && p.a ? '<a class="or-pwal" href="#/scan/' + esc(p.a) + '">🏦 查看奖池钱包 ›</a>' : "") +
      '<div class="wkb-week">本周：' + dayCn(d.cyc) + " – " + dayCn(d.to) + " · 周日 24 点截止，周一结算" + (d.endAt > Date.now() ? "（还剩 " + left(d.endAt) + "）" : "") + "</div>" +
      (canPay && p.owed > 0 ? '<div class="wkb-owed">钱包里另有 ' + dai(p.owed) + " DAI 是前几周已经分出去、等领奖的，不算进本周</div>" : "") + "</section>";
    html += '<section class="card"><div class="card-head"><h2>📋 本周榜单</h2><span class="muted">前 ' + d.rules.top + " 名分钱</span></div>" +
      (d.top && d.top.length ? '<ol class="wkb-list">' + d.top.map(function (x, i) { return row(x, i, canPay); }).join("") + "</ol>" : '<p class="muted">本周还没有人上榜，第一笔吃单就是第一名。</p>') +
      '<p class="muted wkb-tip">' + (canPay ? "金额跟着成交和钱包余额实时变，<b>以周一结算那一刻为准</b>，不承诺金额。发的是 <b>AiLGNS</b>。" : "现在只显示排名，开始计奖后这里会显示每人预计分多少。") + "</p>" +
      '<a class="wkb-cta" href="#/otc">💱 去 OTC 吃一单，手续费直接计入 ›</a></section>';
    html += '<section class="card"><div class="card-head"><h2>📖 怎么算</h2></div><ul class="wkb-rules">' +
      "<li><b>排什么</b><span>每周一到周日（北京时间），你在本站 OTC <b>吃单付的手续费</b>加起来，从高到低排。挂单被别人吃不付手续费，不算。</span></li>" +
      "<li><b>谁能分</b><span>前 " + d.rules.top + " 名。钱包要先设好 .ailgns 主名字才上榜，没设的跳过、名额顺延。</span></li>" +
      "<li><b>分多少</b><span>周一结算那一刻，奖金钱包里<b>有多少就分多少</b>，按前 " + d.rules.top + " 名各自手续费的占比分。钱是团队手动转进去的，<b>不承诺金额，也可能是 0</b>。</span></li>" +
      "<li><b>怎么领</b><span>结算后 " + d.rules.burnDays + " 天内，到 DeBox 的 AiLGNS 群里说一声自己上了周榜，把截图或视频传到本页「发放记录」里自己那一行，传上来后机器人自动发到你的钱包，不用申请；看不清的，团队再看一眼。</span></li>" +
      "<li><b>超过 " + (d.rules.burnMin || 50) + " DAI</b><span>分到超过 " + (d.rules.burnMin || 50) + " DAI 的，还要在结算后 " + d.rules.burnDays + " 天内先到「🔥 创世域名销毁」页销毁 1 枚创世名。" + (d.rules.burnMin || 50) + " DAI 及以下的不用销毁。</span></li>" +
      "<li><b>到账记得晒</b><span>奖金到账后，记得把到账截图或视频发到 DeBox 的 AiLGNS 群里晒一晒，让更多人看到周榜是真发奖。自愿的，不发也不影响领奖。</span></li>" +
      "<li><b>发什么</b><span>发 <b>AiLGNS</b>：机器人用你分到的这笔 DAI，在本站 OTC 按当时最便宜的卖价买成 AiLGNS 转给你，买到多少发多少。分到不足 1 DAI 的买不了币，不发，留到下周。</span></li>" +
      "<li><b>没领的</b><span>" + d.rules.burnDays + " 天内没做算放弃：超过 " + (d.rules.burnMin || 50) + " DAI 的看有没有销毁创世名，" + (d.rules.burnMin || 50) + " DAI 及以下的看有没有上传。这笔钱留在奖金钱包里，滚到下一周。</span></li>" +
      '</ul><a class="wkb-cta wkb-cta2" href="#/genesis">🔥 超过 50 DAI 的去销毁创世名 ›</a><p class="muted wkb-tip">📐 试运行期间规则可能调整，以本页为准。</p></section>';
    if (d.last && d.last.top && d.last.top.length) {
      var lp = {}, lowe = 0;
      (d.pays || []).forEach(function (y) { if (y.cyc === d.last.cyc) lp[String(y.a).toLowerCase()] = y; });
      d.last.top.forEach(function (x) { var y = lp[String(x.a).toLowerCase()]; if (y && (y.st === "wait" || y.st === "say")) lowe++; });
      html += '<section class="card"><div class="card-head"><h2>🗓 上期中奖名单</h2><span class="muted">' + dayCn(d.last.cyc) + " – " + dayCn(d.last.to) + " · 共分 " + dai(d.last.avail) + ' DAI</span></div>' +
        (lowe ? '<p class="wkb-lowe">⏰ 还有 ' + lowe + " 人没领。标黄的请到下面「发放记录」里自己那一行照着做，过期算放弃。</p>" : "") + '<ol class="wkb-list">' +
        d.last.top.map(function (x, i) { return lastRow(x, i, lp[String(x.a).toLowerCase()]); }).join("") + "</ol></section>";
    }
    if (d.pays && d.pays.length) {
      html += '<section class="card"><div class="card-head"><h2>💸 发放记录</h2></div><ul class="wkb-pays">' + d.pays.map(function (x, pi) {
        var s = ST[x.st] || x.st, more = x.st === "wait" || (x.st === "say" && x.burn === false) ? " · 还剩 " + left(x.due) : "";
        return '<li id="wkb-p' + pi + '"><div><b data-a="' + esc(x.a) + '">' + esc(x.name) + "</b><small>" + dayCn(x.cyc) + " 那一周 · " + dai(x.amt) + " DAI" + (x.ail > 0 ? " → " + Number(x.ail).toFixed(4) + " AiLGNS" : "") + more + '</small></div><span class="wkb-st ' + esc(x.st) + '">' + (x.st === "paid" && x.tx ? '<a href="#/scan/' + esc(x.a) + '">' + s + " ›</a>" : s) + "</span></li>" + upBox(x, pi, d.rules.burnMin || 50);
      }).join("") + "</ul></section>";
    }
    A.app.innerHTML = html;
    try { // 领奖入口：滑到发放记录里那一行，闪一下
      var goRow = function (i) { var li = document.getElementById("wkb-p" + i); if (!li) return; li.scrollIntoView({ block: "start" }); /* 不用平滑滚动：页面很长，有的钱包浏览器平滑滚动滚不到位 */ li.classList.add("wkb-flash"); setTimeout(function () { li.classList.remove("wkb-flash"); }, 2600); };
      Array.prototype.forEach.call(A.app.querySelectorAll("[data-go]"), function (b) { b.onclick = function () { goRow(b.getAttribute("data-go")); }; });
      if (/^#\/weekly\/claim/.test(location.hash) && due.length && !draw.went) { draw.went = 1; setTimeout(function () { var c = document.getElementById("wkb-claim"); if (c) c.scrollIntoView({ block: "start" }); }, 60); }
    } catch (e) { /* 入口挂不上不影响看榜，往下滑照样能领 */ }
    try { bindCopy(A.app); } catch (e) { /* 复制按钮挂不上不影响看榜 */ }
    try { if (d.pays && d.pays.length) bindUp(A.app, d.pays, reload); } catch (e) { /* 上传按钮挂不上不影响看榜 */ }
    try { if (A.credFill) A.credFill(A.app); } catch (e) { /* 信誉标志挂不上不影响看榜 */ }
  }
  A.pages.weekly = function (id) {
    var st = null;
    try { st = JSON.parse(localStorage.getItem(CACHE)); } catch (e) { st = null; }
    if (!st || !st.rules) st = null;
    var load = function () {
      A.getJSON("/api/weekly").then(function (d) {
        if (!d || !d.rules) throw new Error("bad");
        try { localStorage.setItem(CACHE, JSON.stringify(d)); } catch (e) { /* 存不下就算了 */ }
        if (A.isCurrent(id)) draw(d, "done", load);
      }).catch(function () { if (A.isCurrent(id)) draw(st, st ? "done" : "fail", load); });
    };
    draw(st, "loading", load);
    load();
  };
})();
