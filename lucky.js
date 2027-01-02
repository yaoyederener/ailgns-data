// 🎲 统一奖池「幸运随机空投」#/lucky + 站长管理后台 #/lucky/admin
// 2026-12-21：合并替代原周榜奖金 / 创世域名签到分红 / 免费空投，全站唯一统一奖池（0xf1a8…a6c2）
// 视觉遵循 GPT-6.3 Astra 商业设计蓝图 + AiLGNS 浅紫白玻璃态 + 紫金点缀 + Anubis 黑底荧光绿链标 + 安卓钱包上传 7 条铁律
(function () {
  "use strict";
  var A = window.AIL;
  var POOL = "0xf1a871f4f732fb2217cda4e4224d2b2d3b4aa6c2";
  var CACHE_KEY = "ailgns-lucky-v1";
  var REF_STORAGE = "ailgns-lucky-ref";
  var AUTO_MAX = 30;
  var ST_TXT = {
    up: "待提交截图",
    checking: "AI 审图中",
    bad: "未通过，请重传",
    rv: "站长复核中",
    ok: "已通过，待发币",
    lock: "自动买币发放中",
    paid: "已发放 AiLGNS",
    gone: "已过期滚回",
  };
  var TAG_CN = {
    genesis: "🌟 创世域名",
    otc: "💱 OTC 交互",
    vip: "👑 VIP 会员",
    app: "📲 App 用户",
    lp: "🤝 LP 拼车",
    domain: "🏷 主域名",
    ref: "🚀 邀请达人",
  };

  var eth = null, account = "", data = null, busy = false, claimBusy = false;
  var claimImg = {}, claimDraft = {}, claimMsg = {}, upPend = null;

  function el(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function isAddr(x) { return /^0x[0-9a-f]{40}$/i.test(String(x || "")); }
  function lc(x) { return String(x || "").toLowerCase(); }
  function short(a) { return a && a.length >= 12 ? a.slice(0, 6) + "…" + a.slice(-4) : String(a || ""); }
  function n2(v) { return Number(v || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function n0(v) { return Number(v || 0).toLocaleString("en-US"); }
  function utf8hex(str) {
    var b = unescape(encodeURIComponent(str)), h = "0x";
    for (var i = 0; i < b.length; i++) h += b.charCodeAt(i).toString(16).padStart(2, "0");
    return h;
  }
  function bjTime(ms) {
    if (!ms) return "";
    var d = new Date(Number(ms) + 8 * 3600e3);
    return (d.getUTCMonth() + 1) + "月" + d.getUTCDate() + "日 " + String(d.getUTCHours()).padStart(2, "0") + ":" + String(d.getUTCMinutes()).padStart(2, "0");
  }
  function leftTxt(ms) {
    var t = Math.max(0, Number(ms || 0) - Date.now());
    var dd = Math.floor(t / 86400e3), hh = Math.floor((t % 86400e3) / 3600e3);
    return dd > 0 ? dd + " 天 " + hh + " 小时" : hh > 0 ? hh + " 小时" : Math.max(1, Math.ceil(t / 60e3)) + " 分钟";
  }

  // 与 lib/lucky.js 逐字一致的签名文案
  function joinSignText(a, ts, ref) {
    return (
      "AiLGNS 幸运随机空投 · 免费入池登记\n" +
      "钱包：" + lc(a) + "\n" +
      (ref && isAddr(ref) ? "邀请人：" + lc(ref) + "\n" : "") +
      "时间：" + ts + "\n" +
      "仅用于确认参与资格，不转账、不授权、0 Gas。"
    );
  }
  function appSignText(a, ts) {
    return (
      "AiLGNS 幸运随机空投 · App 打卡加权\n" +
      "钱包：" + lc(a) + "\n" +
      "时间：" + ts + "\n" +
      "确认已安装并使用 AiLGNS App，永久获得 +2 幸运签（0 Gas）。"
    );
  }
  function claimSignText(r, a, ts) {
    return (
      "AiLGNS 幸运随机空投 · 领奖确认\n" +
      "期次：第 " + Number(r) + " 期\n" +
      "钱包：" + lc(a) + "\n" +
      "时间：" + ts + "\n" +
      "确认提交 DeBox 宣传帖截图领取本期空投，不转账、不授权、0 Gas。"
    );
  }

  function copyText(txt, btn, origLabel) {
    var done = function () {
      if (!btn) return;
      var old = origLabel || btn.getAttribute("data-orig") || btn.textContent;
      btn.setAttribute("data-orig", old);
      btn.textContent = "✅ 已复制";
      setTimeout(function () { if (btn) btn.textContent = old; }, 2000);
    };
    var fallback = function () {
      try {
        var ta = document.createElement("textarea");
        ta.value = txt; ta.setAttribute("readonly", "");
        ta.style.cssText = "position:fixed;left:-999px;top:0;opacity:0";
        document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove();
        done();
      } catch (e) { if (btn) btn.textContent = "请长按复制"; }
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(done, fallback);
    } else fallback();
  }

  // 解析并持久化 ?ref=0x… 邀请人
  function captureRef() {
    try {
      var m = /[?&]ref=(0x[0-9a-f]{40})/i.exec(location.search + "&" + location.hash);
      if (m && isAddr(m[1])) localStorage.setItem(REF_STORAGE, lc(m[1]));
    } catch (e) {}
  }
  function getRef() {
    try {
      var v = String(localStorage.getItem(REF_STORAGE) || "");
      return isAddr(v) ? lc(v) : "";
    } catch (e) { return ""; }
  }

  // 截图压缩 + 40×80 纯白画布检测 + 原图兜底（严格符合安卓钱包上传红线第 5/6 条）
  function shrinkImage(file) {
    var side = 1400, q = 0.78, rawMax = 1.15e6;
    function paint(src, w, h, s) {
      var k = Math.min(1, s / Math.max(w, h));
      var c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(w * k));
      c.height = Math.max(1, Math.round(h * k));
      var g = c.getContext("2d");
      g.fillStyle = "#ffffff";
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(src, 0, 0, c.width, c.height);
      try {
        var t = document.createElement("canvas"); t.width = 40; t.height = 80;
        var tg = t.getContext("2d"); tg.drawImage(c, 0, 0, 40, 80);
        var d = tg.getImageData(0, 0, 40, 80).data, i = 0;
        while (i < d.length && d[i] > 249 && d[i + 1] > 249 && d[i + 2] > 249 && d[i + 3] > 249) i += 4;
        if (i >= d.length) return "";
      } catch (e) {}
      var u = c.toDataURL("image/jpeg", q);
      if (u.length > rawMax) u = c.toDataURL("image/jpeg", 0.62);
      return /^data:image\/(jpeg|png|webp);base64,/.test(u) && u.length > 200 ? u : "";
    }
    function safe(fn) { try { return fn() || ""; } catch (e) { return ""; } }
    return new Promise(function (ok, bad) {
      var done = false;
      var tm = setTimeout(function () { if (!done) { done = true; bad(new Error("读取图片超时，请换一张小一点的截图重试")); } }, 20000);
      function finOk(v) { if (!done) { done = true; clearTimeout(tm); ok(v); } }
      function finBad(e) { if (!done) { done = true; clearTimeout(tm); bad(e); } }

      var r = new FileReader();
      r.onload = function () {
        var raw = String(r.result || ""), im = new Image(), broke = false;
        // 兼容安卓 content:// 无 MIME 或 application/octet-stream，补成 image/jpeg 尝试解码
        var usableRaw = raw;
        if (/^data:(?:application\/octet-stream)?;base64,/i.test(raw)) {
          usableRaw = raw.replace(/^data:[^;]*;base64,/i, "data:image/jpeg;base64,");
        }
        im.onload = function () {
          var u = safe(function () { return paint(im, im.width, im.height, side); });
          if (u) return finOk(u);
          (window.createImageBitmap ? createImageBitmap(file) : Promise.reject(0))
            .then(function (b) { var v = safe(function () { return paint(b, b.width, b.height, side); }); try { b.close(); } catch (e) {} return v; }, function () { return ""; })
            .then(function (v) {
              return v || (im.decode ? im.decode() : Promise.resolve()).then(function () { return safe(function () { return paint(im, im.naturalWidth, im.naturalHeight, 1000); }); }, function () { broke = true; return ""; });
            })
            .then(function (v) {
              if (v) return finOk(v);
              if (!broke && /^data:image\/(jpeg|png|webp);base64,/i.test(usableRaw) && usableRaw.length <= rawMax) return finOk(usableRaw);
              finBad(new Error("这张截图被系统画成了白图，请重新截一张图再选"));
            }, function () { finBad(new Error("图片打不开，请换一张手机截图")); });
        };
        im.onerror = function () { finBad(new Error("不是有效图片文件，请选 DeBox 宣传帖截图")); };
        im.src = usableRaw;
      };
      r.onerror = function () { finBad(new Error("读取截图失败，请换用下方「备用相册通道」再试")); };
      r.readAsDataURL(file);
    });
  }

  // 安卓钱包吞图检测（点击选图回到页面 3.5 秒没收到文件即提示复制链接去系统浏览器打开）
  function armSwallow(r) {
    if (upPend && upPend.k) clearTimeout(upPend.k);
    upPend = {
      r: r,
      t: Date.now(),
      due: 0,
      k: null,
      show: function () {
        var box = document.querySelector('.lk-swallow[data-r="' + r + '"]');
        if (box) box.hidden = false;
      },
    };
  }
  function clearSwallow() {
    if (upPend && upPend.k) clearTimeout(upPend.k);
    upPend = null;
  }
  function onFocusBack(soft) {
    var p = upPend;
    if (!p || Date.now() - p.t < 1200) return;
    var wait = soft === true ? 6500 : 3500;
    var due = Date.now() + wait;
    if (p.k && p.due <= due) return;
    clearTimeout(p.k);
    p.due = due;
    p.k = setTimeout(function () {
      if (upPend === p) { upPend = null; p.show(); }
    }, wait);
  }
  if (!window.__lkUpFocusBound) {
    window.__lkUpFocusBound = 1;
    window.addEventListener("focus", function () { onFocusBack(false); });
    document.addEventListener("visibilitychange", function () { if (!document.hidden) onFocusBack(false); });
    document.addEventListener("touchend", function () { onFocusBack(true); }, { passive: true });
  }

  function connectWallet() {
    return A.wallets.choose().then(function (p) {
      eth = p;
      return A.wallets.ask(p, { method: "eth_requestAccounts" });
    }).then(function (as) {
      var a = lc((as && as[0]) || "");
      if (!isAddr(a)) throw new Error("未读取到钱包地址");
      account = a;
      try { localStorage.setItem("ib:acct", a); } catch (e) {}
      return a;
    });
  }

  function fetchLucky(rid) {
    var url = "/api/lucky" + (account ? "?a=" + encodeURIComponent(account) : "");
    return fetch(url).then(function (r) { return r.json(); }).then(function (j) {
      if (!j || j.error) throw new Error((j && j.error) || "读取失败");
      data = j;
      try { localStorage.setItem(CACHE_KEY, JSON.stringify({ round: j.round, pool: j.pool, cfg: j.cfg, stats: j.stats, draws: j.draws, paid: j.paid })); } catch (e) {}
      if (!rid || A.isCurrent(rid)) paintAll();
      return j;
    });
  }

  function promoCopyOf(w) {
    var refPart = account ? "?ref=" + account : "";
    var pri = data && data.me && data.me.primary ? "（主域名 " + data.me.primary + "）" : "";
    return (
      "🎉 我在 AiLGNS 局长 OTC「🎲 幸运随机空投」第 " + w.r + " 期抽中了 " + n2(w.dai) + " DAI（自动折发 AiLGNS）" + pri + "！\n" +
      "绑定 .ailgns 主域名即可免费入池抽奖，叠加创世域名、OTC 交易、VIP、App 打卡与 LP 拼车翻倍幸运签，统一大额奖池打多少发多少、区块哈希公开抽签🔥\n" +
      "👉 立即查资格 & 免费一键入池：https://ailgns.dev/" + refPart + "#/lucky"
    );
  }

  function renderClaimSpotlight(me) {
    var ban = el("lk-banner");
    var host = el("lk-spot");
    if (!host) return;
    var wins = (me && Array.isArray(me.wins) ? me.wins : []).filter(function (w) { return w && w.st !== "gone"; });
    if (!wins.length) {
      if (ban) { ban.hidden = true; ban.innerHTML = ""; }
      host.hidden = true;
      host.innerHTML = "";
      return;
    }
    var w0 = wins[0];
    var needAct = w0.st === "up" || w0.st === "bad";
    if (ban) {
      ban.hidden = false;
      ban.innerHTML =
        '<div class="lk-wstrip">' +
          '<div class="lk-ws-l">' +
            '<span class="lk-ws-tag">' + (w0.tier === "koi" ? "🏆 锦鲤 · 第" + w0.r + "期" : "🍀 中奖 · 第" + w0.r + "期") + '</span>' +
            '<div class="lk-ws-amt"><b class="lk-mono">' + n2(w0.dai) + '</b><em>DAI</em>' +
              (needAct ? '<small>⏰ 剩 ' + leftTxt(w0.due) + '</small>' : '<small>' + esc(ST_TXT[w0.st] || w0.st) + '</small>') +
            '</div>' +
          '</div>' +
          '<button type="button" class="lk-ws-go" id="lk-jump-claim">' + (needAct ? "去领奖 ↓" : "看进度 ↓") + '</button>' +
        '</div>';
    }
    host.hidden = false;
    var priOk = !!me.primary;
    host.innerHTML = wins.map(function (w) {
      var isKoi = w.tier === "koi";
      var tierLabel = isKoi ? "🏆 超级锦鲤大奖 · 第 " + w.rank + " 名" : "🍀 幸运普照奖";
      var canSubmit = w.st === "up" || w.st === "bad";
      var stCls = "lk-st lk-st-" + esc(w.st);
      var msg = claimMsg[w.r] || null;
      var draft = claimDraft[w.r] || { dbx: w.dbx || "", postUrl: w.postUrl || "" };
      var preview = claimImg[w.r] || "";
      var body = "";

      if (w.st === "paid") {
        body = '<div class="lk-done-bar"><span>✅ 奖金已发放到账：<b>' + Number(w.ail || 0).toFixed(4) + ' AiLGNS</b>（' + n2(w.dai) + ' DAI 购入）</span><a href="#/scan/' + esc(account) + '">📒 查看链上记录 ›</a></div>';
      } else if (w.st === "ok" || w.st === "lock") {
        body = '<div class="lk-done-bar"><span>⚡ 审核已通过！自动发奖机器人几分钟内将自动买成 AiLGNS 转入你的钱包（' + esc(ST_TXT[w.st] || w.st) + '）。</span></div>';
      } else if (w.st === "checking") {
        body = '<div class="lk-rv-bar">⏳ <b>AI 视觉审图中</b><p>正在核验你的 DeBox 宣传帖截图，请稍候几秒刷新页面查看结果。</p></div>';
      } else if (w.st === "rv") {
        body = '<div class="lk-rv-bar">🔎 <b>已提交，等待站长复核</b><p>' + esc(w.why || "你的领奖截图已收到，站长核对后一键放行自动发币。") + '</p></div>';
      } else if (canSubmit) {
        body =
          (w.st === "bad" ? '<div class="lk-err-bar">❌ <b>上次截图未通过：</b>' + esc(w.why || "请重新上传清晰的 DeBox 宣传帖截图") + '</div>' : "") +
          '<div class="lk-csteps">' +
            (priOk
              ? '<div class="lk-s1-done"><span class="lk-cnum is-ok">✓</span><b>第 1 步主域名已核验</b><span class="lk-ok-pill">' + esc(me.primary) + '</span></div>'
              : '<div class="lk-s1-warn"><span class="lk-cnum">1</span><div><b>请先设置 .ailgns 主域名（免费）</b><p class="lk-csub">领奖钱包须绑定主名字后才可提交领奖</p></div><a class="lk-btn-soft" href="#/names">去设置 ›</a></div>') +
            '<div class="lk-cstep">' +
              '<div class="lk-cstep-h"><span class="lk-cnum">2</span><b>发 DeBox 宣传帖并传 1 张截图</b><span class="lk-tier-pill">' +
                (Number(w.dai) <= AUTO_MAX ? "⚡ ≤30 DAI AI 视觉秒审" : "🏆 大奖站长一键复核") +
              '</span></div>' +
              '<div class="lk-copybox"><textarea class="lk-cparea" readonly rows="3" aria-label="中奖宣传文案">' + esc(promoCopyOf(w)) + '</textarea>' +
                '<div class="lk-cpacts"><button type="button" class="lk-btn-soft lk-cp-promo" data-r="' + w.r + '">📋 复制宣传文案</button><a class="lk-btn-soft" href="#/posters">🖼 取宣传海报 ›</a></div>' +
              '</div>' +
              '<div class="lk-upbox">' +
                '<label class="lk-up up-lb"><input type="file" class="lk-fi up-ov" data-r="' + w.r + '" accept="image/*"><span class="lk-up-txt" data-r="' + w.r + '">' + (preview ? "✅ 已选好截图（点此重选）" : "📸 选择 1 张 DeBox 宣传帖截图") + '</span></label>' +
                '<label class="up-alt-btn up-lb lk-up-alt"><input type="file" class="lk-fi up-ov" data-r="' + w.r + '"><span>📎 钱包点不动？用备用相册/文件通道</span></label>' +
                '<div class="lk-swallow" data-r="' + w.r + '" hidden>⚠️ 检测到钱包浏览器拦截了相册回传：请复制链接到系统浏览器（Chrome / Safari）打开后上传。<button type="button" class="lk-btn-soft lk-cp-self">📋 复制本页链接</button></div>' +
                (preview ? '<div class="lk-prev"><img src="' + esc(preview) + '" alt="已选截图预览"><button type="button" class="lk-prev-rm" data-rm="' + w.r + '">✕ 移除重选</button></div>' : "") +
              '</div>' +
              '<details class="lk-opt-det"><summary>补充 DeBox 昵称 / 原帖链接（选填）</summary>' +
                '<div class="lk-cfields">' +
                  '<label class="lk-fld"><span>DeBox 昵称</span><input type="text" class="lk-dbx-in" data-r="' + w.r + '" maxlength="64" placeholder="方便核对，可留空" value="' + esc(draft.dbx) + '"></label>' +
                  '<label class="lk-fld"><span>帖子链接</span><input type="url" class="lk-url-in" data-r="' + w.r + '" maxlength="200" placeholder="https://…（可留空）" value="' + esc(draft.postUrl) + '"></label>' +
                '</div>' +
              '</details>' +
              '<button type="button" class="lk-go lk-submit-claim" data-r="' + w.r + '"' + (claimBusy || !priOk ? " disabled" : "") + '>' +
                (claimBusy ? "⏳ 正在提交并 AI 视觉审核…" : !priOk ? "请先完成第 1 步绑定主域名" : "🚀 签名提交领奖（0 Gas）") +
              '</button>' +
              (msg ? '<p class="lk-msg' + (msg.bad ? " bad" : "") + '">' + esc(msg.txt) + '</p>' : "") +
            '</div>' +
          '</div>';
      }

      return (
        '<section class="lk-card lk-spot-card' + (isKoi ? " is-koi" : "") + '">' +
          '<div class="lk-spot-hd">' +
            '<div class="lk-spot-hd-l">' +
              '<span class="lk-spot-badge">' + tierLabel + ' · 第 ' + w.r + ' 期</span>' +
              '<div class="lk-spot-amt"><b class="lk-mono">' + n2(w.dai) + '</b><em>DAI</em><span>自动折发 AiLGNS</span></div>' +
              (canSubmit ? '<p class="lk-spot-due">⏰ 领奖剩余 <b>' + leftTxt(w.due) + '</b>（' + bjTime(w.due) + ' 截止，逾期作废滚回奖池）</p>' : "") +
            '</div>' +
            '<span class="' + stCls + '">' + esc(ST_TXT[w.st] || w.st) + '</span>' +
          '</div>' +
          '<div class="lk-spot-body">' + body + '</div>' +
        '</section>'
      );
    }).join("");
  }

  function renderHeroAndMine() {
    var top = el("lk-top");
    if (!top) return;
    var p = (data && data.pool) || { a: POOL, bal: null, owed: 0, avail: null };
    var cfg = (data && data.cfg) || { autoDraw: false, minDraw: 200, minManual: 20, cooldownH: 24, claimDays: 3 };
    var stats = (data && data.stats) || { registered: 0, eligibleReg: 0 };
    var d0 = data && data.draws && data.draws[0];
    var going = d0 && (d0.st === "close" || d0.st === "commit");
    var avail = p.avail != null ? Number(p.avail) : null;
    var pct = avail != null ? Math.max(3, Math.min(100, Math.round((avail / Math.max(1, cfg.minDraw)) * 1000) / 10)) : 4;
    var me = data && data.me;
    var wt = me && me.weight;
    var barNote = avail == null
      ? "正在读取链上实时余额…"
      : going
        ? "🎲 第 " + d0.r + " 期正在封榜开奖，约 1~5 分钟出结果"
        : avail >= cfg.minDraw
          ? "✅ 已达 " + n0(cfg.minDraw) + " DAI，待站长手动启动开奖"
          : "距本期目标 " + n0(cfg.minDraw) + " DAI 还差 " + n2(cfg.minDraw - avail) + " DAI · 站长手动开奖";

    var myTag = account && wt
      ? (me && me.registered ? " · 已入池 · " + n0(wt.total) + " 签" : " · 预计 " + n0(wt.total) + " 签")
      : " · 已登记 " + n0(stats.registered) + " 钱包";
    var statusPill = going
      ? '<span class="lk-pill lk-pill-live"><i></i>第 ' + d0.r + ' 期开奖中</span>'
      : '<span class="lk-pill"><i></i>第 ' + n0((data && data.round) || 1) + ' 期' + myTag + '</span>';

    var leftHtml =
      '<section class="lk-card lk-vault">' +
        '<div class="lk-vhd">' +
          '<div class="lk-brand"><img class="lk-anubis" src="icons/tokens/chain-anubis.png" alt="Anubis Chain" width="24" height="24"><h1>幸运随机空投</h1></div>' +
          statusPill +
        '</div>' +
        '<p class="lk-vsub">全站唯一统一奖池 · 替代旧周榜/签到分红/免费空投 · 自动 OTC 买 AiLGNS 发奖</p>' +
        '<div class="lk-bal-row"><span class="lk-num">' + (avail == null ? "—" : n2(avail)) + '</span><em class="lk-unit">DAI</em></div>' +
        '<p class="lk-bal-bk">' +
          (p.bal != null
            ? '<span>链上余额 <b>' + n2(p.bal) + ' DAI</b></span>' +
              (p.owed > 0 ? '<span>· 已中待发 <b>' + n2(p.owed) + ' DAI</b></span>' : '') +
              '<span>· 预留 2 DAI Gas</span>'
            : '<span>正在核对 Anubis 链上实时余额…</span>') +
        '</p>' +
        '<div class="lk-prog"><div class="lk-bar"><i style="width:' + pct + '%"></i></div><p class="lk-prog-t">' + esc(barNote) + '</p></div>' +
        '<div class="lk-split-wrap">' +
          '<div class="lk-split" aria-label="奖金分配比例"><i class="lk-sp-koi"></i><i class="lk-sp-lky"></i></div>' +
          '<div class="lk-split-leg">' +
            '<span><b class="lk-dot-gold"></b><b>30% 锦鲤大奖</b>（1~3 名）</span>' +
            '<span><b class="lk-dot-purp"></b><b>70% 幸运普照</b>（10~20 DAI/份）</span>' +
          '</div>' +
        '</div>' +
        '<div class="lk-vtrust">' +
          '<span>🔐 未来区块哈希抽签</span>' +
          '<span>⚡ ≤30 DAI AI 视觉秒审</span>' +
          '<span>🤖 OTC 自动发 AiLGNS</span>' +
        '</div>' +
        '<button type="button" class="lk-mob-jump" id="lk-jump-mine">' +
          (account && wt ? '✨ 我的 ' + n0(wt.total) + ' 幸运签 · 查看 7 维加签方式 ↓' : '✨ 查看 7 维加签方式 & 免费入池 ↓') +
        '</button>' +
        '<div class="lk-vfoot">' +
          '<div class="lk-addr-wrap"><small>公开统一奖池地址（打多少、发多少）</small><code class="lk-mono">' + short(POOL) + '</code></div>' +
          '<div class="lk-vacts">' +
            '<button type="button" class="lk-btn-soft" id="lk-cp-pool">📋 复制地址</button>' +
            '<a class="lk-btn-soft" href="#/scan/' + POOL + '">📒 查账本 ›</a>' +
          '</div>' +
        '</div>' +
      '</section>';

    // 右栏：我的幸运签
    var itemsByK = {};
    if (wt && wt.items) wt.items.forEach(function (it) { itemsByK[it.k] = it; });

    var tasks = [
      { k: "domain", ico: "🏷", name: "绑定 .ailgns 主域名（必选门槛）", rule: "必选 · +1 签", href: "#/names", cta: "去绑定" },
      { k: "genesis", ico: "🌟", name: "持有创世域名", rule: "+3~4 签", href: "#/names/otc", cta: "去市场" },
      { k: "otc", ico: "💱", name: "近 30 天参与 OTC", rule: "+2~3 签", href: "#/otc", cta: "去交易" },
      { k: "vip", ico: "👑", name: "持有 VIP 会员", rule: "+2~4 签", href: "#/member", cta: "开通" },
      { k: "app", ico: "📲", name: "下载安装 App 打卡", rule: "+2 签", act: "app", cta: "打卡" },
      { k: "lp", ico: "🤝", name: "参与 LP 拼车", rule: "+2 签", href: "#/lpmatch", cta: "去拼车" },
      { k: "ref", ico: "🚀", name: "邀请生态好友入池", rule: "+2/人(限6)", act: "ref", cta: "邀好友" },
    ];

    var mineHead = !account
      ? '<div class="lk-mhd"><div><h2>我的幸运签</h2><small>须先绑定名下 .ailgns 主域名，再叠加 6 维生态权重</small></div><span class="lk-tkt-big">?<em>签</em></span></div>'
      : '<div class="lk-mhd"><div><h2>我的幸运签 <span class="lk-mono lk-mw">' + short(account) + '</span></h2>' +
          '<small>' + (me && me.primary === null
            ? '链上 .ailgns 主域名核验中，请稍候刷新'
            : !(wt && wt.eligible)
              ? '须先绑定名下有效的 .ailgns 主域名才可参与抽奖与领奖'
              : me && me.registered
                ? '<b class="lk-ok-txt">✓ 已登记入池</b> · 已绑定 ' + esc(me.primary)
                : '已绑定 ' + esc(me && me.primary ? me.primary : '.ailgns 主域名') + '，点下方按钮立即免费入池') + '</small></div>' +
          '<span class="lk-tkt-big">' + (wt ? n0(wt.total) : "…") + '<em>签</em></span></div>';

    var ctaHtml = !account
      ? '<button type="button" class="lk-go" id="lk-join-btn">🔗 连接钱包 · 查资格并入池</button>'
      : (me && me.primary !== null && wt && !wt.eligible
          ? '<div class="lk-macts"><a class="lk-go" href="#/names">🏷 去注册 / 绑定 .ailgns 主域名 ›</a>' +
              '<button type="button" class="lk-btn-soft" id="lk-join-btn"' + (busy ? " disabled" : "") + '>' + (busy ? "⏳ 核验中…" : "🔄 已绑定？点此复查") + '</button></div>'
          : me && me.registered
            ? '<div class="lk-macts"><button type="button" class="lk-go lk-go-ok" id="lk-join-btn"' + (busy ? " disabled" : "") + '>' + (busy ? "⏳ 同步权重中…" : "🔄 刷新我的最新权重") + '</button>' +
                '<button type="button" class="lk-btn-soft" id="lk-cp-ref">🔗 复制邀请链</button></div>'
            : '<button type="button" class="lk-go" id="lk-join-btn"' + (busy ? " disabled" : "") + '>' + (busy ? "⏳ 签名登记中…" : "✨ 免费一键登记入池（0 Gas）") + '</button>');

    var taskRows = tasks.map(function (t) {
      var st = itemsByK[t.k];
      var done = st && st.w > 0;
      var locked = st && st.locked;
      var wBadge = done
        ? '<span class="lk-tw is-on">+' + st.w + ' 签</span>'
        : locked
          ? '<span class="lk-tw is-lk">待绑主域名解锁</span>'
          : '<span class="lk-tw">' + t.rule + '</span>';
      var rightBtn = t.act === "app"
        ? (done || (me && me.hasApp)
            ? '<span class="lk-tdone">✓ 已打卡</span>'
            : '<button type="button" class="lk-tgo" data-act="app">✍️ 打卡</button>')
        : t.act === "ref"
          ? '<button type="button" class="lk-tgo" data-act="ref">' + (st && st.count > 0 ? '已邀 ' + st.count + ' 人' : '复制链') + '</button>'
          : done
            ? '<span class="lk-tdone">✓ 已达成</span>'
            : '<a class="lk-tgo" href="' + t.href + '">' + t.cta + ' ›</a>';
      return '<li class="lk-tr' + (done ? " is-done" : "") + '"><span class="lk-tn"><i>' + t.ico + '</i><b>' + t.name + '</b></span>' + wBadge + rightBtn + '</li>';
    }).join("");

    var rightHtml =
      '<section class="lk-card lk-mine" id="lk-mine">' +
        mineHead +
        ctaHtml +
        '<p class="lk-msg" id="lk-join-msg" hidden></p>' +
        '<ul class="lk-tasks">' + taskRows + '</ul>' +
        '<p class="lk-mnote">🛡 参与与领奖硬门槛：钱包必须持有并绑定有效的 .ailgns 主域名（设为我的主名字），才具备参与抽奖、中奖与领奖资格；绑定后自动解锁并叠加其余 6 维生态加签，单钱包每期最多中 1 次。</p>' +
      '</section>';

    top.innerHTML = leftHtml + rightHtml;
  }

  function renderBoardAndGuide() {
    var board = el("lk-board");
    if (!board) return;
    var draws = (data && data.draws) || [];
    var latest = draws.find(function (d) { return d && d.st === "drawn"; }) || null;
    var paid = (data && data.paid) || [];

    var guideHtml =
      '<details class="lk-card lk-guide-det"' + (!latest ? " open" : "") + '>' +
        '<summary><span>📖 极简两步领奖流程 & 区块哈希公平抽签说明</span><em>展开 / 收起</em></summary>' +
        '<div class="lk-gbody">' +
          '<div class="lk-gcols">' +
            '<div class="lk-gcol"><h3>⚡ 极简两步领奖（3 天内有效）</h3><ol>' +
              '<li><b>绑定主域名：</b>确认中奖钱包已在「域名」页设置 <code>.ailgns</code> 主名字（免费设置）。</li>' +
              '<li><b>发 DeBox 宣传帖：</b>复制中奖文案/海报在 DeBox 发帖并上传 <b>1 张截图</b>。</li>' +
              '<li><b>秒审自动发币：</b><b>≤ 30 DAI</b> 经 AI 视觉审核通过即秒批，机器人自动在 OTC 买成 <b>AiLGNS</b> 发到钱包；<b>&gt; 30 DAI 锦鲤大奖</b>由站长一键复核放行。<b>3 天不领自动作废并滚回奖池</b>。</li>' +
            '</ol></div>' +
            '<div class="lk-gcol"><h3>🔍 100% 链上公开可复算抽签</h3><ol>' +
              '<li><b>手动打入、手动开奖：</b>所有空投预算由站长手动转入唯一地址 <code>0xf1a8…a6c2</code>（参考目标 200 DAI，站长随时手动启动开奖），扣除未发负债与 2 DAI Gas 后 100% 分配。</li>' +
              '<li><b>未来区块哈希定输赢：</b>封榜生成 SHA-256 权重快照指纹，再用未来第 +30 个区块哈希加权不放回抽签，谁都无法操控。</li>' +
              '<li><b>30% 锦鲤 + 70% 普照：</b>1~3 名大额锦鲤引爆社群，其余 70% 按 10~20 DAI/份广洒幸运普照奖。</li>' +
            '</ol></div>' +
          '</div>' +
        '</div>' +
      '</details>';

    var drawHtml = "";
    if (latest && Array.isArray(latest.list) && latest.list.length) {
      var kois = latest.list.filter(function (x) { return x.tier === "koi"; });
      var luckys = latest.list.filter(function (x) { return x.tier !== "koi"; });
      drawHtml =
        '<section class="lk-card lk-res">' +
          '<div class="lk-rhd">' +
            '<div><h2>🏆 第 ' + latest.r + ' 期开奖榜单</h2><p class="lk-rsub">' + n0(latest.n) + ' 个钱包（共 ' + n0(latest.tickets) + ' 签）参与 · 派出 <b>' + n2(latest.allocTotal) + ' DAI</b> 等值 AiLGNS · ' + bjTime(latest.at) + '</p></div>' +
            '<button type="button" class="lk-btn-soft lk-view-snap" data-snap="' + latest.r + '">🔍 核验区块快照</button>' +
          '</div>' +
          (kois.length
            ? '<div class="lk-kois">' + kois.map(function (x) {
                var meTag = account && x.a === account ? ' <i class="lk-me-tag">我</i>' : "";
                return '<div class="lk-koi-card' + (x.rank === 1 ? " is-first" : "") + '">' +
                  '<div class="lk-koi-top"><span>🏆 锦鲤 #' + x.rank + '</span><em class="lk-st lk-st-' + esc(x.st) + '">' + esc(ST_TXT[x.st] || x.st) + '</em></div>' +
                  '<div class="lk-koi-amt"><b class="lk-mono">' + n2(x.dai) + '</b><span>DAI</span></div>' +
                  '<div class="lk-koi-who"><a href="#/scan/' + esc(x.a) + '" data-a="' + esc(x.a) + '">' + short(x.a) + '</a>' + meTag + '</div>' +
                  '<small class="lk-koi-tkt">' + n0(x.tickets) + ' 签中奖' + (x.ail > 0 ? ' · 已发 ' + Number(x.ail).toFixed(4) + ' AiLGNS' : '') + '</small>' +
                '</div>';
              }).join("") + '</div>'
            : "") +
          (luckys.length
            ? '<h3 class="lk-sec-t">🍀 幸运普照奖（' + luckys.length + ' 名）</h3><ul class="lk-lky-list">' + luckys.map(function (x) {
                var meTag = account && x.a === account ? ' <i class="lk-me-tag">我</i>' : "";
                return '<li><div class="lk-lky-l"><a href="#/scan/' + esc(x.a) + '" data-a="' + esc(x.a) + '">' + short(x.a) + '</a>' + meTag +
                  '<small>' + n0(x.tickets) + ' 签' + (x.ail > 0 ? ' · ' + Number(x.ail).toFixed(4) + ' AiLGNS' : '') + '</small></div>' +
                  '<div class="lk-lky-r"><b class="lk-mono">' + n2(x.dai) + ' DAI</b><span class="lk-st lk-st-' + esc(x.st) + '">' + esc(ST_TXT[x.st] || x.st) + '</span></div></li>';
              }).join("") + '</ul>'
            : "") +
          '<p class="lk-proof">🔐 种子区块 <code>#' + n0(latest.seedBlock) + '</code> · 哈希 <code>' + short(latest.seed) + '</code> · 快照指纹 <code>' + short(latest.snapHash) + '</code></p>' +
        '</section>';
    } else {
      drawHtml =
        '<section class="lk-card lk-empty-draw">' +
          '<h2>🎲 第 1 期蓄力中 · 即将迎来首期大开奖</h2>' +
          '<p>连接钱包免费一键登记入池，提升你的 7 维生态权重签数。站长手动打入资金（目标 200 DAI）并随时手动启动开奖（30% 锦鲤大奖 + 70% 随机幸运普照），中奖后 3 天内领奖，逾期作废滚回奖池！</p>' +
        '</section>';
    }

    var paidHtml = paid.length
      ? '<section class="lk-card lk-paid-box"><div class="lk-rhd"><h2>💸 链上真实已发记录</h2><span class="muted">全部自动 OTC 买成 AiLGNS 发放</span></div><ul class="lk-lky-list">' +
          paid.slice(0, 15).map(function (x) {
            return '<li><div class="lk-lky-l"><span class="lk-tier-dot">' + (x.tier === "koi" ? "🏆" : "🍀") + '</span><a href="#/scan/' + esc(x.a) + '" data-a="' + esc(x.a) + '">' + short(x.a) + '</a><small>第 ' + x.r + ' 期 · ' + Number(x.ail || 0).toFixed(4) + ' AiLGNS</small></div>' +
              '<div class="lk-lky-r"><b class="lk-mono">' + n2(x.dai) + ' DAI</b><a class="lk-tx-a" href="#/scan/' + esc(x.a) + '">查链上 ›</a></div></li>';
          }).join("") + '</ul></section>'
      : "";

    board.innerHTML = guideHtml + drawHtml + paidHtml;
    try { if (A.fillNames) A.fillNames(board); } catch (e) {}
  }

  function sayJoin(txt, bad) {
    var m = el("lk-join-msg");
    if (!m) return;
    m.textContent = txt || "";
    m.hidden = !txt;
    m.className = "lk-msg" + (bad ? " bad" : "");
  }

  function paintAll() {
    renderClaimSpotlight(data && data.me);
    renderHeroAndMine();
    renderBoardAndGuide();
    bindPageEvents();
  }

  function doJoin() {
    if (busy) return;
    busy = true;
    sayJoin("");
    renderHeroAndMine();
    bindPageEvents();
    var done = function () { busy = false; paintAll(); };
    (eth && account ? Promise.resolve(account) : connectWallet())
      .then(function (a) {
        var ref = getRef();
        if (ref === a) ref = "";
        var ts = Date.now();
        sayJoin("请在钱包中确认免费签名（不转账、不花 Gas）…");
        return A.wallets.ask(eth, { method: "personal_sign", params: [utf8hex(joinSignText(a, ts, ref)), a] })
          .then(function (sig) {
            sayJoin("正在核验 7 维生态权重并入池…");
            return fetch("/api/lucky", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ action: "join", a: a, ts: ts, ref: ref, sig: sig }),
            }).then(function (r) { return r.json(); });
          });
      })
      .then(function (j) {
        if (!j || !j.ok) throw new Error((j && j.error) || "登记未成功，请稍后再试");
        return fetchLucky().then(function () {
          busy = false;
          paintAll();
          sayJoin("✅ " + (j.already ? "权重已同步更新" : "免费入池成功") + "！当前共 " + n0((j.me && j.me.weight && j.me.weight.total) || 0) + " 幸运签，开奖结果将通过站内信通知。", false);
        });
      })
      .catch(function (e) {
        var msg = String((e && e.message) || "");
        busy = false;
        paintAll();
        sayJoin(e && (e.code === 4001 || /reject|denied|cancel/i.test(msg)) ? "你取消了签名。" : msg || "操作失败，请重试", true);
      });
  }

  function doAppCheckin() {
    if (busy) return;
    busy = true;
    sayJoin("准备 App 打卡签名…");
    (eth && account ? Promise.resolve(account) : connectWallet())
      .then(function (a) {
        var ts = Date.now();
        var sa = (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || navigator.standalone;
        return A.wallets.ask(eth, { method: "personal_sign", params: [utf8hex(appSignText(a, ts)), a] })
          .then(function (sig) {
            return fetch("/api/lucky", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ action: "app_checkin", a: a, ts: ts, sig: sig, mode: sa ? "standalone" : "web" }),
            }).then(function (r) { return r.json(); });
          });
      })
      .then(function (j) {
        if (!j || !j.ok) throw new Error((j && j.error) || "App 打卡失败");
        return fetchLucky().then(function () {
          busy = false;
          paintAll();
          sayJoin("✅ App 打卡成功！已永久点亮 📲 App +2 幸运签（绑定有效 .ailgns 主域名后自动计入总签数）。", false);
        });
      })
      .catch(function (e) {
        var msg = String((e && e.message) || "");
        busy = false;
        paintAll();
        sayJoin(e && (e.code === 4001 || /reject|denied|cancel/i.test(msg)) ? "你取消了签名。" : msg || "打卡失败，请重试", true);
      });
  }

  function doSubmitClaim(r) {
    if (claimBusy) return;
    var img = claimImg[r] || "";
    if (!img) {
      claimMsg[r] = { bad: true, txt: "请先选择 1 张 DeBox 宣传帖截图后再提交" };
      paintAll();
      return;
    }
    claimBusy = true;
    claimMsg[r] = { bad: false, txt: "请在钱包中确认领奖签名（0 Gas）…" };
    paintAll();
    (eth && account ? Promise.resolve(account) : connectWallet())
      .then(function (a) {
        var ts = Date.now();
        var draft = claimDraft[r] || {};
        return A.wallets.ask(eth, { method: "personal_sign", params: [utf8hex(claimSignText(r, a, ts)), a] })
          .then(function (sig) {
            claimMsg[r] = { bad: false, txt: "🤖 正在进行链上主域名校验 + AI 视觉审图，请稍候…" };
            paintAll();
            return fetch("/api/lucky", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                action: "claim",
                r: r,
                a: a,
                ts: ts,
                sig: sig,
                img: img,
                dbx: String(draft.dbx || "").trim(),
                postUrl: String(draft.postUrl || "").trim(),
              }),
            }).then(function (res) { return res.json(); });
          });
      })
      .then(function (j) {
        claimBusy = false;
        if (!j || !j.ok) throw new Error((j && j.error) || "提交失败，请稍后重试");
        if (j.st === "ok" || j.st === "rv") delete claimImg[r];
        claimMsg[r] = {
          bad: j.st === "bad",
          txt: j.st === "ok"
            ? "⚡ AI 视觉秒审通过！机器人几分钟内将自动买成 AiLGNS 发到你的钱包！"
            : j.st === "rv"
              ? "🔎 " + (j.why || "已提交站长复核，通过后自动发币！")
              : "❌ " + (j.why || "截图暂未通过，请按提示重截一张清晰的 DeBox 宣传帖上传"),
        };
        return fetchLucky();
      })
      .catch(function (e) {
        claimBusy = false;
        var msg = String((e && e.message) || "");
        claimMsg[r] = { bad: true, txt: e && (e.code === 4001 || /reject|denied|cancel/i.test(msg)) ? "你取消了领奖签名。" : msg || "提交失败，请重试" };
        paintAll();
      });
  }

  function showSnapModal(r) {
    fetch("/api/lucky?snap=" + encodeURIComponent(r))
      .then(function (res) { return res.json(); })
      .then(function (s) {
        if (!s || s.error) throw new Error((s && s.error) || "读取快照失败");
        var ov = document.createElement("div");
        ov.className = "lk-modal";
        ov.innerHTML =
          '<div class="lk-mbox">' +
            '<div class="lk-mtop"><h3>🔍 第 ' + s.r + ' 期公开抽签快照</h3><button type="button" class="lk-mx" aria-label="关闭">✕</button></div>' +
            '<p class="lk-mmeta">预算 <b>' + n2(s.drawBudget) + ' DAI</b> · 实派 <b>' + n2(s.allocTotal) + ' DAI</b> · 参与 <b>' + (s.list || []).length + '</b> 钱包<br>' +
              '种子区块：<code>#' + n0(s.seedBlock) + '</code><br>区块哈希：<code>' + esc(s.seed || "待出块") + '</code><br>快照指纹：<code>' + esc(s.snapHash) + '</code><br>完整 JSON 接口：<code>/api/lucky?snap=' + s.r + '</code></p>' +
            '<div class="lk-slist">' + (s.list || []).slice(0, 200).map(function (x, i) {
              return '<div class="lk-srow"><span>#' + (i + 1) + ' <code>' + esc(short(x[0])) + '</code></span><b>' + n0(x[1]) + ' 签</b></div>';
            }).join("") + ((s.list || []).length > 200 ? '<p class="muted" style="text-align:center">仅展示前 200 位（共 ' + s.list.length + ' 位，接口返回全量可复算地址）</p>' : '') + '</div>' +
          '</div>';
        var bye = function () { ov.remove(); };
        ov.addEventListener("click", function (e) { if (e.target === ov || e.target.closest(".lk-mx")) bye(); });
        document.body.appendChild(ov);
      })
      .catch(function (e) { sayJoin("读取快照失败：" + ((e && e.message) || ""), true); });
  }

  function bindPageEvents() {
    var jmp = el("lk-jump-claim");
    if (jmp) jmp.onclick = function () {
      var sp = el("lk-spot");
      if (sp) sp.scrollIntoView({ behavior: "smooth", block: "start" });
    };
    var jmpMine = el("lk-jump-mine");
    if (jmpMine) jmpMine.onclick = function () {
      var mn = el("lk-mine");
      if (mn) mn.scrollIntoView({ behavior: "smooth", block: "start" });
    };

    var cpPool = el("lk-cp-pool");
    if (cpPool) cpPool.onclick = function () { copyText(POOL, cpPool, "📋 复制地址"); };

    var joinBtn = el("lk-join-btn");
    if (joinBtn) joinBtn.onclick = doJoin;

    var cpRef = el("lk-cp-ref");
    if (cpRef) {
      cpRef.onclick = function () {
        if (!account) { doJoin(); return; }
        copyText("https://ailgns.dev/?ref=" + account + "#/lucky", cpRef, "🔗 复制邀请链");
      };
    }

    var top = el("lk-top");
    if (top) {
      Array.prototype.forEach.call(top.querySelectorAll(".lk-tgo[data-act]"), function (b) {
        b.onclick = function () {
          var act = b.getAttribute("data-act");
          if (act === "app") doAppCheckin();
          else if (act === "ref") {
            if (!account) { doJoin(); return; }
            copyText("https://ailgns.dev/?ref=" + account + "#/lucky", b, "复制链");
          }
        };
      });
    }

    var spot = el("lk-spot");
    if (spot) {
      Array.prototype.forEach.call(spot.querySelectorAll(".lk-cp-promo"), function (b) {
        b.onclick = function () {
          var r = Number(b.getAttribute("data-r"));
          var w = (data && data.me && data.me.wins || []).filter(function (x) { return x.r === r; })[0];
          if (w) copyText(promoCopyOf(w), b, "📋 复制宣传文案");
        };
      });
      Array.prototype.forEach.call(spot.querySelectorAll(".lk-cp-self"), function (b) {
        b.onclick = function () { copyText("https://ailgns.dev/#/lucky", b, "📋 复制本页链接"); };
      });
      Array.prototype.forEach.call(spot.querySelectorAll(".lk-dbx-in"), function (inp) {
        inp.oninput = function () {
          var r = Number(inp.getAttribute("data-r"));
          claimDraft[r] = claimDraft[r] || {};
          claimDraft[r].dbx = inp.value;
        };
      });
      Array.prototype.forEach.call(spot.querySelectorAll(".lk-url-in"), function (inp) {
        inp.oninput = function () {
          var r = Number(inp.getAttribute("data-r"));
          claimDraft[r] = claimDraft[r] || {};
          claimDraft[r].postUrl = inp.value;
        };
      });
      Array.prototype.forEach.call(spot.querySelectorAll(".lk-fi"), function (fi) {
        fi.onclick = function () {
          if (claimBusy) return;
          armSwallow(Number(fi.getAttribute("data-r")));
        };
        fi.onchange = function () {
          clearSwallow();
          var r = Number(fi.getAttribute("data-r"));
          var f = fi.files && fi.files[0];
          if (!f) return;
          var lbl = spot.querySelector('.lk-up-txt[data-r="' + r + '"]');
          if (lbl) lbl.textContent = "⏳ 正在处理截图…";
          shrinkImage(f)
            .then(function (url) {
              claimImg[r] = url;
              claimMsg[r] = { bad: false, txt: "✅ 截图已就绪，请点下方按钮签名提交" };
              try { fi.value = ""; } catch (e) {}
              paintAll();
            })
            .catch(function (e) {
              claimMsg[r] = { bad: true, txt: (e && e.message) || "处理图片失败，请换一张重试" };
              try { fi.value = ""; } catch (e2) {}
              paintAll();
            });
        };
      });
      Array.prototype.forEach.call(spot.querySelectorAll(".lk-prev-rm"), function (b) {
        b.onclick = function () {
          var r = Number(b.getAttribute("data-rm"));
          delete claimImg[r];
          paintAll();
        };
      });
      Array.prototype.forEach.call(spot.querySelectorAll(".lk-submit-claim"), function (b) {
        b.onclick = function () { doSubmitClaim(Number(b.getAttribute("data-r"))); };
      });
    }

    var board = el("lk-board");
    if (board) {
      Array.prototype.forEach.call(board.querySelectorAll(".lk-view-snap"), function (b) {
        b.onclick = function () { showSnapModal(Number(b.getAttribute("data-snap"))); };
      });
    }
  }

  // ── 站长后台管理面板 #/lucky/admin ──────────────────────────────────────────
  function renderAdmin(rid) {
    var nav = A.adNav ? A.adNav("lucky") : "";
    var savedKey = "";
    try { savedKey = localStorage.getItem("fbKey") || ""; } catch (e) {}

    A.app.innerHTML =
      nav +
      '<div class="lk-wrap">' +
        '<section class="lk-card">' +
          '<div class="lk-rhd"><h1>🎲 幸运随机空投 · 站长管理台</h1><a class="lk-btn-soft" href="#/lucky">👀 看前台页面 ›</a></div>' +
          '<div class="lk-adm-auth">' +
            '<input type="password" id="lk-adm-key" placeholder="输入工单/后台口令" value="' + esc(savedKey) + '">' +
            '<button type="button" class="lk-go lk-adm-go" id="lk-adm-load">🔓 加载后台数据</button>' +
          '</div>' +
          '<p class="lk-msg" id="lk-adm-msg" hidden></p>' +
          '<div id="lk-adm-body"></div>' +
        '</section>' +
      '</div>';

    var sayA = function (t, bad) {
      var m = el("lk-adm-msg"); if (!m) return;
      m.textContent = t || ""; m.hidden = !t; m.className = "lk-msg" + (bad ? " bad" : "");
    };
    var getKey = function () {
      var k = String((el("lk-adm-key") || {}).value || "").trim();
      try { if (k) localStorage.setItem("fbKey", k); } catch (e) {}
      return k;
    };

    function loadAdmin() {
      var k = getKey();
      if (!k) { sayA("请先输入后台口令", true); return; }
      sayA("正在读取奖池与审核队列…", false);
      fetch("/api/lucky", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "admin_list", key: k }),
      }).then(function (r) { return r.json(); }).then(function (j) {
        if (!A.isCurrent(rid)) return;
        if (!j || !j.ok) throw new Error((j && j.error) || "读取失败");
        sayA("", false);
        paintAdmin(j, k);
      }).catch(function (e) { sayA((e && e.message) || "加载失败", true); });
    }

    function paintAdmin(d, k) {
      var box = el("lk-adm-body"); if (!box) return;
      var p = d.pool || {}, cfg = d.cfg || {}, list = d.list || [];
      var rvCount = list.filter(function (x) { return x.st === "rv"; }).length;

      box.innerHTML =
        '<div class="lk-adm-grid">' +
          '<div class="lk-adm-stat"><small>统一奖池链上余额（0xf1a8…a6c2）</small><b>' + (p.bal != null ? n2(p.bal) : "—") + ' DAI</b>' +
            '<span>已中未发 ' + n2(p.owed) + ' DAI · 本期可开奖 <b class="lk-ok-txt">' + (p.avail != null ? n2(p.avail) : "—") + ' DAI</b></span>' +
            '<div class="lk-cpacts" style="margin-top:8px"><button type="button" class="lk-btn-soft" id="lk-adm-cp">📋 复制奖池地址（手动打 DAI）</button><a class="lk-btn-soft" href="#/scan/' + POOL + '">📒 账本 ›</a></div>' +
          '</div>' +
          '<div class="lk-adm-stat"><small>第 ' + n0(d.round) + ' 期 · 手动开奖控制（3 天不领作废回池）</small>' +
            '<b>🖐 纯手动开奖模式</b>' +
            '<span>目标奖池 ' + n0(cfg.minDraw || 200) + ' DAI · 已登记 ' + n0(d.registered) + ' 钱包 · 待人工复核 <b style="color:#d97706">' + rvCount + '</b> 笔</span>' +
            '<div class="lk-cpacts" style="margin-top:8px">' +
              '<button type="button" class="lk-btn-soft" id="lk-adm-target">⚙️ 改目标奖池(' + n0(cfg.minDraw || 200) + ' DAI)</button>' +
              '<button type="button" class="lk-go lk-adm-trig" id="lk-adm-draw">⚡ 立即手动开奖</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<h3 style="margin:18px 0 10px">📋 中奖审核与发放队列（共 ' + list.length + ' 笔）</h3>' +
        (list.length
          ? '<div class="lk-adm-list">' + list.map(function (x) {
              var canAct = x.st === "rv" || x.st === "bad" || x.st === "up" || x.st === "ok";
              return '<div class="lk-adm-row" data-id="' + esc(x.id) + '">' +
                '<div class="lk-adm-rl">' +
                  '<b>' + (x.tier === "koi" ? "🏆 锦鲤#" + x.rank : "🍀 普照") + ' · 第 ' + x.r + ' 期 · ' + n2(x.amt) + ' DAI</b>' +
                  '<span class="lk-st lk-st-' + esc(x.st) + '">' + esc(ST_TXT[x.st] || x.st) + '</span>' +
                  '<div class="lk-mono" style="font-size:12px;margin-top:4px"><a href="#/scan/' + esc(x.a) + '">' + esc(x.a) + '</a></div>' +
                  (x.dbx ? '<small>DeBox: ' + esc(x.dbx) + '</small> ' : '') +
                  (x.postUrl ? '<small><a href="' + esc(x.postUrl) + '" target="_blank" rel="noopener noreferrer">原帖链接 ↗</a></small> ' : '') +
                  (x.why ? '<p class="lk-adm-why">说明：' + esc(x.why) + '</p>' : '') +
                '</div>' +
                '<div class="lk-adm-rr">' +
                  '<button type="button" class="lk-btn-soft lk-adm-view" data-id="' + esc(x.id) + '">👁 看截图</button>' +
                  (canAct && x.st !== "ok" ? '<button type="button" class="lk-tgo lk-adm-ok" data-id="' + esc(x.id) + '">✅ 通过发币</button>' : '') +
                  (x.st === "ok" ? '<button type="button" class="lk-btn-soft lk-adm-undo" data-id="' + esc(x.id) + '">↩ 撤回待审</button>' : '') +
                  (canAct ? '<button type="button" class="lk-btn-soft lk-adm-rej" data-id="' + esc(x.id) + '">❌ 退回</button>' : '') +
                '</div>' +
                '<div class="lk-adm-img" data-img="' + esc(x.id) + '" hidden></div>' +
              '</div>';
            }).join("") + '</div>'
          : '<p class="muted">暂无中奖记录。</p>');

      var cp = el("lk-adm-cp"); if (cp) cp.onclick = function () { copyText(POOL, cp, "📋 复制奖池地址（手动打 DAI）"); };
      var tgt = el("lk-adm-target");
      if (tgt) tgt.onclick = function () {
        var val = window.prompt("请输入前台展示的目标奖池金额（DAI，仅作进度参考，手动开奖随时可点）：", String(cfg.minDraw || 200));
        if (val == null) return;
        var num = Number(val);
        if (!(num >= 20 && num <= 100000)) { sayA("请输入 20 ~ 100,000 之间的数字", true); return; }
        fetch("/api/lucky", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "config", key: k, autoDraw: false, minDraw: num }) })
          .then(function (r) { return r.json(); }).then(function (j) { if (j.error) throw new Error(j.error); sayA("✅ 目标奖池已更新为 " + n0(j.cfg.minDraw) + " DAI（纯手动开奖）"); loadAdmin(); })
          .catch(function (e) { sayA(e.message || "更新失败", true); });
      };
      var drw = el("lk-adm-draw");
      if (drw) drw.onclick = function () {
        if (!window.confirm("确认立即将当前可用奖池（" + n2(p.avail) + " DAI）启动封榜开奖？封榜后约 1~5 分钟出中奖结果。")) return;
        drw.disabled = true;
        fetch("/api/lucky", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "trigger_draw", key: k }) })
          .then(function (r) { return r.json(); }).then(function (j) { if (j.error) throw new Error(j.error); sayA("⚡ 第 " + j.round + " 期开奖已启动，约 1~5 分钟出中奖结果！"); loadAdmin(); })
          .catch(function (e) { drw.disabled = false; sayA(e.message || "触发失败", true); });
      };
      Array.prototype.forEach.call(box.querySelectorAll(".lk-adm-view"), function (b) {
        b.onclick = function () {
          var id = b.getAttribute("data-id");
          var slot = box.querySelector('.lk-adm-img[data-img="' + id + '"]');
          if (!slot) return;
          if (!slot.hidden && slot.innerHTML) { slot.hidden = true; return; }
          slot.hidden = false; slot.innerHTML = '<p class="muted">加载截图中…</p>';
          fetch("/api/lucky", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "view", key: k, id: id }) })
            .then(function (r) { return r.json(); }).then(function (j) {
              slot.innerHTML = j && j.img ? '<img src="' + esc(j.img) + '" alt="DeBox 宣传帖截图">' : '<p class="muted">' + esc((j && j.error) || "无截图") + '</p>';
            }).catch(function () { slot.innerHTML = '<p class="muted">加载截图失败</p>'; });
        };
      });
      Array.prototype.forEach.call(box.querySelectorAll(".lk-adm-ok"), function (b) {
        b.onclick = function () {
          fetch("/api/lucky", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "approve", key: k, id: b.getAttribute("data-id"), ok: true }) })
            .then(function (r) { return r.json(); }).then(function (j) { if (j.error) throw new Error(j.error); sayA("✅ 已放行，机器人几分钟内自动买成 AiLGNS 发币！"); loadAdmin(); })
            .catch(function (e) { sayA(e.message || "操作失败", true); });
        };
      });
      Array.prototype.forEach.call(box.querySelectorAll(".lk-adm-undo"), function (b) {
        b.onclick = function () {
          fetch("/api/lucky", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "approve", key: k, id: b.getAttribute("data-id"), ok: false }) })
            .then(function (r) { return r.json(); }).then(function (j) { if (j.error) throw new Error(j.error); sayA("↩ 已撤回待人工复核"); loadAdmin(); })
            .catch(function (e) { sayA(e.message || "操作失败", true); });
        };
      });
      Array.prototype.forEach.call(box.querySelectorAll(".lk-adm-rej"), function (b) {
        b.onclick = function () {
          var why = window.prompt("请输入退回原因（将通知中奖人重传）：", "未看到包含 AiLGNS / ailgns.dev 的 DeBox 宣传帖内容，请发帖后重新截清晰图上传");
          if (why == null) return;
          fetch("/api/lucky", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "reject", key: k, id: b.getAttribute("data-id"), why: why }) })
            .then(function (r) { return r.json(); }).then(function (j) { if (j.error) throw new Error(j.error); sayA("❌ 已退回并站内信通知中奖人重传"); loadAdmin(); })
            .catch(function (e) { sayA(e.message || "操作失败", true); });
        };
      });
    }

    el("lk-adm-load").onclick = loadAdmin;
    if (savedKey) loadAdmin();
  }

  A.pages.lucky = function (rid) {
    captureRef();
    if (/^#\/lucky\/admin\b/i.test(location.hash)) {
      renderAdmin(rid);
      return;
    }
    if (!eth || !account) {
      eth = null; account = "";
      try {
        var saved = lc(localStorage.getItem("ib:acct") || "");
        if (isAddr(saved)) account = saved;
      } catch (e) {}
    }
    if (!data) {
      try {
        var c = JSON.parse(localStorage.getItem(CACHE_KEY) || "null");
        if (c && c.pool) data = c;
      } catch (e) {}
    }

    A.app.innerHTML =
      '<div class="lk-wrap">' +
        '<div id="lk-banner" hidden></div>' +
        '<div class="lk-top" id="lk-top"></div>' +
        '<div id="lk-spot" hidden></div>' +
        '<div id="lk-board"></div>' +
      '</div>';

    paintAll();
    fetchLucky(rid).catch(function () {});

    if (!eth && A.wallets && A.wallets.silent) {
      try {
        A.wallets.silent().then(function (a) {
          var al = lc(a || "");
          if (isAddr(al) && al !== account && A.isCurrent(rid)) {
            account = al;
            fetchLucky(rid).catch(function () {});
          }
        }, function () {});
      } catch (e) {}
    }
  };
})();
