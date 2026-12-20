// 🔮 AiLGNS 每日预言家（#/oracle）：猜今晚 AiLGNS 价格，晚上 9–10 点随机一刻的链上价格揭晓（规则见 lib/oracle.js）
(function () {
  "use strict";
  var A = window.AIL, W = A.wallet;
  var PAIR = "0x0a1cce65d995c6c5100e6f5ba3c388ef34cecaf0", SCAN = "#/scan/";
  var SRC = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6", KEEPER = "0x89dd06754bb239b6c4c92bc47c8fa72889084e27", DAI = "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14", AIL = "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb";
  var eth = null, account = "", pxTimer = 0, cdTimer = 0, data = null, curRid = 0;
  // 🔗 领奖上传链接 #/oracle/0x…（站长 2026-11-30：华为 / 荣耀手机上的钱包常把选好的图片「吞掉」，网页一张都收不到）：
  //   用手机自带浏览器打开这个链接，不连钱包也能给这个地址的奖交凭证（交凭证本来就不用签名，奖只发到中奖钱包）。连了钱包就以钱包为准
  var upA = "", upBad = false, upGo = false; // upGo：链接打开后滚到领奖卡（只滚一次）

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function dai(v) { return Number(v || 0).toLocaleString("en-US", { useGrouping: false, maximumFractionDigits: 2 }) + " DAI"; }
  function hm(ms) { var d = new Date(ms + 8 * 3600e3); return (d.getUTCMonth() + 1) + "月" + d.getUTCDate() + "日 " + String(d.getUTCHours()).padStart(2, "0") + ":" + String(d.getUTCMinutes()).padStart(2, "0"); }
  function dayCn(day) { var p = day.split("-"); return Number(p[1]) + "月" + Number(p[2]) + "日"; }
  function left(ms) { if (ms <= 0) return "0 分"; var h = Math.floor(ms / 3600e3), m = Math.floor(ms / 60e3) % 60, s = Math.floor(ms / 1000) % 60; return (h ? h + " 小时 " : "") + m + " 分 " + (h ? "" : s + " 秒"); }
  function utf8hex(str) { var b = unescape(encodeURIComponent(str)), h = "0x"; for (var i = 0; i < b.length; i++) h += b.charCodeAt(i).toString(16).padStart(2, "0"); return h; }
  // 签名文字必须和 functions/api/oracle.js 里的 guessText 一字不差
  function guessText(day, ps, a) { return "AiLGNS 每日预言家\n我预测 " + day + " 晚上 9-10 点 AiLGNS 价格：\n" + ps.join(", ") + " DAI\n地址：" + a; }
  function pxOf(r) { var w = r.slice(2), ail = BigInt("0x" + w.slice(0, 64)), d = BigInt("0x" + w.slice(64, 128)); return Number((d * 1000000n) / ail) / 1e6; }
  // 🎚️ 猜几位小数：RD / RS = 正在收预测的这一轮，DS = 正在揭晓的那一轮（服务器给 dec）；开奖结果自带 sc，老结果没有 = 3 位
  var RD = 3, RS = 1000, DS = 1000;
  function setDec(d) { RD = d && d.dec === 4 ? 4 : 3; RS = RD === 4 ? 10000 : 1000; DS = d && d.drawing && d.drawing.dec === 4 ? 10000 : 1000; }
  function scOf(x) { return (x && x.sc) || 1000; }
  function fq(v, x) { var s = typeof x === "number" ? x : scOf(x); return (v / s).toFixed(s === 10000 ? 4 : 3); }
  /* 「所有人的预测」里的搜名字、展开全部：以前写在标签的 oninput / onclick 里，被网站安全策略拦掉，按了没反应（2026-11-14 发现）。改成在这里统一监听 */
  document.addEventListener("input", function (e) {
    try {
      var t = e.target; if (!t || !t.classList || !t.classList.contains("or-q")) return;
      var q = t.value.trim().toLowerCase(), o = t.nextElementSibling; if (!o) return;
      o.classList.toggle("q", !!q);
      o.querySelectorAll("li").forEach(function (l) { l.hidden = !!q && String(l.getAttribute("data-n") || "").indexOf(q) < 0; });
    } catch (x) { /* 搜不了不影响别的 */ }
  });
  document.addEventListener("click", function (e) {
    try {
      var b = e.target && e.target.closest ? e.target.closest(".or-more") : null; if (!b) return;
      var o = b.previousElementSibling; if (!o) return;
      o.classList.toggle("exp");
      b.textContent = o.classList.contains("exp") ? "收起，只看前 10 条" : "展开全部 " + (b.getAttribute("data-n") || "") + " 条";
    } catch (x) { /* 展不开不影响别的 */ }
  });
  function decNote() { return ""; }
  function decText() {
    try {
      [].forEach.call(document.querySelectorAll(".or-decn"), function (el) { el.textContent = RD; });
      [].forEach.call(document.querySelectorAll(".or-decex"), function (el) { el.textContent = RD === 4 ? "928.5231" : "928.523"; });
      [].forEach.call(document.querySelectorAll(".or-decrng"), function (el) { el.textContent = RD === 4 ? "0000–9999 共 1 万种" : "000–999 共 1000 种"; });
    } catch (e) { /* 改不了说明文字不影响猜 */ }
  }

  function page(rid, a) {
    upA = /^0x[0-9a-f]{40}$/.test(String(a || "")) ? String(a) : ""; upGo = !!upA;
    var hm = /^#\/oracle\/([^\/?#]+)/i.exec(location.hash); upBad = !!hm && !upA && /^0x/i.test(hm[1]); upGo = !!upA || upBad; // 0x 开头却不是完整地址 = 链接被截断了
    clearInterval(pxTimer); clearInterval(cdTimer); curRid = rid;
    A.app.innerHTML =
      '<div class="orv-wrap" id="orv-root">' +
        '<div id="or-top"></div>' +
        '<div id="or-mid"></div>' +
        '<section class="card orv-card orv-dm" id="or-dm-sec">' +
          '<div class="orv-dm-hd"><b>💬 预言家弹幕墙</b><button type="button" class="ghost orv-dmcs" id="or-dmcs">💬 不会玩？问客服</button></div>' +
          '<div class="or-dmsky orv-dmsky" id="or-dmsky"><span class="or-dmtip">💬 弹幕加载中…</span></div>' +
          '<div class="or-dmin orv-dmin"><input id="or-dmt" maxlength="30" placeholder="发条弹幕沾沾欧气（30 字内，不花钱）" autocomplete="off"><button type="button" class="nm-go orv-dmgo" id="or-dmgo">发弹幕</button></div>' +
        "</section>" +
        '<div id="or-out"><section class="card orv-card"><p class="muted">正在读取超级大奖池与本轮状态…</p></section></div>' +
      "</div>";
    livePx(rid); dmInit(rid);
    pxTimer = setInterval(function () { if (!A.isCurrent(rid)) return clearInterval(pxTimer); if (!document.hidden) livePx(rid); }, 8000);
    var go = function () { load(rid); };
    if (!account && A.wallets && A.wallets.silent) A.wallets.silent().then(function (a) { if (a) account = String(a).toLowerCase(); go(); }, go); else go();
  }
  var pxSeq = 0;
  function updateRefPx() {
    var el = document.getElementById("or-refpx");
    if (el && livePxV > 0) el.textContent = livePxV.toFixed(RD);
  }
  function livePx(rid) {
    // 后台轻量读现价（仅用于输入框参考辅助、21-22点揭晓模拟与晒单海报；不渲染行情大卡片与 K 线）
    var seq = ++pxSeq;
    fetch("/api/px").then(function (x) { if (!x.ok) throw new Error("bad"); return x.json(); }).then(function (j) { if (!j.r) throw new Error("bad"); return j.r; }).catch(function () { return W.rpcOn("anubis", "eth_call", [{ to: PAIR, data: "0x0902f1ac" }, "latest"]); }).then(function (r) {
      if (!A.isCurrent(rid) || seq !== pxSeq) return;
      livePxV = pxOf(r);
      updateRefPx();
      simShow();
      allResort();
    }, function () {});
  }

  var retryN = 0;
  function load(rid) {
    var who = account || upA;
    return fetch("/api/oracle" + (who ? "?a=" + who : ""), { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error("http " + r.status); return r.json(); }).then(function (d) {
      if (!A.isCurrent(rid)) return;
      retryN = 0; data = d; setDec(d); render(rid); decText();
    }, function () {
      // 网络抖一下别死在「读取失败」等人手动刷新（站长 2026-11-09 截图）：3s/6s/12s/20s… 自动重试，页面上已有内容就不清掉
      if (!A.isCurrent(rid)) return;
      var wait = Math.min(20000, 3000 * Math.pow(2, retryN++)), o = document.getElementById("or-out");
      if (o && !o.querySelector(".or-pot, .or-cd, .or-res")) o.innerHTML = '<section class="card"><p class="muted">网络慢，' + Math.round(wait / 1000) + ' 秒后自动重试…</p></section>';
      setTimeout(function () { if (A.isCurrent(rid)) load(rid); }, wait);
    });
  }

  function render(rid) {
    var d = data, o = document.getElementById("or-out"), tp = document.getElementById("or-top"), md = document.getElementById("or-mid");
    if (!o || !tp || !md) return;
    var dr = d.drawing, res = dr.res, now = Date.now(), inWin = !dr.skip && now >= dr.from && now < dr.to + 5 * 60e3 && !res;
    // 超级大奖池（按奖池钱包实际余额折算 AiLGNS / DAI）
    var oc = (d.funds && d.funds.otc) || { px: d.funds ? d.funds.px : 0, n: 0, src: "dex" }, opx = oc.px || (d.funds ? d.funds.px : 0) || 1;
    var potA = d.funds ? d.funds.ail + d.funds.dai / opx : 0;
    var kres = d.kings && d.kings.budget && d.kings.budget.mode === "wallet" ? (d.kings.top || []).reduce(function (t, x) { return t + (x.amt || 0); }, 0) : 0;
    if (kres > 0) potA = Math.max(0, potA - kres / opx);
    var potV = Math.floor(potA * opx * 100) / 100;
    var a2 = function (v) { return Math.round(v * 100); };
    var pList = Array.isArray(d.players) ? d.players : [];
    var cntN = Number((d.count && d.count.n) || pList.length || 0);
    var cntG = Number((d.count && d.count.guesses) || pList.reduce(function (t, x) { return t + (Array.isArray(x.ps) ? x.ps.length : 0); }, 0) || 0);
    var me = d.me, restNow = me && me.ok && !me.cool && !me.taken && !me.lock && !me.hold ? Math.max(0, (me.n || 0) - (me.used || 0)) : 0;

    // Zone 1：首屏紫金玻璃金库（单一视觉焦点 + 嵌入式倒计时 + 双主 CTA，消除数字重复与金融噪音）
    var walDetail = "";
    if (d.funds && d.funds.wallet) {
      var wSafe = esc(d.funds.wallet);
      var hasOwed = Number(d.funds.owed || 0) > 0;
      walDetail = hasOwed
        ? '<details class="orv-wal-dt"><summary><span>🏦 链上奖池公开可查</span><em>展开余额明细 ▾</em></summary>' +
            '<div class="orv-wal-rows">' +
              '<div><span>本期可分大奖池</span><b>' + potA.toFixed(4) + " AiLGNS（≈ " + Math.floor(potV).toLocaleString("en-US") + " DAI）</b></div>" +
              '<div><span>历史已中待领（已隔离不混算）</span><b>' + Number(d.funds.owed).toFixed(4) + " AiLGNS</b></div>" +
            '</div><a class="orv-wal-lk" href="#/scan/' + wSafe + '">在中文账本实时查验奖池钱包 ›</a></details>'
        : '<a class="orv-wal-lk" href="#/scan/' + wSafe + '">🏦 链上奖池钱包公开可查 ›</a>';
    }
    var goLabel = restNow > 0 ? ("立即去预测（剩 " + restNow + " 次）↓") : (account ? "查看我的资格 / 去预测 ↓" : "已有次数？去预测 ↓");
    var claimTop = account === SRC ? "" : (upNote(me) + sayBox(me));
    tp.innerHTML =
      (claimTop ? '<section class="card orv-card orv-claim-top">' + claimTop + "</section>" : "") +
      '<section class="card or-pool orv-card orv-vault">' +
        '<p class="orv-eyebrow-line"><span aria-hidden="true">🏆</span> 100% 奖池派发 · 无人全中则滚存</p>' +
        '<div class="orv-nums">' +
          '<div class="orv-big-ail"><i class="or-cnt" data-dec="2" data-to="' + a2(potA) + '">0</i><span>AiLGNS</span></div>' +
          '<div class="orv-big-dai">≈ <i class="or-cnt" data-to="' + Math.floor(potV) + '">0</i><span>DAI</span></div>' +
        "</div>" +
        '<p class="orv-tagline">猜中小数点后 <b>' + RD + '</b> 位，瓜分全部大奖</p>' +
        '<p class="orv-subrule">独中独享 · 多人平分 · 无人猜中 100% 滚入下期</p>' +
        '<div class="orv-cd">' +
          '<div class="orv-cd-top"><span id="or-cdph">✍️ 预言进行中 · 距 15:00 封卷</span><b class="orv-cd-time" id="or-cdbig">00:00:00</b></div>' +
          '<div class="orv-cdbar"><i id="or-cdfill"></i></div>' +
          '<small id="or-cdsub">15:00 封卷 · 21:00–22:00 随机区块揭晓</small>' +
        "</div>" +
        '<div class="orv-meta">' +
          '<span class="orv-heat">本期已有 <b>' + cntN + "</b> 人 · <b>" + cntG + "</b> 注参与</span>" +
          walDetail +
        "</div>" +
        '<div class="orv-ctas">' +
          '<a class="orv-cta-buy" href="#/names/~daily"><b>5 DAI 买域名，获得 5 次预测</b><small>注册费 95% 进奖池 · 买完原地开猜</small></a>' +
          '<button type="button" class="orv-cta-go" id="orv-jump-play">' + goLabel + "</button>" +
        "</div>" +
      "</section>";

    // Zone 2 + Zone 3：3 步傻瓜式参与向导 + 提交预测主卡 + 5 DAI 域名价值飞轮 3 卡（中奖领奖卡已置顶于 #or-top 最上方）
    md.innerHTML =
      '<section class="card orv-card or-form orv-play" id="or-play">' +
        '<div class="orv-play-hd"><h2>3 步参与 ' + dayCn(d.round) + '大奖</h2><button type="button" class="orv-cs-btn" id="orv-cs">💬 问客服</button><p class="orv-play-sub">不用看 K 线，挑一个 ' + RD + ' 位小数价格提交即可</p></div>' +
        stepBar(d) +
        '<div class="orv-play-body">' + meBox(d) + "</div>" +
      "</section>" +
      whyCard(d);

    // Zone 4：揭晓结果 & 公开账本发奖记录 → 神算子榜 → 折叠规则 → DeBox 提醒（已彻底移除 K 线与实时排行）
    var html = "";
    if (inWin || (res && now - res.at < 20 * 3600e3)) html += drawCard(d);
    html += dailyCard(d) + kingsCard(d, potV);
    if (d.last && !(res && res.day === d.last.day && now - res.at < 20 * 3600e3)) html += resultCard(d.last, "📜 上一期揭晓结果");
    if (d.board && d.board.length) {
      var bRow = function (x, idx) { return '<li><span class="orv-b-rk">' + (idx < 3 ? ["🥇", "🥈", "🥉"][idx] : (idx + 1)) + "</span><b>" + esc(x.name) + "</b><em>🎯 " + x.j + " 次大奖 · 🥇 " + x.c + " 次</em></li>"; };
      var bTop = d.board.slice(0, 5), bRest = d.board.slice(5);
      html += '<section class="card orv-card orv-board-sec"><div class="card-head"><h2>🏆 神算子荣誉榜</h2><span class="muted">历史大奖 · 精准记录</span></div><ol class="or-board orv-board">' +
        bTop.map(bRow).join("") + "</ol>" +
        (bRest.length ? '<details class="orv-board-more"><summary>展开其余 ' + bRest.length + ' 位上榜预言家 ▾</summary><ol class="or-board orv-board">' + bRest.map(function (x, i) { return bRow(x, i + 5); }).join("") + "</ol></details>" : "") +
        "</section>";
    }
    html += rules();
    html += '<section class="card orv-card or-dbx"><div class="card-head"><h2>🔔 开奖与中奖通知 · DeBox</h2><span class="muted">免费 · 不错过每一期</span></div>' +
      '<p>扫码关注 DeBox 机器人，<b>揭晓结果</b>和<b>中奖私信</b>第一时间推送给你。</p><div id="dbx-slot"></div></section>';
    o.innerHTML = html;
    fixHint();
    updateRefPx();
    setTimeout(function () { if (A.fillNames) A.fillNames(A.app); if (A.credFill) A.credFill(A.app); }, 0);
    setTimeout(countUp, 0);
    if (/^#\/oracle\/(result|win)/i.test(location.hash)) setTimeout(function () { var el = document.querySelector(".or-res"); if (el) el.scrollIntoView({ block: "start", behavior: "smooth" }); }, 80);
    if (upGo) { var upT = document.querySelector(".or-up-note, .or-say"); if (upT) { upGo = false; setTimeout(function () { upT.scrollIntoView({ block: "start" }); }, 80); } }
    if (A.otcKit && A.otcKit.deboxCard) A.otcKit.deboxCard(rid, { title: "关注机器人，揭晓结果 + 获奖通知 + 每日提醒", on: "揭晓结果、获奖私信、每天揭晓提醒都会推送到你的 DeBox" });
    bind(rid);
    tick();
    clearInterval(cdTimer); cdTimer = setInterval(function () { if (!A.isCurrent(rid)) return clearInterval(cdTimer); tick(); }, 1000);
  }
  function stepBar(d) {
    var me = d.me, q = me && me.q, PER = (d.quota && d.quota.per) || 5;
    var hasPri = Boolean(account && me && me.name);
    var hasTicket = Boolean(account && me && (q ? (q.perm || Number(q.left) > 0) : (me.ok || Number(me.gh) > 0)));
    var hasGuessed = Boolean(account && me && me.ps && me.ps.length > 0);
    var s1Cls = hasTicket ? "done" : "now";
    var s2Cls = hasPri ? "done" : (hasTicket ? "now" : "");
    var s3Cls = hasGuessed ? "done" : (hasTicket && hasPri ? "now" : "");
    var s1Sub = hasTicket ? (q && q.perm ? (q.perm === "old5" ? "老玩家永久有效" : "创世永久有效") : "剩 " + Number((q && q.left) || 0) + " 次") : ("5 DAI 得 " + PER + " 次");
    var s2Sub = hasPri ? "已设主名字" : "免费一键绑定";
    var s3Sub = hasGuessed ? ("本期已猜 " + me.ps.length + " 注") : ("全中分大奖");
    return '<ol class="orv-steps">' +
      '<li class="' + s1Cls + '"><i>' + (hasTicket ? "✓" : "1") + "</i><b>拿门票</b><small>" + s1Sub + "</small></li>" +
      '<li class="' + s2Cls + '"><i>' + (hasPri ? "✓" : "2") + "</i><b>设主名</b><small>" + s2Sub + "</small></li>" +
      '<li class="' + s3Cls + '"><i>' + (hasGuessed ? "✓" : "3") + "</i><b>填 " + RD + " 位小数</b><small>" + s3Sub + "</small></li>" +
    "</ol>";
  }
  function whyCard(d) {
    var PER = (d.quota && d.quota.per) || 5;
    return '<section class="card orv-card orv-why">' +
      '<div class="orv-why-hd"><h2>💎 为什么花 5 DAI 买域名玩最划算？</h2><span class="muted">95% 进奖池 · 越买越大</span></div>' +
      '<div class="orv-why-grid">' +
        '<div class="orv-why-it"><span class="orv-why-ic">🎫</span><b>折合 1 DAI 博大奖</b><p>5 DAI 注册 1 个域名即送 <b>' + PER + ' 次</b>猜奖，跨期通用，全中 100% 瓜分超级大奖池。</p></div>' +
        '<div class="orv-why-it"><span class="orv-why-ic">📈</span><b>95% 实打实进奖池</b><p>每卖 1 个域名奖池立涨 <b>4.75 DAI</b>，无人全中 100% 滚存叠加，奖池越滚越诱人。</p></div>' +
        '<div class="orv-why-it"><span class="orv-why-ic">👑</span><b>域名归你所有</b><p>链上专属 .ailgns 身份可续费、收款、转赠、挂卖；<b>持有创世域名更享终身永久免费猜</b>。</p></div>' +
      "</div>" +
      '<div class="orv-why-foot">' +
        '<a class="orv-why-cta" href="#/names/~daily">🌐 5 DAI 原地注册域名 · 立得 ' + PER + ' 次猜奖 →</a>' +
        '<a class="orv-why-sub" href="#/names/otc">🌟 逛创世域名市场（终身免次数）›</a>' +
      "</div>" +
    "</section>";
  }
  function cdTick() {
    var big = document.getElementById("or-cdbig"); if (!big || !data) return;
    var now = Date.now(), cut = data.cutoff, open = cut - 24 * 3600e3, ph, target, sub, step;
    var bj = new Date(now + 8 * 3600e3), t21 = Date.UTC(bj.getUTCFullYear(), bj.getUTCMonth(), bj.getUTCDate(), 13), t22 = t21 + 3600e3;
    var canDraw = !(data.drawing && data.drawing.skip);
    if (canDraw && now >= t21 && now < t22 && cut > t22) { ph = "🔮 今晚揭晓中 · 距放榜"; target = t22; sub = "21:00–22:00 随机一刻区块价格揭晓 · 明日预言已开放"; step = 3; }
    else if (canDraw && now >= t22 && now < t22 + 15 * 60e3 && cut > t22) { ph = "🏅 正在放榜"; target = t22 + 15 * 60e3; sub = "几分钟内放榜，链上区块可公开核验"; step = 4; }
    else if (canDraw && data.drawing && data.drawing.cutoff && now >= data.drawing.cutoff && now < t21 && cut > t22) { ph = "🔒 今晚已封卷 · 距揭晓"; target = t21; sub = dayCn(data.drawing.day) + " 今晚 21–22 点揭晓 · 现在提交算 " + dayCn(data.round); step = 2; }
    else { var ch = new Date(cut + 8 * 3600e3).getUTCHours(); ph = "✍️ 预言进行中 · 距 " + String(ch).padStart(2, "0") + ":00 封卷"; target = cut; sub = dayCn(data.round) + " " + String(ch).padStart(2, "0") + ":00 封卷 · 21:00–22:00 随机区块揭晓"; step = 1; }
    var ms = Math.max(0, target - now), dd = Math.floor(ms / 864e5), hh = Math.floor(ms % 864e5 / 36e5), mm = Math.floor(ms % 36e5 / 6e4), ss = Math.floor(ms % 6e4 / 1e3);
    var p2 = function (n) { return String(n).padStart(2, "0"); };
    big.textContent = (dd ? dd + "天 " : "") + p2(hh) + ":" + p2(mm) + ":" + p2(ss);
    big.classList.toggle("hot", step === 1 && ms < 3600e3);
    var phEl = document.getElementById("or-cdph"), subEl = document.getElementById("or-cdsub"), fillEl = document.getElementById("or-cdfill");
    if (phEl) phEl.textContent = ph;
    if (subEl) subEl.textContent = sub;
    var a = step === 1 ? open : step === 2 ? data.drawing.cutoff : t21, b = step === 1 ? cut : target;
    if (fillEl) fillEl.style.width = Math.min(100, Math.max(3, (now - a) / Math.max(1, b - a) * 100)) + "%";
  }
  function tick() {
    cdTick();
    if (!data) return;
    var ms = data.cutoff - Date.now();
    if (ms <= 0) {
      clearInterval(cdTimer);
      var rid = curRid;
      if (A.isCurrent(rid)) setTimeout(function () { if (A.isCurrent(rid)) load(rid); }, 3000);
      return;
    }
  }

  // 奖金池里实际有多少币：DAI、AiLGNS（按现价折算）、LGNS（不留 LGNS：用 LGNS 付的部分按价值记成「待留」，等 DAI / AiLGNS 进来再留）
  function funds(f, pool) {
    if (!f) return "";
    var ailV = f.ail * f.px, tot = f.dai + ailV;
    return '<div class="or-funds"><span>💵 DAI <b>' + f.dai.toLocaleString("en-US", { useGrouping: false, maximumFractionDigits: 2 }) + "</b></span>" +
      "<span>🪙 AiLGNS <b>" + f.ail.toLocaleString("en-US", { useGrouping: false, maximumFractionDigits: 4 }) + "</b> <small>≈ " + ailV.toFixed(2) + " DAI</small></span>" +
      '<span class="or-tot">已到位 <b>' + tot.toLocaleString("en-US", { useGrouping: false, maximumFractionDigits: 2 }) + " DAI</b></span>" +
      '<small class="or-fnote">奖池数字是奖池钱包的实际余额，有多少发多少。</small></div>';
  }
  // 注册了域名却没设主名字的客户：直接告诉他名字在、差一步，一键跳到名字页去设（最常见的「不能参加」原因）
  function fixHint() {
    var box = document.getElementById("or-fix"), a = account; if (!box || !a) return;
    fetch("/api/name-paid?a=" + a).then(function (r) { return r.json(); }).then(function (j) {
      if (!document.body.contains(box) || account !== a) return;
      var L = (j.list || []).filter(function (x) { return x.kind === "reg" && x.t === "ailgns" && x.owner === a && x.primary !== x.label; });
      if (!L.length) return;
      var full = L[0].label + ".ailgns";
      box.hidden = false;
      box.innerHTML = '<div class="or-fixc"><b>⚠️ 你已经注册了 ' + esc(full) + (L.length > 1 ? " 等 " + L.length + " 个名字" : "") + '，只差一步：设为主名字</b><small>名字在你钱包里，但钱包还没「认」它，所以提示没有资格。设一下就能参加，免费，只付一点 Gas。</small>' +
        '<a class="nm-go" href="#/names/' + encodeURIComponent(full) + '?pri=1">👉 去设为主名字（点进去按蓝色按钮）</a></div>';
    }, function () {});
  }
  // 📣 先宣告再发奖（站长 2026-11-14 定）：中奖人烧完名字，还要到 DeBox 社区发帖宣告，把帖子链接交上来，团队认证后机器人才发奖
  var DEBOX_GROUP = "https://m.debox.pro/group?id=pnydd9dc&code=xh7jo4gp";
  function sayText(id, url, a) { return "AiLGNS 每日预言家 · 领奖宣告\n奖项编号：" + id + "\n我在 DeBox 社区的宣告帖：" + url + "\n地址：" + a; } // 和 lib/oracle.js 的 sayText 一字不差
  // 截图先压小：最长边 1400、JPEG 0.75（手机截图几 MB → 200KB 左右），和工单截图同一个办法（feedback.js 的 shrinkImg，一模一样的副本）
  // ⚠️ 2026-11-30：安卓 WebView 偶尔画不上、压出一张纯白图（工单 #451 #546 #563）。画完先看是不是纯白，是就换条路子再画；
  //   还白、原图解得开又不太大就原样交原图（服务器 oracle-proof 每张上限 1.2e6 字）；都不行就请客户重截一张，不再交白图
  function sayShrink(file) {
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
  function sayLog(x, ev, info) { try { fetch("/api/oracle-proof", { method: "POST", headers: { "content-type": "application/json" }, keepalive: true, body: JSON.stringify({ action: "log", a: account || upA, id: x.id, ev: ev, info: String(info || "").slice(0, 160) }) }).catch(function () {}); } catch (e) { /* 留痕失败不影响上传 */ } }
  // 🔗 上传链接没起作用时说清楚（不要让客户以为奖没了）：链接被截断 / 这个浏览器连着别的钱包 / 链接里的钱包现在没有要交凭证的奖
  function upNote(me) {
    var t = upBad ? "🔗 这个上传链接不完整，请回原来的页面重新点「复制上传链接」。"
      : upA && account && account !== upA ? "🔗 这个上传链接是给 " + A.short(upA) + " 的，你现在连着 " + A.short(account) + "。要给链接里的钱包交截图，请在没连钱包的手机浏览器里打开这个链接。"
      : upA && !account && !(me && me.sayDue && me.sayDue.length) ? "🔗 这个链接对应的钱包（" + A.short(upA) + "）现在没有要交截图的奖（可能已经发了，或者已过期）。" : "";
    return t ? '<p class="or-say-link or-up-note">' + t + "</p>" : "";
  }
  function sayBox(me) {
    var KN = { king: "贡献王", closest: "天眼通", second: "地灵通", jackpot: "神算子大奖", daily: "每日前三" };
    var L = (me && me.sayDue) || [];
    // 防骗提醒：全程自助，没有人工私聊环节
    var SCAM = "<div class=\"scam-warn\"><b>🚨 警惕骗子：领奖全程在这个网页上自助提交，不需要任何「客服」私聊帮忙</b><ul><li>官方<b>不会私聊你</b>，更不会「指导你领奖」。你在群里说完中奖，马上来私聊你的，就是骗子。</li><li><b>绝不要</b>把助记词、私钥告诉任何人；不要屏幕共享、不要装对方发来的软件。</li><li>领奖<b>不用先转账</b>，没有手续费、保证金、税、「解冻费」。让你先打钱的，就是骗子。</li><li>只认 <b>ailgns.dev</b> 这个网址。别人发来的链接、二维码、「领奖页面」一律不要点、不要授权。</li></ul><small>填好好友名单提交后，站长核对通过由机器人自动发到中奖钱包，没有任何私聊配合环节。</small></div>";
    return (L.length ? SCAM : "") + L.map(function (x, i) {
      var burnOk = (x.bn || 0) >= (x.need || 1), big = (x.need || 1) > 1;
      var has = x.dbx || x.inv || x.url || x.shots || x.video;
      var what = (x.dbx ? "本人 " + esc(x.dbx) : "") + (x.shots ? (x.dbx ? " · " : "") + x.shots + " 张截图" : "") + (x.video ? " + 视频" : "") || (x.url ? "帖子链接" : "");
      var rejBad = !x.ok && x.st === "bad", inRev = !x.ok && !rejBad && (x.st === "review" || x.rv);
      var said = !!x.ok, cur = !burnOk ? 1 : !said ? 2 : 3;
      var pi = function (k, label, st, sub) { return '<div class="or-prg-i' + (st ? " " + st : "") + '"><b>' + (st === "ok" ? "✓" : k) + "</b><span>" + label + "</span><em>" + sub + "</em></div>"; };
      var bar = '<div class="or-prg">' +
        pi(1, "销毁名字", burnOk ? "ok" : "now", burnOk ? "已完成" : big ? "已烧 " + (x.bn || 0) + " / " + x.need : "还没烧") +
        pi(2, "邀3人进二群", said ? "ok" : inRev ? "wait" : cur === 2 ? "now" : "", said ? "审核已通过" : inRev ? "人工审核中" : rejBad ? "已退回，请修改" : "待填好友名单") +
        pi(3, "审核通过发奖", said && burnOk ? "wait" : "", said ? (burnOk ? "几分钟内发" : "名字烧够后发") : inRev ? "审核通过就发" : "前两步做完") + "</div>";
      var bj = x.at ? new Date(x.at + 8 * 3600e3) : null, when = bj ? (bj.getUTCMonth() + 1) + " 月 " + bj.getUTCDate() + " 日 " + String(bj.getUTCHours()).padStart(2, "0") + ":" + String(bj.getUTCMinutes()).padStart(2, "0") + " 提交" : "";
      var lk = !account && !!upA;
      var stp = function (k, title, done, body) {
        return '<div class="or-stp' + (done ? " done" : k === cur ? " now" : "") + '"><div class="or-stp-h"><i>' + ["第一步", "第二步", "第三步"][k - 1] + "</i><b>" + title + "</b><em>" + (done ? "✅ 已完成" : k === 3 ? (cur === 3 ? "⏳ 不用操作，等着就行" : "前两步做完自动发") : k === cur ? "👉 现在做这一步" : "⏳ 还没做") + "</em></div>" + body + "</div>";
      };
      var b1 = burnOk ? "<p>名字已烧够" + (big ? "（" + x.need + " 个）" : "") + "。</p>"
        : "<p>" + (big ? "要销毁 " + x.need + " 个 .ailgns 名字，已烧 " + (x.bn || 0) + " 个。" : "销毁 1 枚创世 .ailgns 名字。") + "</p>" + (lk ? '<p class="or-stp-tip">要用中奖的那个钱包在钱包 App 里烧，别的钱包烧了不算。</p>' : '<a class="nm-go or-stp-go" href="#/genesis">🔥 去销毁名字</a><p class="or-stp-tip">烧完一定要回到这一页，接着完成第二步「邀请 3 人进二群」。</p>');
      var aiBox = "";
      if (x.ok) {
        aiBox = '<div class="inv3-ai ok"><b>✅ 审核已通过（已符合领奖条件）</b>审核已通过，无需重复提交。</div>';
      } else if (rejBad) {
        aiBox = '<div class="inv3-ai bad"><b>❌ 上次提交暂未通过审核，请核对修改后重新提交</b>' + esc(x.rej || (x.ai && x.ai.why) || "群里暂未核对满 3 位受邀好友，请核对好友群昵称后重新提交") + "</div>";
      } else if (inRev) {
        var subd = (x.dbx || x.inv) ? '<div class="inv3-subd">👤 本人 DeBox：<b>' + esc(x.dbx || "未填") + "</b><br>👥 邀请好友：<b>" + esc(x.inv || "未填") + "</b></div>" : "";
        aiBox = '<div class="inv3-ai rv"><b>🔎 已提交，等待站长人工审核（' + (what || "已收到申请") + '）</b>' + (when ? when + "。" : "") + "一般当天核对完成，通过后机器人自动发奖。如需修改好友名单或补充截图，可在下方重新提交。" + subd + "</div>";
      }
      var up = x.ok ? "" :
        '<div class="inv3-guide"><b>⚡ 20 DAI 及以下提交即秒通过！（大额无异常同样自动放行）</b><ul>' +
        '<li>✅ 邀请好友加入 <b>DeBox「Ailgns OTC2群」</b>（提醒好友进群前改名「志愿者+名字」），<b>不用找群内入群截图</b>。</li>' +
        '<li>✅ 填好下方你的 DeBox 昵称和邀请人/好友群昵称提交：<b>20 DAI 及以下小额秒通过</b>自动发奖；大额无异常自动放行，有异常自动转人工复核。</li>' +
        '<li>📎 聊天/邀请截图为<b>选传（0～5 张）</b>，不传图也可以直接提交。</li></ul></div>' +
        '<div class="inv3-form">' +
          '<label class="inv3-f"><span>我的 DeBox 昵称 <em>*</em></span><input type="text" class="or-dbx" data-i="' + i + '" maxlength="64" autocomplete="off" placeholder="例：志愿者+小张" value="' + esc(x.dbx || "") + '"></label>' +
          '<label class="inv3-f"><span>邀请好友 / 邀请人 DeBox 昵称 <em>*</em></span><textarea class="or-inv" data-i="' + i + '" rows="2" maxlength="200" placeholder="小额填邀请人昵称或好友昵称；大额填3位好友（逗号隔开，例：志愿者+张三、志愿者+李四、志愿者+王五）">' + esc(x.inv || "") + '</textarea></label>' +
        '</div>' +
        '<label class="nm-go or-say-up inv3-up-add up-lb"><input type="file" class="or-say-f up-ov" data-i="' + i + '" accept="image/*"><span class="or-add-txt" data-i="' + i + '">📎 选传：添加邀请/聊天截图（可不传 · 0 / 5）</span></label>' +
        '<div class="up-alt"><label class="up-alt-btn"><input type="file" class="or-say-f up-ov" data-i="' + i + '"><span>🎬 选传视频 / 点不动用备用相册通道</span></label></div>' +
        '<div class="inv3-ths" data-i="' + i + '"></div>' +
        '<button type="button" class="inv3-go or-say-go" data-i="' + i + '">📨 提交资料（20 DAI 及以下秒通过）</button>' +
        '<p class="or-say-st" data-i="' + i + '"></p><div class="or-say-nf" data-i="' + i + '" hidden></div>' +
        '<p class="or-stp-tip">填好昵称点紫色按钮直接提交（不用签名、不花钱、可不传截图）；20 DAI 及以下提交即秒通过，如需补传视频请控制在 20 秒 / 20MB 以内。</p>';
      var pri = me && ("pri" in me) ? me.pri : (me && me.name ? me.name : null);
      var b2 = x.ok ? aiBox
        : aiBox +
          '<div class="inv3-ban"><span class="inv3-tag">🎯 领奖条件 · 必做</span><b>必须设置主域名 + 加入 DeBox「Ailgns OTC2群」并填好邀请昵称</b><p>中奖钱包须保持已设置 .ailgns 主名字；保存下方带 DeBox 二群二维码的海报推广引流，填好你和邀请人/好友群昵称提交后，20 DAI 及以下秒通过、大额无异常自动放行！</p></div>' +
          (A.inviteGroupHtml ? A.inviteGroupHtml() : '<a class="or-say-g" href="' + DEBOX_GROUP + '" target="_blank" rel="noopener">👉 打开 DeBox 的 Ailgns OTC2群 ↗</a>') +
          '<div class="pst-box" data-pst hidden></div>' +
          '<a class="or-say-g" href="#/posters">🖼 查看全部带 DeBox 二群二维码的宣传海报 ›</a>' + up;
      var b3 = "<p>" + (x.ok ? "审核已通过" + (burnOk ? "，机器人几分钟内把 AiLGNS 发到这个钱包。" : "，名字烧够后机器人自动发奖。") : inRev ? "申请已进入人工审核队列（一般当天处理），核对通过后机器人自动发奖。" : "保持已设主域名并填好 DeBox 与邀请昵称提交 → 20 DAI 及以下秒通过（大额无异常自动放行），机器人自动把 AiLGNS 发到这个钱包。") + "</p>";
      return '<div class="or-say">' + (lk ? '<p class="or-say-link">🔗 这是 ' + A.short(upA) + " 的领奖卡（用上传链接打开的，不用连钱包）。是你自己的奖才在这里提交；不是你的，请别在这里提交，用自己的钱包打开预言家页。</p>" : "") + "<b>🏆 " + (lk ? "这个钱包中了 " : "你中了 ") + dayCn(x.day) + " 的" + (KN[x.kind] || "奖") + "：" + (x.ail ? Number(x.ail).toFixed(4) + " AiLGNS（≈ " + dai(x.amt) + "）" : dai(x.amt)) + "</b>" +
        "<small>领奖必须保持中奖钱包已设主域名并邀请满 3 人进 DeBox 二群。只烧名字、未设主域名或未邀请满 3 人进二群并提交审核，领不到奖。</small>" +
        (A.claimPriHtml ? A.claimPriHtml(pri) : "") + bar +
        (cur === 2 && !lk && !inRev ? '<p class="or-stp-warn">⚠️ 你已经烧完名字，只差最后一步：邀请 3 位好友进 DeBox「Ailgns OTC2群」，填好你和 3 位好友群昵称提交人工审核即可发奖。</p>' : "") +
        stp(1, "销毁名字", burnOk, b1) + stp(2, "邀 3 人进 DeBox 二群并提交好友名单", said, b2) + stp(3, "人工审核通过自动发奖", false, b3) +
        '</div>';
    }).join("");
  }
  function meBox(d) {
    if (account === SRC) return ownerBox();
    return meBox0(d) + histBox(d);
  }
  /* 📋 我的预测记录：这一轮 + 今晚揭晓那一轮 + 往前几轮，一眼看到自己每一轮填的是多少（客户 2026-11-14：封卷后找不到下午填的） */
  function histBox(d) {
    var me = d.me; if (!account || !me || me.err) return "";
    var rows = [];
    if (me.ps && me.ps.length) rows.push({ day: d.round, ps: me.ps, st: "✍️ 还没封卷 · " + dayCn(d.round) + "晚上揭晓" });
    (me.hist || []).forEach(function (h) {
      var st;
      if (h.px) { var diff = Math.min.apply(null, h.ps.map(function (p) { return Math.abs(Number(p) - Number(h.px)); })); st = "揭晓价 <b>" + esc(h.px) + "</b> · 差 " + diff.toFixed(String(h.px).split(".")[1] ? String(h.px).split(".")[1].length : 3); }
      else st = "🔒 已封卷 · " + dayCn(h.day) + "晚上 9–10 点揭晓";
      rows.push({ day: h.day, ps: h.ps, st: st });
    });
    if (!rows.length) return '<div class="orh-box"><p class="orh-t">📋 我的预测记录</p><p class="muted orh-none">最近几轮你还没有提交过预测。</p></div>';
    return '<div class="orh-box"><p class="orh-t">📋 我的预测记录<small>最近几轮</small></p>' + rows.map(function (r) {
      return '<div class="orh-row"><span class="orh-d">' + dayCn(r.day) + '</span><b class="orh-p">' + r.ps.map(esc).join("、") + '</b><em class="orh-s">' + r.st + "</em></div>";
    }).join("") + "</div>";
  }
  /* 🛟 2026-11-30（站长「先保证不要报错，再加速，稳定当先」）：往 /api/oracle 交东西统一走这里。
     服务器忙的时候回的不是正常数据（502 / 504 的错误页），以前直接拿去解析，客户看到一句英文「The string did not match the expected pattern」
     （11-30 晚后台「程序报错」里记到一条）；上链那种更糟：链上已经确认了，登记这一步却因为服务器一时没回话就丢了。
     现在：没回正常数据就隔 3 秒再试，一共试 4 次；还不行，给一句看得懂的中文。
     重试时服务器说「这些价格你已经预测过了」= 前一次其实已经登记上了，按成功算（服务器对同一个价格只记一次，重复交不会多扣次数）。 */
  function postOracle(body) {
    var tries = 0, again = false;
    var once = function () {
      tries++;
      return fetch("/api/oracle", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then(function (r) {
        return r.text().then(function (t) { var j = null; try { j = JSON.parse(t); } catch (e) { j = null; } if (!j || typeof j !== "object") throw new Error("bad reply " + r.status); return j; });
      }).then(function (j) {
        if (j.error && again && /已经预测过了/.test(j.error)) return { ok: true, dup: true };
        return j;
      }, function () {
        again = true; /* 这一次可能已经到了服务器，只是回话丢了 */
        if (tries >= 4) return { error: "服务器这会儿有点忙，没回正常的数据。" + (body.action === "chain" ? "你的预测已经写在链上了：过一两分钟刷新页面，「我的预测」里没有的话，再用签名方式提交一次同样的价格（不花 Gas）。" : "请过几秒再点一次提交。") };
        return new Promise(function (ok) { setTimeout(ok, 3000); }).then(once);
      });
    };
    return once();
  }
  /* 🏷 站长 2026-12-03：只有从每日预言家入口注册的名字才给预测次数（lib/oracle.js TAG_BLOCK）。
     q.other = 改规则后从别的入口注册的（批量 / 域名页，不给次数），q.pend = 刚注册、服务器还在核对的 */
  function qNote(q) {
    var s = [];
    if (q && Number(q.other) > 0) s.push("另有 " + Number(q.other) + " 个是批量注册或域名页注册的，不给预测次数");
    if (q && Number(q.pend) > 0) s.push("有 " + Number(q.pend) + " 个刚注册的还在核对，过一两分钟再看");
    return s.join("；");
  }
  function meBox0(d) {
    var me = d.me;
    var QN = d.quota && d.quota.on ? d.quota : null, PER = (d.quota && d.quota.per) || 5, REG = "#/names/~daily";
    if (!account) {
      return '<div class="orv-onboard">' +
        '<p class="orv-ob-tip">连接钱包后，系统会自动检查你的主名字与剩余次数，10 秒即可提交预测。</p>' +
        '<div class="orv-ob-acts">' +
          '<button type="button" class="nm-go orv-btn-pri" id="or-conn">🔗 连接钱包开始猜奖</button>' +
          '<a class="orv-btn-buy" href="' + REG + '">🌐 还没域名？5 DAI 买 1 个得 ' + PER + ' 次 →</a>' +
        "</div>" +
        '<p class="orv-ob-sub">✨ 持有 🌟 创世域名永久免费猜 · <a href="#/names/otc">去域名市场看看 ›</a></p>' +
      "</div>";
    }
    if (!me || me.err) return '<p class="muted">' + esc((me && me.err) || "读取中…") + "</p>";
    if (me.cool) return '<div class="orv-notice ok"><b>🎉 恭喜 ' + esc(me.name || A.short(account)) + ' 中过神算子大奖！</b><p>每个名字、每个钱包限中一次大奖，把机会留给更多人。想继续参与：换一个新钱包设好主名字，并<a href="' + REG + '">从本页注册 1 个域名（得 ' + PER + ' 次）</a>或<a href="#/names/otc">持有 1 枚创世域名</a>即可。</p></div>';
    if (!me.ok && me.q) {
      var hasName = !!me.name, hasReg = Number(me.q.regs) > 0 && Number(me.q.left) > 0, hasGen = Number(me.gh) > 0;
      return (hasName ? "" : '<div id="or-fix" hidden></div>') +
        '<div class="orv-diag">' +
          '<div class="orv-diag-hd"><span>当前钱包 <code class="mono">' + A.short(account) + "</code></span><em>还差以下条件即可开猜</em></div>" +
          '<div class="orv-chk' + (hasName ? " ok" : " need") + '">' +
            '<div><b>' + (hasName ? "✅ 主名字已设：" + esc(me.name) : "① 还没设 .ailgns 主名字（免费）") + '</b><small>' + (hasName ? "身份已就绪" : "注册完域名后，在「我的域名」点「设为我的主名字」只需 10 秒") + "</small></div>" +
            (hasName ? "" : '<a class="orv-chk-btn" href="#/names">去设主名 →</a>') +
          "</div>" +
          '<div class="orv-chk' + (hasReg || hasGen ? " ok" : " need") + '">' +
            '<div><b>' + (hasGen ? "✅ 已持有 " + Number(me.gh) + " 枚创世域名（永久免费猜）" : hasReg ? "✅ 已有 " + Number(me.q.left) + " 次预测机会" : "② 领取 " + PER + " 次猜奖门票（二选一）") + '</b>' +
              '<small>' + (Number(me.q.regs) > 0 ? ("已注册 " + Number(me.q.regs) + " 个，剩 " + Number(me.q.left) + " 次" + (qNote(me.q) ? "；" + qNote(me.q) : "")) : ("从本页注册 1 个 .ailgns 域名（5 DAI = " + PER + " 次，95% 进奖池），或持有 1 枚创世域名" + (me.ghWait ? "（另有 " + Number(me.ghWait) + " 枚创世下轮生效）" : "") + (qNote(me.q) ? "；" + qNote(me.q) : ""))) + "</small>" +
            "</div>" +
            '<div class="orv-chk-acts"><a class="orv-chk-btn pri" href="' + REG + '">🌐 5 DAI 买域名得 ' + PER + ' 次 →</a><a class="orv-chk-btn ghost" href="#/names/otc">🌟 创世市场 ›</a></div>' +
          "</div>" +
        "</div>";
    }
    if (!me.ok) {
      return (me.name ? "" : '<div id="or-fix" hidden></div>') +
        '<div class="orv-diag">' +
          '<div class="orv-chk' + (me.name ? " ok" : " need") + '"><div><b>' + (me.name ? "✅ 主名字已设：" + esc(me.name) : "① 还没设 .ailgns 主名字") + '</b></div>' + (me.name ? "" : '<a class="orv-chk-btn" href="#/names">去设主名 →</a>') + "</div>" +
          '<div class="orv-chk need"><div><b>② 从本页注册域名或持有创世域名即可参与</b></div><a class="orv-chk-btn pri" href="' + REG + '">🌐 5 DAI 注册得 ' + PER + " 次 →</a></div>" +
        "</div>";
    }
    if (me.taken) return '<p class="nm-bad">' + esc(me.name) + " 这一轮已经由别的钱包预测过了，一个名字每轮只能用一次。</p>";
    if (me.lock) return '<p class="nm-bad">这个钱包本轮已经用 <b>' + esc(me.lock) + "</b> 预测过了。一个钱包每轮只认一个名字，换主名字不会多出次数。</p>";
    if (me.hold) return '<p class="nm-bad">' + esc(me.name) + " 是本轮开放后才转进这个钱包的，要等<b>下一轮</b>才能用它预测（刚注册的名字不受此限）。</p>";
    var rest = me.n - me.used;
    var q = me.q, qOut = !!(q && !q.perm && q.left <= 0);
    var badgeTxt = !q ? ("本轮可猜 " + me.n + " 次")
      : q.perm === "gen" ? "🌟 创世域名 · 永久免费猜"
      : q.perm === "old5" ? "🏅 老玩家 · 永久免费猜"
      : ("🎫 剩余 " + Number(q.left) + " 次（共 " + Number(q.total) + " 次）");
    var refInit = livePxV > 0 ? livePxV.toFixed(RD) : (data && data.funds && data.funds.px ? Number(data.funds.px).toFixed(RD) : "读取中…");
    return '<div class="orv-me-bar">' +
        '<div class="orv-me-id"><b>' + esc(me.name || A.short(account)) + "</b>" + (me.gno ? '<i class="or-gb">🌟 创世 #' + me.gno + "</i>" : "") + '<span class="orv-me-q">' + badgeTxt + "</span></div>" +
        '<a class="orv-me-add" href="' + REG + '">+ 5 DAI 再加 ' + PER + " 次 →</a>" +
      "</div>" +
      (q && qNote(q) ? '<p class="muted orv-qnote">' + esc(qNote(q)) + "</p>" : "") +
      (me.ps.length ? '<div class="orv-mine"><div><span>我的本轮预测：</span><b>' + me.ps.map(esc).join("、") + "</b></div><div class=\"orv-mine-acts\">" +
        (me.chain ? '<a class="orv-tag-ok" href="#/scan/' + me.chain.tx + '">🔗 已上链存证 ›</a>' : '<button type="button" class="nm-sw" id="or-chain">🔗 补写链上存证</button>') +
        '<button type="button" class="nm-sw" id="or-poster">📸 生成晒单海报</button></div></div>' : "") +
      (rest > 0 ? '<div class="orv-input-box">' +
          '<label class="orv-in-lb" for="or-p">✍️ 填一个精确到小数点后 <b>' + RD + ' 位</b>的价格（本轮还可猜 <b>' + rest + "</b> 次）</label>" +
          '<div class="or-in orv-inrow"><input id="or-p" inputmode="decimal" placeholder="例如 ' + (RD === 4 ? "928.5231" : "928.523") + '" autocomplete="off"><button type="button" class="nm-go orv-submit" id="or-go">🔗 上链提交预测</button></div>' +
          '<div class="orv-refbar"><span class="orv-reftxt">参考链上价 <b id="or-refpx">' + refInit + '</b></span><div class="orv-refbtns"><button type="button" class="orv-chip-btn" id="orv-fill-ref">填入</button><button type="button" class="orv-chip-btn" id="orv-sub1">' + (RD === 4 ? "−0.0001" : "−0.001") + '</button><button type="button" class="orv-chip-btn" id="orv-add1">' + (RD === 4 ? "+0.0001" : "+0.001") + '</button><button type="button" class="orv-chip-btn hi" id="orv-rand">🎲 随机末位</button></div></div>' +
          '<p class="muted orv-in-foot">0 元转账写入链上（Gas 约 0.001 DAI，本站 0 收费）· <a href="#" id="or-sig">钱包没 DAI？改用 0 Gas 签名</a></p>' +
        "</div>"
        : (qOut ? '<div class="orv-refill"><b>🎫 预测次数已用完！</b><p>再买 1 个 .ailgns 域名（5 DAI），立得 <b>' + PER + ' 次</b>新机会，同时 <b>4.75 DAI</b> 直接注入本期奖池！</p><a class="orv-cta-buy" href="' + REG + '"><b>🌐 5 DAI 再买 1 个域名 · 立得 ' + PER + ' 次 →</b><small>原地弹窗注册 · 1 分钟搞定</small></a></div>'
          : '<p class="muted">本轮 ' + me.n + ' 次机会已用完' + (me.bonus ? "，坐等今晚 21:00–22:00 揭晓！" : "；今天在 OTC 成交一笔满 50 DAI，可额外再加 1 次。") + "</p>")) +
      '<p class="muted or-st" id="or-st"></p><div id="or-img"></div>';
  }

  // 站长（收款钱包）：给触发钱包授权 DAI 发奖额度。触发钱包只能在这个额度内把奖金发给获奖的人
  function ownerBox() {
    setTimeout(function () {
      [[DAI, "or-allow", " DAI"], [AIL, "or-allow2", " AiLGNS"]].forEach(function (t) {
        W.rpcOn("anubis", "eth_call", [{ to: t[0], data: "0xdd62ed3e" + SRC.slice(2).padStart(64, "0") + KEEPER.slice(2).padStart(64, "0") }, "latest"]).then(function (r) {
          var el = document.getElementById(t[1]); if (el) el.textContent = (Number(BigInt(r) / 10n ** 14n) / 10000).toLocaleString("en-US", { useGrouping: false }) + t[2];
        }, function () {});
      });
    }, 0);
    return '<p>👑 站长钱包不参加预测。这里设置<b>自动发奖额度</b>：收款钱包授权触发钱包 ' + A.short(KEEPER) + ' 最多转出多少 DAI 发奖金（只能发给获奖的人，额度用完再授权）。</p>' +
      '<p>奖金先用 DAI 发，DAI 不够用 AiLGNS（按现价折算），所以两种都要授权。当前额度：<b id="or-allow">读取中…</b> · <b id="or-allow2">读取中…</b></p>' +
      '<div class="or-in"><input id="or-amt" inputmode="decimal" value="1000"><button type="button" class="nm-go or-approve" data-t="DAI">授权 DAI 额度</button></div>' +
      '<div class="or-in"><input id="or-amt2" inputmode="decimal" value="5"><button type="button" class="nm-go or-approve" data-t="AIL">授权 AiLGNS 额度</button></div><p class="muted or-st" id="or-st"></p>';
  }
  function drawCard(d) {
    var dr = d.drawing, res = dr.res;
    var list = dr.list || [];
    if (res && !res.closest && !res.nearInfo && list.length) { var nr = null; list.forEach(function (g) { g.ps.forEach(function (p) { var d = Math.abs(Math.round(Number(p) * scOf(res)) - res.px); if (!nr || d < nr.diff) nr = { name: g.name, p: p, diff: d }; }); }); res.nearInfo = nr; }
    if (res) return resultCard(res, "🎉 " + dayCn(res.day) + " 揭晓结果") + (list.length ? '<section class="card">' + proofBar(dr) + allGuess(list, res.px, dr) + "</section>" : "");
    drRows = []; list.forEach(function (g) { (g.ps || []).forEach(function (p) { drRows.push({ name: g.name, p: p, m: Math.round(Number(p) * DS) }); }); });
    drJackpotOnly = !!((d.daily && d.daily.off && dr.day >= d.daily.off) || String(dr.day || "") >= "2026-12-20");
    drDaily = !!(d.daily && dr.day >= d.daily.from && !drJackpotOnly); drKings = (drDaily || drJackpotOnly) ? [] : (d.kings && d.kings.top) || []; drPot = (dr.allot || 0) + ((d.pool && d.pool.pool) || 0);
    return '<section class="card or-draw"><div class="card-head"><h2>🎲 ' + dayCn(dr.day) + ' 正在揭晓</h2><span class="muted">晚上 9:00–10:00 随机一刻 · 10:05 前公布</span></div>' +
      "<p>本轮已锁定，共 <b>" + list.length + "</b> 人参与。晚上 9–10 点随机一刻揭晓。</p>" +
      '<div class="or-sim" id="or-sim"><p class="muted">按当前价格模拟中…</p></div>' +
      (list.length ? proofBar(dr) + allGuess(list, 0, dr) : "") + "</section>";
  }
  // 🔗 链上存证说明条 + 弹窗
  function proofBar(dr) {
    var an = dr.anchor;
    return '<div class="or-proof' + (an ? " on" : "") + '"><span class="or-pf-i">🔗</span><div><b>' + (an ? "本期全部预测已写入链上，任何人可查、不可篡改" : "封卷后本期全部预测将打包写入链上，不可篡改") + "</b><small>" + (an ? "交易 " + an.tx.slice(0, 10) + "… · 指纹 " + an.hash.slice(0, 12) + "… · " + an.n + " 人 " + an.guesses + " 个预测" : "下午 3 点封卷后，全部预测的指纹写入链上") + '</small></div><button type="button" class="ghost or-pf-btn" data-day="' + dr.day + '">' + (an ? "查看 / 验证" : "怎么验证") + "</button></div>";
  }
  function proofModal(day) {
    var box = document.createElement("div"); box.className = "modal"; box.innerHTML = '<div class="modal-box"><div class="card-head"><h2>🔗 预测上链存证</h2><button class="ghost" data-close style="padding:4px 12px">关闭</button></div><p class="muted">读取中…</p></div>';
    document.body.appendChild(box); box.addEventListener("click", function (e) { if (e.target === box || e.target.closest("[data-close]")) box.remove(); });
    fetch("/api/oracle?proof=" + day + (account ? "&a=" + account : "")).then(function (r) { return r.json(); }).then(function (p) {
      var an = p.anchor, bx = box.querySelector(".modal-box"), mi = p.mine;
      var mine = mi ? '<div class="or-pf-me"><b>🔮 你的链上存证</b><p>你在 <b>' + A.timeBJ(mi.at) + '</b> 预测 <b>' + dayCn(day) + ' 期</b>揭晓价 <b class="or-pf-px">' + esc(String(mi.ps).split(",").join(" / ")) + ' DAI</b>，<b class="ok">✅ 已上链</b></p><a class="nm-go" href="#/scan/' + mi.tx + '">在账本里看链上证据 ›</a><small class="muted">交易 ' + mi.tx.slice(0, 10) + '…' + mi.tx.slice(-6) + '，是你自己钱包发出的 0 元交易，任何人可查、改不了</small></div>' : "";
      var dl = "data:application/json;charset=utf-8," + encodeURIComponent(p.canon);
      bx.innerHTML = '<div class="card-head"><h2>🔗 ' + dayCn(day) + ' 预测存证</h2><button class="ghost" data-close style="padding:4px 12px">关闭</button></div>' +
        mine + '<div class="or-pf-big' + (an ? " on" : "") + '">' + (an ? "✅ 已写入链上 · 不可篡改" : "⏳ 封卷后写入链上") + "</div>" +
        '<p><b>' + p.n + " 人 · " + p.guesses + ' 个预测</b></p>' +
        '<p class="or-pf-k">本期指纹（SHA-256）<br><span class="mono">' + p.hash + "</span></p>" +
        (an ? '<p class="or-pf-k">链上交易<br><a class="mono" href="#/scan/' + an.tx + '">' + an.tx + '</a><br><small class="muted">交易 data 里写的是 ailgns-oracle:' + day + ":" + an.hash.slice(0, 16) + "…，由奖池钱包发出，" + A.timeBJ(an.at) + ' 上链</small></p>' : '<p class="muted">每个预测提交时都经钱包签名；下午 3 点封卷后（一般 3 点半前），奖池钱包会把上面这个指纹写进链上，之后这里显示交易哈希。</p>') +
        '<ol class="steps or-pf-steps"><li><a href="' + dl + '" download="ailgns-oracle-' + day + '.json">下载本期预测清单（JSON）</a></li><li>用任何工具算它的 SHA-256（电脑终端：<span class="mono">shasum -a 256 文件名</span>）</li><li>和上面的指纹、链上交易里的指纹对比——一致就说明名单没被改过一个字</li></ol>' +
        '<p class="muted">清单包含每个名字、钱包、预测价和提交时间，和页面显示一致。</p>';
    }).catch(function () { box.querySelector("p").textContent = "读取失败，请稍后再试"; });
  }
  document.addEventListener("click", function (e) { var b = e.target.closest(".or-pf-btn"); if (b) proofModal(b.getAttribute("data-day")); });
  // 所有人的预测（完整价格，3 位小数）；揭晓后按离揭晓价远近排，最接近的在前
  // 🎲 「如果此刻揭晓」：按当前链上价实时模拟谁会中奖（神算子/天眼通/地灵通候选）+ 贡献王（OTC 大户）候选，每 5 秒跟价滚；引导去 OTC 交易
  var drRows = [], drKings = [], drPot = 0, simKey = "", drDaily = false, drJackpotOnly = false;
  function simShow() {
    var el = document.getElementById("or-sim"); if (!el || !drRows.length || !livePxV) return;
    var m = Math.round(livePxV * DS), rows = drRows.slice().sort(function (a, b) { return Math.abs(a.m - m) - Math.abs(b.m - m); }), top = rows.slice(0, 3);
    if (drDaily || drJackpotOnly) { var seen = {}; top = rows.filter(function (r) { if (seen[r.name]) return false; seen[r.name] = 1; return true; }).slice(0, 3); } /* 一个名字只占一个展示位 */
    var key = top.map(function (r) { return r.name + r.p; }).join("|") + "|" + m, moved = simKey && key !== simKey; simKey = key;
    var hit = top[0] && top[0].m === m;
    var tags = drJackpotOnly ? [[hit ? "🔮 神算子命中！" : "🔥 当前第 1 近", ""], ["🥈 当前第 2 近", ""], ["🥉 当前第 3 近", ""]]
      : drDaily ? [[hit ? "🔮 神算子！" : "🥇 今晚第 1 近", ""], ["🥈 今晚第 2 近", ""], ["🥉 今晚第 3 近", ""]]
      : [["🔮 神算子候选", "最接近"], ["👁 天眼通候选", "第二"], ["🌿 地灵通候选", "第三"]];
    el.innerHTML = '<div class="or-simh"><b>🎲 如果此刻揭晓</b><span class="or-simpx">当前价 <b>' + livePxV.toFixed(DS === 10000 ? 4 : 3) + '</b> DAI<i class="or-dot"></i></span></div>' +
      '<div class="or-simg">' + top.map(function (r, i) { var d = Math.abs(r.m - m); return '<div class="or-simc r' + (i + 1) + (moved ? " moved" : "") + (i === 0 && hit ? " hit" : "") + '"><small>' + tags[i][0] + '</small><b>' + esc(r.name) + '</b><em>预测 ' + r.p + (d === 0 ? " · 🎯 完全猜中！" : " · 差 " + fq(d, DS)) + "</em></div>"; }).join("") + "</div>" +
      (drKings.length ? '<div class="or-simk"><div class="or-simkh"><b>💰 本周贡献王候选</b><span>周日结算 · 领奖先烧 1 枚创世名 · 奖池 30% 按手续费占比分 · 每人封顶 3 倍 · 须绑定域名</span></div>' + drKings.map(function (k, i) { return '<span class="or-simkr">' + ["🥇", "🥈", "🥉"][i] + " " + esc(k.name) + ' <small>手续费 ' + dai(k.fee) + "</small></span>"; }).join("") + "</div>" : "") +
      (drJackpotOnly ? '<p class="muted or-simd">🔮 仅完全猜中 4 位小数「神算子」平分 100% 大奖池；无人完全猜中则全部滚存下一期</p>'
        : drDaily ? '<p class="muted or-simd">🎯 揭晓时离得最近的 3 个人各拿每日奖（每日奖冷却中的顺延给下一位）</p>' : (drKings.length ? '<a class="or-simcta" href="#/otc">💡 想上贡献榜？去 OTC 吃一单，手续费 1% 直接计入 · 去交易 →</a>' : ""));
    // 名单里把当前最接近的 3 个点亮
    var names = {}; top.forEach(function (r, i) { names[r.name + ":" + r.p] = i + 1; });
    document.querySelectorAll(".or-all li[data-k]").forEach(function (li) { var r = names[li.getAttribute("data-k")]; li.className = (r ? "hot h" + r : "") + (li.hasAttribute("data-me") ? " me" : ""); });
  }
  function allGuess(list, px, dr) {
    var rows = [];
    var myName = (data && data.me && data.me.name ? String(data.me.name) : "").toLowerCase(), cur = px || Math.round(livePxV * DS);
    list.forEach(function (g) { g.ps.forEach(function (p) { rows.push({ name: g.name, p: p, tx: g.tx || "", me: myName && g.name.toLowerCase() === myName, d: cur ? Math.abs(Math.round(Number(p) * DS) - cur) : 0 }); }); });
    if (cur) rows.sort(function (a, b) { return a.d - b.d; });
    return '<details class="or-all"' + (px ? "" : ' open data-live="1"') + '><summary>📜 所有人的预测（' + list.length + " 人 · " + rows.length + " 个价格）" + (px ? "，按离揭晓价远近排" : "，离当前价最近的在最上面，实时变") + '</summary><input class="or-q" placeholder="🔍 搜名字"><ol>' +
      rows.map(function (r) { return '<li data-n="' + esc(r.name.toLowerCase()) + '" data-k="' + esc(r.name + ":" + r.p) + '" data-p="' + r.p + '"' + (r.me ? ' data-me="1" class="me"' : "") + '><b>' + esc(r.name) + '</b>：<b class="or-px">' + r.p + " DAI</b>" + (cur ? ' <small class="muted or-d">差 ' + fq(r.d, DS) + "</small>" : "") + (r.tx ? ' <a class="or-pf-btn" href="#/scan/' + r.tx + '" title="在本站账本里验证这条预测的链上交易">🔗 链上证据</a>' : dr ? ' <button type="button" class="link or-pf-btn" data-day="' + dr.day + '" title="这条预测的链上存证">' + (dr.anchor ? "🔗 链上存证" : "🔗 存证") + "</button>" : "") + "</li>"; }).join("") + "</ol>" + (rows.length > 10 ? '<button type="button" class="ghost or-more" data-n="' + rows.length + '">展开全部 ' + rows.length + ' 条</button>' : "") + "</details>";
  }
  // 开放期间：价格每次变动就把列表按离当前价远近重排（最接近的滚到最上面），并刷新「差」
  function allResort() {
    var ol = document.querySelector('.or-all[data-live] ol'); if (!ol || !livePxV) return;
    var lis = [].slice.call(ol.children), k = Math.round(livePxV * DS);
    lis.forEach(function (li) { li._d = Math.abs(Math.round(Number(li.getAttribute("data-p")) * DS) - k); var d = li.querySelector(".or-d"); if (!d) { d = document.createElement("small"); d.className = "muted or-d"; li.querySelector(".or-px").insertAdjacentElement("afterend", d); } d.textContent = " 差 " + fq(li._d, DS); });
    lis.sort(function (a, b) { return a._d - b._d; }).forEach(function (li) { ol.appendChild(li); });
  }
  // 后台现价变量（仅用于输入框参考、开奖模拟与海报）
  var livePxV = 0;

  // 本周期贡献榜：奖池 30% 给 OTC 手续费前 3 名
  /* 🎯 每日前三（站长 2026-11-13 定）：开始前是预告，开始后显示今晚每人多少、我是不是在冷却 */
  function dailyCard(d) {
    var y = d.daily; if (!y || y.jackpotOnly || String(d.round || "") >= "2026-12-20") return "";
    var me = d.me, low = y.on && y.each < y.prize;
    return '<section class="card or-daily"><div class="card-head"><h2>🎯 每日前三</h2><span class="muted">' + (y.on ? "今晚每人 " + dai(y.each) : dayCn(y.from) + "开始") + "</span></div>" +
      '<p>每晚揭晓后，<b>离揭晓价最近的 ' + y.top + " 个人各拿 " + y.prize + " DAI</b>（发 AiLGNS），不用等有人猜中大奖，天天发。</p>" +
      (low ? '<p class="muted">奖池里现在不够 ' + (y.prize * y.top) + " DAI，三个人平分奖池里的钱，每人 " + dai(y.each) + "。</p>" : "") +
      (me && me.dcool ? '<p class="or-chg">⏳ 你最近中过每日奖，冷却到 <b>' + dayCn(me.dcool) + "</b>。这几天照样能猜，完全猜中的大奖照拿。</p>" : "") +
      '<ul class="or-dl"><li>💰 奖池不够时，三个人平分奖池里的钱。</li><li>🔥 领奖先在 3 天内销毁 1 枚创世名，过期算放弃。</li><li>⏳ 中一次休息 ' + y.cool + " 天（只停每日奖），名额顺延给下一位。</li><li>🙅 一个名字、一个钱包每晚只占一个名额；一样近，先提交的得。</li></ul></section>";
  }
  function kingsCard(d, potV) {
    var k = d.kings; if (!k) return "";
    var b = k.budget, inflowMode = b && b.mode === "inflow", walletMode = b && b.mode === "wallet", total = b ? b.total : Math.floor(potV * k.share * 100) / 100, me = d.me && d.me.king, cap = k.cap || 3;
    var rows = k.top.map(function (x, i) { return '<li><span>' + ["🥇", "🥈", "🥉"][i] + ' <b data-a="' + esc(x.a || "") + '">' + esc(x.name) + "</b> 付手续费 " + dai(x.fee) + (x.share ? ' <small class="muted">占 ' + Math.round(x.share * 100) + "%" + (x.demoted ? " · 上周第一，连庄按第二算" : "") + "</small>" : "") + "</span><b>" + dai(x.amt != null ? x.amt : 0) + "</b></li>"; }).join("");
    return '<section class="card"><div class="card-head"><h2>💰 本周贡献榜</h2><span class="muted">' + dayCn(k.cyc) + " 起 · 周日揭晓时结算</span></div>" +
      (d.daily ? '<p class="or-chg">📣 <b>这是贡献王最后一期</b>：本周日晚照常结算发奖，' + dayCn(d.daily.from) + "起取消，改成「🎯 每日前三」。</p>" : "") +
      (rows ? '<ol class="or-board">' + rows + "</ol>" : '<p class="muted">本周还没有认证商家成交，第一笔就是第一名。</p>') +
      '<p class="muted">每周一到周日，本站 OTC 吃单付的手续费（成交额 1%，卡牌 3%）累计前 3 名，<b>周日晚揭晓时直接发</b>，不用等有人猜中大奖。奖金 = ' + (walletMode ? '<b>奖池钱包里现在实际有的钱</b>（约 ' + dai(total) + '）。按原来的算法是 ' + dai(b.want || 0) + '，但本周大奖两次被猜中，奖池已经清空发给了中奖人，钱包里没有这么多，所以<b>有多少发多少</b>；今晚奖池钱包里的钱先发贡献王，' : inflowMode ? '<b>本周新进奖池的钱的 ' + Math.round((b.rate || 0.15) * 100) + '%</b>（本周已进 ' + dai(b.base) + '，可分 ' + dai(total) + '；大奖池本身只进不出，只在有人猜中大奖时清空）' : '奖池 30%（现在约 ' + dai(total) + '；11 月 10 日起改为本周新进奖池的钱的 15%，大奖池只进不出）') + '按三人手续费占比分，<b>每人最多拿回自己手续费的 ' + cap + ' 倍</b>，多的留在奖池。<b>⚠️ 钱包必须绑定域名（设为主名字）才能拿贡献王奖励</b>，没绑的自动跳过、名额顺延。✔ 认证商家（累计成交 1 万 DAI 且 20 笔）以上才进榜；上周第一名本周最多算第二（连庄不连第一）；进榜的名字挂「🏆 本周贡献王」标志 7 天。' + (me ? " 你本周排第 <b>" + me.rank + "</b>，已付 " + dai(me.fee) + "。" : (d.me && d.me.a ? " 你本周还没有成交。" : "")) + '</p>' +
      '<p class="muted or-rulenote">📐 规则会随数据不断优化，以页面公布为准。</p></section>';
  }
  // 奖池数字滚动增加：从上次看到的数（第一次从 0）滚到现在的数
  var cntSeen = {};
  function countUp() {
    document.querySelectorAll(".or-cnt").forEach(function (el, k) {
      var to = Number(el.getAttribute("data-to")) || 0, from = cntSeen[k] != null ? cntSeen[k] : 0, t0 = performance.now(), dur = from ? 900 : 1400;
      var dec = Number(el.getAttribute("data-dec")) || 0, fmt = function (v) { return dec ? (v / Math.pow(10, dec)).toFixed(dec) : v.toLocaleString("en-US", { useGrouping: false }); };
      cntSeen[k] = to;
      if (from === to) { el.textContent = fmt(to); return; }
      (function step(t) {
        var x = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - x, 3);
        el.textContent = fmt(Math.floor(from + (to - from) * e));
        if (x < 1 && el.isConnected) requestAnimationFrame(step);
      })(t0);
    });
  }
  function resultCard(r, title) {
    // 奖池现在实际有多少：奖池钱包余额（AiLGNS 按现价折算），不用应得账
    var fd = data && data.funds, fpx = fd ? ((fd.otc && fd.otc.px) || fd.px || 1) : 1, curPotV = fd ? Math.floor((fd.dai + fd.ail * fpx) * 100) / 100 : 0;
    var px = fq(r.px, r), jw = r.jackpot.winners, c = r.closest;
    return '<section class="card or-res"><div class="card-head"><h2>' + title + '</h2><span class="muted">' + dayCn(r.day) + "</span></div>" +
      '<div class="or-rpx"><small>揭晓价</small><b>' + px + '</b><span>DAI</span></div>' +
      '<p class="or-proof">揭晓时刻 ' + hm(r.blockTime * 1000) + ' · <span>区块 #' + r.block + "</span>（由 #" + r.b1 + " 的哈希在 #" + r.b0 + "–#" + (r.b1 - 1) + " 中随机选出）· 链上原价 " + r.pxRaw.toFixed(6) + "</p>" +
      (jw.length ? '<p class="or-win">🎯 <b>超级大奖池 ' + dai(r.jackpot.pool) + "</b> 被 " + jw.map(function (w) { return "<b>" + esc(w.name) + "</b>"; }).join("、") + " 猜中！" + (jw.length > 1 ? "每人 " + dai(r.jackpot.each) : "独得") + "</p>" :
        '<p>🎯 没人猜中 ' + px + "，奖金全部留在奖池，下一期继续！奖池现在实际有 <b>" + dai(curPotV) + "</b>（按奖池钱包余额）。</p>") +
      (c ? '<p class="or-win">🥇 天眼通（最接近）：<b>' + esc(c.name) + "</b> 预测 " + fq(c.p, r) + "，只差 " + fq(c.diff, r) + "，得 " + dai(c.amt) + "</p>" : !jw.length && r.nearInfo && !(r.daily && r.daily.length) ? '<p class="muted">离得最近的是 <b>' + esc(r.nearInfo.name) + "</b> 预测 " + r.nearInfo.p + "，差 " + fq(r.nearInfo.diff, r) + "。" + (r.jackpotOnly ? "本期无人完全猜中，100% 奖金留在奖池持续滚大！" : r.dailyRule ? "" : "没人完全猜中的日子，天眼通 / 地灵通也不发，奖金全部留在奖池滚大。") + "</p>" : r.n ? "" : '<p class="muted">这一期没人参加。</p>') +
      (r.daily && r.daily.length ? '<p class="or-win">🎯 每日前三（离揭晓价最近）：' + r.daily.map(function (w, i) { return ["🥇", "🥈", "🥉"][i] + " <b>" + esc(w.name) + "</b> 预测 " + fq(w.p, r) + "，差 " + fq(w.diff, r) + "，得 " + (w.ail ? Number(w.ail).toFixed(4) + " AiLGNS（≈ " + dai(w.amt) + "）" : dai(w.amt)); }).join("；") + "</p>" : r.dailyRule && r.n ? '<p class="muted">今天奖池没有新进账，每日前三这一期不发。</p>' : "") +
      (r.second ? '<p class="or-win">🥈 地灵通（次接近）：<b>' + esc(r.second.name) + "</b> 预测 " + fq(r.second.p, r) + "，差 " + fq(r.second.diff, r) + "，得 " + dai(r.second.amt) + "</p>" : "") +
      (r.kings && r.kings.length ? '<p class="or-win">🏆 本周贡献王（' + dayCn(r.cyc) + " 起 OTC 手续费前 " + r.kings.length + " 名）：" + r.kings.map(function (k, i) { return "<b>" + esc(k.name) + "</b> 付手续费 " + dai(k.fee) + "，得 " + (k.ail ? Number(k.ail).toFixed(4) + " AiLGNS（≈ " + dai(k.amt) + "）" : dai(k.amt)); }).join("；") + "</p>" : "") +
      payList(r.day) +
      '<p class="muted">共 ' + r.n + " 人、" + r.guesses + " 个预测 · 奖金由系统自动发到获奖钱包</p></section>";
  }
  // 站长 2026-11-08：发奖记录公开——谁、什么奖、实发多少 AiLGNS、点开就是本站中文账本里的那笔转账
  function bjShort(ms) { var d = new Date(ms + 8 * 3600e3); return (d.getUTCMonth() + 1) + "/" + d.getUTCDate() + " " + String(d.getUTCHours()).padStart(2, "0") + ":" + String(d.getUTCMinutes()).padStart(2, "0"); }
  function payList(day) {
    var KN = { king: "🏆 贡献王", closest: "🥇 天眼通", second: "🥈 地灵通", jackpot: "🎯 神算子", daily: "🎯 每日前三" };
    var l = ((data && data.pays) || []).filter(function (x) { return x.day === day; });
    if (!l.length) return "";
    // 站长 2026-11-09：电脑端对齐成表格（奖项 | 获奖人 | 实发 | 状态），手机端还是一行行卡片（表头只在电脑端显示）
    return '<div class="or-pays"><b>💸 发奖记录（链上可查）</b><div class="or-pay or-ph"><span>奖项</span><span>获奖人</span><span class="or-pa">实发 AiLGNS（≈ DAI）</span><span>状态 / 转账</span></div>' + l.map(function (x) {
      // 2026-11-09 起先烧才发：wait = 等中奖人销毁创世名（3 天内），forfeit = 逾期没烧放弃，ready = 已烧等机器人转账
      var big = (x.need || 1) > 1, burnt = big ? "🔥 已烧 " + x.need + " 个名字" : (x.burn ? "🔥 已烧创世 #" + x.burn : "");
      var tail = x.tx ? '<a href="#/scan/' + esc(x.tx) + '">查看转账 →</a>' + (burnt ? "<small>" + burnt + "</small>" : "")
        : x.st === "forfeit" ? '<small class="or-pay-no">❌ 3 天内没销毁' + (big ? "够名字" : "创世名") + '，放弃，奖金留在奖池</small>'
        : x.st === "say" ? "<small>👥 " + (burnt ? burnt + "，" : "") + "等中奖人邀请 3 人进 DeBox 二群并提交好友名单</small>"
        : x.st === "bad" ? "<small class=\"or-pay-no\">❌ 审核退回，等中奖人核对 3 位好友昵称后重交</small>"
        : x.st === "review" ? (x.say ? '<a href="' + esc(x.say) + '" target="_blank" rel="noopener">🔎 已提交，人工审核中 · 看帖子 ↗</a>' : "<small>🔎 已提交好友名单，人工审核中</small>")
        : x.st === "wait" ? '<a href="#/genesis">⏳ ' + (big ? "等中奖人注册并销毁名字 " + (x.bn || 0) + "/" + x.need + " 个" : "等中奖人销毁 1 枚创世名") + "（" + (x.due ? "截止 " + bjShort(x.due) : "3 天内") + "）→</a>"
        : '<a href="#/scan/0xd69fd045e23c8a45c6b3f6b9a4ef66592d51dba4">' + (burnt ? burnt + "，等机器人转账" : "奖池转出记录") + " →</a>";
      return '<div class="or-pay"><span class="or-pk">' + (KN[x.kind] || x.kind) + '</span><span class="or-pn"><b>' + esc(x.name) + '</b></span><span class="or-pa">' + (x.ail ? Number(x.ail).toFixed(4) + " AiLGNS" : dai(x.amt)) + '<small> ≈ ' + dai(x.amt) + '</small></span><span class="or-pt">' + tail + "</span></div>";
    }).join("") + "</div>";
  }
  function rules() {
    return '<details class="card or-rules"><summary>📜 玩法规则（点开看）</summary><ol>' +
      "<li><b>谁能玩</b>：先设一个 .ailgns 主名字，再满足一条：① 从本页注册域名，每注册 1 个可以预测 5 次（买来的、转来的、批量注册、域名页注册、用 LGNS 付的都不给次数；12 月 3 日前注册的照旧算）；② 持有至少 1 枚 🌟 创世域名，永久参加、不消耗次数；③ 11 月 30 日前已自己注册并持有满 5 枚普通域名的老玩家，永久参加。</li>" +
      "<li><b>猜什么</b>：猜揭晓价，精确到小数点后 4 位，例如 827.3546。每提交 1 个价格用掉 1 次；名字卖掉、转走，已得到的次数不收回。</li>" +
      "<li><b>每轮几次</b>：按主名字档位：普通 1 次、中文 2 字 2 次、英文 4 位 3 次、英文 3 位 5 次；当天在 OTC 成交一笔满 50 DAI 再加 1 次。单钱包每轮最多 5 次。</li>" +
      "<li><b>防刷</b>：一个钱包每轮<b>只认一个名字</b>，一个名字每轮只能用一次；名字必须在<b>本轮开放前</b>就在你钱包里（买来、转来的等下一轮，<b>刚注册的马上能玩</b>）。</li>" +
      "<li><b>封卷</b>：<b>下午 3 点封卷</b>。之前提交的参加当晚揭晓，之后提交的算第二天。</li>" +
      "<li><b>怎么揭晓</b>：晚上 9:00–10:00 之间随机一刻的链上价格就是揭晓价，是哪一刻由 10 点整那个区块的哈希决定。10:05 前公布。</li>" +
      "<li><b>唯一大奖 · 神算子（100% 奖池）</b>：🔮 <b>神算子</b>（价格 4 位小数每一位都猜中）平分 <b>100% 整个超级大奖池</b>；没人完全猜中，奖金 100% 留在奖池继续滚大。奖池由本页域名注册费（95%）及团队注入组成，页面显示的是奖池钱包的实际余额。</li>" +
      "<li><b>🔥 取消原每日 20 DAI 安慰奖</b>：2026-12-20 起取消原每天发的 20 DAI「每日前三」奖，不再每天分流奖池，让超级大奖池越滚越大；揭晓后页面仍展示最接近前 3 名供参考，但不发奖（2026-12-19 及以前已中每日前三且在 3 天领奖期内的按原规则正常领奖）。</li>" +
      "<li><b>奖金只发 AiLGNS</b>：按本站 OTC 24 小时内成交最高价折算，从奖池钱包直接转给获奖人。</li>" +
      "<li><b>领奖要先烧名字</b>：<b>神算子大奖</b>需在 3 天内<b>注册并销毁价值 ≥ 奖金 30% 的 .ailgns 名字</b>（5 DAI/个，页面有一键工具），<b>只认开奖之后、用中奖钱包新注册的名字</b>，以前注册的、别人转来的烧了不算，请不要烧。3 天不烧够视为放弃，奖金留在奖池（历史旧期已中每日前三仍为 3 天内销毁 1 枚创世名）。</li>" +
      "<li><b>领奖必须设主域名并邀请 3 人进 DeBox 二群</b>：中奖钱包必须保持已设置<b>主域名（.ailgns 主名字）</b>，名字烧够以后<b>必须成功邀请 3 位好友加入 DeBox「Ailgns OTC2群」</b>（可保存领奖卡里带二群二维码的海报邀请好友，提醒好友进群前改名「志愿者+名字」），再到本页填写你和 3 位好友的 DeBox 群昵称提交审核（截图选传）。审核通过后机器人自动发奖。未设主域名或未邀请满 3 人进二群不发奖，奖金留在奖池。</li>" +
      "<li><b>大奖每个名字、每个钱包只能中一次</b>：拿到神算子大奖后，这个名字和这个钱包都不能再参加，把机会留给更多人。</li>" +
      "<li><b>公开透明</b>：揭晓区块、时间、价格全部公开。站长钱包不参加。</li>" +
      '<li class="muted">仅供娱乐，不构成任何投资建议。</li></ol></details>';
  }

  // 💬 弹幕：每 15 秒拉一次，3 条跑道从右往左一直飘；新发的优先飘
  var dmList = [], dmQ = [], dmI = 0, dmSeen = {}, dmLane = 0;
  function dmText(txt, ts, a) { return "AiLGNS 弹幕\n" + txt + "\n时间：" + ts + "\n地址：" + a; }
  function dmFetch() {
    return fetch("/api/danmaku?r=" + Date.now()).then(function (r) { return r.json(); }).then(function (j) {
      var fresh = false;
      (j.list || []).forEach(function (m) { if (!dmSeen[m.id]) { dmSeen[m.id] = 1; dmAdd(m); fresh = true; } });
      if (fresh || !dmFetched) dmI = 0; // 有人发新弹幕：从头滚一遍
      dmFetched = true;
      var tip = document.querySelector(".or-dmtip"); if (tip) tip.textContent = dmList.length ? "" : "💬 本期还没有弹幕，来发第一条吧！（每期揭晓后重新开始）";
    }, function () {});
  }
  var dmFetched = false;
  function dmAdd(m) { // 每人只留最新一条；新的排前面（最近发的先飞）
    dmList = dmList.filter(function (x) { return x.name !== m.name; }); dmList.unshift(m); dmList.sort(function (x, y) { return (y.t || 0) - (x.t || 0); });
    if (dmList.length > 60) dmList.shift();
  }
  function dmFly(m, mine) {
    var sky = document.getElementById("or-dmsky"); if (!sky) return;
    var el = document.createElement("div");
    el.className = "or-dmi" + (mine ? " mine" : "");
    el.style.top = (8 + (dmLane++ % 2) * 30) + "px";
    el.innerHTML = "<b>" + esc(m.name) + "</b>：" + esc(m.txt);
    el.style.animationDuration = (5.5 + Math.random() * 2).toFixed(1) + "s"; // 快一点：6 秒左右飞完
    el.addEventListener("animationend", function () { el.remove(); });
    sky.appendChild(el);
  }
  function dmInit(rid) {
    dmFetched = false; dmSeen = {}; dmList = []; dmQ = [];
    dmFetch();
    var idle = 0;
    var tick = setInterval(function () {
      if (!A.isCurrent(rid) || !document.getElementById("or-dmsky")) return clearInterval(tick);
      if (dmI < dmList.length) { dmFly(dmList[dmI++], false); idle = 0; } // 密集：每 0.45 秒一条，4 条车道，一轮很快看完
      else if (++idle > 44) { dmI = 0; idle = 0; } // 滚完一轮歇 20 秒再来一轮
    }, 450);
    var pull = setInterval(function () { if (!A.isCurrent(rid)) return clearInterval(pull); dmFetch(); }, 15000);
    var inp = document.getElementById("or-dmt"), btn = document.getElementById("or-dmgo"), cs = document.getElementById("or-dmcs");
    if (cs) cs.onclick = function () { if (A.chatOpen) A.chatOpen("预言家怎么玩？"); };
    if (!btn) return;
    var send = function () {
      var txt = inp.value.replace(/\s+/g, " ").trim();
      if (!txt) return A.errTip("先写点内容", btn);
      btn.disabled = true;
      var ts = Date.now();
      (eth ? Promise.resolve() : connect()).then(function () {
        return A.wallets.ask(eth, { method: "personal_sign", params: [utf8hex(dmText(txt, ts, account)), account] });
      }).then(function (sig) {
        return fetch("/api/danmaku", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ a: account, txt: txt, ts: ts, sig: sig }) }).then(function (r) { return r.json().catch(function () { return { error: "没发出去，服务器这会儿有点忙，过几秒再试" }; }); });
      }).then(function (j) {
        btn.disabled = false;
        if (j.error) throw new Error(j.error);
        inp.value = ""; dmSeen[j.it.id] = 1; dmAdd(j.it); dmI = 0;
        var tip = document.querySelector(".or-dmtip"); if (tip) tip.textContent = "";
      }).catch(function (e) { btn.disabled = false; A.errTip(e.message || String(e), btn); });
    };
    btn.onclick = send;
    inp.onkeydown = function (e) { if (e.key === "Enter") send(); };
  }
  function connect() {
    return A.wallets.choose().then(function (p) { eth = p; return A.wallets.ask(eth, { method: "eth_requestAccounts" }); }).then(function (a) { account = String(a[0]).toLowerCase(); return account; });
  }
  // 📭 选了图却没交回网页（站长 2026-11-30：华为 / 荣耀手机上的钱包常这样，客户以为交了，服务器一张没收到）：
  //   点了上传 → 回到这一页（页面重新可见 / 拿回焦点 / 手指再碰页面）→ 2.5 秒内还没收到文件，就明说「没交上去」，给两条能走通的路。
  //   一直挂着一份「正在等哪一个」（upPend），监听只装一次；重新点上传、或者文件到了，就作废
  var upPend = null;
  //   等多久：页面重新可见 / 拿回焦点后等 4 秒；只是手指碰了页面（可能相册还开在上面、iCloud 的图还在下）等 7 秒。有更早的信号就按更早的算
  function upBack(soft) {
    var p = upPend; if (!p || Date.now() - p.t < 1500) return;
    var due = Date.now() + (soft === true ? 7000 : 4000);
    if (p.k && p.due <= due) return;
    clearTimeout(p.k); p.due = due; p.k = setTimeout(function () { if (upPend === p) { upPend = null; p.show(); } }, due - Date.now());
  }
  if (!window.__orUpBack) {
    window.__orUpBack = 1;
    window.addEventListener("focus", function () { upBack(); }); document.addEventListener("visibilitychange", function () { if (!document.hidden) upBack(); });
    document.addEventListener("touchstart", function () { upBack(true); }, { passive: true }); document.addEventListener("pointerdown", function () { upBack(true); }, true);
  }
  function upLink(a) { return location.origin + "/#/oracle/" + a; }
  function nfHtml() {
    return "<b>❌ 没收到你选的图片，还没交上去</b><p>如果你已经选了图片，说明这个钱包 App 没把图片交给网页（有些手机上的钱包会这样），不用反复试。换个办法：</p>" +
      '<ol><li>先点上方<b>「备用相册通道」</b>再试一次。</li><li>若仍收不到图，复制下面的上传链接，打开手机自带浏览器（或 OKX 钱包）粘贴打开上传（不用连钱包，只能给这笔奖交截图）：<br><button type="button" class="or-say-cp">📋 复制上传链接</button><input class="or-say-lk" readonly hidden></li></ol>';
  }
  function bind(rid) {
    if (A.posterBox && document.querySelector("[data-pst]")) A.posterBox(A.app);
    if (A.inviteGroupBind) A.inviteGroupBind(A.app);
    // 📷 领奖凭证：逐张添加 1～5 张邀请 3 人进二群入群截图（兼容安卓钱包，不加 multiple）→ 点提交按钮统一送 AI 核验；视频录屏走人工复核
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
      var box = document.querySelector('.inv3-ths[data-i="' + idx + '"]');
      var addTxt = document.querySelector('.or-add-txt[data-i="' + idx + '"]');
      var goBtn = document.querySelector('.or-say-go[data-i="' + idx + '"]');
      if (addTxt) addTxt.textContent = q.length >= 5 ? "📎 已满 5 张选传截图（可点下方缩略图 × 移除）" : "📎 选传：添加邀请/聊天截图（可不传 · " + q.length + " / 5）";
      if (goBtn) { goBtn.disabled = !!busyMap[idx]; goBtn.textContent = q.length ? "📨 提交资料（附 " + q.length + " 张截图）" : "📨 提交资料（20 DAI 及以下秒通过）"; }
      if (!box) return;
      box.innerHTML = q.map(function (src, k) {
        return '<div class="inv3-th"><img src="' + src + '" alt="补充截图 ' + (k + 1) + '"><button type="button" data-qrm="' + k + '" aria-label="移除截图">✕</button></div>';
      }).join("");
      box.querySelectorAll("[data-qrm]").forEach(function (b) {
        b.onclick = function () { if (busyMap[idx]) return; q.splice(Number(b.getAttribute("data-qrm")), 1); paintQueue(idx); };
      });
    }
    document.querySelectorAll(".or-say-f").forEach(function (fi) {
      var idx = fi.getAttribute("data-i");
      queues[idx] = queues[idx] || [];
      var cur = function () { return ((data && data.me && data.me.sayDue) || [])[Number(idx)]; };
      var say = function (t, bad) { var stEl = document.querySelector('.or-say-st[data-i="' + idx + '"]'); if (stEl) { stEl.textContent = t; stEl.className = "or-say-st" + (bad ? " bad" : t && bad === 0 ? " tip" : ""); } };
      var HELP2 = "点上方「备用相册通道」或复制上传链接到手机自带浏览器打开上传。";
      var nf = document.querySelector('.or-say-nf[data-i="' + idx + '"]');
      var nfHide = function () { if (nf) { nf.hidden = true; nf.innerHTML = ""; } };
      var nfShow = function (x) {
        if (!nf || !document.contains(nf) || busyMap[idx]) return;
        if ((queues[idx] || []).length) return;
        var who = account || upA; say(""); nf.innerHTML = nfHtml(); nf.hidden = false; sayLog(x, "nofile", "");
        var b = nf.querySelector(".or-say-cp"), lk = nf.querySelector(".or-say-lk"), url = upLink(who);
        b.onclick = function () {
          var ok = function () { b.textContent = "✅ 已复制，去手机浏览器里粘贴打开"; sayLog(x, "link", "copy"); };
          var hand = function () { lk.value = url; lk.hidden = false; try { lk.focus(); lk.select(); if (document.execCommand && document.execCommand("copy")) return ok(); } catch (e) {} b.textContent = "长按下面的链接，选「全选」再复制"; };
          (navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(url) : Promise.reject(0)).then(ok, hand);
        };
      };
      var sure = false;
      fi.onclick = function (e) {
        var x = cur();
        if (busyMap[idx]) { e.preventDefault(); return; }
        if ((queues[idx] || []).length >= 5 && fi.getAttribute("accept")) { e.preventDefault(); say("最多添加 5 张截图，可先点缩略图右上角 × 删除再选", true); return; }
        if (x && !account && upA && (x.shots || x.video || x.url) && !sure && !(queues[idx] || []).length) { e.preventDefault(); sure = true; say("这笔奖已经交过凭证了，再传会替换掉原来的。是你自己的奖，再点一次按钮才会添加新截图。", true); return; }
        nfHide();
        if (x && (account || upA)) { say("选好后回到这一页会显示缩略图；截图为选传，填好上方昵称后点紫色按钮直接提交人工审核。", 0); sayLog(x, "open", ""); upPend = { t: Date.now(), fi: fi, show: function () { nfShow(x); } }; }
      };
      fi.onchange = function () {
        if (upPend && upPend.fi === fi) { clearTimeout(upPend.k); upPend = null; }
        if (nf && !nf.hidden && cur()) sayLog(cur(), "late", "");
        nfHide();
        var x = cur(), who = account || upA;
        var files = [].slice.call(fi.files || []);
        var isRaw = function (f) { var t = String(f.type || "").toLowerCase(); return !t || t === "application/octet-stream"; };
        var isImg = function (f) { return /^image\//.test(f.type) || (isRaw(f) && /\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i.test(f.name || "")); };
        var isVid = function (f) { return /^video\//.test(f.type) || (isRaw(f) && /\.(mp4|mov|m4v|webm|3gp|mkv)$/i.test(f.name || "")); };
        var imgs = files.filter(isImg), vid = files.filter(isVid)[0];
        if (!imgs.length && !vid) imgs = files.filter(isRaw);
        var clearInp = function () { try { fi.value = ""; } catch (e) {} };
        if (!x || !who) { clearInp(); return say("请先连接中奖的那个钱包，再上传", true); }
        sayLog(x, "files", files.length + "个:" + files.slice(0, 4).map(function (f) { return (f.type || "?") + "/" + Math.round(f.size / 1024) + "K"; }).join(","));
        if (!imgs.length && !vid) { clearInp(); return say(files.length ? "选的不是图片或视频，请再选一次" : "没选到图片或视频，请再选一次；还不行请" + HELP2, true); }
        if (vid && !imgs.length) {
          if (vid.size > 20 * 1024 * 1024) { clearInp(); return say("这段视频有 " + Math.round(vid.size / 1048576) + "MB，太大了（最多 20MB）。请录短一点（20 秒以内），或者改传截图", true); }
          var dbxInV = document.querySelector('.or-dbx[data-i="' + idx + '"]'), invInV = document.querySelector('.or-inv[data-i="' + idx + '"]');
          var vqs = "&dbx=" + encodeURIComponent(((dbxInV && dbxInV.value) || "").trim()) + "&inv=" + encodeURIComponent(((invInV && invInV.value) || "").trim());
          busyMap[idx] = true; paintQueue(idx);
          say("正在上传视频（" + Math.max(1, Math.round(vid.size / 1048576)) + "MB），请别关页面…");
          within(fetch("/api/oracle-proof?video=1&id=" + encodeURIComponent(x.id) + "&a=" + who + vqs, { method: "POST", headers: { "content-type": vidMime(vid) }, body: vid }).then(jsonOf), 240000, "视频传了 4 分钟还没传完，网络太慢。请改传截图或直接文字提交")
            .then(function (j) {
              busyMap[idx] = false; clearInp(); paintQueue(idx);
              if (j.error) throw new Error(j.error);
              sayLog(x, "ok", j.st);
              say(j.auto ? "⚡ 视频已上传并秒通过！机器人将自动把 AiLGNS 发到你的钱包！" : "✅ 视频已上传，已转站长人工审核（一般当天处理）");
              setTimeout(function () { load(rid); }, 1200);
            }).catch(function (e) {
              busyMap[idx] = false; clearInp(); paintQueue(idx);
              var m = (e && e.message) || "网络不好，请再试一次";
              sayLog(x, "fail", m); say("没交上：" + m, true);
            });
          return;
        }
        var room = 5 - (queues[idx] || []).length;
        if (room <= 0) { clearInp(); return say("最多添加 5 张截图，可先删掉一张再选", true); }
        imgs = imgs.slice(0, room);
        busyMap[idx] = true; paintQueue(idx);
        say("正在处理选中的 " + imgs.length + " 张截图…");
        within(Promise.all(imgs.map(function (f) { return sayShrink(f).then(null, function (e) { return { e: e }; }); })), 30000, "图片处理不动（可能太大了），请换成手机截图再试")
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
    document.querySelectorAll(".or-say-go").forEach(function (btn) {
      var idx = btn.getAttribute("data-i");
      btn.onclick = function () {
        var x = ((data && data.me && data.me.sayDue) || [])[Number(idx)], who = account || upA;
        var q = (queues[idx] || []).slice();
        var dbxIn = document.querySelector('.or-dbx[data-i="' + idx + '"]'), invIn = document.querySelector('.or-inv[data-i="' + idx + '"]');
        var dbx = ((dbxIn && dbxIn.value) || "").trim(), inv = ((invIn && invIn.value) || "").trim();
        var say = function (t, bad) { var stEl = document.querySelector('.or-say-st[data-i="' + idx + '"]'); if (stEl) { stEl.textContent = t; stEl.className = "or-say-st" + (bad ? " bad" : t && bad === 0 ? " tip" : ""); } };
        if (busyMap[idx]) return;
        if (!x || !who) return say("请先连接中奖的那个钱包再提交", true);
        if (dbx.length < 2) { if (dbxIn) dbxIn.focus(); return say("请填写你本人的 DeBox 昵称（至少 2 个字）", true); }
        if (inv.length < 2) { if (invIn) invIn.focus(); return say("请填写邀请好友或邀请人的 DeBox 群昵称（至少 2 个字）", true); }
        busyMap[idx] = true; paintQueue(idx);
        say("📨 正在提交并核验领奖资料，请稍候…", 0);
        within(fetch("/api/oracle-proof", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "shots", a: who, id: x.id, dbx: dbx, inv: inv, imgs: q }) }).then(jsonOf), 60000, "提交超时（网络较慢），请稍后刷新页面查看结果")
          .then(function (j) {
            busyMap[idx] = false;
            if (j.error) throw new Error(j.error);
            queues[idx] = []; paintQueue(idx);
            sayLog(x, "ok", j.st);
            say(j.auto
              ? (j.st === "ready" ? "⚡ 资料已秒通过！机器人几分钟内自动把 AiLGNS 发到你的钱包！" : "⚡ 资料已秒通过！完成销毁名字后机器人立即自动发奖！")
              : "🔎 已提交，大额复核已进入站长人工审核（一般当天处理），通过后自动发奖！");
            setTimeout(function () { load(rid); }, 1200);
          }).catch(function (e) {
            busyMap[idx] = false; paintQueue(idx);
            var m = (e && e.message) || "网络不好，请再试一次";
            sayLog(x, "fail", m); say("提交失败：" + m, true);
          });
      };
    });
    var jp = document.getElementById("orv-jump-play");
    if (jp) jp.onclick = function () {
      var el = document.getElementById("or-play");
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
      var inp = document.getElementById("or-p");
      if (inp) setTimeout(function () { try { inp.focus({ preventScroll: true }); } catch (e) {} }, 380);
    };
    var csPlay = document.getElementById("orv-cs");
    if (csPlay) csPlay.onclick = function () { if (A.chatOpen) A.chatOpen("预言家怎么玩？"); };
    var basePx = function () { return livePxV > 0 ? livePxV : Number((data && data.funds && data.funds.px) || 0); };
    var pIn = document.getElementById("or-p");
    var fillRef = document.getElementById("orv-fill-ref"), sub1 = document.getElementById("orv-sub1"), add1 = document.getElementById("orv-add1"), rndB = document.getElementById("orv-rand");
    if (fillRef && pIn) fillRef.onclick = function () { var b = basePx(); if (b > 0) { pIn.value = b.toFixed(RD); pIn.focus(); } };
    var bump = function (stepInt) {
      if (!pIn) return;
      var scale = Math.pow(10, RD);
      var cur = Number(String(pIn.value || "").trim());
      if (!(Number.isFinite(cur) && cur > 0)) cur = basePx();
      if (!(Number.isFinite(cur) && cur > 0)) return;
      var nextInt = Math.max(1, Math.round(cur * scale) + stepInt);
      pIn.value = (nextInt / scale).toFixed(RD);
      pIn.focus();
    };
    if (sub1) sub1.onclick = function () { bump(-1); };
    if (add1) add1.onclick = function () { bump(1); };
    if (rndB && pIn) rndB.onclick = function () {
      var scale = Math.pow(10, RD), cur = Number(String(pIn.value || "").trim());
      var b = Number.isFinite(cur) && cur > 0 ? cur : basePx();
      if (!(Number.isFinite(b) && b > 0)) return;
      // 保留整数与高位小数，仅随机替换最后 2 位小数（RD=3 时替换末 1 位），与「随机末位」文案严格一致
      var span = RD >= 4 ? 100 : 10;
      var head = Math.floor(Math.round(b * scale) / span) * span;
      var tail = Math.floor(Math.random() * span);
      pIn.value = (Math.max(1, head + tail) / scale).toFixed(RD);
      pIn.focus();
    };
    var c = document.getElementById("or-conn");
    if (c) c.onclick = function () { connect().then(function () { load(rid); }, function (e) { A.errTip(e.message || String(e), c); }); };
    var go = document.getElementById("or-go"), st = document.getElementById("or-st");
    if (go) go.onclick = function () {
      // 客户常把小数点打成逗号 / 中文句号 / 全角，或者中间带空格（831，462、831。462、８３１．４６２、831 .462）：只有一个数的样子就当成一个价格
      var v0 = document.getElementById("or-p").value.replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 65248); }).replace(/[。．]/g, ".").trim();
      var one = v0.match(new RegExp("^(\\d{1,7})\\s*[.,，、]\\s*(\\d{1," + RD + "})$"));
      if (one) v0 = one[1] + "." + one[2];
      var raw = v0.split(/[\s,，、]+/).filter(function (x) { return x; });
      if (!raw.length || raw.some(function (x) { return !new RegExp("^\\d{1,7}(\\.\\d{1," + RD + "})?$").test(x); })) return A.errTip("价格格式不对，例如 " + (RD === 4 ? "827.3546" : "827.354") + "（最多 " + RD + " 位小数）", go);
      raw = raw.map(function (x) { return Number(x).toFixed(RD); }).filter(function (x, i, z) { return z.indexOf(x) === i; }); // 重复的价格只算一次
      var left = data.me ? data.me.n - data.me.used : 0;
      if (raw.length > left) return A.errTip("你本轮只剩 " + left + " 次预测机会，但我们读到了 " + raw.length + " 个价格：" + raw.join("、") + "。\n一次只填 1 个价格，小数点用英文点，例如 831.462（还没扣次数）", go);
      var day = data.round;
      // 站长 2026-11-07：预测直接写上链（给自己发一笔 0 元转账，文字放交易里，只花约 0.001 DAI 的 Gas），链上永久留存、谁都能查；本站不收任何费用
      /* 2026-11-17 客户「11岁潮平安」反复「转账失败（交易被链上拒绝）」：他的钱包被钱包 App 升级成了「智能账户」（EIP-7702，地址上挂了一段合约代码）。
         给自己发一笔带文字的交易，会被那段代码当成调用、直接拒绝，白花 Gas 还提交不上。所以上链之前先看地址上有没有代码，有就自动改用签名提交（一样算数、不花 Gas） */
      var viaSig = false;
      var smart = function () { return W.rpcOn("anubis", "eth_getCode", [account, "latest"]).then(function (c) { return !!c && c !== "0x" && c.length > 2; }, function () { return false; }); };
      var chainGo = function () {
        st.textContent = "🔒 这是一笔 0 元转账（发给自己），预测写在交易里，只花约 0.001 DAI 的 Gas，本站不收费。请在钱包确认";
        var txt = "ailgns-oracle-guess:" + day + ":" + raw.join(","), hex = "0x" + Array.from(new TextEncoder().encode(txt)).map(function (b) { return b.toString(16).padStart(2, "0"); }).join("");
        return (eth ? Promise.resolve() : connect()).then(smart).then(function (isSmart) {
          if (!isSmart) return chainSend(hex);
          viaSig = true;
          st.textContent = "你的钱包是「智能账户」，没法把预测写到链上，已自动改用签名方式提交（一样算数、不花 Gas）…";
          return sigGo();
        });
      };
      var chainSend = function (hex) {
        return Promise.resolve().then(function () { return A.wallet && A.wallet.switchTo ? A.wallet.switchTo(eth, "anubis") : null; })
          .then(function () { return W.rpcOn("anubis", "eth_getBalance", [account, "latest"]).then(function (b) { return BigInt(b); }, function () { return -1n; }); }) /* 读不到就不拦 */
          .then(function (bal) { if (bal >= 0n && bal < 2000000000000000n) throw new Error("这个钱包里没有 DAI 付 Gas。提交预测要发一笔 0 元交易，Gas 约 0.001 DAI（Anubis 链的 Gas 就是 DAI）。先往这个钱包转一点 DAI（0.1 就够用很久），再回来点提交。"); })
          .then(function () { return A.wallets.ask(eth, { method: "eth_sendTransaction", params: [{ from: account, to: account, value: "0x0", data: hex }] }); })
          .then(function (hash) { st.textContent = "已上链，等待确认…"; return (A.wallet && A.wallet.waitOn ? A.wallet.waitOn("anubis", hash) : Promise.resolve()).then(function () { return hash; }); })
          .then(function (hash) { st.textContent = "链上已确认，正在登记…"; return postOracle({ action: "chain", tx: hash }); });
      };
      var sigGo = function () {
        st.textContent = "请在钱包里签名（只是签名，不扣钱、不花 Gas）…";
        return (eth ? Promise.resolve() : connect()).then(function () {
          return A.wallets.ask(eth, { method: "personal_sign", params: [utf8hex(guessText(day, raw, account)), account] });
        }).then(function (sig) {
          st.textContent = "正在提交…";
          return postOracle({ a: account, ps: raw, day: day, sig: sig });
        });
      };
      /* 上链没发出去（钱包没 DAI 付 Gas，或钱包拦下 / 点了取消）：原地给一个大按钮，同一个价格改用签名提交，不花 Gas（2026-11-14 站长点头先出预览） */
      var NOSEND = /没有 DAI 付 Gas|user reject|user denied|rejected|\bcancel|取消|拒绝|拒絕|(^|[^0-9a-fx])4001([^0-9a-f]|$)|insufficient funds|gas/i;
      var run = function (bySig) {
        go.disabled = true;
        (bySig ? sigGo() : chainGo()).then(function (j) {
          go.disabled = false;
          if (j.error) throw new Error(j.error);
          st.textContent = "✅ 已提交" + (bySig || viaSig ? "（签名方式，不上链）" : "并写入链上") + "！" + dayCn(j.round || day) + " 晚上 9–10 点揭晓，10:05 前公布。";
          load(rid);
        }).catch(function (e) {
          var m = (e && e.message) || String(e);
          go.disabled = false; st.textContent = "";
          A.errTip(m, go);
          if (bySig || !NOSEND.test(m)) return;
          st.innerHTML = '没有 DAI 付 Gas 也能参加：<button type="button" class="nm-go or-sig2" id="or-sig2">✍️ 改用签名提交 ' + raw.join("、") + '（不花 Gas）</button><small class="or-sig2n">只是签个名，不扣钱；和上链预测一样算数，只是不写到链上。</small>';
          var b2 = document.getElementById("or-sig2"); if (b2) b2.onclick = function () { b2.disabled = true; run(true); };
        });
      };
      run(!!window.__orSig);
    };
    var sg = document.getElementById("or-sig"); if (sg) sg.onclick = function (e) { e.preventDefault(); window.__orSig = !window.__orSig; sg.textContent = window.__orSig ? "已切换为签名提交（不上链）· 改回上链" : "钱包没 DAI 付 Gas？用签名方式"; var g = document.getElementById("or-go"); if (g) g.textContent = window.__orSig ? "✍️ 签名预测" : "🔗 上链预测"; };
    var oc = document.getElementById("or-chain");
    if (oc) oc.onclick = function () {
      var ps = (data.me && data.me.ps || []).join(","), day = data.round; if (!ps) return;
      oc.disabled = true; st.textContent = "🔒 这是一笔 0 元转账（发给自己），文字放在交易里，只花约 0.001 DAI 的 Gas。请在钱包确认";
      var txt = "ailgns-oracle-guess:" + day + ":" + ps, hex = "0x" + Array.from(new TextEncoder().encode(txt)).map(function (b) { return b.toString(16).padStart(2, "0"); }).join("");
      (eth ? Promise.resolve() : connect()).then(function () { return W.rpcOn("anubis", "eth_getCode", [account, "latest"]).then(function (c) { if (c && c.length > 2) throw new Error("你的钱包是「智能账户」，没法给自己发带文字的交易，所以写不了链上存证。不影响：你用签名提交的预测已经登记，一样算数、一样参加开奖"); }, function (e) { if (/智能账户/.test(e && e.message || "")) throw e; }); })
        .then(function () { return A.wallet && A.wallet.switchTo ? A.wallet.switchTo(eth, "anubis") : null; })
        .then(function () { return A.wallets.ask(eth, { method: "eth_sendTransaction", params: [{ from: account, to: account, value: "0x0", data: hex }] }); })
        .then(function (hash) { st.textContent = "已提交，等待链上确认…"; return (A.wallet && A.wallet.waitOn ? A.wallet.waitOn("anubis", hash) : Promise.resolve()).then(function () { return hash; }); })
        .then(function (hash) { return postOracle({ action: "chain", tx: hash }).then(function (j) { if (j.error) throw new Error(j.error); return hash; }); })
        .then(function (hash) { st.textContent = "✅ 已写进链上，永久可查"; oc.outerHTML = '<span class="or-chain on">🔗 已写进链上存证 · <a href="#/scan/' + hash + '">在账本里看 ›</a></span>'; })
        .catch(function (e) { oc.disabled = false; st.textContent = ""; A.errTip(e && (e.message || e.reason) || String(e), oc); });
    };
    document.querySelectorAll(".or-approve").forEach(function (ap) { ap.onclick = function () {
      var isA = ap.getAttribute("data-t") === "AIL", v = Number(document.getElementById(isA ? "or-amt2" : "or-amt").value);
      if (!(v >= 0 && v <= 100000)) return A.errTip("额度填 0 到 100000 之间（填 0 = 取消授权）", ap);
      var amt = BigInt(Math.round(v * 10000)) * 10n ** 14n;
      ap.disabled = true; st.textContent = "请在钱包确认授权…";
      (eth ? Promise.resolve() : connect()).then(function () { return W.switchTo(eth, "anubis"); }).then(function () {
        return A.wallets.ask(eth, { method: "eth_sendTransaction", params: [{ from: account, to: isA ? AIL : DAI, data: "0x095ea7b3" + KEEPER.slice(2).padStart(64, "0") + amt.toString(16).padStart(64, "0") }] });
      }).then(function (h) { st.textContent = "已提交，等待确认…"; return W.waitOn("anubis", h); }).then(function () { ap.disabled = false; st.textContent = "✅ 授权成功"; load(rid); },
        function (e) { ap.disabled = false; st.textContent = ""; A.errTip(e.message || String(e), ap); });
    }; });
    var pb = document.getElementById("or-poster");
    if (pb) pb.onclick = function () { poster(); };
  }

  // 晒单海报（2026-11-07 站长定：狂拽酷炫版）：深紫夜空 + 霓虹大数字 + 金色奖池条；长按保存发到群里（不带邀请链接）
  function rr(x, X, Y, W, H, r) { x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + W, Y, X + W, Y + H, r); x.arcTo(X + W, Y + H, X, Y + H, r); x.arcTo(X, Y + H, X, Y, r); x.arcTo(X, Y, X + W, Y, r); x.closePath(); }
  function poster() {
    var me = data.me, cv = document.createElement("canvas"), W = 1080, H = 1440, x = cv.getContext("2d");
    cv.width = W; cv.height = H;
    var g = x.createLinearGradient(0, 0, W, H); g.addColorStop(0, "#1a0b3d"); g.addColorStop(.55, "#2b1263"); g.addColorStop(1, "#0b0620");
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    [[180, 220, 420, "#7c5cff"], [920, 380, 360, "#ff4fd8"], [540, 1260, 520, "#2fd4ff"]].forEach(function (o) {
      var r = x.createRadialGradient(o[0], o[1], 0, o[0], o[1], o[2]); r.addColorStop(0, o[3] + "88"); r.addColorStop(1, o[3] + "00"); x.fillStyle = r; x.fillRect(0, 0, W, H);
    });
    x.strokeStyle = "rgba(255,255,255,.06)"; x.lineWidth = 2;
    for (var i = 0; i <= W; i += 90) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, H); x.stroke(); }
    for (var j = 0; j <= H; j += 90) { x.beginPath(); x.moveTo(0, j); x.lineTo(W, j); x.stroke(); }
    x.save(); x.globalAlpha = .18; x.fillStyle = "#ffffff"; x.beginPath(); x.moveTo(0, 300); x.lineTo(W, 120); x.lineTo(W, 190); x.lineTo(0, 370); x.closePath(); x.fill(); x.restore();
    x.textAlign = "center";
    x.font = "bold 44px sans-serif"; x.fillStyle = "#c9b8ff"; try { x.letterSpacing = "6px"; } catch (e) {} x.fillText("A i L G N S  ·  每 日 预 言 家", W / 2, 120); try { x.letterSpacing = "0px"; } catch (e) {}
    x.font = "900 150px sans-serif"; x.shadowColor = "#ff4fd8"; x.shadowBlur = 40; x.fillStyle = "#ffffff"; x.fillText("我预言", W / 2, 320); x.shadowBlur = 0;
    var nm = me.name || A.short(account); x.font = "bold 56px sans-serif"; var tw = Math.min(W - 80, x.measureText(nm).width + 120);
    var cg = x.createLinearGradient(W / 2 - tw / 2, 0, W / 2 + tw / 2, 0); cg.addColorStop(0, "#7c5cff"); cg.addColorStop(1, "#ff4fd8");
    x.fillStyle = cg; rr(x, W / 2 - tw / 2, 380, tw, 96, 48); x.fill();
    x.fillStyle = "#fff"; x.fillText(nm, W / 2, 446);
    x.font = "40px sans-serif"; x.fillStyle = "#b9a9ff"; x.fillText(dayCn(data.round) + " 晚上揭晓" + (livePxV ? " · 现价 " + A.fmt(livePxV, 2) : ""), W / 2, 560);
    var ps = me.ps.slice(0, 3), y0 = 700;
    ps.forEach(function (p, k) {
      var yy = y0 + k * 160, fs = k === 0 ? 170 : 120;
      x.font = "900 " + fs + "px sans-serif";
      x.shadowColor = k === 0 ? "#2fd4ff" : "#7c5cff"; x.shadowBlur = k === 0 ? 50 : 25;
      var ng = x.createLinearGradient(0, yy - fs, 0, yy); ng.addColorStop(0, "#ffffff"); ng.addColorStop(1, k === 0 ? "#7ff0ff" : "#cdbcff");
      x.fillStyle = ng; x.fillText(String(p), W / 2, yy);
    });
    x.shadowBlur = 0;
    var by = 1130; x.fillStyle = "rgba(0,0,0,.35)"; rr(x, 90, by - 70, W - 180, 140, 30); x.fill();
    x.strokeStyle = "#ffd36a"; x.lineWidth = 4; rr(x, 90, by - 70, W - 180, 140, 30); x.stroke();
    x.font = "bold 38px sans-serif"; x.fillStyle = "#ffd36a"; x.fillText("🏆 超级大奖池", W / 2, by - 14);
    x.font = "900 74px sans-serif"; x.shadowColor = "#ffd36a"; x.shadowBlur = 30; x.fillStyle = "#fff1c2"; x.fillText(Number(data.pool || 0).toLocaleString("en-US", { maximumFractionDigits: 0 }) + " DAI", W / 2, by + 54); x.shadowBlur = 0;
    function finish(qrImg) {
      if (qrImg) {
        x.textAlign = "left";
        x.font = "bold 46px sans-serif"; x.fillStyle = "#ffffff"; x.fillText("敢来比吗？", 96, 1298);
        x.font = "34px sans-serif"; x.fillStyle = "#c9b8ff"; x.fillText("ailgns.dev · 免费参与猜价赢大奖", 96, 1352);
        x.font = "bold 30px sans-serif"; x.fillStyle = "#ffd36a"; x.fillText("扫码加入 DeBox 官方二群（Ailgns OTC2群）", 96, 1402);
        x.fillStyle = "#ffffff"; rr(x, W - 266, 1226, 176, 176, 20); x.fill();
        x.drawImage(qrImg, W - 258, 1234, 160, 160);
        x.textAlign = "center";
        x.font = "bold 22px sans-serif"; x.fillStyle = "#ffd36a"; x.fillText("扫码进二群", W - 178, 1428);
      } else {
        x.textAlign = "center";
        x.font = "bold 44px sans-serif"; x.fillStyle = "#ffffff"; x.fillText("敢来比吗？", W / 2, 1320);
        x.font = "36px sans-serif"; x.fillStyle = "#c9b8ff"; x.fillText("ailgns.dev · 免费参与 · 猜中平分大奖", W / 2, 1386);
      }
      var url = cv.toDataURL("image/png"), box = document.getElementById("or-img");
      if (box) {
        box.innerHTML = '<p class="muted">手机点下方「📸 全屏截屏保存」直接截屏（或长按图片保存），已带 DeBox 二群二维码 👇</p><button type="button" class="ghost or-pfs" style="margin:0 0 8px">📸 全屏截屏保存</button><img class="or-poster" src="' + url + '" alt="晒单海报">';
        var pfs = box.querySelector(".or-pfs");
        if (pfs && A.posterFull) pfs.onclick = function () { A.posterFull(url, "晒单海报"); };
      }
    }
    var qr = new Image();
    qr.onload = function () { finish(qr); };
    qr.onerror = function () { finish(null); };
    qr.src = "icons/otc-group2-qr.png?v=2";
  }

  // 工单 #444：在钱包里换了账户，预测页还停在上一个钱包，要手动刷新才换 → 钱包一换就自动重读（只在预测页开着时重画）
  try {
    A.wallets.onAccounts(function (a) {
      try {
        var na = a && a[0] ? String(a[0]).toLowerCase() : "";
        if (na === account) return;
        account = na;
        if (curRid && A.isCurrent(curRid) && document.getElementById("or-out")) load(curRid);
      } catch (e) { /* 重读失败不影响页面，手动刷新照旧能用 */ }
    });
  } catch (e) { /* 老版本钱包模块没有这个入口 */ }
  /* 站长 2026-11-25：每日预言家的注册就在预言家页里做，不跳到域名页。点「注册域名参加预测」或资格说明里的注册链接 → 先把域名那一包加载好，
     标上「每日预言家入口」（注册交易带记号，注册费 95% 进每日奖池），原地弹出挑名字的窗口。加载不了才照旧跳过去 */
  if (!window.__orRegBound) {
    window.__orRegBound = true;
    document.addEventListener("click", function (e) {
      try {
        var a = e.target && e.target.closest ? e.target.closest('a[href="#/names/~daily"]') : null;
        if (!a || location.hash.indexOf("#/oracle") !== 0 || !A.useBundle) return;
        e.preventDefault();
        A.useBundle("names").then(function () {
          if (!A.nm || !A.nm.setDaily || !A.namesBatch) { location.hash = "#/names/~daily"; return; }
          A.nm.setDaily(true); A.namesBatch.open({ one: true, stay: true });
        }, function () { location.hash = "#/names/~daily"; });
      } catch (x) { /* 出错就让链接照常跳转 */ }
    });
  }
  A.pages.oracle = page;
})();
