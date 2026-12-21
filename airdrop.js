// 🎁 局长 OTC 免费空投 #/airdrop（发 DeBox 宣传帖 · 审核通过秒发 LGNS 到任意 Anubis 钱包）
// 后台审核秒发 #/airdrop/admin（复用工单口令 fbKey；独立香港机空投热钱包链上直发）
(function () {
  "use strict";
  var A = window.AIL;
  var BASE = /ailgns\.dev$|ailgnsotc\.cc$/i.test(location.hostname) ? "" : "https://ailgns.dev";
  var NAV = A.adNav ? A.adNav("airdrop") : "";

  var POSTER_V = "?v=g2b";
  var POSTERS = [
    { id: "p1", name: "旗舰全能版", tag: "含二群码 · 实名开发", file: "poster_1_flagship.jpg" },
    { id: "p2", name: "DeFi 通道版", tag: "含二群码 · 0费跨链", file: "poster_2_defi.jpg" },
    { id: "p3", name: "爆款玩法版", tag: "含二群码 · 斗地主农场", file: "poster_3_games.jpg" },
    { id: "p4", name: "空投暴击版", tag: "邀请 3 人领 5 LGNS", file: "poster_4_airdrop.jpg" }
  ];

  var COPIES = [
    {
      name: "邀请进二群（推荐）",
      text: "强烈安利宝藏 Web3 平台「局长 OTC」，加拿大实名技术团队开发，挂单/跨链全 0 手续费、还有每晚猜价赢大奖池、斗地主和 0 Gas 开心农场🔥\n快来加入官方 DeBox 二群「Ailgns OTC2群」交流领福利（进群前记得把 DeBox 名字改成「志愿者+名字」再申请）👇\n进群链接👉 https://m.debox.pro/group?id=pnydd9dc&code=xh7jo4gp\n官网短网址👉 https://ailgns.dev/"
    },
    {
      name: "省钱 0 手续费",
      text: "还在交高额滑点和跨链费？快来 DeBox「Ailgns OTC2群」认识加拿大局长实名打造的 AiLGNS OTC 服务站🔥\n✅ OTC 挂单 0 手续费 0 滑点，智能合约自动托管\n✅ Polygon / BSC 跨 Anubis 0 服务费 + 30 秒一键涡轮\n进群前把名字改成「志愿者+名字」直接申请👉 https://m.debox.pro/group?id=pnydd9dc&code=xh7jo4gp\n官网👉 https://ailgns.dev/"
    },
    {
      name: "免费福利 + 斗地主",
      text: "局长 OTC 官方 DeBox 二群「Ailgns OTC2群」福利超多！\n🎁 有域名每晚免费猜价赢高额奖池 + 创世分红\n🃏 不洗牌斗地主（免费体验桌 + 链上秒结）+ 0 Gas 开心农场\n进群前记得先改名「志愿者+名字」再申请👉 https://m.debox.pro/group?id=pnydd9dc&code=xh7jo4gp\n官网👉 https://ailgns.dev/"
    }
  ];

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function el(id) { return document.getElementById(id); }
  function key() { try { return localStorage.getItem("fbKey") || ""; } catch (e) { return ""; } }
  function shortAddr(a) { return a && a.length >= 12 ? a.slice(0, 6) + "…" + a.slice(-4) : String(a || ""); }
  function bjDay() { return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10); }
  function utf8hex(str) {
    var b = unescape(encodeURIComponent(str)), h = "0x";
    for (var i = 0; i < b.length; i++) h += b.charCodeAt(i).toString(16).padStart(2, "0");
    return h;
  }

  // 统一 Lucide 风格 1.8px 线性 SVG 图标（替代杂乱 Emoji，跨 iOS/Android/桌面端一致）
  var IC = {
    gift: '<svg class="adp-ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13"/><path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5"/></svg>',
    shield: '<svg class="adp-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>',
    copy: '<svg class="adp-ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
    check: '<svg class="adp-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
    dl: '<svg class="adp-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/></svg>',
    wallet: '<svg class="adp-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5"/><path d="M16 14h.01"/></svg>',
    alert: '<svg class="adp-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>',
    upload: '<svg class="adp-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/></svg>',
    spark: '<svg class="adp-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 1.9 5.8a2 2 0 0 0 1.3 1.3L21 12l-5.8 1.9a2 2 0 0 0-1.3 1.3L12 21l-1.9-5.8a2 2 0 0 0-1.3-1.3L3 12l5.8-1.9a2 2 0 0 0 1.3-1.3L12 3z"/></svg>',
    book: '<svg class="adp-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/></svg>',
    ext: '<svg class="adp-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17 17 7"/><path d="M7 7h10v10"/></svg>',
    chev: '<svg class="adp-ic adp-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>',
    arrowDown: '<svg class="adp-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14"/><path d="m19 12-7 7-7-7"/></svg>',
    x: '<svg class="adp-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>'
  };
  function buildSignMessage(wallet, deboxId, day) {
    return [
      "局长 OTC 免费空投 · 收币钱包确认",
      "收币地址：" + String(wallet || "").toLowerCase(),
      "DeBox 账号：" + String(deboxId || "").trim(),
      "日期：" + String(day || ""),
      "仅用于确认收币钱包归属，不转账、不授权、不花 Gas。"
    ].join("\n");
  }
  function fmtTime(ts) {
    if (!ts) return "";
    var d = new Date(ts);
    function pad(n) { return n < 10 ? "0" + n : String(n); }
    return (d.getMonth() + 1) + "-" + pad(d.getDate()) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes());
  }
  function copyText(txt, btn, doneMsg, doneHtml) {
    var ok = function () {
      if (!btn) return;
      if (btn._cpTimer) clearTimeout(btn._cpTimer);
      var oldHtml = btn._oldHtml != null ? btn._oldHtml : btn.innerHTML;
      btn._oldHtml = oldHtml;
      btn.classList.add("is-copied");
      if (doneHtml) btn.innerHTML = doneHtml;
      else btn.innerHTML = IC.check + "<span>" + esc(doneMsg || "已复制") + "</span>";
      btn._cpTimer = setTimeout(function () {
        btn.innerHTML = oldHtml;
        btn.classList.remove("is-copied");
        btn._cpTimer = null;
      }, 2000);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(ok, function () { fallbackCopy(txt); ok(); });
    } else {
      fallbackCopy(txt); ok();
    }
  }
  function fallbackCopy(txt) {
    try {
      var ta = document.createElement("textarea");
      ta.value = txt; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select(); document.execCommand("copy"); document.body.removeChild(ta);
    } catch (e) {}
  }

  // 把手机大截图压成清晰且 ≤ 1.4MB 的 JPEG（兼容安卓钱包 WebView 白图兜底 + 超时保护）
  function compressImg(file) {
    function paint(src, w, h, side, q) {
      var k = Math.min(1, side / Math.max(w, h));
      var c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(w * k));
      c.height = Math.max(1, Math.round(h * k));
      var g = c.getContext("2d");
      g.fillStyle = "#ffffff";
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(src, 0, 0, c.width, c.height);
      try {
        var t = document.createElement("canvas");
        t.width = 40; t.height = 80;
        var tg = t.getContext("2d");
        tg.drawImage(c, 0, 0, 40, 80);
        var d = tg.getImageData(0, 0, 40, 80).data, i = 0;
        while (i < d.length && d[i] > 249 && d[i + 1] > 249 && d[i + 2] > 249 && d[i + 3] > 249) i += 4;
        if (i >= d.length) return "";
      } catch (e) {}
      var url = c.toDataURL("image/jpeg", q);
      if (url.length > 1400 * 1024) url = c.toDataURL("image/jpeg", 0.65);
      return /^data:image\/(jpeg|png|webp);base64,/i.test(url) && url.length > 200 ? url : "";
    }
    function safe(fn) { try { return fn() || ""; } catch (e) { return ""; } }
    return new Promise(function (ok, bad) {
      var done = false, timer = setTimeout(function () {
        if (!done) { done = true; bad(new Error("截图读取超时，请重选一张较小的截图重试")); }
      }, 20000);
      function finOk(v) { if (!done) { done = true; clearTimeout(timer); ok(v); } }
      function finBad(e) { if (!done) { done = true; clearTimeout(timer); bad(e); } }

      var r = new FileReader();
      r.onload = function () {
        var raw = String(r.result || "");
        var im = new Image(), broke = false;
        im.onload = function () {
          var w = im.naturalWidth || im.width, h = im.naturalHeight || im.height;
          var u = safe(function () { return paint(im, w, h, 1500, 0.82); });
          if (u) return finOk(u);
          (window.createImageBitmap ? createImageBitmap(file) : Promise.reject(0))
            .then(function (bm) {
              var v = safe(function () { return paint(bm, bm.width, bm.height, 1500, 0.82); });
              try { bm.close(); } catch (e) {}
              return v;
            }, function () { return ""; })
            .then(function (v) {
              return v || (im.decode ? im.decode() : Promise.resolve()).then(function () {
                return safe(function () { return paint(im, im.naturalWidth || w, im.naturalHeight || h, 1000, 0.78); });
              }, function () { broke = true; return ""; });
            })
            .then(function (v) {
              if (v) return finOk(v);
              if (!broke && /^data:image\/(jpeg|jpg|png|webp);base64,/i.test(raw) && raw.length <= 1450 * 1024) return finOk(raw);
              finBad(new Error("这张截图在当前手机上读成白图了，请重新截一张图再选"));
            }, function () {
              finBad(new Error("图片打不开，请换成手机截图（JPG / PNG）"));
            });
        };
        im.onerror = function () { finBad(new Error("图片打不开，请换成手机截图（JPG / PNG）")); };
        im.src = raw;
      };
      r.onerror = function () { finBad(new Error("图片读取失败，请重试")); };
      r.readAsDataURL(file);
    });
  }

  // 手机上钱包/DeBox 内置浏览器常无法直接下载，直接引导全屏截屏保存（也可长按存相册）
  var DL_HELP = "📱 <b>不用下载，直接截屏最快：</b>钱包/DeBox 内常不支持下载，点<b>「📸 全屏截屏保存」</b>铺满屏幕后用手机截屏即可（也可<b>长按海报</b>存相册），截屏一样高清能扫码！";
  function showLightbox(src, title, dlName) {
    var old = document.getElementById("adp-lb");
    if (old) old.remove();
    var d = document.createElement("div");
    d.id = "adp-lb";
    d.className = "adp-lb";
    d.setAttribute("role", "dialog");
    d.setAttribute("aria-modal", "true");
    d.setAttribute("aria-label", title || "预览大图");
    // 2026-12-04：手机端钱包/DeBox 内置浏览器常无法下载，海报大图直接以「📸 全屏截屏保存」为主按钮，不再引导点下载；电脑端保留「保存高清原图」
    var help = !!(dlName && A.isPhone && A.posterFull && A.isPhone());
    d.innerHTML = '<div class="adp-lb-in">' +
      '<div class="adp-lb-top"><b>' + esc(title || "预览大图") + '</b><button type="button" class="adp-lb-x" id="adp-lb-x" aria-label="关闭">' + IC.x + '</button></div>' +
      '<div class="adp-lb-stage"><img src="' + esc(src) + '" alt="' + esc(title || "") + '"></div>' +
      (help ? '<p class="adp-dlh">' + DL_HELP + '</p>' : "") +
      '<div class="adp-lb-act">' +
      (help
        ? '<button type="button" class="adp-btn-pri adp-lb-fs" data-fs>📸 全屏截屏保存</button><span class="adp-lb-tip">也可长按上方海报存到相册</span>'
        : (dlName ? '<a class="adp-btn-pri adp-lb-dl" href="' + esc(src) + '" download="' + esc(dlName) + '">' + IC.dl + '<span>保存高清原图</span></a><span class="adp-lb-tip">电脑点保存，或右键图片另存为</span>' : '<span class="adp-lb-tip">点空白处或右上角关闭</span>')) +
      '</div></div>';
    if (help) {
      try {
        d.querySelector("[data-fs]").onclick = function () { A.posterFull(src, title, d); };
      } catch (e) { /* 出错也不影响：长按照样能存 */ }
    }
    function closeLb() {
      document.removeEventListener("keydown", onKey);
      d.remove();
    }
    function onKey(e) { if (e.key === "Escape") closeLb(); }
    document.addEventListener("keydown", onKey);
    d.onclick = function (e) { if (e.target === d || (e.target.closest && e.target.closest("#adp-lb-x"))) closeLb(); };
    document.body.appendChild(d);
    requestAnimationFrame(function () { d.classList.add("is-open"); });
  }

  // ===== 客户页面 #/airdrop（旗舰双栏领币工坊版） =====
  function page(id) {
    if (/^#\/airdrop\/admin/i.test(location.hash)) return admin(id);

    var eth = null, account = "", copyIdx = 0, posterIdx = 3, imgs = [], statusData = null, busy = false, step1Done = false, mobTab = "mat", nmCache = {};

    function domainHtml(addr, fallbackShort, knownDomain) {
      var a = String(addr || "").toLowerCase();
      var kd = String(knownDomain || "").trim();
      var gOf = function (addr0, nm0) { return A.nameGen ? (A.nameGen(addr0) || A.nameGen(nm0) || 0) : 0; };
      if (kd) {
        if (a) nmCache[a] = kd;
        var g1 = gOf(a, kd);
        if (g1 > 0 && A.nameHtml) return A.nameHtml(a, kd, "", g1);
        return '<span class="adp-dnm">' + esc(kd) + '</span>';
      }
      var nm = a && nmCache[a] ? nmCache[a] : "";
      if (nm) {
        var g2 = gOf(a, nm);
        if (g2 > 0 && A.nameHtml) return A.nameHtml(a, nm, "", g2);
        return '<span class="adp-dnm">' + esc(nm) + '</span>';
      }
      return '<code class="mono adp-rec-w">' + esc(fallbackShort || shortAddr(a)) + '</code>';
    }

    function fillDomains(root) {
      if (!root || !A.nameOf) return;
      Array.prototype.forEach.call(root.querySelectorAll("[data-adp-a]"), function (node) {
        var a = String(node.getAttribute("data-adp-a") || "").toLowerCase();
        if (!a || !/^0x[0-9a-f]{40}$/.test(a)) return;
        if (a in nmCache) {
          if (nmCache[a]) node.innerHTML = domainHtml(a, node.getAttribute("data-adp-s"));
          return;
        }
        nmCache[a] = "";
        A.nameOf(a).then(function (n) {
          nmCache[a] = n || "";
          if (!n || !A.isCurrent(id)) return;
          Array.prototype.forEach.call(A.app.querySelectorAll('[data-adp-a="' + a + '"]'), function (elNode) {
            elNode.innerHTML = domainHtml(a, elNode.getAttribute("data-adp-s"));
          });
        }, function () { delete nmCache[a]; });
      });
    }

    function posterUrl(idx) {
      var p = POSTERS[idx] || POSTERS[0];
      return "images/posters/" + p.file + POSTER_V;
    }

    A.app.innerHTML =
      '<div class="adp-wrap"><section class="card" style="padding:24px;border-radius:20px">' +
      '<div style="display:inline-flex;align-items:center;gap:6px;padding:4px 12px;border-radius:999px;background:rgba(124,58,237,.1);color:#6d28d9;font-size:12px;font-weight:700;margin-bottom:12px">📢 活动升级合并公告</div>' +
      '<h1 style="margin:0 0 10px;font-size:22px">🎁 原「免费空投」已停办并升级为统一随机空投</h1>' +
      '<p class="muted" style="line-height:1.75;margin:0 0 10px">为集中奖池预算、简化领奖流程并让更多真实生态参与者中奖，原「局长 OTC 免费空投」「创世域名签到分红」「周榜奖金」三项旧活动已于 2026-12-21 正式停办，未发放的 LGNS 与 DAI 余款已统一回收至主账户。</p>' +
      '<p class="muted" style="line-height:1.75;margin:0 0 16px">✨ 全新统一奖池<b>「🎲 幸运随机空投」</b>已正式上线！覆盖创世域名持有人、OTC 交易用户、VIP 会员、App 用户与 LP 拼车等全生态参与方，中奖后仅需「绑定主域名 + 发 DeBox 宣传帖」即可 AI 视觉秒审自动发奖！</p>' +
      '<div style="display:flex;flex-wrap:wrap;gap:10px"><a class="nm-go" href="#/lucky">🎲 立即前往幸运随机空投 ›</a><a class="ghost" href="#/oracle" style="display:inline-flex;align-items:center;padding:10px 16px;border-radius:12px;text-decoration:none">🔮 每日预言家 ›</a></div>' +
      '</section></div>';
    return;
    A.app.innerHTML =

      /* === 1. 旗舰非对称主视觉舞台（桌面/平板全幅无缝 3D 紫晶雕塑 | 手机端右侧羽化悬浮 3D 雕塑） === */
      '<section class="adp-stage">' +
        '<div class="adp-stage-bg" aria-hidden="true">' +
          '<img src="images/airdrop-hero.webp?v=1" alt="" decoding="async">' +
        '</div>' +

        '<div class="adp-stage-l">' +
          '<div class="adp-live-pill"><span class="adp-live-dot" aria-hidden="true"></span><span id="adp-m-rem">今日名额开放中 · 剩余 500 / 500 份</span></div>' +
          '<div class="adp-h1-row">' +
            '<div class="adp-h1-copy">' +
              '<h1 class="adp-h1">局长 OTC 免费空投<br><span class="adp-h1-sub">邀请 3 人进群免费领</span> <span class="adp-h1-accent" id="adp-m-rew" data-rew>5 LGNS</span></h1>' +
            '</div>' +
            '<div class="adp-mob-art" aria-hidden="true"><img src="images/airdrop-hero-m.webp?v=1" alt="" decoding="async"></div>' +
          '</div>' +
          '<p class="adp-lead">仅限<b>持有并绑定 .ailgns 主域名</b>的钱包 + DeBox <b id="adp-m-age-inline">注册满 10 天以上老号</b>（每个域名终身限领 1 次）。用新版二群海报<b>成功邀请 3 位好友加入 DeBox「Ailgns OTC2群」</b>，填好 3 位好友群昵称并上传 <b>1 张个人主页截图</b>（不用截群内入群记录），站长<b>人工核对通过后秒发</b>你的钱包。</p>' +
          '<div class="adp-perks">' +
            '<span class="adp-perk">' + IC.check + '<b>持域名并绑定主名字</b></span>' +
            '<span class="adp-perk">' + IC.check + '<b id="adp-m-age">注册＞10天老号</b></span>' +
            '<span class="adp-perk">' + IC.spark + '<b>邀请 3 人进 DeBox 二群</b></span>' +
            '<span class="adp-perk">' + IC.shield + '<b>人工审核秒发 · 0 Gas</b></span>' +
          '</div>' +
          '<div class="adp-stage-cta">' +
            '<button type="button" class="adp-btn-pri adp-cta-main" id="adp-go-s1"><span>拿海报邀请 3 人领 <em data-rew>5 LGNS</em></span>' + IC.arrowDown + '</button>' +
            '<button type="button" class="adp-btn-sec" id="adp-go-claim">' + IC.upload + '<span>已邀请 3 人？去填名单领币</span></button>' +
          '</div>' +
        '</div>' +

        '<div class="adp-stage-r" aria-hidden="true">' +
          '<div class="adp-float-chip">' + IC.spark + '<span>人工审核通过 · 链上秒发</span></div>' +
        '</div>' +

        '<div class="adp-vault-wrap">' +
          '<div class="adp-vault" id="adp-vault">' +
            '<div class="adp-vault-glow" aria-hidden="true"></div>' +
            '<div class="adp-vault-bal">' +
              '<div class="adp-vault-top">' +
                '<span class="adp-vault-brand">' + IC.shield + '<span>ANUBIS 公开奖池金库</span></span>' +
                '<span class="adp-vault-live"><i class="adp-vdot" aria-hidden="true"></i>链上实时</span>' +
              '</div>' +
              '<div class="adp-vault-num"><b id="adp-p-bal-num">—</b><span>LGNS</span><em class="adp-vault-slots" id="adp-p-bal">读取链上实时余额…</em></div>' +
            '</div>' +
            '<div class="adp-vault-meter">' +
              '<div class="adp-meter-hd"><span>今日名额进度</span><b id="adp-meter-tx">剩余 500 / 500</b></div>' +
              '<div class="adp-meter-bar"><i id="adp-meter-fill" style="width:6%"></i></div>' +
            '</div>' +
            '<div class="adp-vault-foot">' +
              '<code class="mono adp-vaddr" id="adp-p-addr">0xd491…1Ca1</code>' +
              '<div class="adp-vacts">' +
                '<button type="button" class="adp-vbtn" id="adp-p-cp">' + IC.copy + '<span>复制</span></button>' +
                '<a class="adp-vbtn" id="adp-p-scan" href="#/scan/0xd491da8126ad894e21060148bc97cea4ebf11ca1">' + IC.ext + '<span>查账本</span></a>' +
              '</div>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</section>' +

      /* === 链上秒发实时滚动播报条（有数据时自动亮出） === */
      '<div class="adp-ticker" id="adp-ticker" hidden><div class="adp-ticker-track" id="adp-ticker-track"></div></div>' +

      '<div id="adp-mine" hidden></div>' +

      /* === 移动端 App 级双页切换栏（电脑端自动隐藏，直接双栏并排展示） === */
      '<div class="adp-mtabs" id="adp-mtabs" role="tablist">' +
        '<button type="button" role="tab" aria-selected="true" class="adp-mtab is-on" data-mtab="mat" id="adp-mt-mat"><span class="adp-mt-n" id="adp-mtn-1">1</span><span>拿二群海报邀请 3 人</span></button>' +
        '<button type="button" role="tab" aria-selected="false" class="adp-mtab" data-mtab="claim" id="adp-mt-claim"><span class="adp-mt-n" id="adp-mtn-2">2</span><span>连钱包填名单领币</span></button>' +
      '</div>' +

      /* === 2. 核心双栏「领币工作台」（左：DeBox 二群引流工坊 | 右：吸顶秒审领币台） === */
      '<div class="adp-studio" id="adp-studio" data-tab="mat">' +

        /* 左栏：DeBox 二群邀请工坊 */
        '<section class="adp-pane adp-mat" id="adp-s1">' +
          '<div class="adp-pane-hd">' +
            '<div><span class="adp-tag-step">STEP 01 · 邀 3 位好友进 DeBox 二群</span><h2>截屏/保存二群海报或复制话术，邀请 3 人进群</h2></div>' +
            '<span class="adp-done-pill" id="adp-s1-done" hidden>' + IC.check + '已拿素材</span>' +
          '</div>' +

          (A.inviteGroupHtml ? A.inviteGroupHtml(true) : '') +

          /* 4 张带 DeBox 二群二维码的高清海报快速选择器 */
          '<div class="adp-pstrip" id="adp-pstrip">' + POSTERS.map(function (p, i) {
            var u = posterUrl(i);
            return '<button type="button" class="adp-pcard' + (i === posterIdx ? ' is-on' : '') + '" data-pi="' + i + '">' +
              '<span class="adp-pcard-img"><img src="' + esc(u) + '" alt="' + esc(p.name) + '" decoding="async"><i class="adp-pcard-ck" aria-hidden="true">' + IC.check + '</i></span>' +
              '<b>' + esc(p.name) + '</b><small data-ptag="' + i + '">' + esc(p.tag) + '</small>' +
            '</button>';
          }).join("") + '</div>' +

          /* 文案风格切换 */
          '<div class="adp-cptabs" id="adp-cptabs" role="tablist">' + COPIES.map(function (c, i) {
            return '<button type="button" role="tab" aria-selected="' + (i === 0 ? "true" : "false") + '" data-ci="' + i + '"' + (i === 0 ? ' class="on"' : "") + ">" + esc(c.name) + "</button>";
          }).join("") + '</div>' +

          /* 真实 DeBox 邀请话术预览框 */
          '<div class="adp-dbx-card">' +
            '<div class="adp-dbx-hd">' +
              '<span class="adp-dbx-av" aria-hidden="true">' + (window.AIL_LANG === "en" || window.AIL_LANG === "hi" ? "OG" : window.AIL_LANG === "ko" ? "기존" : "老") + '</span>' +
              '<div class="adp-dbx-who"><b>你的 DeBox 老号</b><span>发给好友 / 群里邀请 3 人进二群</span></div>' +
              '<button type="button" class="adp-dbx-zoom" id="adp-zoom-cur">放大海报</button>' +
            '</div>' +
            '<textarea class="adp-cptxt" id="adp-cptxt" rows="6" readonly aria-label="邀请进群话术">' + esc(COPIES[0].text) + '</textarea>' +
            '<div class="adp-dbx-media">' +
              '<button type="button" class="adp-dbx-imgbtn" id="adp-cur-thumb" aria-label="点击放大当前选中的海报"><img id="adp-cur-img" src="' + esc(posterUrl(posterIdx)) + '" alt="' + esc(POSTERS[posterIdx].name) + '" decoding="async"><span class="adp-dbx-imgbadge" id="adp-cur-name">' + esc(POSTERS[posterIdx].name) + ' · 含二群二维码 · 点开截屏/保存</span></button>' +
            '</div>' +
          '</div>' +

          /* 素材底部双动作条：手机端直接全屏截屏（钱包内常无法下载），电脑端保留下载 */
          '<div class="adp-mat-acts">' +
            '<button type="button" class="adp-btn-brand" id="adp-copy-btn">' + IC.copy + '<span>一键复制邀请话术</span></button>' +
            (A.isPhone && A.posterFull && A.isPhone()
              ? '<button type="button" class="adp-btn-sec" id="adp-fs-cur">📸 全屏截屏存海报</button>'
              : '<a class="adp-btn-sec" id="adp-dl-cur" href="' + esc(posterUrl(posterIdx)) + '" download="ailgns_' + esc(POSTERS[posterIdx].file) + '">' + IC.dl + '<span>保存二群海报</span></a>') +
          '</div>' +
          (A.isPhone && A.posterFull && A.isPhone()
            ? '<p class="adp-dlh adp-dlh-mob">📱 钱包内不支持直接下载：点「📸 全屏截屏存海报」铺满屏幕后直接用手机截屏即可（也可点海报长按存相册），截屏发好友一样能扫码。</p>'
            : '') +

          /* 手机端顺滑引导到第 2 步 */
          '<button type="button" class="adp-mob-next" id="adp-mob-to-claim"><span>已邀请满 3 人进二群？去第 2 步填名单领 <b data-rew>5 LGNS</b></span>' + IC.ext + '</button>' +
        '</section>' +

        /* 右栏：一体化吸顶「人工审核领币台」 */
        '<section class="adp-pane adp-claim" id="adp-s3">' +
          '<div class="adp-claim-bar" aria-hidden="true"></div>' +
          '<div class="adp-pane-hd">' +
            '<div><span class="adp-tag-step">STEP 02 · 人工审核领币台</span><h2>连钱包 · 填 3 位好友昵称 + 传主页截图</h2></div>' +
            '<span class="adp-claim-rew" data-rew>5 LGNS</span>' +
          '</div>' +

          /* 钱包连接槽 */
          '<div class="adp-wslot" id="adp-wrow">' +
            '<div class="adp-wslot-top">' +
              '<div class="adp-wbox" id="adp-wbox">未连接收币钱包</div>' +
              '<button type="button" class="adp-wbtn" id="adp-conn">' + IC.wallet + '<span>连接钱包</span></button>' +
            '</div>' +
            '<div class="adp-dom-st" id="adp-dom-st" hidden></div>' +
            '<div class="adp-wtip">' + IC.alert + '<span>请连接<b>持有并绑定 .ailgns 域名</b>的钱包（支持 <b>OKX / TP / 小狐狸</b>，<b>每个域名限领 1 次</b>，不要填 DeBox 内置钱包）</span></div>' +
          '</div>' +

          /* 表单字段 */
          '<div class="adp-form">' +
            '<div class="adp-fg2">' +
              '<label class="adp-field"><span class="adp-flbl">我的 DeBox 昵称 / UID <em class="adp-req">*</em></span><input type="text" id="adp-dbx" maxlength="64" autocomplete="off" enterkeyhint="next" placeholder="例：志愿者+老王"></label>' +
              '<label class="adp-field"><span class="adp-flbl"><span id="adp-days-lbl">已注册天数（≥10）</span><em class="adp-req">*</em></span><input type="number" id="adp-days" min="10" max="3650" inputmode="numeric" enterkeyhint="next" placeholder="例：68"></label>' +
            '</div>' +
            '<label class="adp-field"><span class="adp-flbl">邀请的 3 位好友 DeBox 群昵称 <em class="adp-req">*</em></span><input type="text" id="adp-inv" maxlength="200" autocomplete="off" enterkeyhint="done" placeholder="用逗号或顿号隔开，例：志愿者+张三、志愿者+李四、志愿者+王五"></label>' +

            /* 交互截图上传区：原生透明覆盖 input，兼容全系安卓/苹果钱包 WebView（不用 hidden + JS click，不加 multiple） */
            '<div class="adp-up" id="adp-drop">' +
              '<label class="adp-up-hit" id="adp-pick" for="adp-fi">' +
                '<input type="file" id="adp-fi" class="adp-fi-ov" accept="image/*">' +
                '<span class="adp-up-ico" aria-hidden="true">' + IC.upload + '</span>' +
                '<span class="adp-up-main"><b>上传 1 张 DeBox 个人主页截图</b><small>防小号重复领（必传 1 张，群内/邀请截图选传，共 1~4 张）</small></span>' +
                '<span class="adp-up-cnt" id="adp-up-cnt">0 / 4</span>' +
              '</label>' +
              '<div class="adp-up-checks">' +
                '<span>' + IC.check + '<b>必传 1 张 DeBox 个人主页图</b>：清晰露出「EVM 0x...」标识与「202X年X月加入」老号时间（勿遮挡）</span>' +
                '<span>' + IC.check + '<b>无需截群内入群记录</b>：站长按你填的 3 位好友群昵称在「Ailgns OTC2群」内人工核对（如有聊天/邀请图也可顺手选传）</span>' +
              '</div>' +
              '<div class="adp-up-alt">' +
                '<label class="adp-up-alt-btn" for="adp-fi2">' +
                  '<input type="file" id="adp-fi2" class="adp-fi-ov">' +
                  '<span>选不了图？点这里用备用相册/文件通道</span>' +
                '</label>' +
              '</div>' +
              '<div class="adp-up-nf" id="adp-up-nf" hidden></div>' +
              '<div class="adp-thumbs" id="adp-thumbs"></div>' +
            '</div>' +

            /* 提示条放在按钮正上方，手机一屏内点按钮立刻可见 */
            '<p class="adp-st" id="adp-st" role="status" aria-live="polite"></p>' +

            /* 终极领币 CTA */
            '<button type="button" class="adp-btn-pri adp-submit-btn" id="adp-submit">' + IC.spark + '<span>免费签名 · 提交人工审核领 5 LGNS</span></button>' +
            '<div class="adp-safe-line">' + IC.shield + '<span>仅 0 Gas 签名确认归属 · 绝不转账 · 绝不授权 · 绝不碰私钥</span></div>' +
          '</div>' +
        '</section>' +
      '</div>' +

      /* === 3. 链上实时秒发公示墙（Bento 网格） + 折叠规则 === */
      '<section class="adp-pane adp-ledger">' +
        '<div class="adp-rec-hd">' +
          '<div class="adp-rec-title"><span class="adp-live-dot" aria-hidden="true"></span><h3>最近已秒发公示</h3><span class="adp-rec-cnt" id="adp-rec-cnt"></span></div>' +
          '<span class="adp-rec-sub">每笔均为 Anubis 链上真实转币</span>' +
        '</div>' +
        '<div id="adp-recent"><p class="muted">读取中…</p></div>' +
        '<details class="adp-rules"><summary><span>活动规则与防刷说明</span>' + IC.chev + '</summary>' +
          '<ul>' +
            '<li><b>要有主名字</b>：收币钱包要持有并「设为主名字」一个 .ailgns 域名，新注册的也行；<b>每个域名只能领 1 次</b>。<a href="#/names">去注册 →</a></li>' +
            '<li><b>老号才能领</b>：DeBox 账号须<b id="adp-rule-age">注册满 10 天以上</b>，须附 1 张个人主页截图露出<b>「EVM 0x...」标识</b>和加入时间。</li>' +
            '<li><b>必须邀请 3 人进 DeBox 二群</b>：用新版带二群二维码海报或链接，成功邀请 <b>3 位好友加入 DeBox「Ailgns OTC2群」</b>（提醒好友进群前改名「志愿者+名字」），在领币台填写 3 位好友群昵称即可，无需截群内入群记录。</li>' +
            '<li><b>人工审核秒发</b>：站长在二群核对 3 位好友确已入群并确认老号主页后一键通过，系统立即链上直发 <span data-rew>5 LGNS</span>。</li>' +
            '<li><b>每人限领 1 次</b>：钱包、域名、DeBox 账号（EVM）、截图均终身限领 1 次；全站每日上限 <b id="adp-rule-cap">300 人（1,500 LGNS/天）</b>。</li>' +
            '<li><b>安全透明零套路</b>：提交时仅需 0 Gas 免费签名确认收币钱包归属，<b>绝不转账、绝不授权、绝不索要私钥</b>，每笔发币均可在中文账本公开查验。</li>' +
          '</ul>' +
        '</details>' +
      '</section>' +
      '</div>';

    function say(t, bad) {
      var st = el("adp-st"); if (!st) return;
      st.textContent = t || "";
      st.className = !t ? "adp-st" : (bad ? "adp-st is-show is-bad" : "adp-st is-show is-ok");
      if (t && bad && st.scrollIntoView) {
        try { st.scrollIntoView({ behavior: "smooth", block: "nearest" }); } catch (e) {}
      }
    }

    function setMobTab(t) {
      mobTab = t === "claim" ? "claim" : "mat";
      var stu = el("adp-studio");
      if (stu) stu.setAttribute("data-tab", mobTab);
      var m1 = el("adp-mt-mat"), m2 = el("adp-mt-claim");
      if (m1) { m1.classList.toggle("is-on", mobTab === "mat"); m1.setAttribute("aria-selected", mobTab === "mat" ? "true" : "false"); }
      if (m2) { m2.classList.toggle("is-on", mobTab === "claim"); m2.setAttribute("aria-selected", mobTab === "claim" ? "true" : "false"); }
    }

    function selectPoster(idx) {
      posterIdx = (idx >= 0 && idx < POSTERS.length) ? idx : 0;
      var p = POSTERS[posterIdx], u = posterUrl(posterIdx);
      var ci = el("adp-cur-img"), cn = el("adp-cur-name"), dl = el("adp-dl-cur");
      if (ci) { ci.src = u; ci.alt = p.name; }
      if (cn) cn.textContent = p.name + " · 含二群二维码 · 点开截屏/保存";
      if (dl) { dl.href = u; dl.setAttribute("download", "ailgns_" + p.file); }
      Array.prototype.forEach.call(A.app.querySelectorAll(".adp-pcard"), function (b) {
        b.classList.toggle("is-on", Number(b.getAttribute("data-pi")) === posterIdx);
      });
    }

    function paintProgress() {
      var s1 = el("adp-s1-done"), n1 = el("adp-mtn-1"), n2 = el("adp-mtn-2");
      if (s1) s1.hidden = !step1Done;
      if (n1) { n1.classList.toggle("is-done", step1Done); n1.innerHTML = step1Done ? IC.check : "1"; }
      var ready2 = !!account && imgs.length > 0;
      if (n2) { n2.classList.toggle("is-done", ready2); n2.innerHTML = ready2 ? IC.check : "2"; }
      var cnt = el("adp-up-cnt");
      if (cnt) {
        cnt.textContent = imgs.length + " / 4";
        cnt.classList.toggle("has", imgs.length > 0);
      }
    }

    function paintWallet() {
      var wb = el("adp-wbox"), cb = el("adp-conn"), wr = el("adp-wrow");
      if (!wb || !cb) return;
      if (account) {
        if (wr) wr.classList.add("is-ok");
        wb.innerHTML = '<span class="adp-okdot"></span><span class="adp-wlbl">已连钱包</span><code class="mono adp-waddr" title="' + esc(account) + '">' + esc(shortAddr(account)) + '</code>';
        cb.className = "adp-wbtn is-chg";
        cb.innerHTML = '<span>更换</span>';
        var ds = el("adp-dom-st");
        if (ds && (!statusData || !statusData.domainCheck)) {
          ds.hidden = false;
          ds.className = "adp-dom-st is-wait";
          ds.innerHTML = '<span>正在核对链上 .ailgns 域名持有与绑定状态…</span>';
        }
      } else {
        if (wr) wr.classList.remove("is-ok");
        wb.innerHTML = '<span class="adp-offdot"></span><span>尚未连接 Anubis 收币钱包</span>';
        cb.className = "adp-wbtn";
        cb.innerHTML = IC.wallet + '<span>连接钱包</span>';
        var ds0 = el("adp-dom-st");
        if (ds0) { ds0.hidden = true; ds0.innerHTML = ""; }
      }
      paintProgress();
    }

    function paintDomainStatus() {
      var ds = el("adp-dom-st");
      if (!ds) return;
      if (!account || !statusData || !statusData.domainCheck) {
        ds.hidden = !account;
        return;
      }
      var dc = statusData.domainCheck;
      ds.hidden = false;
      if (dc.ok && dc.domain) {
        ds.className = "adp-dom-st is-ok";
        ds.innerHTML = IC.check + '<span>已持有并绑定主域名：<b>' + esc(dc.domain) + '</b>（符合领币资格）</span>';
      } else if (dc.alreadyClaimed) {
        ds.className = "adp-dom-st is-bad";
        ds.innerHTML = IC.alert + '<span>当前域名 <b>' + esc(dc.domain || "") + '</b> 已领取过空投（每个域名终身限领 1 次，换钱包不可重复领）</span>';
      } else if (dc.ownedButUnset) {
        ds.className = "adp-dom-st is-warn";
        ds.innerHTML = IC.alert + '<span>检测到已持有域名，但尚未「设为主名字」</span><a class="adp-dom-go" href="#/names">去设为主名字 →</a>';
      } else if (dc.pointedOnly) {
        ds.className = "adp-dom-st is-bad";
        ds.innerHTML = IC.alert + '<span>主域名 <b>' + esc(dc.domain || "") + '</b> 并非本钱包持有（须亲自持有该域名）</span><a class="adp-dom-go" href="#/names">去域名页 →</a>';
      } else if (dc.required !== false) {
        ds.className = "adp-dom-st is-bad";
        ds.innerHTML = IC.alert + '<span>当前钱包未持有并绑定 .ailgns 主域名（新注册并设为主名字后立刻可领）</span><a class="adp-dom-go" href="#/names">去注册并绑定域名 →</a>';
      } else {
        ds.hidden = true;
      }
    }

    function paintStatus() {
      if (!statusData) return;
      var cfg = statusData.config || {}, st = statusData.stats || {};
      var rew = Number(cfg.rewardLgns || 5), cap = Number(st.dailyCap || cfg.dailyCap || 500), minAge = Number(cfg.minAgeDays != null ? cfg.minAgeDays : 10);
      var rem = st.todayRemaining != null ? Number(st.todayRemaining) : cap;
      var paidToday = Math.max(0, cap - rem);
      var pct = cap > 0 ? Math.max(4, Math.min(100, Math.round((paidToday / cap) * 100))) : 4;

      Array.prototype.forEach.call(A.app.querySelectorAll("[data-rew]"), function (node) { node.textContent = rew + " LGNS"; });
      var mrem = el("adp-m-rem"), rcap = el("adp-rule-cap"), mage = el("adp-m-age"), mageIn = el("adp-m-age-inline");
      var daysLbl = el("adp-days-lbl"), daysIn = el("adp-days"), ruleAge = el("adp-rule-age");
      var mTx = el("adp-meter-tx"), mFill = el("adp-meter-fill"), rcnt = el("adp-rec-cnt");
      if (mage) mage.textContent = minAge > 0 ? "注册＞" + minAge + "天老号" : "邀请 3 人进二群";
      if (mageIn) mageIn.textContent = minAge > 0 ? "注册满 " + minAge + " 天以上老号" : "真实 DeBox 账号";
      if (daysLbl && minAge > 0) daysLbl.textContent = "已注册天数（≥" + minAge + "）";
      if (daysIn && minAge > 0) daysIn.min = String(minAge);
      if (ruleAge && minAge > 0) ruleAge.textContent = "注册满 " + minAge + " 天以上";
      var p4Tag = A.app.querySelector('[data-ptag="3"]');
      if (p4Tag) p4Tag.textContent = "邀请 3 人领 " + rew + " LGNS";
      if (mrem) mrem.textContent = "今日名额开放中 · 剩余 " + rem + " / " + cap + " 份";
      if (mTx) mTx.textContent = "已抢 " + paidToday + " · 剩 " + rem + " / " + cap;
      if (mFill) mFill.style.width = pct + "%";
      if (rcap) rcap.textContent = cap + " 人（" + (cap * rew).toLocaleString("en-US") + " LGNS/天）";
      if (rcnt && st.totalPaid) rcnt.textContent = "累计已发 " + Number(st.totalPaid).toLocaleString("en-US") + " 笔";

      var hw = statusData.hotWallet || {}, pb = el("adp-p-bal"), pbn = el("adp-p-bal-num"), pa = el("adp-p-addr"), pcp = el("adp-p-cp"), psc = el("adp-p-scan");
      var lgnsVal = Math.round(Number(hw.lgns || 0));
      var slotsVal = Number(hw.slots != null ? hw.slots : (st.hotSlots || 0));
      if (pbn) {
        var reduceM = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (reduceM || pbn._lastVal === lgnsVal || lgnsVal <= 0) {
          pbn.textContent = lgnsVal.toLocaleString("en-US");
        } else {
          var startVal = pbn._lastVal || 0, t0 = Date.now(), dur = 560;
          (function stepNum() {
            var k = Math.min(1, (Date.now() - t0) / dur);
            var ease = 1 - Math.pow(1 - k, 3);
            var cur = Math.round(startVal + (lgnsVal - startVal) * ease);
            if (pbn) pbn.textContent = cur.toLocaleString("en-US");
            if (k < 1) requestAnimationFrame(stepNum);
          })();
        }
        pbn._lastVal = lgnsVal;
      }
      if (pb) pb.textContent = "奖池充足 · 约可直发 " + slotsVal.toLocaleString("en-US") + " 人";
      if (hw.address) {
        if (pa) { pa.textContent = shortAddr(hw.address); pa.title = hw.address; }
        if (psc) psc.href = "#/scan/" + hw.address.toLowerCase();
        if (pcp) pcp.onclick = function () { copyText(hw.address, pcp, "已复制"); };
      }
      var subBtn = el("adp-submit");
      if (subBtn && !busy) {
        subBtn.innerHTML = IC.spark + '<span>' + (cfg.autoApprove === true ? "免费签名 · 快速核验领 " : "免费签名 · 提交人工审核领 ") + rew + " LGNS</span>";
      }
      paintDomainStatus();

      // 实时播报条（显示完整昵称 + 优先显示 .ailgns 域名）
      var tk = el("adp-ticker"), tkt = el("adp-ticker-track");
      var recList = statusData.recent || [];
      if (tk && tkt) {
        if (!recList.length) {
          tk.hidden = true;
        } else {
          tk.hidden = false;
          var pills = recList.map(function (x) {
            var wf = String(x.walletFull || "").toLowerCase();
            var dm = String(x.domain || "").trim();
            return '<a class="adp-tk-it" href="#/scan/' + esc(x.txHash || wf || "") + '"><i class="adp-tk-dot" aria-hidden="true"></i><span class="adp-tk-nick">' + esc(x.debox) + '</span><span class="adp-tk-id"' + (dm ? '' : ' data-adp-a="' + esc(wf) + '" data-adp-s="' + esc(x.wallet) + '"') + '>' + domainHtml(wf, x.wallet, dm) + '</span><b>+' + esc(x.rewardLgns) + ' LGNS</b></a>';
          }).join("");
          tkt.innerHTML = pills + pills;
          fillDomains(tkt);
        }
      }

      // 我的领取状态卡
      var mineBox = el("adp-mine");
      if (mineBox) {
        var m = statusData.mine;
        if (!m) {
          mineBox.hidden = true;
          mineBox.innerHTML = "";
        } else {
          mineBox.hidden = false;
          if (m.status === "paid") {
            mineBox.innerHTML = '<section class="card adp-mine ok"><h3>' + IC.check + ' 恭喜！' + esc(m.rewardLgns) + ' LGNS 已秒发到账</h3>' +
              '<p>已链上直发至你的钱包 <code class="mono">' + esc(shortAddr(account)) + '</code>（' + esc(fmtTime(m.paidAt)) + '）</p>' +
              (m.txHash ? '<p class="adp-tx"><a href="#/scan/' + esc(m.txHash) + '">查看链上交易详情 →</a> · <a href="#/scan/' + esc(account) + '">查看我的账本</a></p>' : '') +
              '</section>';
          } else if (m.status === "pending" || m.status === "sending" || m.status === "confirming") {
            mineBox.innerHTML = '<section class="card adp-mine wait"><h3>申请已收到，等待人工审核</h3>' +
              '<p>DeBox：<b>' + esc(m.deboxId) + '</b>' + (m.invitees ? ' · 邀请好友：<b>' + esc(m.invitees) + '</b>' : '') + ' · 奖励 <b>' + esc(m.rewardLgns) + ' LGNS</b> · 提交时间 ' + esc(fmtTime(m.createdAt)) + '<br>站长核对通过后系统将自动链上直发 <b>' + esc(m.rewardLgns) + ' LGNS</b> 到你的钱包 <code class="mono">' + esc(shortAddr(account)) + '</code>。</p>' +
              '<button type="button" class="adp-btn-sec" id="adp-ref-mine">刷新审核进度</button></section>';
            var rb = el("adp-ref-mine"); if (rb) rb.onclick = function () { loadStatus(); };
          } else if (m.status === "rejected") {
            mineBox.innerHTML = '<section class="card adp-mine bad"><h3>' + IC.alert + ' 上次申请未通过，可修改后重新提交</h3>' +
              '<p><b>退回原因：</b>' + esc(m.rejectReason || "请核对好友群昵称与主页截图") + '</p>' +
              '<p class="muted">核对修改后，直接在下方重新上传主页截图并提交即可。</p></section>';
          }
        }
      }

      // 链上公示 Bento 卡片墙（完整展示客户 DeBox 昵称 + .ailgns 域名）
      var recBox = el("adp-recent");
      if (recBox) {
        var list = statusData.recent || [];
        if (!list.length) {
          recBox.innerHTML = '<p class="muted">活动刚刚开启，快来抢占今天第 1 个 ' + rew + ' LGNS 秒发名额！</p>';
        } else {
          recBox.innerHTML = '<div class="adp-bento">' + list.map(function (x, idx) {
            var ch = (String(x.debox || "L").trim().charAt(0) || "L").toUpperCase();
            var wf = String(x.walletFull || "").toLowerCase();
            var dm = String(x.domain || "").trim();
            return '<div class="adp-bcard">' +
              '<div class="adp-bcard-top">' +
                '<span class="adp-bav adp-bav-' + (idx % 4) + '" aria-hidden="true">' + esc(ch) + '</span>' +
                '<div class="adp-bwho"><b class="adp-rec-u" title="' + esc(x.debox) + '">' + esc(x.debox) + '</b><span class="adp-rec-id"' + (dm ? '' : ' data-adp-a="' + esc(wf) + '" data-adp-s="' + esc(x.wallet) + '"') + '>' + domainHtml(wf, x.wallet, dm) + '</span></div>' +
                '<em class="adp-plus">+' + esc(x.rewardLgns) + ' LGNS</em>' +
              '</div>' +
              '<div class="adp-bcard-bot">' +
                '<span class="adp-btime">' + (x.paidAt ? esc(fmtTime(x.paidAt)) : "已秒发到账") + '</span>' +
                (x.txHash ? '<a class="adp-rec-lk" href="#/scan/' + esc(x.txHash) + '"><span>查账本</span>' + IC.ext + '</a>' : '') +
              '</div></div>';
          }).join("") + '</div>';
          fillDomains(recBox);
        }
      }
    }

    function loadStatus() {
      var u = BASE + "/api/airdrop/status" + (account ? "?wallet=" + encodeURIComponent(account) : "");
      return fetch(u).then(function (r) { return r.json(); }).then(function (j) {
        if (!A.isCurrent(id)) return;
        if (j && j.ok) { statusData = j; paintStatus(); }
      }).catch(function () {
        if (A.isCurrent(id) && el("adp-recent")) el("adp-recent").innerHTML = '<p class="muted">暂时没读到公示数据，请刷新再试。</p>';
      });
    }

    function renderThumbs() {
      var box = el("adp-thumbs"); if (!box) return;
      box.innerHTML = imgs.map(function (src, i) {
        return '<div class="adp-th"><button type="button" class="adp-th-view" data-pv="' + i + '" aria-label="预览截图 ' + (i + 1) + '"><img src="' + esc(src) + '" alt="截图 ' + (i + 1) + '"></button><button type="button" class="adp-th-rm" data-rm="' + i + '" aria-label="删除截图 ' + (i + 1) + '">' + IC.x + '</button></div>';
      }).join("");
      Array.prototype.forEach.call(box.querySelectorAll("[data-rm]"), function (b) {
        b.onclick = function () { imgs.splice(Number(b.getAttribute("data-rm")), 1); renderThumbs(); };
      });
      Array.prototype.forEach.call(box.querySelectorAll("[data-pv]"), function (b) {
        b.onclick = function () {
          var idx = Number(b.getAttribute("data-pv"));
          if (imgs[idx]) showLightbox(imgs[idx], "已上传截图 " + (idx + 1));
        };
      });
      paintProgress();
    }

    function hideNf() {
      var nf = el("adp-up-nf");
      if (nf) { nf.hidden = true; nf.innerHTML = ""; }
    }
    function showNf() {
      var nf = el("adp-up-nf");
      if (!nf || !A.isCurrent(id) || imgs.length > 0) return;
      nf.hidden = false;
      nf.innerHTML =
        '<b>⚠️ 没有收到相册传回的图片</b>' +
        '<p>部分安卓钱包内置浏览器会拦截选图。请先点上方<b>「备用相册/文件通道」</b>试一次；如仍无反应，请复制网址换 <b>OKX 钱包 / Bitget 钱包</b> 打开即可正常传图领取。</p>' +
        '<button type="button" class="adp-nf-cp" id="adp-nf-cp">📋 复制空投页网址</button>';
      var cpb = el("adp-nf-cp");
      if (cpb) cpb.onclick = function () { copyText("https://ailgns.dev/#/airdrop", cpb, "已复制，换 OKX / Bitget 钱包打开"); };
    }

    var upPend = null;
    function clearUpPend() {
      if (upPend) { clearTimeout(upPend.k); upPend = null; }
    }
    function armUpPend() {
      clearUpPend();
      hideNf();
      var snap = { t: Date.now(), cnt: imgs.length, k: 0 };
      upPend = snap;
      var check = function () {
        if (upPend !== snap || !A.isCurrent(id)) return;
        if (imgs.length > snap.cnt) { clearUpPend(); return; }
        clearTimeout(snap.k);
        snap.k = setTimeout(function () {
          if (upPend === snap && A.isCurrent(id) && imgs.length <= snap.cnt) {
            upPend = null;
            showNf();
          }
        }, 3200);
      };
      var onVis = function () { if (!document.hidden) { document.removeEventListener("visibilitychange", onVis); check(); } };
      var onFoc = function () { window.removeEventListener("focus", onFoc); check(); };
      document.addEventListener("visibilitychange", onVis);
      window.addEventListener("focus", onFoc);
    }

    function handleFiles(fileList, onDone) {
      var fin = function () { if (onDone) try { onDone(); } catch (e) {} };
      clearUpPend();
      hideNf();
      var rawList = Array.prototype.slice.call(fileList || []).filter(Boolean);
      if (!rawList.length) { fin(); return; }
      if (rawList.some(function (f) { return /^video\//i.test(f.type || "") || /\.(mp4|mov|m4v|webm|3gp|avi)$/i.test(f.name || ""); })) {
        fin();
        return say("空投只需要上传 1~4 张图片截图，不用录视频；请从相册选截图。", true);
      }
      // 兼容部分安卓钱包返回空 type 或 application/octet-stream 的图片文件
      var room = 4 - imgs.length;
      if (room <= 0) { fin(); return say("最多上传 4 张截图，可先点缩略图右上角 × 删除再重选。", true); }
      var fs = rawList.filter(function (f) {
        var tp = String(f.type || "").toLowerCase();
        return !tp || tp === "application/octet-stream" || tp.indexOf("image/") === 0;
      }).slice(0, room);
      if (!fs.length) {
        fin();
        return say("请选择图片格式的截图（JPG / PNG / WebP）。", true);
      }
      var dropEl = el("adp-drop");
      if (dropEl) dropEl.classList.remove("is-err");
      say("正在高清压缩截图…");
      Promise.all(fs.map(compressImg)).then(function (res) {
        imgs = imgs.concat(res).slice(0, 4);
        renderThumbs();
        say("已选 " + imgs.length + " / 4 张截图（须含 1 张 DeBox 个人主页图，聊天/邀请图选传），准备就绪。");
        fin();
      }, function (e) {
        say((e && e.message) || "截图处理失败，请重选一张手机截图重试。", true);
        fin();
      });
    }

    // 桌面端金库卡 3D 视差倾斜 + 金属光斑随光标移动（仅精确指针设备且未开启减少动画）
    var vault = el("adp-vault");
    var allow3d = window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)").matches && !(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    if (vault && allow3d) {
      vault.onpointermove = function (e) {
        var r = vault.getBoundingClientRect();
        var px = (e.clientX - r.left) / r.width;
        var py = (e.clientY - r.top) / r.height;
        vault.style.setProperty("--mx", Math.round(px * 100) + "%");
        vault.style.setProperty("--my", Math.round(py * 100) + "%");
        vault.style.setProperty("--rx", ((0.5 - py) * 7).toFixed(2) + "deg");
        vault.style.setProperty("--ry", ((px - 0.5) * 9).toFixed(2) + "deg");
      };
      vault.onpointerleave = function () {
        vault.style.setProperty("--rx", "0deg");
        vault.style.setProperty("--ry", "0deg");
      };
    }

    // 主按钮跳转 & 移动端 Tab 切换
    var goS1 = el("adp-go-s1"), goCl = el("adp-go-claim"), mobNext = el("adp-mob-to-claim");
    if (goS1) goS1.onclick = function () {
      setMobTab("mat");
      var t = el("adp-studio"); if (t && t.scrollIntoView) t.scrollIntoView({ behavior: "smooth", block: "start" });
    };
    if (goCl) goCl.onclick = function () {
      setMobTab("claim");
      var t = el("adp-s3") || el("adp-studio"); if (t && t.scrollIntoView) t.scrollIntoView({ behavior: "smooth", block: "start" });
    };
    if (mobNext) mobNext.onclick = function () {
      setMobTab("claim");
      var t = el("adp-mtabs") || el("adp-s3"); if (t && t.scrollIntoView) t.scrollIntoView({ behavior: "smooth", block: "start" });
    };
    Array.prototype.forEach.call(A.app.querySelectorAll("[data-mtab]"), function (b) {
      b.onclick = function () { setMobTab(b.getAttribute("data-mtab")); };
    });

    // 海报选择 + 放大预览 + 保存
    Array.prototype.forEach.call(A.app.querySelectorAll(".adp-pcard"), function (b) {
      b.onclick = function () { selectPoster(Number(b.getAttribute("data-pi"))); };
    });
    function openCurrentPoster() {
      var p = POSTERS[posterIdx] || POSTERS[0];
      showLightbox(posterUrl(posterIdx), p.name + " · " + p.tag, "ailgns_" + p.file);
    }
    var curThumb = el("adp-cur-thumb"), curZoom = el("adp-zoom-cur"), dlCur = el("adp-dl-cur");
    if (curThumb) curThumb.onclick = openCurrentPoster;
    if (curZoom) curZoom.onclick = openCurrentPoster;
    if (dlCur) dlCur.onclick = function () {
      step1Done = true; paintProgress();
    };
    var fsCur = el("adp-fs-cur");
    if (fsCur) fsCur.onclick = function () { step1Done = true; paintProgress(); try { var p = POSTERS[posterIdx] || POSTERS[0]; A.posterFull(posterUrl(posterIdx), p.name); } catch (e) { /* 忽略 */ } };

    // 文案切换 + 复制
    var tabs = el("adp-cptabs"), ta = el("adp-cptxt");
    if (tabs && ta) {
      Array.prototype.forEach.call(tabs.querySelectorAll("button"), function (b) {
        b.onclick = function () {
          copyIdx = Number(b.getAttribute("data-ci")) || 0;
          ta.value = COPIES[copyIdx].text;
          Array.prototype.forEach.call(tabs.querySelectorAll("button"), function (o) {
            o.className = o === b ? "on" : "";
            o.setAttribute("aria-selected", o === b ? "true" : "false");
          });
        };
      });
    }
    var cpBtn = el("adp-copy-btn");
    if (cpBtn && ta) cpBtn.onclick = function () {
      step1Done = true;
      paintProgress();
      copyText(ta.value, cpBtn, "文案已复制，快去发 DeBox！");
    };

    // 连接钱包
    function connectWallet() {
      return A.wallets.choose().then(function (p) {
        eth = p;
        return A.wallets.ask(eth, { method: "eth_requestAccounts" });
      }).then(function (as) {
        account = String(as[0] || "").toLowerCase();
        paintWallet();
        return loadStatus();
      });
    }
    el("adp-conn").onclick = function () {
      connectWallet().catch(function (e) {
        if (e && e.code !== 4001) say(e.message || "未连接到钱包，请在钱包内置浏览器中打开 ailgns.dev", true);
      });
    };

    // 静默识别已连钱包
    if (A.wallets && A.wallets.silent) {
      A.wallets.silent().then(function (a) {
        if (!A.isCurrent(id) || !a) return;
        account = String(a).toLowerCase();
        eth = A.wallets.current ? A.wallets.current() : null;
        paintWallet();
        loadStatus();
      }).catch(function () {});
    }

    // 上传压缩截图（原生透明覆盖 input 直触 + 备用无限制通道 + 桌面端拖拽）
    var fi = el("adp-fi"), fi2 = el("adp-fi2"), drop = el("adp-drop");
    function bindFileInput(inp) {
      if (!inp) return;
      inp.onclick = function (e) {
        if (imgs.length >= 4) {
          if (e && e.preventDefault) e.preventDefault();
          say("最多上传 4 张截图，可先点缩略图右上角 × 删除再重选。", true);
          return false;
        }
        armUpPend();
      };
      inp.onchange = function () {
        handleFiles(inp.files, function () { try { inp.value = ""; } catch (e) {} });
      };
    }
    bindFileInput(fi);
    bindFileInput(fi2);
    if (drop) {
      drop.ondragover = function (e) { e.preventDefault(); drop.classList.add("is-drag"); };
      drop.ondragleave = function () { drop.classList.remove("is-drag"); };
      drop.ondrop = function (e) {
        e.preventDefault();
        drop.classList.remove("is-drag");
        if (e.dataTransfer && e.dataTransfer.files) handleFiles(e.dataTransfer.files);
      };
    }

    // 免费签名并提交（填 3 位好友昵称 + 1 张个人主页截图 → 人工审核通过秒发）
    el("adp-submit").onclick = function () {
      if (busy) return;
      var deboxId = (el("adp-dbx").value || "").trim();
      var invitees = (el("adp-inv") && el("adp-inv").value || "").trim();
      var days = Number(el("adp-days") && el("adp-days").value || 0);
      var postUrl = (el("adp-url") && el("adp-url").value || "").trim();
      var cfg = (statusData && statusData.config) || { rewardLgns: 5, minAgeDays: 10, autoApprove: false };
      var rew = Number(cfg.rewardLgns || 5), minAge = Number(cfg.minAgeDays != null ? cfg.minAgeDays : 10);

      if (!deboxId || deboxId.length < 2) {
        if (el("adp-dbx")) el("adp-dbx").focus();
        return say("请填写你的 DeBox 昵称或用户 ID。", true);
      }
      if (minAge > 0 && (!days || days < minAge)) {
        if (el("adp-days")) el("adp-days").focus();
        return say("活动仅限 DeBox 注册满 " + minAge + " 天以上的老号参与，新注册账号暂不符合资格。", true);
      }
      if (!invitees || invitees.length < 4) {
        if (el("adp-inv")) el("adp-inv").focus();
        return say("请填写你邀请进 DeBox 二群的 3 位好友群昵称（用逗号或顿号隔开）。", true);
      }
      if (!imgs.length) {
        if (drop) {
          drop.classList.remove("is-err");
          void drop.offsetWidth;
          drop.classList.add("is-err");
        }
        return say("当前未收到个人主页截图（仍为 0 / 4）！请先上传 1 张 DeBox 个人主页截图（露出 EVM 标识与加入时间）并看到缩略图后再点提交；若选过图仍是 0 / 4，请点「备用相册/文件通道」或换 OKX / Bitget 钱包打开。", true);
      }

      busy = true;
      var subBtn = el("adp-submit");
      subBtn.disabled = true;
      say("准备确认收币钱包…");

      var ensure = (eth && account) ? Promise.resolve() : connectWallet();
      ensure.then(function () {
        if (!account || !eth) throw new Error("请先连接你的 Anubis 收币钱包（支持 OKX / TP / 小狐狸等）");
        if (statusData && statusData.domainCheck && statusData.domainCheck.required && !statusData.domainCheck.ok) {
          throw new Error(statusData.domainCheck.reason || "收币钱包必须持有并绑定 .ailgns 域名才能领取（每个域名终身限领 1 次）。请先前往「域名」页注册并设为主名字。");
        }
        var day = bjDay();
        var msg = buildSignMessage(account, deboxId, day);
        say("请在钱包里点「签名」（0 Gas 免费签名，不转账、不授权）…");
        return A.wallets.ask(eth, { method: "personal_sign", params: [utf8hex(msg), account] }).then(function (sig) {
          say("正在提交人工审核，请稍候…");
          return fetch(BASE + "/api/airdrop/submit", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              wallet: account, deboxId: deboxId, invitees: invitees, deboxDays: days, postUrl: postUrl,
              day: day, signature: sig, images: imgs
            })
          }).then(function (r) { return r.json().then(function (j) { if (!r.ok || !j.ok) throw new Error((j && j.error) || "提交失败，请重试"); return j; }); });
        });
      }).then(function (j) {
        busy = false; subBtn.disabled = false;
        if (j && j.autoPaid) {
          say("审核通过！" + rew + " LGNS 已链上秒发到账你的钱包！");
          imgs = []; renderThumbs();
        } else if (j && j.aiRejected) {
          say((j.aiWhy || "截图未通过核对，请上传清晰的 DeBox 个人主页截图后重试。"), true);
          imgs = []; renderThumbs();
        } else {
          say((j && j.aiWhy) || ("提交成功！已进入人工审核队列，站长核对 3 位好友进群后一键通过并链上秒发 " + rew + " LGNS。"));
          imgs = []; renderThumbs();
        }
        loadStatus();
        try { window.scrollTo({ top: 0, behavior: "smooth" }); } catch (e) {}
      }, function (e) {
        busy = false; subBtn.disabled = false;
        var m = String((e && e.message) || "");
        say(e && (e.code === 4001 || /reject|denied|cancel/i.test(m)) ? "你取消了签名，本次未提交。" : (m || "提交失败，请稍后重试。"), true);
      });
    };

    var pcp0 = el("adp-p-cp");
    if (pcp0) pcp0.onclick = function () { copyText("0xd491Da8126ad894E21060148BC97ceA4EbF11Ca1", pcp0, "已复制"); };
    if (A.inviteGroupBind) A.inviteGroupBind(A.app);
    paintWallet();
    paintProgress();
    loadStatus();
  }

  // ===== 后台一键审核秒发 #/airdrop/admin =====
  function login(id, msg) {
    A.app.innerHTML = '<section class="card vdg"><h2>🎁 空投审核与秒发后台</h2><p class="muted">输入工单后台口令（与工单 / 视频 / 海报后台是同一个）。</p>' +
      '<input type="password" id="adp-k" placeholder="口令" autocomplete="off"><button type="button" class="nm-go" id="adp-in">进入</button><p class="muted" id="adp-st">' + esc(msg || "") + "</p></section>";
    var go = function () {
      var k = (el("adp-k").value || "").trim(); if (!k) return;
      try { localStorage.setItem("fbKey", k); } catch (e) {}
      admin(id);
    };
    el("adp-in").onclick = go;
    el("adp-k").onkeydown = function (e) { if (e.key === "Enter") go(); };
  }

  function admin(id) {
    if (!key()) return login(id);
    var tab = "pending", imgBlobs = {};

    A.app.innerHTML =
      '<section class="card vdg">' + NAV +
        '<div class="card-head"><h2>🎁 局长 OTC 免费空投 · 秒发审核后台</h2><a href="#/airdrop">看客户领奖页 →</a></div>' +
        '<div id="adp-hw" class="adp-hw"><p class="muted">正在读取热钱包余额与审核队列…</p></div>' +
        '<div class="adp-cfg" id="adp-cfg"></div>' +
      '</section>' +
      '<section class="card vdg">' +
        '<div class="adp-atabs" id="adp-atabs">' +
          '<button type="button" class="on" data-t="pending">⏳ 待审核</button>' +
          '<button type="button" data-t="paid">✅ 已秒发</button>' +
          '<button type="button" data-t="rejected">❌ 已退回</button>' +
        '</div>' +
        '<div id="adp-alist"><p class="muted">读取中…</p></div>' +
      '</section>';

    function admReq(path, body) {
      var ctrl = typeof AbortController === "function" ? new AbortController() : null;
      var tmr = ctrl ? setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, 18000) : null;
      return fetch(BASE + "/api/airdrop/admin/" + path, {
        method: body ? "POST" : "GET",
        headers: Object.assign({ "x-key": key() }, body ? { "content-type": "application/json" } : {}),
        body: body ? JSON.stringify(body) : undefined,
        signal: ctrl ? ctrl.signal : undefined
      }).then(function (r) {
        if (tmr) clearTimeout(tmr);
        return r.text().then(function (txt) {
          var j = null;
          try { j = JSON.parse(txt); } catch (e) {}
          if (r.status === 403) throw Object.assign(new Error((j && j.error) || "口令不对或已失效"), { auth: 1, status: 403 });
          if (!r.ok) throw Object.assign(new Error((j && j.error) || ("请求失败（HTTP " + r.status + "）")), { status: r.status });
          return j || { ok: true };
        });
      }, function (err) {
        if (tmr) clearTimeout(tmr);
        if (err && err.name === "AbortError") throw new Error("网络请求超时，请稍后再点重试");
        throw err;
      });
    }

    function loadAuthImg(fname, imgEl) {
      if (imgBlobs[fname]) { imgEl.src = imgBlobs[fname]; return; }
      fetch(BASE + "/api/airdrop/admin/img/" + encodeURIComponent(fname), { headers: { "x-key": key() } })
        .then(function (r) { if (!r.ok) throw new Error("img"); return r.blob(); })
        .then(function (blob) {
          var u = URL.createObjectURL(blob);
          imgBlobs[fname] = u;
          imgEl.src = u;
        }).catch(function () {});
    }

    var latest = null;
    function drawList() {
      var box = el("adp-alist"); if (!box || !latest) return;
      var all = latest.claims || [];
      var list = all.filter(function (c) {
        if (tab === "pending") return c.status === "pending" || c.status === "sending" || c.status === "confirming";
        return c.status === tab;
      });
      var counts = {
        pending: all.filter(function (c) { return c.status === "pending" || c.status === "sending" || c.status === "confirming"; }).length,
        paid: all.filter(function (c) { return c.status === "paid"; }).length,
        rejected: all.filter(function (c) { return c.status === "rejected"; }).length
      };
      Array.prototype.forEach.call(el("adp-atabs").querySelectorAll("button"), function (b) {
        var t = b.getAttribute("data-t");
        b.className = t === tab ? "on" : "";
        var lbl = t === "pending" ? "⏳ 待审核" : t === "paid" ? "✅ 已秒发" : "❌ 已退回";
        b.textContent = lbl + " (" + counts[t] + ")";
      });

      if (!list.length) {
        box.innerHTML = '<p class="muted" style="padding:12px 0">这一栏暂时没有记录。</p>';
        return;
      }

      box.innerHTML = list.map(function (c) {
        var imgsHtml = (c.images || []).map(function (fn, idx) {
          return '<button type="button" class="adp-aimg" data-fn="' + esc(fn) + '"><img data-auth-img="' + esc(fn) + '" alt="截图 ' + (idx + 1) + '"></button>';
        }).join("");
        var actHtml = "";
        if (c.status === "pending") {
          actHtml =
            '<div class="adp-aact">' +
              '<button type="button" class="nm-go adp-okbtn" data-ok="' + esc(c.id) + '">✅ 通过并秒发 ' + esc(c.rewardLgns) + ' LGNS</button>' +
              '<div class="adp-rejrow">' +
                '<input type="text" data-rin="' + esc(c.id) + '" placeholder="退回原因（可点快捷理由）" value="群里暂未核对满 3 位受邀好友，请核对好友群昵称后重新提交">' +
                '<button type="button" class="ghost vdg-del" data-rej="' + esc(c.id) + '">❌ 退回</button>' +
              '</div>' +
              '<div class="adp-chips" data-cid="' + esc(c.id) + '">' +
                '<button type="button" class="ghost">群里暂未核对满 3 位受邀好友，请核对好友群昵称后重新提交</button>' +
                '<button type="button" class="ghost">缺 DeBox 个人主页 EVM 标识或加入时间截图</button>' +
                '<button type="button" class="ghost">同 DeBox 账号改名重复领取（EVM 已领过）</button>' +
                '<button type="button" class="ghost">收币钱包未持有或未绑定 .ailgns 主域名</button>' +
                '<button type="button" class="ghost">DeBox 注册未满 10 天（新号不发）</button>' +
                '<button type="button" class="ghost">头像与地址重复提交（已领过）</button>' +
              '</div>' +
              '<p class="muted" data-ast="' + esc(c.id) + '" style="margin:6px 0 0;font-size:12.5px" hidden></p>' +
            '</div>';
        } else if (c.status === "paid") {
          actHtml = '<p class="adp-paid-ok">✅ ' + (c.autoPaid ? '<b>🤖 AI 自动秒发</b> · ' : '') + '已于 ' + esc(fmtTime(c.paidAt)) + ' 秒发 <b>' + esc(c.rewardLgns) + ' LGNS</b> · <a href="#/scan/' + esc(c.txHash) + '">账本哈希 ' + esc(shortAddr(c.txHash)) + ' →</a></p>';
        } else if (c.status === "rejected") {
          actHtml = '<p class="nm-bad">❌ 已退回：' + esc(c.rejectReason || "") + '</p>';
        } else {
          actHtml = '<p class="muted">状态：' + esc(c.status) + (c.lastError ? " · " + esc(c.lastError) : "") + '</p>';
        }

        var topMeta = (c.views || c.likes)
          ? ('申报注册 ' + esc(c.deboxDays) + ' 天 · ' + esc(c.views) + ' 看 / ' + esc(c.likes) + ' 赞 · ' + esc(fmtTime(c.createdAt)))
          : ((c.deboxDays ? ('申报注册 ' + esc(c.deboxDays) + ' 天 · ') : '') + '提交于 ' + esc(fmtTime(c.createdAt)));
        var aiNote = c.aiReview
          ? '<p class="muted" style="margin:4px 0 0;font-size:12.5px">🤖 AI 核对：' + (c.aiReview.inviteCount != null ? '【识别拉 ' + esc(c.aiReview.inviteCount) + ' 人】' : '') + (c.aiReview.joinDate ? '【' + esc(c.aiReview.joinDate) + '】' : '') + (c.deboxEvm ? '【EVM ' + esc(c.deboxEvm) + '】' : '') + esc(c.aiReview.why || c.aiReview.err || "") + (c.aiReview.note ? "（" + esc(c.aiReview.note) + "）" : "") + '</p>'
          : "";
        var invHtml = c.invitees
          ? '<div class="adp-ainv"><span><b>👥 邀请 3 位好友：</b>' + esc(c.invitees) + '</span><button type="button" class="ghost adp-ainv-cp" data-ainv="' + esc(c.invitees) + '">📋 复制名单</button></div>'
          : "";
        return '<div class="adp-aitem">' +
          '<div class="adp-atop"><b>DeBox：' + esc(c.deboxId) + (c.domain ? ' · 🌐 ' + esc(c.domain) : '') + '</b><span class="muted">' + topMeta + '</span></div>' +
          invHtml +
          '<div class="adp-ameta">收币钱包：<code class="mono">' + esc(c.wallet) + '</code>' + (c.deboxEvm ? ' · DeBox EVM：<code class="mono">' + esc(c.deboxEvm) + '</code>' : '') + (c.deboxHandle ? ' · ID：<code class="mono">' + esc(c.deboxHandle) + '</code>' : '') + (c.avatarDesc ? ' · 头像：' + esc(c.avatarDesc) : '') + (c.ip ? ' · IP：<code class="mono">' + esc(c.ip) + '</code>' : '') + (c.postUrl ? '<br>帖子链接：<a href="' + esc(/^https?:\/\//i.test(c.postUrl) ? c.postUrl : "https://" + c.postUrl) + '" target="_blank" rel="noopener">' + esc(c.postUrl) + '</a>' : '') + '</div>' +
          aiNote +
          (c.lastError ? '<p class="nm-bad">上次发币报错：' + esc(c.lastError) + '</p>' : '') +
          '<div class="adp-aimgs">' + imgsHtml + '</div>' +
          actHtml +
        '</div>';
      }).join("");

      var authImgs = box.querySelectorAll("img[data-auth-img]");
      if (typeof IntersectionObserver === "function" && authImgs.length > 16) {
        var io = new IntersectionObserver(function (entries) {
          entries.forEach(function (ent) {
            if (!ent.isIntersecting) return;
            var im = ent.target;
            io.unobserve(im);
            loadAuthImg(im.getAttribute("data-auth-img"), im);
          });
        }, { rootMargin: "320px 0px" });
        Array.prototype.forEach.call(authImgs, function (im) { io.observe(im); });
      } else {
        Array.prototype.forEach.call(authImgs, function (im) {
          loadAuthImg(im.getAttribute("data-auth-img"), im);
        });
      }
      Array.prototype.forEach.call(box.querySelectorAll(".adp-aimg"), function (b) {
        b.onclick = function () {
          var fn = b.getAttribute("data-fn");
          if (imgBlobs[fn]) {
            showLightbox(imgBlobs[fn], "客户提交截图（核对观看/点赞/短网址）");
          } else {
            var im = b.querySelector("img");
            if (im) loadAuthImg(fn, im);
          }
        };
      });
      Array.prototype.forEach.call(box.querySelectorAll(".adp-ainv-cp"), function (b) {
        b.onclick = function () { copyText(b.getAttribute("data-ainv") || "", b, "已复制名单"); };
      });
      Array.prototype.forEach.call(box.querySelectorAll(".adp-chips button"), function (b) {
        b.onclick = function () {
          var cid = b.parentElement.getAttribute("data-cid");
          var inp = box.querySelector('[data-rin="' + cid + '"]');
          if (inp) inp.value = b.textContent;
        };
      });
      Array.prototype.forEach.call(box.querySelectorAll("[data-ok]"), function (b) {
        b.onclick = function () {
          var cid = b.getAttribute("data-ok");
          if (!b._sure) {
            b._sure = true;
            var old = b.textContent;
            b.textContent = "⚡ 再点一次：立即链上转币！";
            setTimeout(function () { if (b._sure) { b._sure = false; b.textContent = old; } }, 4000);
            return;
          }
          b._sure = false;
          b.disabled = true;
          b.textContent = "⏳ 正在 Anubis 链上发币…";
          admReq("approve", { id: cid }).then(function () {
            load();
          }, function (e) {
            b.disabled = false;
            b.textContent = "❌ 失败：" + (e.message || "重试");
            if (e && e.auth) { try { localStorage.removeItem("fbKey"); } catch (x) {} login(id, "口令失效，请重新输入"); }
          });
        };
      });
      Array.prototype.forEach.call(box.querySelectorAll("[data-rej]"), function (b) {
        b.onclick = function () {
          if (b.disabled) return;
          var cid = b.getAttribute("data-rej");
          var inp = box.querySelector('[data-rin="' + cid + '"]');
          var stEl = box.querySelector('[data-ast="' + cid + '"]');
          var oldTxt = b.textContent;
          b.disabled = true;
          b.textContent = "⏳ 退回中…";
          if (stEl) { stEl.hidden = false; stEl.className = "muted"; stEl.textContent = "正在提交退回…"; }
          admReq("reject", { id: cid, reason: inp ? inp.value : "" }).then(function () {
            b.textContent = "✅ 已退回";
            if (stEl) { stEl.hidden = false; stEl.textContent = "✅ 已退回，正在刷新列表…"; }
            load();
          }, function (e) {
            b.disabled = false;
            b.textContent = oldTxt;
            var msg = (e && e.message) || "退回失败，请重试";
            if (stEl) { stEl.hidden = false; stEl.className = "nm-bad"; stEl.textContent = "❌ " + msg; }
            if (e && e.auth) {
              try { localStorage.removeItem("fbKey"); } catch (x) {}
              return login(id, "口令失效，请重新输入");
            }
            if (e && e.status === 400) {
              setTimeout(load, 900);
            }
          });
        };
      });
    }

    function load() {
      admReq("list").then(function (d) {
        if (!A.isCurrent(id)) return;
        latest = d;
        var hw = d.hotWallet || {}, cfg = d.config || {}, st = d.stats || {};
        var ready = hw.slots > 0 && hw.gas >= 0.0005;
        el("adp-hw").innerHTML =
          '<div class="adp-hw-top"><b>🔥 独立空投发币热钱包（Anubis 链）</b><span class="adp-pill ' + (ready ? "ok" : "warn") + '">' + (ready ? "✅ 余额充足 · 可秒发约 " + hw.slots + " 人" : "⚠️ 请先充值 LGNS 和少量 DAI Gas") + '</span></div>' +
          '<div class="adp-hw-addr"><code class="mono">' + esc(hw.address) + '</code><button type="button" class="ghost" id="adp-hw-cp">📋 复制充值地址</button><button type="button" class="ghost" id="adp-hw-ref">🔄 刷新</button></div>' +
          '<div class="adp-hw-nums"><span>LGNS 余额：<b>' + Number(hw.lgns || 0).toFixed(2) + '</b></span><span>Gas (DAI)：<b>' + Number(hw.gas || 0).toFixed(4) + '</b></span><span>今日已发：<b>' + st.todayPaid + ' / ' + st.dailyCap + '</b></span><span>累计已发：<b>' + st.totalPaid + ' 人（' + st.totalLgnsPaid + ' LGNS）</b></span></div>';
        el("adp-hw-cp").onclick = function () { copyText(hw.address, el("adp-hw-cp"), "✅ 已复制热钱包地址"); };
        el("adp-hw-ref").onclick = function () { load(); };

        el("adp-cfg").innerHTML =
          '<label>活动状态<select id="adp-c-on"><option value="1"' + (cfg.enabled ? " selected" : "") + '>🟢 开启中</option><option value="0"' + (!cfg.enabled ? " selected" : "") + '>⏸ 已暂停</option></select></label>' +
          '<label>审核模式<select id="adp-c-ai"><option value="1"' + (cfg.autoApprove !== false ? " selected" : "") + '>🤖 AI 自动秒发</option><option value="0"' + (cfg.autoApprove === false ? " selected" : "") + '>👤 仅人工审核</option></select></label>' +
          '<label>域名门槛<select id="adp-c-dom"><option value="1"' + (cfg.requireDomain !== false ? " selected" : "") + '>🌐 必须持域名并绑定</option><option value="0"' + (cfg.requireDomain === false ? " selected" : "") + '>🔓 不限域名</option></select></label>' +
          '<label>单人奖励 (LGNS)<input type="number" id="adp-c-rew" min="1" max="500" value="' + esc(cfg.rewardLgns) + '"></label>' +
          '<label>每日上限 (人)<input type="number" id="adp-c-cap" min="1" max="5000" value="' + esc(cfg.dailyCap) + '"></label>' +
          '<label>每小时自动上限<input type="number" id="adp-c-hcap" min="1" max="500" value="' + esc(cfg.hourlyAutoCap || 30) + '"></label>' +
          '<label>注册门槛 (天)<input type="number" id="adp-c-age" min="0" max="365" value="' + esc(cfg.minAgeDays != null ? cfg.minAgeDays : 10) + '"></label>' +
          '<button type="button" class="ghost" id="adp-c-save">💾 保存设置</button><span class="muted" id="adp-c-st"></span>';
        el("adp-c-save").onclick = function () {
          admReq("config", {
            enabled: el("adp-c-on").value === "1",
            autoApprove: el("adp-c-ai").value === "1",
            requireDomain: el("adp-c-dom").value === "1",
            rewardLgns: Number(el("adp-c-rew").value),
            dailyCap: Number(el("adp-c-cap").value),
            hourlyAutoCap: Number(el("adp-c-hcap").value),
            minAgeDays: Number(el("adp-c-age").value)
          }).then(function () {
            el("adp-c-st").textContent = "✅ 已保存";
            load();
          }, function (e) { el("adp-c-st").textContent = e.message || "保存失败"; });
        };

        drawList();
      }, function (e) {
        if (!A.isCurrent(id)) return;
        if (e && e.auth) { try { localStorage.removeItem("fbKey"); } catch (x) {} return login(id, "口令不对或已失效，请重新输入"); }
        el("adp-hw").innerHTML = '<p class="nm-bad">读取失败：' + esc((e && e.message) || "请刷新重试") + '</p>';
      });
    }

    Array.prototype.forEach.call(el("adp-atabs").querySelectorAll("button"), function (b) {
      b.onclick = function () { tab = b.getAttribute("data-t"); drawList(); };
    });
    load();
  }

  A.pages.airdrop = page;
})();
