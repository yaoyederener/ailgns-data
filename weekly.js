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
  var ST = { wait: "⏳ 等烧创世名", say: "👥 待填邀3人名单", bad: "❌ 审核退回，请修改", review: "🔎 人工审核中", ready: "🕐 机器人待发", sending: "🕐 发放中", paid: "✅ 已到账", forfeit: "已放弃" };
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
  function upBox(x, i, min) { // 发放记录里「要交邀请 3 人进群名单、还没通过」的那一行下面的领奖引导块
    if (!x.say || x.say.ok || (x.st !== "wait" && x.st !== "say" && x.st !== "bad" && x.st !== "review")) return "";
    var rejBad = x.st === "bad";
    var inRev = !rejBad && (x.st === "review" || !!x.say.rv);
    var aiBox = rejBad
      ? '<div class="inv3-ai bad"><b>❌ 上次提交暂未通过审核，请核对修改后重新提交</b>' + esc(x.say.rej || (x.say.ai && x.say.ai.why) || "群里暂未核对满 3 位受邀好友，请核对好友群昵称后重新提交") + "</div>"
      : inRev
        ? '<div class="inv3-ai rv"><b>🔎 已提交，等待站长人工审核</b>申请已收到，一般当天核对完成，通过后机器人自动发奖。如需修改好友名单或补充截图，可在下方重新提交。' + ((x.say.dbx || x.say.inv) ? '<div class="inv3-subd">👤 本人 DeBox：<b>' + esc(x.say.dbx || "未填") + "</b><br>👥 邀请好友：<b>" + esc(x.say.inv || "未填") + "</b></div>" : "") + "</div>"
        : "";
    var pi = function (k, label, st, sub) { return '<div class="or-prg-i' + (st ? " " + st : "") + '"><b>' + (st === "ok" ? "✓" : k) + "</b><span>" + label + "</span><em>" + sub + "</em></div>"; };
    var burnt = x.st !== "wait", n = 0;
    var bar = '<div class="or-prg">' + (x.burn === false ? "" : pi(++n, "销毁名字", burnt ? "ok" : "now", burnt ? "已完成" : "还没烧")) +
      pi(++n, "邀3人进二群", inRev ? "wait" : burnt ? "now" : "", inRev ? "人工审核中" : rejBad ? "已退回，请修改" : "待填好友名单") +
      pi(++n, "审核通过发奖", "", inRev ? "审核通过就发" : burnt || x.burn === false ? "核对通过就发" : "前两步做完") + "</div>";
    var tail = (A.claimPriHtml ? A.claimPriHtml(("pri" in x) ? x.pri : null) : "") + aiBox +
      '<div class="inv3-ban"><span class="inv3-tag">🎯 领奖条件 · 必做</span><b>必须设置主域名 + 加入 DeBox「Ailgns OTC2群」并填好邀请昵称</b><p>领奖钱包须保持已设置 .ailgns 主名字；填好你和邀请人/好友群昵称提交后，20 DAI 及以下秒通过、大额无异常自动放行，异常将转人工复核。</p></div>' +
      (A.inviteGroupHtml ? A.inviteGroupHtml() : '<a class="wkb-upg" href="' + DEBOX_GROUP + '" target="_blank" rel="noopener">👉 打开 DeBox 的 Ailgns OTC2群 ↗</a>') +
      '<div class="pst-box" data-pst hidden></div><a class="wkb-upg" href="#/posters">🖼 查看全部带 DeBox 二群二维码的宣传海报 ›</a>' +
      '<div class="inv3-guide"><b>⚡ 20 DAI 及以下提交即秒通过！（大额无异常同样自动放行）</b><ul>' +
      '<li>✅ 加入 <b>DeBox「Ailgns OTC2群」</b>（提醒好友进群前改名「志愿者+名字」），<b>不用找群内入群截图</b>。</li>' +
      '<li>✅ 填好下方你的 DeBox 昵称和邀请人/好友群昵称提交：<b>20 DAI 及以下小额秒通过</b>自动发奖；大额无异常自动放行，有异常自动转人工复核。</li>' +
      '<li>📎 聊天/邀请截图为<b>选传（0～5 张）</b>，不传图也可以直接提交。</li></ul></div>' +
      '<div class="inv3-form">' +
        '<label class="inv3-f"><span>我的 DeBox 昵称 <em>*</em></span><input type="text" class="wkb-dbx" data-i="' + i + '" maxlength="64" autocomplete="off" placeholder="例：志愿者+小张" value="' + esc(x.say.dbx || "") + '"></label>' +
        '<label class="inv3-f"><span>邀请好友 / 邀请人 DeBox 昵称 <em>*</em></span><textarea class="wkb-inv" data-i="' + i + '" rows="2" maxlength="200" placeholder="小额填邀请人昵称或好友昵称；大额填3位好友（逗号隔开，例：志愿者+张三、志愿者+李四、志愿者+王五）">' + esc(x.say.inv || "") + '</textarea></label>' +
      '</div>' +
      '<label class="nm-go wkb-upb inv3-up-add up-lb"><input type="file" class="wkb-upf up-ov" data-i="' + i + '" accept="image/*"><span class="wkb-add-txt" data-i="' + i + '">📎 选传：添加邀请/聊天截图（可不传 · 0 / 5）</span></label>' +
      '<div class="up-alt"><label class="up-alt-btn"><input type="file" class="wkb-upf up-ov" data-i="' + i + '"><span>🎬 选传视频 / 点不动用备用相册通道</span></label></div>' +
      '<div class="inv3-ths" data-i="' + i + '"></div>' +
      '<button type="button" class="inv3-go wkb-upgo" data-i="' + i + '">📨 提交资料（20 DAI 及以下秒通过）</button>' +
      '<p class="wkb-ups" data-i="' + i + '"></p><div class="or-say-nf" data-i="' + i + '" hidden></div></li>';
    if (x.burn === false) return '<li class="wkb-upl"><p>这笔不用销毁创世名，领奖一共两步。这一行是你的话，照着做：</p>' + bar +
      '<ol class="wkb-stp"><li class="' + (inRev ? "done" : "now") + '">第一步：填好你和邀请人/好友的 DeBox 群昵称提交（截图选传，20 DAI 及以下秒通过）' + (inRev ? " 🔎 人工复核中" : " 👉 现在做这一步") + "</li>" +
      "<li>第二步：审核通过后机器人自动发 AiLGNS</li></ol>" + tail;
    return '<li class="wkb-upl"><p>这笔超过 ' + min + " DAI，领奖一共三步，必须邀请满 3 人进二群且烧完名字才发奖。这一行是你的话，照着做：</p>" + bar +
      '<ol class="wkb-stp"><li class="' + (x.st === "wait" ? "now" : "done") + '">第一步：销毁 1 枚创世名' + (x.st === "wait" ? " 👉 现在做这一步" : " ✅ 已完成") + "</li>" +
      '<li class="' + (inRev ? "done" : x.st === "wait" ? "" : "now") + '">第二步：成功邀请 3 位好友加入 DeBox「Ailgns OTC2群」，填好你和 3 位好友的群昵称提交（截图选传）' + (inRev ? " 🔎 人工审核中" : x.st === "wait" ? "" : " 👉 现在做这一步") + "</li>" +
      "<li>第三步：站长人工核对通过后机器人自动发 AiLGNS</li></ol>" +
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
      '<ol><li>先点上方<b>「备用相册通道」</b>试一次。</li><li>若仍收不到图，复制下面的周榜链接，打开手机自带浏览器（或 OKX 钱包）粘贴打开，点自己的名字跳到那一行再上传（不用连钱包）：<br><button type="button" class="or-say-cp">📋 复制周榜链接</button><input class="or-say-lk" readonly hidden></li></ol>';
  }
  function bindUp(root, pays, reload) {
    if (A.posterBox && root.querySelector("[data-pst]")) A.posterBox(root);
    if (A.inviteGroupBind) A.inviteGroupBind(root);
    var busyMap = {}, queues = {};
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
    var jsonOf = function (r) { return r.json().catch(function () { return { error: "服务器没回正常的数据，请过几秒再试" }; }); };
    var within = function (p, ms, msg) { return new Promise(function (ok, bad) { var t = setTimeout(function () { bad(new Error(msg)); }, ms); p.then(function (v) { clearTimeout(t); ok(v); }, function (e) { clearTimeout(t); bad(e); }); }); };
    function paintQueue(idx) {
      var q = queues[idx] || [];
      var box = root.querySelector('.inv3-ths[data-i="' + idx + '"]');
      var addTxt = root.querySelector('.wkb-add-txt[data-i="' + idx + '"]');
      var goBtn = root.querySelector('.wkb-upgo[data-i="' + idx + '"]');
      if (addTxt) addTxt.textContent = q.length >= 5 ? "📎 已满 5 张选传截图（可点缩略图 × 移除）" : "📎 选传：添加邀请/聊天截图（可不传 · " + q.length + " / 5）";
      if (goBtn) { goBtn.disabled = !!busyMap[idx]; goBtn.textContent = q.length ? "📨 提交资料（附 " + q.length + " 张截图）" : "📨 提交资料（20 DAI 及以下秒通过）"; }
      if (!box) return;
      box.innerHTML = q.map(function (src, k) {
        return '<div class="inv3-th"><img src="' + src + '" alt="补充截图 ' + (k + 1) + '"><button type="button" data-qrm="' + k + '" aria-label="移除截图">✕</button></div>';
      }).join("");
      Array.prototype.forEach.call(box.querySelectorAll("[data-qrm]"), function (b) {
        b.onclick = function () { if (busyMap[idx]) return; q.splice(Number(b.getAttribute("data-qrm")), 1); paintQueue(idx); };
      });
    }
    Array.prototype.forEach.call(root.querySelectorAll(".wkb-upf"), function (fi) {
      var idx = fi.getAttribute("data-i"), x = pays[Number(idx)];
      queues[idx] = queues[idx] || [];
      var say = function (t, bad) { var el = root.querySelector('.wkb-ups[data-i="' + idx + '"]'); if (el) { el.textContent = t; el.className = "wkb-ups" + (bad ? " bad" : bad === 0 ? " tip" : ""); } };
      var HELP2 = "点上方「备用相册通道」或复制周榜链接到手机自带浏览器打开上传。";
      var nf = root.querySelector('.or-say-nf[data-i="' + idx + '"]');
      var nfHide = function () { if (nf) { nf.hidden = true; nf.innerHTML = ""; } };
      var nfShow = function () {
        if (!nf || !document.contains(nf) || busyMap[idx] || (queues[idx] || []).length) return;
        say(""); nf.innerHTML = nfHtml(); nf.hidden = false;
        var b = nf.querySelector(".or-say-cp"), lk = nf.querySelector(".or-say-lk"), url = location.origin + "/#/weekly/claim";
        b.onclick = function () {
          var ok = function () { b.textContent = "✅ 已复制，去手机浏览器里粘贴打开"; };
          var hand = function () { lk.value = url; lk.hidden = false; try { lk.focus(); lk.select(); if (document.execCommand && document.execCommand("copy")) return ok(); } catch (e) {} b.textContent = "长按下面的链接，选「全选」再复制"; };
          (navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(url) : Promise.reject(0)).then(ok, hand);
        };
      };
      fi.onclick = function (e) {
        if (busyMap[idx]) { e.preventDefault(); return; }
        if ((queues[idx] || []).length >= 5 && fi.getAttribute("accept")) { e.preventDefault(); say("最多添加 5 张截图，可先点缩略图 × 移除再选", true); return; }
        nfHide();
        say("选好后回到这一页会显示缩略图；截图为选传，填好上方昵称后点紫色按钮直接提交人工审核。", 0);
        upPend = { t: Date.now(), fi: fi, show: nfShow };
      };
      fi.onchange = function () {
        if (upPend && upPend.fi === fi) { clearTimeout(upPend.k); upPend = null; }
        nfHide();
        var files = [].slice.call(fi.files || []);
        var isRaw = function (f) { var t = String(f.type || "").toLowerCase(); return !t || t === "application/octet-stream"; };
        var isImg = function (f) { return /^image\//.test(f.type) || (isRaw(f) && /\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i.test(f.name || "")); };
        var isVid = function (f) { return /^video\//.test(f.type) || (isRaw(f) && /\.(mp4|mov|m4v|webm|3gp|mkv)$/i.test(f.name || "")); };
        var imgs = files.filter(isImg), vid = files.filter(isVid)[0];
        if (!imgs.length && !vid) imgs = files.filter(isRaw);
        var clearInp = function () { try { fi.value = ""; } catch (e) {} };
        if (!x) { clearInp(); return; }
        if (!imgs.length && !vid) { clearInp(); return say(files.length ? "选的不是图片或视频，请再选一次" : "没选到图片或视频，请再选一次；还不行请" + HELP2, true); }
        if (vid && !imgs.length) {
          if (vid.size > 20 * 1024 * 1024) { clearInp(); return say("这段视频有 " + Math.round(vid.size / 1048576) + "MB，太大了（最多 20MB）。请录短一点（20 秒以内），或者改传截图", true); }
          var dbxInV = root.querySelector('.wkb-dbx[data-i="' + idx + '"]'), invInV = root.querySelector('.wkb-inv[data-i="' + idx + '"]');
          var vqs = "&dbx=" + encodeURIComponent(((dbxInV && dbxInV.value) || "").trim()) + "&inv=" + encodeURIComponent(((invInV && invInV.value) || "").trim());
          busyMap[idx] = true; paintQueue(idx);
          say("正在上传视频（" + Math.max(1, Math.round(vid.size / 1048576)) + "MB），请别关页面…");
          within(fetch("/api/oracle-proof?video=1&id=" + encodeURIComponent(x.id) + "&a=" + x.a + vqs, { method: "POST", headers: { "content-type": vidMime(vid) }, body: vid }).then(jsonOf), 240000, "视频传了 4 分钟还没传完，网络太慢。请改传截图或直接文字提交")
            .then(function (j) {
              busyMap[idx] = false; clearInp(); paintQueue(idx);
              if (j.error) throw new Error(j.error);
              say(j.auto ? "⚡ 视频已上传并秒通过！机器人将自动把 AiLGNS 发到你的钱包！" : "✅ 视频已上传，已转站长人工审核（一般当天处理）");
              if (reload) setTimeout(reload, 1500);
            }).catch(function (e) {
              busyMap[idx] = false; clearInp(); paintQueue(idx);
              say("没交上：" + ((e && e.message) || "网络不好，请再试一次"), true);
            });
          return;
        }
        var room = 5 - (queues[idx] || []).length;
        if (room <= 0) { clearInp(); return say("最多添加 5 张截图，可先删掉一张再选", true); }
        imgs = imgs.slice(0, room);
        busyMap[idx] = true; paintQueue(idx);
        say("正在处理选中的 " + imgs.length + " 张截图…");
        within(Promise.all(imgs.map(function (f) { return wkShrink(f).then(null, function (e) { return { e: e }; }); })), 30000, "图片处理不动（可能太大了），请换成手机截图再试")
          .then(function (rs) {
            busyMap[idx] = false; clearInp();
            var us = rs.filter(function (u) { return typeof u === "string"; });
            if (!us.length) {
              paintQueue(idx);
              return say(((rs[0] && rs[0].e && rs[0].e.message) || "这张截图没读出来，请重新截一张再选"), true);
            }
            queues[idx] = (queues[idx] || []).concat(us).slice(0, 5);
            paintQueue(idx);
            say("已附加 " + queues[idx].length + " 张截图。填好上方昵称后，点下方紫色按钮提交人工审核！", 0);
          }).catch(function (e) {
            busyMap[idx] = false; clearInp(); paintQueue(idx);
            say((e && e.message) || "处理图片失败，请换一张重试", true);
          });
      };
    });
    Array.prototype.forEach.call(root.querySelectorAll(".wkb-upgo"), function (btn) {
      var idx = btn.getAttribute("data-i"), x = pays[Number(idx)];
      btn.onclick = function () {
        var q = (queues[idx] || []).slice();
        var dbxIn = root.querySelector('.wkb-dbx[data-i="' + idx + '"]'), invIn = root.querySelector('.wkb-inv[data-i="' + idx + '"]');
        var dbx = ((dbxIn && dbxIn.value) || "").trim(), inv = ((invIn && invIn.value) || "").trim();
        var say = function (t, bad) { var el = root.querySelector('.wkb-ups[data-i="' + idx + '"]'); if (el) { el.textContent = t; el.className = "wkb-ups" + (bad ? " bad" : bad === 0 ? " tip" : ""); } };
        if (busyMap[idx] || !x) return;
        if (dbx.length < 2) { if (dbxIn) dbxIn.focus(); return say("请填写你本人的 DeBox 昵称（至少 2 个字）", true); }
        if (inv.length < 2) { if (invIn) invIn.focus(); return say("请填写邀请好友或邀请人的 DeBox 群昵称（至少 2 个字）", true); }
        busyMap[idx] = true; paintQueue(idx);
        say("📨 正在提交并核验领奖资料，请稍候…", 0);
        within(fetch("/api/oracle-proof", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "shots", a: x.a, id: x.id, dbx: dbx, inv: inv, imgs: q }) }).then(jsonOf), 60000, "提交超时（网络较慢），请稍后刷新页面查看结果")
          .then(function (j) {
            busyMap[idx] = false;
            if (j.error) throw new Error(j.error);
            queues[idx] = []; paintQueue(idx);
            say(j.auto
              ? (j.st === "ready" ? "⚡ 资料已秒通过！机器人几分钟内自动把 AiLGNS 发到你的钱包！" : "⚡ 资料已秒通过！完成销毁名字后机器人立即自动发奖！")
              : "🔎 已提交，大额复核已进入站长人工审核（一般当天处理），通过后自动发奖！");
            if (reload) setTimeout(reload, 1200);
          }).catch(function (e) {
            busyMap[idx] = false; paintQueue(idx);
            say("提交失败：" + ((e && e.message) || "网络不好，请再试一次"), true);
          });
      };
    });
  }

  function row(x, i, showAmt) {
    return '<li><i class="wkb-no' + (i < 3 ? " top" : "") + '">' + (i + 1) + '</i><div class="wkb-who"><b data-a="' + esc(x.a) + '">' + esc(x.name) + "</b><small>付手续费 " + dai(x.fee) + " DAI · 占 " + pct(x.share) + "</small></div>" +
      (showAmt ? '<em class="num">' + (x.amt > 0 ? "≈ " + dai(x.amt) : "—") + "<small>DAI</small></em>" : "") + "</li>";
  }
  // 上期中奖名单的一行（站长 2026-11-23）：每个人后面标领没领，还没领的整行标黄
  function lastRow(x, i, pay) {
    var st = pay ? pay.st : "", due = st === "wait" || st === "say" || st === "bad";
    var tag = !pay ? "" : st === "paid" ? '<span class="wkb-lt ok">✅ 已发</span>'
      : due ? '<span class="wkb-lt due">⏰ 还没领' + (pay.due > Date.now() ? " · 还剩 " + left(pay.due) : "") + "</span>"
      : st === "forfeit" ? '<span class="wkb-lt off">已放弃</span>'
      : '<span class="wkb-lt">' + (st === "review" ? "🔎 审核中" : "🕐 发放中") + "</span>";
    return "<li" + (due ? ' class="wkb-due"' : "") + '><i class="wkb-no' + (i < 3 ? " top" : "") + '">' + (i + 1) + '</i><div class="wkb-who"><b data-a="' + esc(x.a) + '">' + esc(x.name) + "</b><small>付手续费 " + dai(x.fee) + " DAI · 占 " + pct(x.share) + "</small>" + tag + "</div>" +
      '<em class="num">' + (x.amt > 0 ? "≈ " + dai(x.amt) : "—") + "<small>DAI</small></em></li>";
  }
  function draw(d, state, reload) {
    var html = '<section class="card wkb-hero"><div class="wkb-tag">📢 活动升级公告 · 原周榜奖金已停办</div>' +
      '<h2 style="margin:10px 0 8px">🏆 OTC 手续费周榜已停办并升级合并</h2>' +
      '<p class="muted" style="line-height:1.7">为集中奖金力度并覆盖更多生态用户，原「周榜奖金」「创世域名签到分红」「免费空投」三项旧活动已正式停办，未发放奖金余额已统一归集，全面升级为全新统一奖池<b>「🎲 幸运随机空投」</b>（30% 锦鲤大奖 + 70% 随机幸运普照，极简两步自动发 AiLGNS）。</p>' +
      '<p class="muted" style="line-height:1.7;margin-top:8px">原「🔮 每日预言家」猜价赢大奖池照常运行！</p>' +
      '<div style="display:flex;flex-wrap:wrap;gap:10px;margin-top:14px"><a class="nm-go" href="#/lucky">🎲 前往全新幸运随机空投 ›</a><a class="wkb-cta" href="#/oracle" style="margin:0">🔮 前往每日预言家 ›</a></div></section>';
    var paid = (d && Array.isArray(d.pays) ? d.pays : []).filter(function (x) { return x && x.st === "paid"; });
    if (paid.length) {
      html += '<section class="card"><div class="card-head"><h2>📜 历史已发放记录（归档）</h2><span class="muted">共 ' + paid.length + ' 笔</span></div><ul class="wkb-pays">' + paid.map(function (x) {
        return '<li><div><b data-a="' + esc(x.a) + '">' + esc(x.name) + "</b><small>" + dayCn(x.cyc) + " 那一周 · " + dai(x.amt) + " DAI" + (x.ail > 0 ? " → " + Number(x.ail).toFixed(4) + " AiLGNS" : "") + '</small></div><span class="wkb-st paid">' + (x.tx ? '<a href="#/scan/' + esc(x.a) + '">✅ 已到账 ›</a>' : "✅ 已到账") + "</span></li>";
      }).join("") + "</ul></section>";
    }
    A.app.innerHTML = html;
    try { if (A.fillNames) A.fillNames(A.app); } catch (e) {}
    return;
    if (!d) { A.app.innerHTML = '<section class="card"><p class="muted">' + (state === "fail" ? "读取失败，请稍后刷新再试。" : "读取中…") + "</p></section>"; return; }
    var p = d.pool, canPay = d.on && !d.pre && p && p.avail != null, html = "";
    if (d.demo) html += '<p class="wkb-demo">👀 这是预览站，下面全是<b>示例数据</b>，只为看页面长什么样。</p>';
    /* 🎁 领奖入口 */
    var due = [];
    (d.pays || []).forEach(function (x, pi) { if ((x.st === "wait" || x.st === "say" || x.st === "bad") && x.due > Date.now()) due.push({ x: x, i: pi }); });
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
      "<li><b>怎么领（必设主域名 + 必邀 3 人进二群）</b><span>结算后 " + d.rules.burnDays + " 天内，中奖钱包必须保持已设置<b>主域名（.ailgns 主名字）</b>并<b>成功邀请 3 位好友加入 DeBox「Ailgns OTC2群」</b>（可保存本页带二群二维码的海报发给好友引流，提醒好友进群前改名「志愿者+名字」），再在本页「发放记录」里自己那一行填写你和 3 位好友的 DeBox 群昵称提交人工审核（截图选传）。站长核对通过后机器人自动发到你的钱包。</span></li>" +
      "<li><b>超过 " + (d.rules.burnMin || 50) + " DAI</b><span>分到超过 " + (d.rules.burnMin || 50) + " DAI 的，还要在结算后 " + d.rules.burnDays + " 天内先到「🔥 创世域名销毁」页销毁 1 枚创世名。" + (d.rules.burnMin || 50) + " DAI 及以下的不用销毁。</span></li>" +
      "<li><b>到账记得晒</b><span>奖金到账后，记得把到账截图发到 DeBox「Ailgns OTC2群」里晒一晒，让更多人看到周榜是真发奖。自愿的，不发也不影响领奖。</span></li>" +
      "<li><b>发什么</b><span>发 <b>AiLGNS</b>：机器人用你分到的这笔 DAI，在本站 OTC 按当时最便宜的卖价买成 AiLGNS 转给你，买到多少发多少。分到不足 1 DAI 的买不了币，不发，留到下周。</span></li>" +
      "<li><b>没领的</b><span>" + d.rules.burnDays + " 天内没做算放弃：超过 " + (d.rules.burnMin || 50) + " DAI 的看有没有销毁创世名，" + (d.rules.burnMin || 50) + " DAI 及以下的看有没有完成邀请 3 人进二群并提交人工审核。这笔钱留在奖金钱包里，滚到下一周。</span></li>" +
      '</ul><a class="wkb-cta wkb-cta2" href="#/genesis">🔥 超过 50 DAI 的去销毁创世名 ›</a><p class="muted wkb-tip">📐 试运行期间规则可能调整，以本页为准。</p></section>';
    if (d.last && d.last.top && d.last.top.length) {
      var lp = {}, lowe = 0;
      (d.pays || []).forEach(function (y) { if (y.cyc === d.last.cyc) lp[String(y.a).toLowerCase()] = y; });
      d.last.top.forEach(function (x) { var y = lp[String(x.a).toLowerCase()]; if (y && (y.st === "wait" || y.st === "say" || y.st === "bad")) lowe++; });
      html += '<section class="card"><div class="card-head"><h2>🗓 上期中奖名单</h2><span class="muted">' + dayCn(d.last.cyc) + " – " + dayCn(d.last.to) + " · 共分 " + dai(d.last.avail) + ' DAI</span></div>' +
        (lowe ? '<p class="wkb-lowe">⏰ 还有 ' + lowe + " 人没领。标黄的请到下面「发放记录」里自己那一行照着做，过期算放弃。</p>" : "") + '<ol class="wkb-list">' +
        d.last.top.map(function (x, i) { return lastRow(x, i, lp[String(x.a).toLowerCase()]); }).join("") + "</ol></section>";
    }
    if (d.pays && d.pays.length) {
      html += '<section class="card"><div class="card-head"><h2>💸 发放记录</h2></div><ul class="wkb-pays">' + d.pays.map(function (x, pi) {
        var s = ST[x.st] || x.st, more = x.st === "wait" || ((x.st === "say" || x.st === "bad") && x.burn === false) ? " · 还剩 " + left(x.due) : "";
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
    try { if (A.fillNames) A.fillNames(A.app); } catch (e) { /* 域名高亮挂不上不影响看榜 */ }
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
