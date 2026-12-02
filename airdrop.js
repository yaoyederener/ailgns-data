// 🎁 局长 OTC 免费空投 #/airdrop（发 DeBox 宣传帖 · 审核通过秒发 LGNS 到任意 Anubis 钱包）
// 后台审核秒发 #/airdrop/admin（复用工单口令 fbKey；独立香港机空投热钱包链上直发）
(function () {
  "use strict";
  var A = window.AIL;
  var BASE = /ailgns\.dev$|ailgnsotc\.cc$/i.test(location.hostname) ? "" : "https://ailgns.dev";
  var NAV = '<div class="ad-nav"><a href="#/feedback/admin" class="ad-nb">📮 工单</a><a href="#/videos/admin" class="ad-nb">🎬 上传视频</a><a href="#/posters/admin" class="ad-nb">🖼 宣传海报</a><a href="#/airdrop/admin" class="ad-nb on">🎁 空投审核</a><a href="#/partner" class="ad-nb">📊 数据面板</a><a href="#/todo" class="ad-nb">📝 待办</a><a href="#/updates" class="ad-nb">🆕 更新日志</a><a href="#/med" class="ad-nb">💊 吃药</a></div>';

  var POSTER_V = "?v=light6";
  var POSTERS = [
    { id: "p1", name: "旗舰全能版", tag: "安全 · 实名开发", file: "poster_1_flagship.jpg" },
    { id: "p2", name: "DeFi 通道版", tag: "0费跨链 · 一键涡轮", file: "poster_2_defi.jpg" },
    { id: "p3", name: "爆款玩法版", tag: "斗地主 · 开心农场", file: "poster_3_games.jpg" },
    { id: "p4", name: "空投暴击版", tag: "发帖领 5 LGNS", file: "poster_4_airdrop.jpg" }
  ];

  var COPIES = [
    {
      name: "综合全能（推荐）",
      text: "强烈安利一个宝藏 Web3 平台「局长 OTC」！加拿大实名技术团队开发，安全透明无套路👇\n✅ OTC 挂单 0 手续费、智能合约托管不碰私钥\n✅ 0 手续费双向跨链桥 + 小白 30 秒一键涡轮\n✅ .ailgns 域名每晚免费猜价赢大奖池 + 创世签到分红\n✅ 满手炸弹川普语音「不洗牌斗地主」+ 免费开心农场\n官网超短好记，点开直接用👉 https://ailgns.dev/"
    },
    {
      name: "省钱 0 手续费",
      text: "还在交高额滑点和跨链费？试试加拿大局长团队实名打造的 AiLGNS OTC 服务站🔥\n🔸 挂单买卖 0 手续费、0 滑点，智能合约自动托管\n🔸 Polygon / BSC 跨 Anubis 平台 0 服务费，发多少到多少\n🔸 一键涡轮把官方 3 个页面合成 1 页，30 秒搞定不加费\n直达短网址👉 https://ailgns.dev/"
    },
    {
      name: "免费福利 + 斗地主",
      text: "原来局长 OTC 上藏了这么多好玩又免费的功能！\n🎁 有域名每晚免费猜价赢 600+ DAI 奖池\n🃏 欢乐不洗牌斗地主（支持免费模拟体验桌 + 链上秒结）\n🌱 0 Gas 免费开心农场种菜偷菜\n交易挂单还 0 手续费，快收藏官网体验👉 https://ailgns.dev/"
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
  function copyText(txt, btn, doneMsg) {
    var ok = function () {
      if (!btn) return;
      var old = btn.textContent;
      btn.textContent = doneMsg || "✅ 已复制";
      setTimeout(function () { btn.textContent = old; }, 2000);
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

  // 把手机大截图压成清晰且 ≤ 450KB 的 JPEG（防止钱包浏览器上传卡顿）
  function compressImg(file) {
    return new Promise(function (ok, bad) {
      var r = new FileReader();
      r.onload = function () {
        var im = new Image();
        im.onload = function () {
          var w = im.naturalWidth, h = im.naturalHeight;
          var side = 1500, k = Math.min(1, side / Math.max(w, h));
          var c = document.createElement("canvas");
          c.width = Math.max(1, Math.round(w * k));
          c.height = Math.max(1, Math.round(h * k));
          var g = c.getContext("2d");
          g.fillStyle = "#ffffff";
          g.fillRect(0, 0, c.width, c.height);
          g.drawImage(im, 0, 0, c.width, c.height);
          var url = c.toDataURL("image/jpeg", 0.82);
          if (url.length > 1400 * 1024) url = c.toDataURL("image/jpeg", 0.65);
          ok(url);
        };
        im.onerror = function () { bad(new Error("图片打不开，请换成手机截图（JPG / PNG）")); };
        im.src = r.result;
      };
      r.onerror = function () { bad(new Error("图片读取失败，请重试")); };
      r.readAsDataURL(file);
    });
  }

  function showLightbox(src, title, dlName) {
    var old = document.getElementById("adp-lb");
    if (old) old.remove();
    var d = document.createElement("div");
    d.id = "adp-lb";
    d.className = "adp-lb";
    d.innerHTML = '<div class="adp-lb-in">' +
      '<div class="adp-lb-top"><b>' + esc(title || "预览大图") + '</b><button type="button" class="adp-lb-x" id="adp-lb-x">✕</button></div>' +
      '<img src="' + esc(src) + '" alt="' + esc(title || "") + '">' +
      '<div class="adp-lb-act">' +
      (dlName ? '<a class="nm-go" href="' + esc(src) + '" download="' + esc(dlName) + '">⬇️ 保存高清原图</a>' : "") +
      '<span class="adp-lb-tip">手机端也可长按图片直接存到相册</span></div></div>';
    d.onclick = function (e) { if (e.target === d || e.target.id === "adp-lb-x") d.remove(); };
    document.body.appendChild(d);
  }

  // ===== 客户页面 #/airdrop =====
  function page(id) {
    if (/^#\/airdrop\/admin/i.test(location.hash)) return admin(id);

    var eth = null, account = "", copyIdx = 0, imgs = [], statusData = null, busy = false;

    A.app.innerHTML =
      '<section class="adp-hero">' +
        '<div class="adp-eyebrow">🇨🇦 加拿大局长技术团队实名开发 · 免费推广奖励</div>' +
        '<h2>🎁 局长 OTC 免费空投</h2>' +
        '<p class="adp-sub">DeBox <b>注册满 10 天以上老号</b>即可参与！发 1 条宣传动态（带海报或短网址 <b>https://ailgns.dev/</b>），上传截图由 <b>AI 自动秒审</b>，通过即刻链上直发 <b data-rew>5 LGNS</b>！</p>' +
        '<div class="adp-metrics" id="adp-metrics">' +
          '<div class="adp-m"><b id="adp-m-rew" data-rew>5 LGNS</b><small>单人奖励</small></div>' +
          '<div class="adp-m"><b id="adp-m-rem">500 / 500</b><small>今日剩余名额</small></div>' +
          '<div class="adp-m"><b id="adp-m-age">注册＞10天</b><small>老号发帖即领 · 不限赞</small></div>' +
          '<div class="adp-m"><b>AI 秒审秒发</b><small>几秒直达钱包</small></div>' +
        '</div>' +
        '<div class="adp-pool" id="adp-pool">' +
          '<div class="adp-pool-top"><span>🏦 空投奖池热钱包（全网公开可查）</span><b id="adp-p-bal">读取链上余额…</b></div>' +
          '<div class="adp-pool-bot"><code class="mono" id="adp-p-addr">0xd491…1Ca1</code>' +
            '<span class="adp-pool-links">' +
              '<button type="button" class="adp-pbtn" id="adp-p-cp">复制地址</button>' +
              '<a class="adp-pbtn" id="adp-p-scan" href="#/scan/0xd491da8126ad894e21060148bc97cea4ebf11ca1">📒 中文账本查验</a>' +
            '</span></div>' +
        '</div>' +
      '</section>' +

      '<div id="adp-mine" hidden></div>' +

      '<section class="card adp-card">' +
        '<div class="adp-step-hd"><span class="adp-no">1</span><div><h3>挑选海报 & 一键复制宣传文案，发到 DeBox 动态</h3><p class="muted">4 张官方高清海报任选，点开可放大或保存；文案已含短网址 <b>https://ailgns.dev/</b></p></div></div>' +
        '<div class="adp-pgrid">' + POSTERS.map(function (p, i) {
          var u = BASE + "/airdrop-posters/" + p.file + POSTER_V;
          return '<div class="adp-pitem">' +
            '<button type="button" class="adp-pthumb" data-pi="' + i + '"><img src="' + esc(u) + '" alt="' + esc(p.name) + '" loading="lazy"><span class="adp-ptag">' + esc(p.tag) + '</span></button>' +
            '<div class="adp-pfoot"><b>' + esc(p.name) + '</b><a href="' + esc(u) + '" download="ailgns_' + esc(p.file) + '">保存</a></div></div>';
        }).join("") + '</div>' +
        '<div class="adp-cpbox">' +
          '<div class="adp-cptabs" id="adp-cptabs">' + COPIES.map(function (c, i) {
            return '<button type="button" data-ci="' + i + '"' + (i === 0 ? ' class="on"' : "") + ">" + esc(c.name) + "</button>";
          }).join("") + '</div>' +
          '<textarea class="adp-cptxt" id="adp-cptxt" rows="5" readonly>' + esc(COPIES[0].text) + '</textarea>' +
          '<div class="adp-cpact"><button type="button" class="nm-go" id="adp-copy-btn">📋 一键复制宣传文案</button><span class="muted">记得连同上面选好的海报一起发到 DeBox 朋友圈 / 动态</span></div>' +
        '</div>' +
      '</section>' +

      '<section class="card adp-card">' +
        '<div class="adp-step-hd"><span class="adp-no">2</span><div><h3>连接你的收币钱包（非 DeBox 钱包）</h3><p class="muted">支持 <b>OKX、TP、小狐狸</b> 等任意 Anubis 链钱包，审核通过后 <span data-rew>5 LGNS</span> 将直接打到这个地址</p></div></div>' +
        '<div class="adp-warn">⚠️ 注意：请连接你用来收币的 <b>OKX / TP / 小狐狸等 Anubis 链钱包</b>，不要填 DeBox 内置钱包，以免找不到到账的 LGNS！</div>' +
        '<div class="adp-wrow">' +
          '<div class="adp-wbox" id="adp-wbox">未连接收币钱包</div>' +
          '<button type="button" class="nm-go" id="adp-conn">🔗 连接收币钱包</button>' +
        '</div>' +
      '</section>' +

      '<section class="card adp-card">' +
        '<div class="adp-step-hd"><span class="adp-no">3</span><div><h3>填老号信息 & 传动态截图 → AI 秒审直发</h3><p class="muted">仅限 <b>DeBox 注册满 10 天以上老号</b>（新号不行），发完动态立刻就能截屏提交，<b>不限观看数和点赞数</b>，AI 核对通过后几秒链上直发 <span data-rew>5 LGNS</span></p></div></div>' +
        '<div class="adp-form">' +
          '<div class="adp-fg2">' +
            '<label><span>你的 DeBox 昵称 / UID *</span><input type="text" id="adp-dbx" maxlength="64" placeholder="例如：成都老王 或 DeBox ID"></label>' +
            '<label><span>DeBox 已注册天数（须满 10 天，新号不发）*</span><input type="number" id="adp-days" min="10" max="3650" inputmode="numeric" placeholder="例如：68"></label>' +
          '</div>' +
          '<label><span>帖子分享链接（选填，不填也能领）</span><input type="url" id="adp-url" maxlength="500" placeholder="可不填，有链接可顺手粘贴"></label>' +
          '<div class="adp-up">' +
            '<input type="file" id="adp-fi" accept="image/*" multiple hidden>' +
            '<button type="button" class="ghost adp-upbtn" id="adp-pick">📸 上传 DeBox 主页/动态截图（1~2 张）</button>' +
            '<small class="muted">最省事：直接截 DeBox「个人主页 → 动态」1 张图同时看到「202X年X月加入」和刚发的宣传动态；也可分 2 张传（1 张动态图 + 1 张个人主页加入时间图）。AI 会自动核对加入时间，新号不予通过。</small>' +
            '<div class="adp-thumbs" id="adp-thumbs"></div>' +
          '</div>' +
          '<button type="button" class="nm-go adp-sub" id="adp-submit">✍️ 免费签名 → AI 秒审领 5 LGNS</button>' +
          '<p class="muted adp-st" id="adp-st"></p>' +
        '</div>' +
      '</section>' +

      '<section class="card adp-card">' +
        '<h3>🧾 最近已秒发公示（链上可查）</h3>' +
        '<div id="adp-recent"><p class="muted">读取中…</p></div>' +
        '<details class="adp-rules"><summary>📌 活动规则与防刷说明（点开查看）</summary>' +
          '<ul>' +
            '<li><b>真实老号要求（严卡新号）</b>：DeBox 账号须<b>注册满 10 天以上</b>，新注册小号不予发放；AI 会直接核对 DeBox 个人主页显示的「202X年X月加入」时间。</li>' +
            '<li><b>发帖即领不限点赞</b>：把上面任意 1 张海报或宣传文案发到 DeBox 动态（含 <b>https://ailgns.dev/</b>），发完立刻截屏上传即可，<b>无需等观看数和点赞数</b>。</li>' +
            '<li><b>AI 自动秒审秒发</b>：提交后由 AI 视觉自动核对老号加入时间与已发动态截图，通过即刻链上直发 <span data-rew>5 LGNS</span>；如 AI 识别不确定将自动转人工快速复核。</li>' +
            '<li><b>终身限领 1 次</b>：每个收币钱包、每个 DeBox 账号及每张截图仅限领取 1 次；全站每日上限 <b id="adp-rule-cap">500 人（2,500 LGNS/天）</b>。</li>' +
            '<li><b>安全透明零套路</b>：提交时仅需 0 Gas 免费签名确认收币钱包归属，<b>绝不转账、绝不授权、绝不索要私钥</b>，每笔发币均可在中文账本公开查验。</li>' +
          '</ul>' +
        '</details>' +
      '</section>';

    function say(t, bad) {
      var st = el("adp-st"); if (!st) return;
      st.textContent = t || "";
      st.className = bad ? "adp-st nm-bad" : "adp-st muted";
    }

    function paintWallet() {
      var wb = el("adp-wbox"), cb = el("adp-conn");
      if (!wb || !cb) return;
      if (account) {
        wb.innerHTML = '<span class="adp-okdot"></span><b>已连收币钱包：</b><code class="mono">' + esc(shortAddr(account)) + '</code>';
        cb.textContent = "更换钱包";
      } else {
        wb.textContent = "未连接收币钱包（支持 OKX / TP / 小狐狸等）";
        cb.textContent = "🔗 连接收币钱包";
      }
    }

    function paintStatus() {
      if (!statusData) return;
      var cfg = statusData.config || {}, st = statusData.stats || {};
      var rew = Number(cfg.rewardLgns || 5), cap = Number(st.dailyCap || cfg.dailyCap || 500), minAge = Number(cfg.minAgeDays != null ? cfg.minAgeDays : 10);
      var mrem = el("adp-m-rem"), rcap = el("adp-rule-cap"), mage = el("adp-m-age");
      Array.prototype.forEach.call(A.app.querySelectorAll("[data-rew]"), function (node) { node.textContent = rew + " LGNS"; });
      if (mage) mage.textContent = minAge > 0 ? "注册＞" + minAge + "天" : "发帖即领";
      var p4Tag = A.app.querySelector('.adp-pthumb[data-pi="3"] .adp-ptag');
      if (p4Tag) p4Tag.textContent = "发帖领 " + rew + " LGNS";
      if (mrem) mrem.textContent = (st.todayRemaining != null ? st.todayRemaining : cap) + " / " + cap;
      if (rcap) rcap.textContent = cap + " 人（" + (cap * rew).toLocaleString("en-US") + " LGNS/天）";
      var hw = statusData.hotWallet || {}, pb = el("adp-p-bal"), pa = el("adp-p-addr"), pcp = el("adp-p-cp"), psc = el("adp-p-scan");
      if (pb) {
        var lgnsVal = Number(hw.lgns || 0);
        var slotsVal = Number(hw.slots != null ? hw.slots : (st.hotSlots || 0));
        pb.textContent = lgnsVal.toLocaleString("en-US", { maximumFractionDigits: 2 }) + " LGNS（约可发 " + slotsVal + " 人）";
      }
      if (hw.address) {
        if (pa) { pa.textContent = shortAddr(hw.address); pa.title = hw.address; }
        if (psc) psc.href = "#/scan/" + hw.address.toLowerCase();
        if (pcp) pcp.onclick = function () { copyText(hw.address, pcp, "✅ 已复制"); };
      }
      var subBtn = el("adp-submit");
      if (subBtn && !busy) subBtn.textContent = (cfg.autoApprove !== false ? "✍️ 免费签名 → AI 秒审领 " : "✍️ 免费签名并提交领取 ") + rew + " LGNS";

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
            mineBox.innerHTML = '<section class="card adp-mine ok"><h3>🎉 恭喜！' + esc(m.rewardLgns) + ' LGNS 已秒发到账</h3>' +
              '<p>已链上直发至你的钱包 <code class="mono">' + esc(shortAddr(account)) + '</code>（' + esc(fmtTime(m.paidAt)) + '）</p>' +
              (m.txHash ? '<p class="adp-tx"><a href="#/scan/' + esc(m.txHash) + '">📒 查看链上交易详情 →</a> · <a href="#/scan/' + esc(account) + '">查看我的账本</a></p>' : '') +
              '</section>';
          } else if (m.status === "pending" || m.status === "sending" || m.status === "confirming") {
            mineBox.innerHTML = '<section class="card adp-mine wait"><h3>⏳ 申请已收到，排队审核秒发中</h3>' +
              '<p>DeBox：<b>' + esc(m.deboxId) + '</b> · 奖励 <b>' + esc(m.rewardLgns) + ' LGNS</b> · 提交时间 ' + esc(fmtTime(m.createdAt)) + '<br>审核通过后系统将自动链上直发 <b>' + esc(m.rewardLgns) + ' LGNS</b> 到你的钱包 <code class="mono">' + esc(shortAddr(account)) + '</code>。</p>' +
              '<button type="button" class="ghost" id="adp-ref-mine">🔄 刷新审核进度</button></section>';
            var rb = el("adp-ref-mine"); if (rb) rb.onclick = function () { loadStatus(); };
          } else if (m.status === "rejected") {
            mineBox.innerHTML = '<section class="card adp-mine bad"><h3>⚠️ 上次申请未通过，可修改后重新提交</h3>' +
              '<p><b>退回原因：</b>' + esc(m.rejectReason || "请核对截图是否达标") + '</p>' +
              '<p class="muted">补齐要求后，直接在下方重新上传截图并提交即可。</p></section>';
          }
        }
      }

      // 公示榜
      var recBox = el("adp-recent");
      if (recBox) {
        var list = statusData.recent || [];
        if (!list.length) {
          recBox.innerHTML = '<p class="muted">活动刚刚开启，快来抢占今天第 1 个 ' + rew + ' LGNS 秒发名额！</p>';
        } else {
          recBox.innerHTML = '<ul class="adp-recl">' + list.map(function (x) {
            return '<li><span><b class="mono">' + esc(x.wallet) + '</b> <small class="muted">(' + esc(x.debox) + ')</small></span>' +
              '<span><em class="adp-plus">+' + esc(x.rewardLgns) + ' LGNS</em> ' +
              (x.txHash ? '<a href="#/scan/' + esc(x.txHash) + '">中文账本查证</a>' : '') + '</span></li>';
          }).join("") + '</ul>';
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
        return '<div class="adp-th"><img src="' + esc(src) + '" alt="截图 ' + (i + 1) + '"><button type="button" data-rm="' + i + '" aria-label="删除">×</button></div>';
      }).join("");
      Array.prototype.forEach.call(box.querySelectorAll("[data-rm]"), function (b) {
        b.onclick = function () { imgs.splice(Number(b.getAttribute("data-rm")), 1); renderThumbs(); };
      });
    }

    // 绑定海报点击放大
    Array.prototype.forEach.call(A.app.querySelectorAll(".adp-pthumb"), function (b) {
      b.onclick = function () {
        var p = POSTERS[Number(b.getAttribute("data-pi"))];
        if (p) showLightbox(BASE + "/airdrop-posters/" + p.file + POSTER_V, p.name + " · " + p.tag, "ailgns_" + p.file);
      };
    });

    // 文案切换 + 复制
    var tabs = el("adp-cptabs"), ta = el("adp-cptxt");
    if (tabs && ta) {
      Array.prototype.forEach.call(tabs.querySelectorAll("button"), function (b) {
        b.onclick = function () {
          copyIdx = Number(b.getAttribute("data-ci")) || 0;
          ta.value = COPIES[copyIdx].text;
          Array.prototype.forEach.call(tabs.querySelectorAll("button"), function (o) { o.className = o === b ? "on" : ""; });
        };
      });
    }
    var cpBtn = el("adp-copy-btn");
    if (cpBtn && ta) cpBtn.onclick = function () { copyText(ta.value, cpBtn, "✅ 文案已复制，快去发 DeBox！"); };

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

    // 上传压缩截图
    var fi = el("adp-fi");
    el("adp-pick").onclick = function () { fi.click(); };
    fi.onchange = function () {
      var fs = Array.prototype.slice.call(fi.files || []).slice(0, 2);
      if (!fs.length) return;
      say("正在压缩截图…");
      Promise.all(fs.map(compressImg)).then(function (res) {
        imgs = imgs.concat(res).slice(0, 2);
        renderThumbs();
        say("已选 " + imgs.length + " 张截图，准备就绪。");
        fi.value = "";
      }, function (e) {
        say(e.message || "截图处理失败", true);
        fi.value = "";
      });
    };

    // 免费签名并提交（注册满 10 天老号发帖即领 + AI 自动秒审秒发）
    el("adp-submit").onclick = function () {
      if (busy) return;
      var deboxId = (el("adp-dbx").value || "").trim();
      var days = Number(el("adp-days") && el("adp-days").value || 0);
      var postUrl = (el("adp-url") && el("adp-url").value || "").trim();
      var cfg = (statusData && statusData.config) || { rewardLgns: 5, minAgeDays: 10, autoApprove: true };
      var rew = Number(cfg.rewardLgns || 5), minAge = Number(cfg.minAgeDays != null ? cfg.minAgeDays : 10);

      if (!deboxId || deboxId.length < 2) return say("请填写你的 DeBox 昵称或用户 ID。", true);
      if (minAge > 0 && (!days || days < minAge)) return say("活动仅限 DeBox 注册满 " + minAge + " 天以上的老号参与，新注册账号暂不符合资格。", true);
      if (!imgs.length) return say("请上传 DeBox 主页/动态截图（需能看到「202X年X月加入」注册时间及刚发的宣传动态）。", true);

      busy = true;
      var subBtn = el("adp-submit");
      subBtn.disabled = true;
      say("准备确认收币钱包…");

      var ensure = (eth && account) ? Promise.resolve() : connectWallet();
      ensure.then(function () {
        if (!account || !eth) throw new Error("请先连接你的 Anubis 收币钱包（支持 OKX / TP / 小狐狸等）");
        var day = bjDay();
        var msg = buildSignMessage(account, deboxId, day);
        say("请在钱包里点「签名」（0 Gas 免费签名，不转账、不授权）…");
        return A.wallets.ask(eth, { method: "personal_sign", params: [utf8hex(msg), account] }).then(function (sig) {
          say(cfg.autoApprove !== false ? "🤖 AI 正在自动核对老号加入时间与动态截图并准备秒发，请稍候（约 5~15 秒）…" : "正在提交审核…");
          return fetch(BASE + "/api/airdrop/submit", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              wallet: account, deboxId: deboxId, deboxDays: days, postUrl: postUrl,
              day: day, signature: sig, images: imgs
            })
          }).then(function (r) { return r.json().then(function (j) { if (!r.ok || !j.ok) throw new Error((j && j.error) || "提交失败，请重试"); return j; }); });
        });
      }).then(function (j) {
        busy = false; subBtn.disabled = false;
        if (j && j.autoPaid) {
          say("🎉 AI 审核通过！" + rew + " LGNS 已链上秒发到账你的钱包！");
          imgs = []; renderThumbs();
        } else if (j && j.aiRejected) {
          say("⚠️ " + (j.aiWhy || "截图未通过 AI 核对，请上传已发布动态的完整截图后重试。"), true);
          imgs = []; renderThumbs();
        } else {
          say("✅ " + ((j && j.aiWhy) || ("提交成功！已进入快速复核队列，通过后自动秒发 " + rew + " LGNS。")));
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
    if (pcp0) pcp0.onclick = function () { copyText("0xd491Da8126ad894E21060148BC97ceA4EbF11Ca1", pcp0, "✅ 已复制"); };
    paintWallet();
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
      return fetch(BASE + "/api/airdrop/admin/" + path, {
        method: body ? "POST" : "GET",
        headers: Object.assign({ "x-key": key() }, body ? { "content-type": "application/json" } : {}),
        body: body ? JSON.stringify(body) : undefined
      }).then(function (r) {
        return r.json().then(function (j) {
          if (r.status === 403) throw Object.assign(new Error((j && j.error) || "口令不对"), { auth: 1 });
          if (!r.ok) throw new Error((j && j.error) || "请求失败");
          return j;
        });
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
                '<input type="text" data-rin="' + esc(c.id) + '" placeholder="退回原因（可点快捷理由）" value="未看到已发布的 DeBox 动态截图（请发布后截完整界面重传）">' +
                '<button type="button" class="ghost vdg-del" data-rej="' + esc(c.id) + '">❌ 退回</button>' +
              '</div>' +
              '<div class="adp-chips" data-cid="' + esc(c.id) + '">' +
                '<button type="button" class="ghost">DeBox 注册未满 10 天（新号不发）</button>' +
                '<button type="button" class="ghost">缺个人主页加入时间截图</button>' +
                '<button type="button" class="ghost">未看到已发布的 DeBox 动态</button>' +
                '<button type="button" class="ghost">缺海报或短网址 ailgns.dev</button>' +
              '</div>' +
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
          ? '<p class="muted" style="margin:4px 0 0;font-size:12.5px">🤖 AI 核对：' + (c.aiReview.joinDate ? '【' + esc(c.aiReview.joinDate) + '】' : '') + esc(c.aiReview.why || c.aiReview.err || "") + (c.aiReview.note ? "（" + esc(c.aiReview.note) + "）" : "") + '</p>'
          : "";
        return '<div class="adp-aitem">' +
          '<div class="adp-atop"><b>DeBox：' + esc(c.deboxId) + '</b><span class="muted">' + topMeta + '</span></div>' +
          '<div class="adp-ameta">收币钱包：<code class="mono">' + esc(c.wallet) + '</code>' + (c.postUrl ? '<br>帖子链接：<a href="' + esc(/^https?:\/\//i.test(c.postUrl) ? c.postUrl : "https://" + c.postUrl) + '" target="_blank" rel="noopener">' + esc(c.postUrl) + '</a>' : '') + '</div>' +
          aiNote +
          (c.lastError ? '<p class="nm-bad">上次发币报错：' + esc(c.lastError) + '</p>' : '') +
          '<div class="adp-aimgs">' + imgsHtml + '</div>' +
          actHtml +
        '</div>';
      }).join("");

      Array.prototype.forEach.call(box.querySelectorAll("img[data-auth-img]"), function (im) {
        loadAuthImg(im.getAttribute("data-auth-img"), im);
      });
      Array.prototype.forEach.call(box.querySelectorAll(".adp-aimg"), function (b) {
        b.onclick = function () {
          var fn = b.getAttribute("data-fn");
          if (imgBlobs[fn]) showLightbox(imgBlobs[fn], "客户提交截图（核对观看/点赞/短网址）");
        };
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
          var cid = b.getAttribute("data-rej");
          var inp = box.querySelector('[data-rin="' + cid + '"]');
          b.disabled = true;
          admReq("reject", { id: cid, reason: inp ? inp.value : "" }).then(load, function () { b.disabled = false; });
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
          '<label>单人奖励 (LGNS)<input type="number" id="adp-c-rew" min="1" max="500" value="' + esc(cfg.rewardLgns) + '"></label>' +
          '<label>每日上限 (人)<input type="number" id="adp-c-cap" min="1" max="5000" value="' + esc(cfg.dailyCap) + '"></label>' +
          '<label>注册门槛 (天)<input type="number" id="adp-c-age" min="0" max="365" value="' + esc(cfg.minAgeDays != null ? cfg.minAgeDays : 10) + '"></label>' +
          '<button type="button" class="ghost" id="adp-c-save">💾 保存设置</button><span class="muted" id="adp-c-st"></span>';
        el("adp-c-save").onclick = function () {
          admReq("config", {
            enabled: el("adp-c-on").value === "1",
            autoApprove: el("adp-c-ai").value === "1",
            rewardLgns: Number(el("adp-c-rew").value),
            dailyCap: Number(el("adp-c-cap").value),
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
