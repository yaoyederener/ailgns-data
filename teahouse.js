// 🎉 随机派对（#/party 与 #/teahouse 隐藏预览页 + #/party/admin 与 #/teahouse/admin 后台管理台）
// 严守前后台分离与隐藏内测：前台导航、抽屉菜单、客服、更新日志均不露出，仅通过直达链接或 #/labs 预览。
(function () {
  "use strict";
  var A = window.AIL;
  var K = function () { return A.otcKit; };
  var PEND_KEY = "party_pending_tx_v1";
  var rid = 0, data = null, account = "", qty = 1, busy = false, tab = "entries";
  var showInjBox = false, injAmtVal = "50";
  var tickTimer = 0, pollTimer = 0;
  var nmCache = {};

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function g(id) { return document.getElementById(id); }
  function low(s) { return String(s || "").toLowerCase(); }
  function pad(a) { return low(a).replace(/^0x/, "").padStart(64, "0"); }
  function short(a) { a = String(a || ""); return a.length > 12 ? (a.slice(0, 6) + "…" + a.slice(-4)) : a; }
  function two(n) { return (n < 10 ? "0" : "") + Math.max(0, Math.floor(n)); }
  function num(v, d) {
    var n = Number(v);
    return isFinite(n) ? n.toLocaleString("en-US", { minimumFractionDigits: d || 0, maximumFractionDigits: d == null ? 2 : d }) : "—";
  }
  function bjTime(ms) {
    if (!ms) return "—";
    var d = new Date(Number(ms) + 8 * 3600e3);
    return two(d.getUTCMonth() + 1) + "-" + two(d.getUTCDate()) + " " + two(d.getUTCHours()) + ":" + two(d.getUTCMinutes());
  }
  function adminKey() {
    try { return localStorage.getItem("fbKey") || localStorage.getItem("ptnKey") || ""; } catch (e) { return ""; }
  }
  function clearBadKey() {
    try { localStorage.removeItem("fbKey"); } catch (e) {}
  }

  function whoHtml(a) {
    var la = low(a);
    var nm = nmCache[la];
    return nm ? ('<span class="tea-dnm">' + esc(nm) + "</span>") : esc(short(la));
  }
  function fillDomains(root) {
    if (!root || !A.nameOf) return;
    Array.prototype.forEach.call(root.querySelectorAll("[data-tea-a]"), function (el) {
      var a = low(el.getAttribute("data-tea-a"));
      if (!a || a in nmCache) return;
      nmCache[a] = "";
      A.nameOf(a).then(function (n) {
        nmCache[a] = n || "";
        if (n) {
          Array.prototype.forEach.call(document.querySelectorAll('[data-tea-a="' + a + '"]'), function (x) {
            x.innerHTML = whoHtml(a);
            x.title = a;
          });
        }
      }, function () { delete nmCache[a]; });
    });
  }

  function copyText(txt, btnEl, resetLabel) {
    var ok = function () {
      if (!btnEl) return;
      btnEl.textContent = "✅ 已复制";
      setTimeout(function () { btnEl.textContent = resetLabel || "复制地址"; }, 1800);
    };
    var fb = function () {
      try {
        var ta = document.createElement("textarea");
        ta.value = txt; ta.setAttribute("readonly", ""); ta.style.cssText = "position:fixed;left:-999px;top:0";
        document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, 999);
        var ok2 = document.execCommand("copy");
        document.body.removeChild(ta);
        if (ok2) ok();
      } catch (e) {}
    };
    try { navigator.clipboard.writeText(txt).then(ok, fb); } catch (e) { fb(); }
  }

  function fetchState() {
    var qs = account ? ("?a=" + encodeURIComponent(account)) : "";
    return fetch("/api/teahouse" + qs).then(function (r) { return r.json(); }).then(function (j) {
      if (j && j.ok) data = j;
      return data;
    });
  }

  function savePending(obj) {
    try {
      if (!obj) localStorage.removeItem(PEND_KEY);
      else localStorage.setItem(PEND_KEY, JSON.stringify(obj));
    } catch (e) {}
  }
  function loadPending() {
    try { return JSON.parse(localStorage.getItem(PEND_KEY) || "null"); } catch (e) { return null; }
  }

  function verifyModal(h) {
    var old = g("tea-vmod");
    if (old) old.remove();
    var m = document.createElement("div");
    m.id = "tea-vmod";
    m.className = "modal";
    m.innerHTML =
      '<div class="modal-box tea-mod">' +
        '<div class="tea-mod-hd"><h3>🔍 第 ' + esc(h.id) + ' 期 · 链上公平开奖复算</h3><button type="button" class="tea-x" id="tea-vx" aria-label="关闭">✕</button></div>' +
        '<p class="muted tea-mod-p">每次开奖在 22:00 截止并完成双专户扫链后封榜，锁定未来第 10 个 Anubis 链最终确认（finalized）区块哈希作为不可预测的随机种子，任何人可独立复算验证。</p>' +
        '<div class="tea-vkv">' +
          '<div><span>中奖幸运儿</span><b class="mono"><a href="#/scan/' + esc(h.winner) + '">' + esc(short(h.winner)) + '</a></b></div>' +
          '<div><span>中奖券号 / 总票数</span><b>#' + esc(h.winTicket) + " / " + esc(h.totalTickets) + " 票</b></div>" +
          '<div><span>种子区块号</span><b><a href="#/scan/block/' + esc(h.seedBlock) + '">#' + esc(h.seedBlock) + "</a></b></div>" +
          '<div><span>种子区块哈希</span><code class="mono">' + esc(h.seedHash || "—") + "</code></div>" +
          '<div><span>SHA-256 计算输入</span><code class="mono">' + esc((h.seedHash || "") + ":tea:" + h.id) + "</code></div>" +
          '<div><span>SHA-256 输出摘要</span><code class="mono">' + esc(h.digest || "—") + "</code></div>" +
          '<div><span>复算公式</span><code>BigInt("0x" + sha256) % ' + esc(h.totalTickets) + " + 1 = #" + esc(h.winTicket) + "</code></div>" +
        "</div>" +
      "</div>";
    document.body.appendChild(m);
    m.onclick = function (e) { if (e.target === m) m.remove(); };
    var xb = g("tea-vx");
    if (xb) xb.onclick = function () { m.remove(); };
  }

  function updateCountdown() {
    var cdEl = g("tea-cd");
    if (!cdEl || !data || !data.round) return;
    var left = Math.max(0, Number(data.round.drawAt) - Date.now());
    var sec = Math.floor(left / 1000);
    var hh = Math.floor(sec / 3600);
    var mm = Math.floor((sec % 3600) / 60);
    var ss = sec % 60;
    cdEl.innerHTML =
      "<span><b>" + two(hh) + "</b><i>时</i></span><em>:</em>" +
      "<span><b>" + two(mm) + "</b><i>分</i></span><em>:</em>" +
      "<span><b>" + two(ss) + "</b><i>秒</i></span>";
    if (left <= 0 && !busy) {
      fetchState().then(function () { if (A.isCurrent(rid)) renderPublic(); }, function () {});
    }
  }

  function renderTabsBody() {
    var box = g("tea-tbody");
    if (!box || !data) return;
    var r = data.round || {}, entries = r.entries || [], injs = r.injections || [], hist = data.history || [];

    if (tab === "entries") {
      if (!entries.length) {
        box.innerHTML = '<div class="tea-empty">🎉 本期尚未有人入池，成为今晚第一位派对玩家，5 DAI 即可锁定 #1 号奖券！</div>';
        return;
      }
      box.innerHTML =
        '<div class="tea-list">' +
          entries.map(function (e) {
            var rng = e.startNo === e.endNo ? ("#" + e.startNo) : ("#" + e.startNo + "–#" + e.endNo);
            return '<a class="tea-erow" href="#/scan/tx/' + esc(e.tx) + '">' +
              '<span class="tea-tno">' + esc(rng) + "</span>" +
              '<span class="tea-who"><b data-tea-a="' + esc(low(e.a)) + '">' + whoHtml(e.a) + "</b><small>" + bjTime(e.t) + " · " + e.tickets + " 票</small></span>" +
              '<span class="tea-eamt"><b>+' + num(e.dai, 2) + ' DAI</b><small>核验 ›</small></span>' +
            "</a>";
          }).join("") +
        "</div>";
      fillDomains(box);
      return;
    }

    if (tab === "injections") {
      if (!injs.length) {
        box.innerHTML = '<div class="tea-empty">🎁 本期暂无社区注入记录；向「社区注入专户」转入 Anubis DAI 后约 10 秒自动扫链入池公示。</div>';
        return;
      }
      box.innerHTML =
        '<div class="tea-list">' +
          injs.map(function (x) {
            var tag = '<em class="tea-ibdg comm">🎁 社区注入</em>';
            var fromHtml = x.from
              ? (' · 来自 <span data-tea-a="' + esc(low(x.from)) + '">' + whoHtml(x.from) + "</span>")
              : "";
            var inner =
              '<div class="tea-il">' + tag + "<b>" + esc(x.note || "社区专户自动注入") + "</b><small>" + bjTime(x.t) + fromHtml + "</small></div>" +
              '<div class="tea-ir"><b>+' + num(x.amt, 2) + " DAI</b>" + (x.tx ? "<small>链上核验 ›</small>" : "<small>链上入池</small>") + "</div>";
            return x.tx
              ? ('<a class="tea-irow" href="#/scan/tx/' + esc(x.tx) + '">' + inner + "</a>")
              : ('<div class="tea-irow">' + inner + "</div>");
          }).join("") +
        "</div>";
      fillDomains(box);
      return;
    }

    if (!hist.length) {
      box.innerHTML = '<div class="tea-empty">🏆 每晚 22:00 准时开奖后，历届幸运玩家、自动实发 AiLGNS 交易号与链上复算种子将永久公示于此。</div>';
      return;
    }
    box.innerHTML =
      '<div class="tea-hlist">' +
        hist.map(function (h, idx) {
          if (h.status === "rolled") {
            return '<div class="tea-hcard rolled">' +
              '<div class="tea-hctop"><b>第 ' + esc(h.id) + ' 期</b><span class="tea-st roll">0 人参与 · 100% 滚存下期</span></div>' +
              '<p class="muted">本期奖池 ' + num(h.poolTotalDai, 2) + " DAI 已全额结转入次日奖池。</p>" +
            "</div>";
          }
          var paid = h.status === "paid";
          var ailTxt = paid ? (num(h.paidAilgns, 4) + " AiLGNS") : ("约 " + num(h.estAilgns, 4) + " AiLGNS");
          return '<div class="tea-hcard">' +
            '<div class="tea-hctop">' +
              '<b>🏆 第 ' + esc(h.id) + ' 期 · 22:00 开奖</b>' +
              '<span class="tea-st ' + (paid ? "paid" : "wait") + '">' + (paid ? "✅ 已自动发 AiLGNS" : "⏳ 自动发奖中") + "</span>" +
            "</div>" +
            '<div class="tea-hcbody">' +
              '<div class="tea-hcw"><small>唯一幸运玩家（券 #' + esc(h.winTicket) + " / " + esc(h.totalTickets) + '）</small><a href="#/scan/' + esc(h.winner) + '" data-tea-a="' + esc(low(h.winner)) + '">' + whoHtml(h.winner) + "</a></div>" +
              '<div class="tea-hcp"><b>' + ailTxt + "</b><small>90% 奖池 = " + num(h.prizeDai, 2) + " DAI</small></div>" +
            "</div>" +
            '<div class="tea-hcfoot">' +
              '<button type="button" class="tea-vbtn" data-tea-vi="' + idx + '">🔍 链上公平复算</button>' +
              (h.payoutTx ? ('<a class="tea-txlk" href="#/scan/tx/' + esc(h.payoutTx) + '">📒 查看发奖交易 ›</a>') : "") +
            "</div>" +
          "</div>";
        }).join("") +
      "</div>";
    fillDomains(box);
    Array.prototype.forEach.call(box.querySelectorAll("[data-tea-vi]"), function (b) {
      b.onclick = function () {
        var it = hist[Number(b.getAttribute("data-tea-vi"))];
        if (it) verifyModal(it);
      };
    });
  }

  function balText(b) {
    if (!b || b.dai == null) return "";
    return "链上余额 " + num(b.dai, 2) + " DAI" + (b.ailgns > 0 ? (" + " + num(b.ailgns, 4) + " AiLGNS") : "");
  }

  function renderPublic() {
    if (!data) {
      A.app.innerHTML = '<section class="card tea-wrap"><p class="muted">⏳ 正在读取随机派对奖池数据…</p></section>';
      return;
    }
    var cfg = data.cfg || {}, R = data.rules || { entryDai: 5, maxBatchTickets: 100, prizePct: 90, retainPct: 10, drawHourBjt: 22 };
    var r = data.round || {}, p = r.pool || {}, me = data.me, bal = data.onChainBal || {};
    var eBal = bal.entry || { dai: bal.dai, ailgns: bal.ailgns };
    var cBal = bal.community || { dai: null, ailgns: null };
    var commDai = Number(p.communityDai) || 0;
    var memDai = Number(p.memberDai) || 0;
    var rollDai = Number(p.rolloverDai) || 0;
    var tot = Number(p.totalDai) || 0;
    var pctMem = tot > 0 ? Math.max(0, (memDai / tot) * 100) : 0;
    var pctComm = tot > 0 ? Math.max(0, (commDai / tot) * 100) : 0;
    var pctRoll = tot > 0 ? Math.max(0, 100 - pctMem - pctComm) : 0;

    var payDai = qty * R.entryDai;
    var afterTickets = (p.totalTickets || 0) + qty;
    var afterMine = ((me && me.tickets) || 0) + qty;
    var estPct = afterTickets > 0 ? Math.min(100, (afterMine / afterTickets) * 100).toFixed(1) : "100.0";
    var pend = loadPending();
    var pendSynced = pend && pend.tx && (r.entries || []).some(function (e) { return e && low(e.tx) === low(pend.tx); });
    if (pendSynced) savePending(null);
    var pendHere = !pendSynced && pend && pend.tx && (!account || low(pend.a) === low(account));

    var vaultsHtml = "";
    if (cfg.poolAddr || cfg.communityAddr) {
      vaultsHtml =
        '<div class="tea-vaults">' +
          (cfg.poolAddr
            ? ('<div class="tea-vault entry">' +
                '<div class="tea-vhead"><span class="tea-vbadge entry">🎟 参与者奖池专户</span>' + (balText(eBal) ? ('<em>' + balText(eBal) + "</em>") : "") + "</div>" +
                '<p class="tea-vdesc">玩家 5 DAI 参与直入此托管专户，22:00 自动开奖兑换发放 AiLGNS</p>' +
                '<code class="mono">' + esc(cfg.poolAddr) + "</code>" +
                '<div class="tea-vacts">' +
                  '<button type="button" class="tea-vcp" id="tea-cp-pool">复制地址</button>' +
                  '<a class="tea-vsc" href="#/scan/' + esc(cfg.poolAddr) + '">📒 查看账本 ›</a>' +
                "</div>" +
              "</div>")
            : "") +
          (cfg.communityAddr
            ? ('<div class="tea-vault comm">' +
                '<div class="tea-vhead"><span class="tea-vbadge comm">🎁 社区注入专户</span>' + (balText(cBal) ? ('<em>' + balText(cBal) + "</em>") : "") + "</div>" +
                '<p class="tea-vdesc">社区团队长 / 外部赞助直接转入 Anubis DAI，约 10 秒自动扫链入池公示</p>' +
                '<code class="mono">' + esc(cfg.communityAddr) + "</code>" +
                '<div class="tea-vacts">' +
                  '<button type="button" class="tea-vcp" id="tea-cp-comm">复制地址</button>' +
                  '<button type="button" class="tea-vinj" id="tea-tog-inj">' + (showInjBox ? "收起注入" : "⚡ 钱包直转注入") + "</button>" +
                  '<a class="tea-vsc" href="#/scan/' + esc(cfg.communityAddr) + '">📒 查看账本 ›</a>' +
                "</div>" +
                (showInjBox
                  ? ('<div class="tea-injbox">' +
                      '<div class="tea-inj-chips">' +
                        [20, 50, 100, 500].map(function (v) {
                          return '<button type="button" data-inj-pre="' + v + '">' + v + " DAI</button>";
                        }).join("") +
                      "</div>" +
                      '<div class="tea-inj-row">' +
                        '<input id="tea-inj-amt" type="number" min="1" step="1" value="' + esc(injAmtVal) + '" placeholder="输入注入 DAI 数量">' +
                        '<button type="button" class="btn tea-inj-go" id="tea-inj-go"' + (busy ? " disabled" : "") + ">注入奖池</button>" +
                      "</div>" +
                      '<small class="tea-inj-say" id="tea-inj-say">向社区注入专户直转 DAI（不占抽奖券，100% 壮大当期奖池）</small>' +
                    "</div>")
                  : "") +
              "</div>")
            : "") +
        "</div>";
    } else {
      vaultsHtml = '<div class="tea-preview-tip">🧪 <b>内测预览模式</b>：双托管奖池钱包尚未绑定，当前仅供预览界面与规则；站长绑定后立即开启全自动运行。</div>';
    }

    A.app.innerHTML =
      '<div class="tea">' +
        '<section class="card tea-hero">' +
          '<div class="tea-htop">' +
            '<div class="tea-brand">' +
              '<span class="tea-emblem">🎉</span>' +
              '<div><h2>随机派对 <em class="tea-tag">每日必中 1 名 · 全自动</em></h2><p class="muted">每晚 22:00 准时开奖 · 5 DAI 入池 · 独享奖池 90% 自动发 AiLGNS</p></div>' +
            "</div>" +
            '<span class="tea-chain"><img src="icons/tokens/chain-anubis.png?v=4" alt="Anubis" width="16" height="16"> Anubis 链</span>' +
          "</div>" +
          (cfg.notice ? ('<div class="tea-notice">📢 ' + esc(cfg.notice) + "</div>") : "") +
          (data.pendingDraw
            ? ('<div class="tea-sealing">🎲 <b>第 ' + esc(data.pendingDraw.id) + ' 期已于 22:00 封榜！</b> 正在等待 Anubis 链上种子区块 #' + esc(data.pendingDraw.seedBlock) + ' 最终确认开奖（约 10 秒）…</div>')
            : "") +
          '<div class="tea-jackpot">' +
            '<div class="tea-jl">' +
              '<span class="tea-jlb">本期 90% 独享大奖（自动兑换实发 AiLGNS）</span>' +
              '<div class="tea-jval"><b>' + (p.estAilgns > 0 ? ("≈ " + num(p.estAilgns, 4)) : "0.0000") + '</b><i>AiLGNS</i></div>' +
              '<div class="tea-jdai">折合 <b>' + num(p.prizeDai, 2) + ' DAI</b>（总奖池 ' + num(p.totalDai, 2) + ' DAI · AiLGNS 参考价 $' + num(data.ailPx, 2) + "）</div>" +
            "</div>" +
            '<div class="tea-jr">' +
              '<span class="tea-cdlb">距离第 ' + esc(r.id) + " 期 22:00 开奖</span>" +
              '<div class="tea-cd" id="tea-cd"></div>' +
              '<small class="tea-cdsub">北京时间每晚 22:00 准时抽 1 名必中</small>' +
            "</div>" +
          "</div>" +
          '<div class="tea-src">' +
            '<div class="tea-srchd"><span>双托管奖池 · 链上公开透明</span><b>本期 ' + (p.uniquePlayers || 0) + " 位玩家 · " + (p.totalTickets || 0) + " 票</b></div>" +
            '<div class="tea-bar">' +
              (tot > 0
                ? ('<i class="b-mem" style="width:' + pctMem.toFixed(2) + '%"></i>' +
                   '<i class="b-comm" style="width:' + pctComm.toFixed(2) + '%"></i>' +
                   '<i class="b-roll" style="width:' + pctRoll.toFixed(2) + '%"></i>')
                : '<i class="b-empty" style="width:100%"></i>') +
            "</div>" +
            '<div class="tea-src3">' +
              '<div><span><s class="dot mem"></s>参与者 5 DAI 奖池</span><b>' + num(memDai, 2) + " DAI</b></div>" +
              '<div><span><s class="dot comm"></s>社区注入奖池</span><b>' + num(commDai, 2) + " DAI</b></div>" +
              '<div><span><s class="dot roll"></s>上期 10% 结转底池</span><b>' + num(rollDai, 2) + " DAI</b></div>" +
            "</div>" +
          "</div>" +
          vaultsHtml +
        "</section>" +

        '<section class="card tea-play">' +
          '<div class="tea-phd"><h3>🎉 参与今晚 22:00 随机派对</h3><span class="tea-pprice"><b>' + R.entryDai + ' DAI</b> / 1 票</span></div>' +
          (me && me.tickets > 0
            ? ('<div class="tea-mine">🎊 <b>你本期已入池：' + me.tickets + " 票</b>（共 " + num(me.dai, 2) + " DAI · 当前中奖概率 <b>" + me.chancePct + "%</b>）</div>")
            : "") +
          (pendHere
            ? ('<div class="tea-pend"><span>⏳ 链上转账 <code class="mono">' + esc(short(pend.tx)) + '</code> 正在由守护进程自动入库（约 10 秒）</span><button type="button" class="tea-rec" id="tea-rec">立即刷新状态</button></div>')
            : "") +
          '<div class="tea-qrow">' +
            '<div class="tea-qpre">' +
              [1, 2, 5, 10].map(function (n) {
                return '<button type="button" class="' + (qty === n ? "on" : "") + '" data-tea-q="' + n + '">' + n + " 票<small>" + (n * R.entryDai) + " DAI</small></button>";
              }).join("") +
            "</div>" +
            '<div class="tea-qstep">' +
              '<button type="button" id="tea-qm" aria-label="减少">−</button>' +
              '<span><b id="tea-qv">' + qty + "</b> 票</span>" +
              '<button type="button" id="tea-qp" aria-label="增加">+</button>' +
            "</div>" +
          "</div>" +
          '<div class="tea-pinfo">' +
            '<span>本次入池：<b>' + payDai + ' DAI</b>（' + qty + " 张连续独立奖券）</span>" +
            '<span>预计中奖率：<b>' + estPct + "%</b></span>" +
          "</div>" +
          '<button type="button" class="btn tea-go" id="tea-go"' + (!cfg.open || busy ? " disabled" : "") + ">" +
            (!cfg.poolAddr
              ? "🧪 预览模式（待绑定托管专户后开放）"
              : (cfg.paused
                  ? "⏸ 当前暂缓入池"
                  : (busy ? "⏳ 处理中…" : ("🎉 支付 " + payDai + " DAI 参与今晚 22:00 抽奖")))) +
          "</button>" +
          '<p class="muted tea-say" id="tea-say"></p>' +
        "</section>" +

        '<section class="card tea-board">' +
          '<div class="tea-tabs" id="tea-tabs">' +
            '<button type="button" class="' + (tab === "entries" ? "on" : "") + '" data-tea-t="entries">🎟 本期参与 (' + (r.entries ? r.entries.length : 0) + ")</button>" +
            '<button type="button" class="' + (tab === "injections" ? "on" : "") + '" data-tea-t="injections">🎁 社区注入 (' + (r.injections ? r.injections.length : 0) + ")</button>" +
            '<button type="button" class="' + (tab === "history" ? "on" : "") + '" data-tea-t="history">🏆 往期中奖 (' + (data.history ? data.history.length : 0) + ")</button>" +
          "</div>" +
          '<div id="tea-tbody"></div>' +
        "</section>" +

        '<section class="card tea-rules">' +
          '<h3>📜 随机派对规则</h3>' +
          '<ol>' +
            '<li><b>双专户托管 · 全透明分账：</b>设立「<b>参与者奖池专户</b>」（收玩家 5 DAI/票参与款）与「<b>社区注入专户</b>」（收社区团队长及外部赞助资金）两个独立公开地址，链上余额实时可见，服务器 24×7 按最终确认区块自动扫链入池公示。</li>' +
            '<li><b>5 DAI 轻门槛入池：</b>每次参与仅需 <b>5 DAI</b>（Anubis 链），每满 5 DAI 记 1 张顺序奖券，支持一次多份参与，多票多倍中奖概率。</li>' +
            '<li><b>每晚 22:00 必中 1 名：</b>每日北京时间 22:00 准时截止并扫齐双方专户后封榜，取封榜后第 10 个 Anubis 链最终确认区块哈希进行 SHA-256 公平抽签，只要有人参与即<b>随机必中 1 名</b>，人人可在账本独立复算；若当日无人参与则 100% 滚存至次日。</li>' +
            '<li><b>独享 90% 自动发 AiLGNS：</b>唯一幸运玩家独享当期总奖池 <b>90%</b> 资金，开奖后服务器自动在链上兑换 <b>AiLGNS</b> 直发至中奖钱包并公示发奖交易号；其余 10% 自动滚存作为次日底池。</li>' +
          "</ol>" +
        "</section>" +
      "</div>";

    updateCountdown();
    renderTabsBody();

    var cp = g("tea-cp-pool");
    if (cp) cp.onclick = function () { copyText(cfg.poolAddr, cp, "复制地址"); };
    var cc = g("tea-cp-comm");
    if (cc) cc.onclick = function () { copyText(cfg.communityAddr, cc, "复制地址"); };
    var ti = g("tea-tog-inj");
    if (ti) ti.onclick = function () { showInjBox = !showInjBox; renderPublic(); };
    var ia = g("tea-inj-amt");
    if (ia) ia.oninput = function () { injAmtVal = ia.value; };
    Array.prototype.forEach.call(document.querySelectorAll("[data-inj-pre]"), function (b) {
      b.onclick = function () {
        injAmtVal = b.getAttribute("data-inj-pre") || "50";
        var inp = g("tea-inj-amt");
        if (inp) inp.value = injAmtVal;
      };
    });
    var ig = g("tea-inj-go");
    if (ig) ig.onclick = startCommunityInject;

    Array.prototype.forEach.call(document.querySelectorAll("[data-tea-q]"), function (b) {
      b.onclick = function () { qty = Number(b.getAttribute("data-tea-q")) || 1; renderPublic(); };
    });
    var qm = g("tea-qm"), qp = g("tea-qp");
    if (qm) qm.onclick = function () { if (qty > 1) { qty--; renderPublic(); } };
    if (qp) qp.onclick = function () { if (qty < (R.maxBatchTickets || 100)) { qty++; renderPublic(); } };

    Array.prototype.forEach.call(document.querySelectorAll("#tea-tabs [data-tea-t]"), function (b) {
      b.onclick = function () {
        tab = b.getAttribute("data-tea-t");
        Array.prototype.forEach.call(document.querySelectorAll("#tea-tabs [data-tea-t]"), function (x) { x.classList.toggle("on", x === b); });
        renderTabsBody();
      };
    });

    var recBtn = g("tea-rec");
    if (recBtn && pendHere) {
      recBtn.onclick = function () { verifyPendingTx(pend.a, pend.tx); };
    }

    var goBtn = g("tea-go");
    if (goBtn) goBtn.onclick = startEnter;
  }

  function say(txt) { var el = g("tea-say"); if (el) el.textContent = txt || ""; }
  function injSay(txt) { var el = g("tea-inj-say"); if (el) el.textContent = txt || ""; }

  function verifyPendingTx(addr, tx) {
    busy = true;
    say("⏳ 正在核验链上 5 DAI 到账并等待权威账本同步…");
    return fetch("/api/teahouse", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "enter", a: addr, tx: tx })
    }).then(function (r) { return r.json(); }).then(function (j) {
      busy = false;
      if (!j || !j.ok) {
        say("⚠️ " + ((j && j.error) || "链上确认中，请几秒后刷新查看"));
        return;
      }
      if (j.synced && j.entry) {
        savePending(null);
        var en = j.entry;
        var rng = en.startNo === en.endNo ? ("#" + en.startNo) : ("#" + en.startNo + "–#" + en.endNo);
        say("✅ 入池成功！已为你锁定第 " + (j.roundId || "") + " 期奖券 " + rng + "（共 " + (en.tickets || qty) + " 票），坐等今晚 22:00 开奖！");
      } else {
        say("✅ 链上转账已核验成功（" + (j.tickets || qty) + " 票，第 " + (j.roundId || "") + " 期），守护进程约 10 秒内自动分配顺序券号！");
        setTimeout(function () {
          fetchState().then(function () { if (A.isCurrent(rid)) renderPublic(); }, function () {});
        }, 6000);
      }
      fetchState().then(function () { if (A.isCurrent(rid)) renderPublic(); }, function () {});
    }, function (e) {
      busy = false;
      say("⚠️ 网络波动：" + (e && e.message || "链上已转入，守护进程会自动入库，稍后刷新即可"));
    });
  }

  function startEnter() {
    if (busy || !data || !data.cfg || !data.cfg.open) return;
    var kit = K();
    if (!kit) { A.errTip("钱包组件加载中，请稍候重试", g("tea-go")); return; }
    busy = true;
    say("🔗 正在连接钱包并切换到 Anubis 链…");
    var R = data.rules || { entryDai: 5, dai: "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14" };
    var poolAddr = data.cfg.poolAddr;
    var payDai = qty * R.entryDai;
    var needWei = BigInt(payDai) * (10n ** 18n);

    var ensureWal = kit.connect ? kit.connect() : Promise.reject(new Error("未检测到钱包"));
    ensureWal.then(function () {
      account = kit.account();
      if (!account) throw new Error("请先连接钱包");
      if (kit.M && kit.M().chain !== "anubis" && kit.useMarket) kit.useMarket("ailgns");
      return kit.balance(R.dai, account);
    }).then(function (bal) {
      if (bal < needWei + 5n * (10n ** 16n)) {
        throw new Error("DAI 余额不足：本次需 " + payDai + " DAI，另留少量付 Gas");
      }
      say("✍️ 请在钱包确认转账 " + payDai + " DAI 进入随机派对参与者奖池…");
      var callData = "0xa9059cbb" + pad(poolAddr) + needWei.toString(16).padStart(64, "0");
      return kit.send(R.dai, callData, say, "参与随机派对 " + payDai + " DAI");
    }).then(function (rc) {
      if (!rc || !rc.transactionHash) throw new Error("未拿到链上交易号，请稍后刷新查看");
      savePending({ a: account, tx: rc.transactionHash, t: Date.now() });
      return verifyPendingTx(account, rc.transactionHash);
    }).catch(function (e) {
      busy = false;
      say("");
      renderPublic();
      A.errTip(kit.niceError ? kit.niceError(e) : String(e && e.message || e), g("tea-go") || A.app);
    });
  }

  function startCommunityInject() {
    if (busy || !data || !data.cfg || !data.cfg.communityAddr) return;
    var kit = K();
    if (!kit) { A.errTip("钱包组件加载中，请稍候重试", g("tea-inj-go")); return; }
    var inp = g("tea-inj-amt");
    var amt = Number(inp ? inp.value : injAmtVal);
    if (!isFinite(amt) || amt < 1 || amt > 1e6) {
      A.errTip("请输入 1 ~ 1,000,000 之间的 DAI 数量", inp || g("tea-inj-go"));
      return;
    }
    var cents = Math.round(amt * 100);
    var needWei = BigInt(cents) * (10n ** 16n);
    var R = data.rules || { dai: "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14" };
    var commAddr = data.cfg.communityAddr;
    busy = true;
    injSay("🔗 正在连接钱包并切换到 Anubis 链…");

    var ensureWal = kit.connect ? kit.connect() : Promise.reject(new Error("未检测到钱包"));
    ensureWal.then(function () {
      account = kit.account();
      if (!account) throw new Error("请先连接钱包");
      if (kit.M && kit.M().chain !== "anubis" && kit.useMarket) kit.useMarket("ailgns");
      return kit.balance(R.dai, account);
    }).then(function (bal) {
      if (bal < needWei + 5n * (10n ** 16n)) {
        throw new Error("DAI 余额不足：本次注入需 " + amt + " DAI，另留少量付 Gas");
      }
      injSay("✍️ 请在钱包确认向社区注入专户转账 " + amt + " DAI…");
      var callData = "0xa9059cbb" + pad(commAddr) + needWei.toString(16).padStart(64, "0");
      return kit.send(R.dai, callData, injSay, "社区注入随机派对 " + amt + " DAI");
    }).then(function () {
      busy = false;
      injSay("✅ 已成功转入社区注入专户！服务器将在约 10 秒内自动扫链入池并公示。");
      setTimeout(function () { fetchState().then(function () { if (A.isCurrent(rid)) renderPublic(); }, function () {}); }, 8000);
    }).catch(function (e) {
      busy = false;
      injSay("向社区注入专户直转 DAI（不占抽奖券，100% 壮大当期奖池）");
      A.errTip(kit.niceError ? kit.niceError(e) : String(e && e.message || e), g("tea-inj-go") || A.app);
    });
  }

  // ═══════════════════ 后台管理台 (#/party/admin & #/teahouse/admin) ═══════════════════
  function renderAdminLogin(id, errMsg) {
    A.app.innerHTML =
      '<section class="card ops">' +
        '<h2>🎉 随机派对 · 后台管理</h2>' +
        (errMsg ? ('<p class="nm-bad">' + esc(errMsg) + "</p>") : "") +
        '<p class="muted">请输入站长管理口令（与工单 / 开发中后台相同）。</p>' +
        '<div class="tea-alog"><input id="tea-ak" type="password" placeholder="输入管理口令"><button type="button" class="btn" id="tea-ago">进入管理</button></div>' +
      "</section>";
    var go = function () {
      var v = g("tea-ak") ? g("tea-ak").value.trim() : "";
      if (!v) return;
      try { localStorage.setItem("fbKey", v); } catch (e) {}
      pageAdmin(id);
    };
    if (g("tea-ago")) g("tea-ago").onclick = go;
    if (g("tea-ak")) g("tea-ak").onkeydown = function (e) { if (e.key === "Enter") go(); };
  }

  function adminPost(payload, btn, id) {
    var k = adminKey();
    if (!k) { renderAdminLogin(id); return Promise.resolve(); }
    if (btn) btn.disabled = true;
    return fetch("/api/teahouse", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-key": k },
      body: JSON.stringify(payload)
    }).then(function (r) { return r.json(); }).then(function (j) {
      if (btn) btn.disabled = false;
      if (!j || !j.ok) {
        if (j && /口令/.test(j.error || "")) { clearBadKey(); renderAdminLogin(id, j.error); return; }
        A.errTip((j && j.error) || "操作失败", btn || A.app);
        return;
      }
      pageAdmin(id);
    }, function (e) {
      if (btn) btn.disabled = false;
      A.errTip(String(e && e.message || "网络错误"), btn || A.app);
    });
  }

  function pageAdmin(id) {
    rid = id;
    var k = adminKey();
    if (!k) return renderAdminLogin(id);
    A.app.innerHTML = '<section class="card ops"><h2>🎉 随机派对 · 后台管理</h2>' + (A.adNav ? A.adNav("labs") : "") + '<p class="muted">⏳ 读取中…</p></section>';
    fetchState().then(function (d) {
      if (!A.isCurrent(id) || !d) return;
      var cfg = d.cfg || {}, r = d.round || {}, p = r.pool || {}, bal = d.onChainBal || {}, bot = d.bot || {};
      var eBal = bal.entry || {}, cBal = bal.community || {};
      var botBadge = bot.healthy
        ? ("🟢 运行正常 · 已扫至最终区块 #" + (bot.lastScannedBlock || 0) + " · 同步于 " + bjTime(bot.syncedAt))
        : ("🟡 待守护首次同步（序列 #" + (bot.seq || 0) + "）");

      A.app.innerHTML =
        '<section class="card ops tea-adm">' +
          '<div class="card-head"><h2>🎉 随机派对 · 后台管理</h2><a href="#/party" class="lab-btn pri">👀 打开预览页</a></div>' +
          (A.adNav ? A.adNav("labs") : "") +

          '<div class="tea-notice">🤖 <b>单写者全自动双托管架构</b>：' + botBadge + '。所有参与者 5 DAI 入池与社区注入均严格以链上最终确认区块为准（零手工虚账），每晚 22:00 自动公平开奖并自动兑换 90% 奖池为 AiLGNS 直发中奖钱包；双钱包私钥已备份在服务器与 1Password（AiLGNS 保险库）。</div>' +

          '<div class="tea-akpis">' +
            '<div><small>当期期号</small><b>' + esc(r.id) + "</b></div>" +
            '<div><small>当期链上核验奖池</small><b>' + num(p.totalDai, 2) + " DAI</b></div>" +
            '<div><small>参与者专户链上余额</small><b>' + (eBal.dai != null ? (num(eBal.dai, 2) + " DAI") : "—") + "</b></div>" +
            '<div><small>社区注入专户链上余额</small><b>' + (cBal.dai != null ? (num(cBal.dai, 2) + " DAI") : "—") + "</b></div>" +
          "</div>" +

          '<div class="tea-asec">' +
            '<h3>1️⃣ 双托管奖池钱包与运行开关</h3>' +
            '<div class="tea-af">' +
              '<label><span>🎟 参与者奖池托管钱包（Anubis 链收 5 DAI 参与款）</span><input id="ta-pool" type="text" value="' + esc(cfg.poolAddr || "") + '" placeholder="0x 开头 42 位地址"></label>' +
              '<label><span>🎁 社区注入托管钱包（Anubis 链收社区/外部赞助 DAI）</span><input id="ta-comm" type="text" value="' + esc(cfg.communityAddr || "") + '" placeholder="0x 开头 42 位地址"></label>' +
              '<div class="tea-a2">' +
                '<label><span>参与者专户 .ailgns 域名（可选）</span><input id="ta-dom" type="text" value="' + esc(cfg.poolDomain || "") + '" placeholder="例如：party.ailgns"></label>' +
                '<label><span>社区专户 .ailgns 域名（可选）</span><input id="ta-cdom" type="text" value="' + esc(cfg.communityDomain || "") + '" placeholder="例如：community.ailgns"></label>' +
              "</div>" +
              '<label><span>顶部公告条（可选）</span><input id="ta-not" type="text" value="' + esc(cfg.notice || "") + '" placeholder="例如：随机派对内测开启，欢迎社区团队长向社区专户注资！"></label>' +
              '<div class="tea-achks">' +
                '<label><input id="ta-auto" type="checkbox"' + (cfg.autoDraw ? " checked" : "") + "> 每晚 22:00 自动链上开奖</label>" +
                '<label><input id="ta-roll" type="checkbox"' + (cfg.rolloverRetain ? " checked" : "") + "> 余下 10% 自动滚存下期底池</label>" +
                '<label><input id="ta-pause" type="checkbox"' + (cfg.paused ? " checked" : "") + "> 暂停新参与</label>" +
              "</div>" +
              '<button type="button" class="btn" id="ta-save-cfg">💾 保存双专户配置</button>' +
            "</div>" +
          "</div>" +

          '<div class="tea-asec">' +
            '<h3>2️⃣ 社区注资与全自动发奖说明</h3>' +
            '<p class="muted">• <b>如何社区注资</b>：无需后台手工填表，直接向「🎁 社区注入专户」<code>' + esc(cfg.communityAddr || "未绑定") + '</code> 转入任意数量 Anubis 链 DAI（或由社区团队长在前台点「⚡ 钱包直转注入」），服务器守护约 10 秒自动按最终确认区块写入当期奖池并公开展示。<br>• <b>如何开奖与发奖</b>：每晚北京时间 22:00 截止后，服务器守护确认双方钱包扫描均已覆盖截止区块，锁定未来第 10 个最终确认区块哈希公平开奖，随后按价格保护机制在链上兑换 90% 奖池为 AiLGNS 直发中奖者并推送站内信 + Telegram 回执。</p>' +
          "</div>" +
        "</section>";

      g("ta-save-cfg").onclick = function () {
        var nextPool = g("ta-pool").value.trim().toLowerCase();
        var nextComm = g("ta-comm").value.trim().toLowerCase();
        var changed = (cfg.poolAddr && nextPool !== cfg.poolAddr) || (cfg.communityAddr && nextComm !== cfg.communityAddr);
        if (changed && !window.confirm("确认变更已绑定的托管钱包地址？请确保旧专户余额已结清后再切换。")) return;
        adminPost({
          action: "admin_cfg",
          poolAddr: nextPool,
          communityAddr: nextComm,
          confirmAddrChange: !!changed,
          poolDomain: g("ta-dom").value.trim(),
          communityDomain: g("ta-cdom").value.trim(),
          notice: g("ta-not").value.trim(),
          autoDraw: g("ta-auto").checked,
          rolloverRetain: g("ta-roll").checked,
          paused: g("ta-pause").checked
        }, g("ta-save-cfg"), id);
      };
    }, function () {
      if (A.isCurrent(id)) A.app.innerHTML = '<section class="card ops"><p class="nm-bad">读取随机派对数据失败，请刷新重试。</p></section>';
    });
  }

  function cleanup() {
    clearInterval(tickTimer); tickTimer = 0;
    clearInterval(pollTimer); pollTimer = 0;
  }

  function renderEntry(id) {
    cleanup();
    rid = id;
    if (/^#\/(party|teahouse)\/admin\b/.test(location.hash)) return pageAdmin(id);
    A.app.innerHTML = '<section class="card"><p class="muted">⏳ 正在打开随机派对…</p></section>';
    var sa = K() && K().silentAccount ? K().silentAccount() : Promise.resolve();
    sa.then(function () { account = K() ? (K().account() || "") : ""; }, function () {})
      .then(fetchState)
      .then(function () {
        if (!A.isCurrent(id)) return;
        renderPublic();
        tickTimer = setInterval(function () {
          if (!A.isCurrent(id)) { cleanup(); return; }
          updateCountdown();
        }, 1000);
        pollTimer = setInterval(function () {
          if (!A.isCurrent(id)) { cleanup(); return; }
          if (document.hidden || busy) return;
          fetchState().then(function () { if (A.isCurrent(id)) renderPublic(); }, function () {});
        }, data && data.pendingDraw ? 4000 : 12000);
      }, function () {
        if (A.isCurrent(id)) A.app.innerHTML = '<section class="card"><p class="muted">随机派对数据加载失败，请刷新重试。</p></section>';
      });
  }

  A.pages.party = renderEntry;
  A.pages.teahouse = renderEntry;
})();
