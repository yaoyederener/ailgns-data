// 💴 USDT 直转人民币（BAXS 通道内测：#/cnh 隐藏测试页 + #/cnh/admin 后台配置与履约台）
// 严守前后台分离与隐藏内测：前台导航、抽屉菜单、客服、更新日志均不露出，仅通过直达链接或 #/labs 进入。
(function () {
  "use strict";
  var A = window.AIL;
  var K = function () { return A.otcKit; };
  var LS_ORDS = "cnh_my_orders_v1";
  var rid = 0, pubData = null, admData = null, account = "";
  var selNet = "TRC20", amtStr = "10", activeId = "", busy = false, admFilter = "all";
  var draft = { name: "", mobile: "", idCard: "", bankName: "", cardNo: "", remarks: "", wallet: "" };
  var pollTimer = 0;

  function syncDraftFromDom() {
    if (g("cnh-name")) draft.name = g("cnh-name").value;
    if (g("cnh-mob")) draft.mobile = g("cnh-mob").value;
    if (g("cnh-idcard")) draft.idCard = g("cnh-idcard").value;
    if (g("cnh-bank")) draft.bankName = g("cnh-bank").value;
    if (g("cnh-card")) draft.cardNo = g("cnh-card").value;
    if (g("cnh-rem")) draft.remarks = g("cnh-rem").value;
    if (g("cnh-wal")) draft.wallet = g("cnh-wal").value;
  }

  var NET_META = {
    TRC20: { label: "Tron (TRC20)", short: "TRC20", txUrl: "https://tronscan.org/#/transaction/" },
    ERC20: { label: "Ethereum (ERC20)", short: "ERC20", txUrl: "https://etherscan.io/tx/" },
    SOL:   { label: "Solana (SOL)", short: "Solana", txUrl: "https://solscan.io/tx/" }
  };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function g(id) { return document.getElementById(id); }
  function two(n) { return (n < 10 ? "0" : "") + Math.max(0, Math.floor(n)); }
  function round2(v) { return Math.round((Number(v) || 0) * 100) / 100; }
  function round4(v) { return Math.round((Number(v) || 0) * 10000) / 10000; }
  function num(v, d) {
    var n = Number(v);
    return isFinite(n) ? n.toLocaleString("en-US", { minimumFractionDigits: d == null ? 2 : d, maximumFractionDigits: d == null ? 2 : d }) : "—";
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

  function loadSavedIds() {
    try {
      var arr = JSON.parse(localStorage.getItem(LS_ORDS) || "[]");
      return Array.isArray(arr) ? arr.filter(function (x) { return /^CNH-\d{8}-[A-Z0-9]{4,8}$/.test(String(x || "")); }).slice(0, 20) : [];
    } catch (e) { return []; }
  }
  function saveOrderId(id) {
    if (!id) return;
    var arr = loadSavedIds().filter(function (x) { return x !== id; });
    arr.unshift(id);
    try { localStorage.setItem(LS_ORDS, JSON.stringify(arr.slice(0, 20))); } catch (e) {}
  }

  function copyText(txt, btnEl, resetLabel) {
    var oldTxt = resetLabel || (btnEl ? btnEl.textContent : "复制");
    var ok = function () {
      if (!btnEl) return;
      btnEl.textContent = "✅ 已复制";
      setTimeout(function () { btnEl.textContent = oldTxt; }, 1600);
    };
    var fb = function () {
      try {
        var ta = document.createElement("textarea");
        ta.value = txt; ta.setAttribute("readonly", ""); ta.style.cssText = "position:fixed;left:-999px;top:0";
        document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, 9999);
        var r = document.execCommand("copy");
        document.body.removeChild(ta);
        if (r) ok();
      } catch (e) {}
    };
    try { navigator.clipboard.writeText(txt).then(ok, fb); } catch (e) { fb(); }
  }

  function calcQuoteLocal(usdt, cfg) {
    var u = round2(Number(usdt) || 0);
    if (!(u > 0) || !cfg) {
      return { usdt: 0, usdGross: 0, baxsCryptoFeeUsd: 0, platformFeeUsd: 0, usdNet: 0, cnhGross: 0, rmbTransferFee: (cfg && cfg.rmbTransferFee) || 0, cnhNet: 0, effRate: 0 };
    }
    var usdGross = round4(u * Number(cfg.usdtToUsd || 0.99881));
    var baxsCryptoFeeUsd = round4(usdGross * (Number(cfg.cryptoFeeBps || 0) / 10000));
    var platformFeeUsd = round4(usdGross * (Number(cfg.platformFeeBps || 0) / 10000));
    var usdNet = Math.max(0, round4(usdGross - baxsCryptoFeeUsd - platformFeeUsd));
    var cnhGross = round2(usdNet * Number(cfg.usdToCnh || 6.668));
    var rmbFee = Number(cfg.rmbTransferFee || 0);
    var cnhNet = Math.max(0, round2(cnhGross - rmbFee));
    return {
      usdt: u,
      usdGross: usdGross,
      baxsCryptoFeeUsd: baxsCryptoFeeUsd,
      platformFeeUsd: platformFeeUsd,
      usdNet: usdNet,
      cnhGross: cnhGross,
      rmbTransferFee: rmbFee,
      cnhNet: cnhNet,
      effRate: u > 0 ? round4(cnhNet / u) : 0
    };
  }

  function fetchPublic(extraId) {
    var ids = loadSavedIds();
    if (extraId && ids.indexOf(extraId) < 0) ids.unshift(extraId);
    var qs = [];
    if (ids.length) qs.push("orders=" + encodeURIComponent(ids.slice(0, 20).join(",")));
    if (account) qs.push("a=" + encodeURIComponent(account));
    return fetch("/api/cnh" + (qs.length ? ("?" + qs.join("&")) : "")).then(function (r) { return r.json(); }).then(function (j) {
      if (j && j.ok) {
        pubData = j;
        // 自动优先选中已配置地址的充币网络（默认 TRC20）
        var nets = (j.cfg && j.cfg.nets) || [];
        var cur = nets.filter(function (x) { return x.id === selNet; })[0];
        if (!cur || !cur.ready) {
          var firstReady = nets.filter(function (x) { return x.ready; })[0];
          if (firstReady) selNet = firstReady.id;
        }
        if (!activeId && j.orders && j.orders.length) activeId = j.orders[0].id;
      }
      return pubData;
    });
  }

  function txLinkHtml(net, hash) {
    if (!hash) return '<span class="muted">尚未提交</span>';
    var m = NET_META[net];
    var shortH = hash.length > 22 ? (hash.slice(0, 10) + "…" + hash.slice(-8)) : hash;
    if (m && m.txUrl) {
      return '<a class="cnh-txlk mono" href="' + esc(m.txUrl + hash) + '" target="_blank" rel="noopener">' + esc(shortH) + " ↗</a>";
    }
    return '<code class="mono">' + esc(shortH) + "</code>";
  }

  function statusBadge(st) {
    var meta = (pubData && pubData.statusMeta && pubData.statusMeta[st]) || (admData && admData.statusMeta && admData.statusMeta[st]) || { label: st, tone: "muted" };
    return '<span class="cnh-st ' + esc(meta.tone || "muted") + '">' + esc(meta.label || st) + "</span>";
  }

  function updateQuoteDom() {
    if (!pubData || !pubData.cfg) return;
    var cfg = pubData.cfg;
    var q = calcQuoteLocal(amtStr, cfg);
    var outEl = g("cnh-q-cnh");
    if (outEl) outEl.textContent = q.cnhNet > 0 ? ("¥ " + num(q.cnhNet, 2)) : "¥ 0.00";
    var rateEl = g("cnh-q-rate");
    if (rateEl) rateEl.textContent = q.effRate > 0 ? ("1 USDT ≈ ¥" + num(q.effRate, 4)) : "输入金额实时试算";
    var bdEl = g("cnh-q-bd");
    if (bdEl) {
      var cFeePct = (Number(cfg.cryptoFeeBps || 0) / 100).toFixed(2).replace(/\.00$/, "");
      var pFeePct = (Number(cfg.platformFeeBps || 0) / 100).toFixed(2).replace(/\.00$/, "");
      bdEl.innerHTML =
        '<div><span>① USDT → USD（BAXS ' + esc(cFeePct) + '% 费）</span><b>' + (q.usdNet > 0 ? ("$" + num(q.usdNet, 2) + " USD") : "—") + "</b></div>" +
        (Number(cfg.platformFeeBps || 0) > 0
          ? ('<div><span>平台服务费（' + esc(pFeePct) + '%）</span><b>-$' + num(q.platformFeeUsd, 2) + " USD</b></div>")
          : "") +
        '<div><span>② USD → CNH（参考 ' + num(cfg.usdToCnh, 4) + ' · 0 换汇费）</span><b>' + (q.cnhGross > 0 ? ("¥" + num(q.cnhGross, 2)) : "—") + "</b></div>" +
        '<div><span>③ 大陆银行卡打款（RMB Settlement）</span><b class="ok">' + (cfg.rmbTransferFee > 0 ? ("-¥" + num(cfg.rmbTransferFee, 2)) : "0 CNH 免手续费") + "</b></div>";
    }
  }

  function renderActiveOrderCard(o) {
    if (!o) return "";
    var meta = (pubData && pubData.statusMeta && pubData.statusMeta[o.status]) || { label: o.status, step: 1, tone: "wait" };
    var step = Number(meta.step || 0);
    var steps = ["1. 转入 USDT", "2. 核验到账", "3. BAXS 换汇", "4. 人民币到账"];
    var canSubmitTx = (o.status === "pending_usdt" || o.status === "paid_usdt");
    var r = o.recipient || {};
    var showCnh = o.actualCnh > 0 ? o.actualCnh : (o.quote ? o.quote.cnhNet : 0);

    return '<section class="card cnh-act" id="cnh-act-card">' +
      '<div class="cnh-act-hd">' +
        '<div><small>当前测试单号</small><b class="mono">' + esc(o.id) + '</b> <button type="button" class="cnh-mini" id="cnh-cp-oid">复制单号</button></div>' +
        statusBadge(o.status) +
      "</div>" +
      (step > 0
        ? ('<div class="cnh-steps">' + steps.map(function (lb, idx) {
            var cls = (idx + 1 < step) ? "done" : ((idx + 1 === step) ? "cur" : "");
            return '<div class="' + cls + '"><i>' + (idx + 1) + "</i><span>" + esc(lb) + "</span></div>";
          }).join("") + "</div>")
        : "") +
      '<div class="cnh-act-sum">' +
        '<div><small>转出金额</small><b>' + num(o.usdt, 2) + " USDT (" + esc(o.net) + ")</b></div>" +
        '<div><small>' + (o.status === "done" ? "实际到账人民币" : "预计实到银行卡") + '</small><b class="ok">¥' + num(showCnh, 2) + "</b></div>" +
        '<div><small>收款人 / 银行</small><b>' + esc(r.name || "—") + " · " + esc(r.bankName || "—") + "</b></div>" +
        '<div><small>收款卡号（已脱敏）</small><b class="mono">' + esc(r.cardNo || "—") + "</b></div>" +
      "</div>" +
      (o.status === "pending_usdt" || o.status === "paid_usdt"
        ? ('<div class="cnh-dep">' +
            '<div class="cnh-dep-hd"><span>📥 请向以下 BAXS 专户转入 <b>' + num(o.usdt, 2) + " USDT</b></span><em>仅限 " + esc(o.net) + " 网络</em></div>" +
            '<div class="cnh-dep-addr"><code class="mono">' + esc(o.depositAddr) + '</code><button type="button" class="cnh-cp-big" id="cnh-cp-dep">📋 复制充币地址</button></div>' +
            '<p class="cnh-dep-warn">⚠️ 仅转入 <b>' + esc(o.net) + '</b> 链上的 USDT（最小 > 1 USDT，预计 0–3 分钟到账）；请勿转错公链或其他代币。</p>' +
          "</div>")
        : "") +
      (canSubmitTx
        ? ('<div class="cnh-txbox">' +
            '<label><span>转出后请粘贴 ' + esc(o.net) + ' 交易哈希（TxHash）提交核验</span>' +
              '<input id="cnh-tx-in" type="text" value="' + esc(o.txHash || "") + '" placeholder="粘贴钱包转账详情里的交易哈希">' +
            "</label>" +
            '<button type="button" class="btn cnh-tx-go" id="cnh-tx-go">' + (o.txHash ? "🔄 更新转账哈希" : "✅ 我已转出 USDT，提交核验") + "</button>" +
          "</div>")
        : "") +
      '<div class="cnh-act-meta">' +
        '<div><span>下单时间</span><b>' + bjTime(o.createdAt) + "</b></div>" +
        '<div><span>链上转账哈希</span><b>' + txLinkHtml(o.net, o.txHash) + "</b></div>" +
        (o.baxsRef ? ('<div><span>BAXS 打款参考号</span><b class="mono">' + esc(o.baxsRef) + "</b></div>") : "") +
        (o.adminNote ? ('<div><span>处理说明</span><b>' + esc(o.adminNote) + "</b></div>") : "") +
      "</div>" +
    "</section>";
  }

  function renderPublic() {
    if (!pubData || !pubData.cfg) {
      A.app.innerHTML = '<section class="card"><p class="muted">⏳ 正在读取 USDT → 人民币通道参数…</p></section>';
      return;
    }
    var cfg = pubData.cfg;
    var fx = pubData.fxWindow || { open: true, hktTime: "--:--", windowText: "09:00–次日 07:59 HKT" };
    var nets = cfg.nets || [];
    var curNetObj = nets.filter(function (x) { return x.id === selNet; })[0] || nets[0] || { id: "TRC20", label: "Tron (TRC20)", ready: false };
    var orders = pubData.orders || [];
    var activeOrd = orders.filter(function (x) { return x.id === activeId; })[0] || null;
    var q100 = calcQuoteLocal(100, cfg);
    var cFeePct = (Number(cfg.cryptoFeeBps || 0) / 100).toFixed(2).replace(/\.00$/, "");

    A.app.innerHTML =
      '<div class="cnh">' +
        '<section class="card cnh-hero">' +
          '<div class="cnh-htop">' +
            '<div class="cnh-brand">' +
              '<span class="cnh-emblem" aria-hidden="true">💴</span>' +
              '<div>' +
                '<h2>USDT 直转人民币 <em class="cnh-tag">BAXS 通道内测</em></h2>' +
                '<p class="muted">合规机构通道直连中国大陆个人银行卡 · 实时两步透明汇率 · 仅内部测试使用</p>' +
              "</div>" +
            "</div>" +
            '<span class="cnh-win ' + (fx.open ? "open" : "closed") + '">' +
              (fx.open ? ("🟢 换汇开放中 · HKT " + esc(fx.hktTime)) : ("🟡 08:00–09:00 休市 · HKT " + esc(fx.hktTime))) +
            "</span>" +
          "</div>" +
          (cfg.notice ? ('<div class="cnh-notice">📣 ' + esc(cfg.notice) + "</div>") : "") +
          (!fx.open ? ('<div class="cnh-warn-bar">⏰ ' + esc(fx.closedText) + "</div>") : "") +
          (!cfg.anyNetReady
            ? '<div class="cnh-preview-tip">🧪 <b>内测准备中：</b>管理员尚未配置 BAXS 充币地址（TRC20 / ERC20 / SOL），当前可先试算汇率与预览流程；填入 BAXS 充币地址后即可发起真实小额测试。</div>'
            : "") +
          '<div class="cnh-ribbon">' +
            '<div><small>① 充币路径</small><b>TRC20 / ERC20 / SOL</b></div>' +
            '<div><small>② BAXS 换汇费</small><b>USDT→USD ' + esc(cFeePct) + '% · USD→CNH 0 费</b></div>' +
            '<div><small>③ 大陆银行卡费</small><b class="ok">' + (cfg.rmbTransferFee > 0 ? ("¥" + num(cfg.rmbTransferFee, 2)) : "0 CNH 免手续费") + "</b></div>" +
            '<div><small>④ 综合参考价</small><b class="pri">1 USDT ≈ ¥' + num(q100.effRate, 4) + "</b></div>" +
          "</div>" +
        "</section>" +

        (activeOrd ? renderActiveOrderCard(activeOrd) : "") +

        '<section class="card cnh-form-card">' +
          '<div class="cnh-shd"><h3>① 输入测试金额 & 选择充币网络</h3><span class="cnh-lim">' + num(cfg.minUsdt, 0) + " – " + num(cfg.maxUsdt, 0) + " USDT</span></div>" +
          '<div class="cnh-amt-wrap">' +
            '<div class="cnh-amt-in">' +
              '<span class="cnh-coin">USDT</span>' +
              '<input id="cnh-amt" type="number" inputmode="decimal" min="' + esc(cfg.minUsdt) + '" max="' + esc(cfg.maxUsdt) + '" step="0.01" value="' + esc(amtStr) + '" placeholder="输入测试 USDT 数量">' +
            "</div>" +
            '<div class="cnh-qchips">' +
              [10, 20, 50, 100, 500].map(function (v) {
                return '<button type="button" class="' + (Number(amtStr) === v ? "on" : "") + '" data-cnh-amt="' + v + '">' + v + " U</button>";
              }).join("") +
            "</div>" +
          "</div>" +

          '<div class="cnh-nets">' +
            nets.map(function (n) {
              var on = n.id === selNet;
              return '<button type="button" class="cnh-net' + (on ? " on" : "") + (n.ready ? "" : " off") + '" data-cnh-net="' + esc(n.id) + '">' +
                '<div class="cnh-net-t"><b>' + esc(n.short) + '</b><em>' + esc(n.badge) + "</em></div>" +
                '<small>' + (n.ready ? ("✅ 已就绪 · " + esc(n.eta)) : "未配置充币地址") + "</small>" +
              "</button>";
            }).join("") +
          "</div>" +

          '<div class="cnh-qbox">' +
            '<div class="cnh-qtop"><span>预计实到银行卡（人民币）</span><b id="cnh-q-cnh">—</b></div>' +
            '<div class="cnh-qsub"><span id="cnh-q-rate">—</span><span>换汇时段：' + esc(fx.windowText) + "</span></div>" +
            '<div class="cnh-qbd" id="cnh-q-bd"></div>' +
          "</div>" +

          '<div class="cnh-bridge-tip">💡 资产还在 Anubis 链上？可先走 <a href="#/usdt">DAI 跨链桥</a> 或 <a href="#/stocks/coins">多链聚合闪兑</a> 换成 USDT 后再从钱包转入。</div>' +

          '<div class="cnh-shd cnh-shd2"><h3>② 填写中国大陆收款银行卡（BAXS 官方必填 5 项）</h3><span class="muted">仅个人借记卡 · 敏感信息前台自动脱敏</span></div>' +
          '<div class="cnh-fields">' +
            '<div class="cnh-f2">' +
              '<label><span>收款人中文姓名 <i>*</i></span><input id="cnh-name" type="text" autocomplete="name" value="' + esc(draft.name) + '" placeholder="需与银行卡开户名完全一致"></label>' +
              '<label><span>中国大陆手机号 <i>*</i></span><input id="cnh-mob" type="tel" inputmode="tel" autocomplete="tel" value="' + esc(draft.mobile) + '" placeholder="11 位大陆手机号"></label>' +
            "</div>" +
            '<label><span>中国大陆身份证号 <i>*</i></span><input id="cnh-idcard" type="text" value="' + esc(draft.idCard) + '" placeholder="18 位身份证号（末位 X 自动大写）"></label>' +
            '<label><span>收款银行名称 <i>*</i></span><input id="cnh-bank" type="text" value="' + esc(draft.bankName) + '" placeholder="例如：中国工商银行 / 招商银行"></label>' +
            '<div class="cnh-banks">' +
              (pubData.banks || []).slice(0, 8).map(function (b) {
                var shortB = b === "中国银行" ? "中行" : b.replace(/^中国/, "").replace(/银行$/, "");
                return '<button type="button" class="cnh-bk" data-cnh-bk="' + esc(b) + '">' + esc(shortB) + "</button>";
              }).join("") +
            "</div>" +
            '<label><span>银行卡号（借记卡）<i>*</i></span><input id="cnh-card" type="text" inputmode="numeric" value="' + esc(draft.cardNo) + '" placeholder="12–22 位纯数字卡号"></label>' +
            '<div class="cnh-f2">' +
              '<label><span>备注（选填）</span><input id="cnh-rem" type="text" value="' + esc(draft.remarks) + '" placeholder="如：首笔内测验证"></label>' +
              '<label><span>站内信通知钱包（选填）</span><input id="cnh-wal" type="text" value="' + esc(draft.wallet || account || "") + '" placeholder="填 0x 钱包地址可收小铃铛到账通知"></label>' +
            "</div>" +
          "</div>" +

          '<button type="button" class="btn cnh-submit" id="cnh-go"' + (cfg.paused || !curNetObj.ready || busy ? " disabled" : "") + '>' +
            (cfg.paused ? "通道暂时维护中" : (!curNetObj.ready ? ("请先在后台配置 " + esc(curNetObj.short) + " 充币地址") : ("🚀 生成测试单并获取 " + esc(curNetObj.short) + " 充币地址"))) +
          "</button>" +
          '<p class="cnh-say muted" id="cnh-say"></p>' +
        "</section>" +

        '<section class="card cnh-my">' +
          '<div class="cnh-shd"><h3>📋 我的测试单记录</h3><div class="cnh-lk"><input id="cnh-find-in" type="text" placeholder="输入 CNH-... 单号查询"><button type="button" class="cnh-mini" id="cnh-find-go">查询</button></div></div>' +
          (orders.length
            ? ('<div class="cnh-olist">' + orders.map(function (o) {
                var on = o.id === activeId;
                var cnhVal = o.actualCnh > 0 ? o.actualCnh : (o.quote ? o.quote.cnhNet : 0);
                return '<button type="button" class="cnh-orow' + (on ? " on" : "") + '" data-cnh-oid="' + esc(o.id) + '">' +
                  '<div class="cnh-ol"><b class="mono">' + esc(o.id) + "</b><small>" + bjTime(o.createdAt) + " · " + esc(o.net) + " · " + esc((o.recipient && o.recipient.bankName) || "") + "</small></div>" +
                  '<div class="cnh-or"><b>' + num(o.usdt, 2) + " U → ¥" + num(cnhVal, 2) + "</b>" + statusBadge(o.status) + "</div>" +
                "</button>";
              }).join("") + "</div>")
            : '<p class="cnh-empty">暂无本机测试单；生成测试单后可随时在此查看充币地址、提交哈希和到账进度。</p>') +
        "</section>" +

        '<section class="card cnh-rules">' +
          '<h3>📖 BAXS 真实通道测试说明</h3>' +
          '<ol>' +
            '<li><b>实测支持网络：</b>仅开放 BAXS 已实测激活的 <b>Tron (TRC20)</b>、<b>Ethereum (ERC20)</b>、<b>Solana (SOL)</b> 三条链充入 USDT（建议首笔用 TRC20，链上矿工费最低）。</li>' +
            '<li><b>两步实时换汇：</b>USDT 先按 BAXS 实时价换为 USD（收 0.3% 费，24 小时可用），再将 USD 换为 CNH（0 USD 费，<b>09:00–次日 07:59 HKT</b> 开放，每日 08:00–09:00 HKT 休市 1 小时）。</li>' +
            '<li><b>大陆银行卡打款：</b>走 BAXS <code>RMB Settlement</code> 通道直入中国大陆个人借记卡，BAXS 侧手续费 <b>0 CNH</b>，实际最终人民币金额以 BAXS 成交当刻锁汇为准。</li>' +
            '<li><b>隐私安全：</b>收款人姓名、手机号、身份证号、卡号仅存后台履约使用，前台查询接口严格自动脱敏展示。</li>' +
          "</ol>" +
        "</section>" +
      "</div>";

    updateQuoteDom();

    // 绑定事件
    var amtIn = g("cnh-amt");
    if (amtIn) {
      amtIn.oninput = function () {
        amtStr = amtIn.value;
        Array.prototype.forEach.call(document.querySelectorAll("[data-cnh-amt]"), function (b) {
          b.classList.toggle("on", Number(b.getAttribute("data-cnh-amt")) === Number(amtStr));
        });
        updateQuoteDom();
      };
    }
    Array.prototype.forEach.call(document.querySelectorAll("[data-cnh-amt]"), function (b) {
      b.onclick = function () {
        amtStr = b.getAttribute("data-cnh-amt");
        if (amtIn) amtIn.value = amtStr;
        Array.prototype.forEach.call(document.querySelectorAll("[data-cnh-amt]"), function (x) { x.classList.toggle("on", x === b); });
        updateQuoteDom();
      };
    });
    Array.prototype.forEach.call(document.querySelectorAll("[data-cnh-net]"), function (b) {
      b.onclick = function () {
        syncDraftFromDom();
        selNet = b.getAttribute("data-cnh-net");
        renderPublic();
      };
    });
    Array.prototype.forEach.call(document.querySelectorAll("[data-cnh-bk]"), function (b) {
      b.onclick = function () {
        var inp = g("cnh-bank");
        if (inp) { inp.value = b.getAttribute("data-cnh-bk"); draft.bankName = inp.value; }
      };
    });
    ["cnh-name", "cnh-mob", "cnh-idcard", "cnh-bank", "cnh-card", "cnh-rem", "cnh-wal"].forEach(function (eid) {
      if (g(eid)) g(eid).oninput = syncDraftFromDom;
    });
    Array.prototype.forEach.call(document.querySelectorAll("[data-cnh-oid]"), function (b) {
      b.onclick = function () {
        syncDraftFromDom();
        activeId = b.getAttribute("data-cnh-oid");
        renderPublic();
        var card = g("cnh-act-card");
        if (card && card.scrollIntoView) card.scrollIntoView({ behavior: "smooth", block: "start" });
      };
    });

    if (activeOrd) {
      var cpOid = g("cnh-cp-oid");
      if (cpOid) cpOid.onclick = function () { copyText(activeOrd.id, cpOid, "复制单号"); };
      var cpDep = g("cnh-cp-dep");
      if (cpDep) cpDep.onclick = function () { copyText(activeOrd.depositAddr, cpDep, "📋 复制充币地址"); };
      var txGo = g("cnh-tx-go");
      if (txGo) {
        txGo.onclick = function () {
          var txVal = g("cnh-tx-in") ? g("cnh-tx-in").value.trim() : "";
          if (!txVal) { A.errTip("请先粘贴 USDT 转账交易哈希", txGo); return; }
          txGo.disabled = true;
          fetch("/api/cnh", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "submit_tx", orderId: activeOrd.id, txHash: txVal })
          }).then(function (r) { return r.json(); }).then(function (j) {
            txGo.disabled = false;
            if (!j || !j.ok) { A.errTip((j && j.error) || "提交失败", txGo); return; }
            fetchPublic(activeOrd.id).then(function () { if (A.isCurrent(rid)) renderPublic(); });
          }, function () {
            txGo.disabled = false;
            A.errTip("网络波动，请重试", txGo);
          });
        };
      }
    }

    var findGo = g("cnh-find-go");
    if (findGo) {
      var doFind = function () {
        var v = g("cnh-find-in") ? g("cnh-find-in").value.trim().toUpperCase() : "";
        if (!/^CNH-\d{8}-[A-Z0-9]{4,8}$/.test(v)) { A.errTip("请输入正确的单号（格式 CNH-YYYYMMDD-XXXX）", findGo); return; }
        saveOrderId(v);
        activeId = v;
        fetchPublic(v).then(function () { if (A.isCurrent(rid)) renderPublic(); });
      };
      findGo.onclick = doFind;
      if (g("cnh-find-in")) g("cnh-find-in").onkeydown = function (e) { if (e.key === "Enter") doFind(); };
    }

    var goBtn = g("cnh-go");
    if (goBtn) {
      goBtn.onclick = function () {
        if (busy) return;
        var payload = {
          action: "create",
          net: selNet,
          usdt: Number(g("cnh-amt") ? g("cnh-amt").value : amtStr),
          wallet: g("cnh-wal") ? g("cnh-wal").value.trim() : "",
          recipient: {
            name: g("cnh-name") ? g("cnh-name").value.trim() : "",
            mobile: g("cnh-mob") ? g("cnh-mob").value.trim() : "",
            idCard: g("cnh-idcard") ? g("cnh-idcard").value.trim() : "",
            bankName: g("cnh-bank") ? g("cnh-bank").value.trim() : "",
            cardNo: g("cnh-card") ? g("cnh-card").value.trim() : "",
            remarks: g("cnh-rem") ? g("cnh-rem").value.trim() : ""
          }
        };
        busy = true;
        goBtn.disabled = true;
        if (g("cnh-say")) g("cnh-say").textContent = "⏳ 正在生成测试单并校验收款信息…";
        fetch("/api/cnh", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        }).then(function (r) { return r.json(); }).then(function (j) {
          busy = false;
          goBtn.disabled = false;
          if (!j || !j.ok) {
            if (g("cnh-say")) g("cnh-say").textContent = "";
            A.errTip((j && j.error) || "下单失败", goBtn);
            return;
          }
          saveOrderId(j.order.id);
          activeId = j.order.id;
          draft = { name: "", mobile: "", idCard: "", bankName: "", cardNo: "", remarks: "", wallet: account || "" };
          fetchPublic(j.order.id).then(function () {
            if (!A.isCurrent(rid)) return;
            renderPublic();
            var card = g("cnh-act-card");
            if (card && card.scrollIntoView) card.scrollIntoView({ behavior: "smooth", block: "start" });
          });
        }, function () {
          busy = false;
          goBtn.disabled = false;
          if (g("cnh-say")) g("cnh-say").textContent = "";
          A.errTip("网络异常，请重试", goBtn);
        });
      };
    }
  }

  // ═══════════════════ 后台配置与 BAXS 履约台 (#/cnh/admin) ═══════════════════
  function renderAdminLogin(id, errMsg) {
    A.app.innerHTML =
      '<section class="card ops">' +
        '<h2>💴 USDT 直转人民币（BAXS）· 后台配置与履约台</h2>' +
        (errMsg ? ('<p class="nm-bad">' + esc(errMsg) + "</p>") : "") +
        '<p class="muted">请输入站长管理口令（与工单 / 开发中后台相同）。</p>' +
        '<div class="cnh-alog"><input id="cnh-ak" type="password" placeholder="输入管理口令"><button type="button" class="btn" id="cnh-ago">进入后台</button></div>' +
      "</section>";
    var go = function () {
      var v = g("cnh-ak") ? g("cnh-ak").value.trim() : "";
      if (!v) return;
      try { localStorage.setItem("fbKey", v); } catch (e) {}
      pageAdmin(id);
    };
    if (g("cnh-ago")) g("cnh-ago").onclick = go;
    if (g("cnh-ak")) g("cnh-ak").onkeydown = function (e) { if (e.key === "Enter") go(); };
  }

  function adminPost(payload, btn, id) {
    var k = adminKey();
    if (!k) { renderAdminLogin(id); return Promise.resolve(); }
    if (btn) btn.disabled = true;
    payload.key = k;
    return fetch("/api/cnh", {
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
      A.errTip(String((e && e.message) || "网络错误"), btn || A.app);
    });
  }

  function exportBaxsCsv(orders) {
    var rows = orders.filter(function (o) {
      return o.status === "paid_usdt" || o.status === "usdt_received" || o.status === "baxs_processing";
    });
    if (!rows.length) rows = orders.filter(function (o) { return o.status !== "cancelled" && o.status !== "refunded"; });
    if (!rows.length) { A.errTip("当前没有可导出的测试单", A.app); return; }
    var csvEsc = function (v) { return '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"'; };
    var head = ["OrderID", "RecipientName", "Mobile", "IDCard", "BankName", "BankCardNo", "USDT", "Network", "EstCNH", "Remarks"];
    var lines = [head.map(csvEsc).join(",")];
    rows.forEach(function (o) {
      var r = o.recipient || {};
      var cnh = o.actualCnh > 0 ? o.actualCnh : (o.quote ? o.quote.cnhNet : 0);
      lines.push([o.id, r.name, r.mobile, "'" + r.idCard, r.bankName, "'" + r.cardNo, o.usdt, o.net, cnh, r.remarks || o.id].map(csvEsc).join(","));
    });
    var blob = new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = "baxs-cnh-batch-" + new Date().toISOString().slice(0, 10) + ".csv";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  }

  function pageAdmin(id) {
    rid = id;
    var k = adminKey();
    if (!k) return renderAdminLogin(id);
    A.app.innerHTML = '<section class="card ops"><h2>💴 USDT 直转人民币（BAXS）· 后台配置与履约台</h2>' + (A.adNav ? A.adNav("labs") : "") + '<p class="muted">⏳ 正在读取后台订单…</p></section>';
    fetch("/api/cnh?admin=1", { headers: { "x-key": k } }).then(function (r) { return r.json(); }).then(function (d) {
      if (!A.isCurrent(id)) return;
      if (!d || !d.ok) {
        if (d && /口令/.test(d.error || "")) { clearBadKey(); renderAdminLogin(id, d.error); return; }
        A.app.innerHTML = '<section class="card ops"><p class="nm-bad">' + esc((d && d.error) || "读取失败") + "</p></section>";
        return;
      }
      admData = d;
      var cfg = d.cfg || {}, addrs = cfg.addrs || {}, fx = d.fxWindow || {}, st = d.stats || {};
      var allOrds = d.orders || [];
      var shown = allOrds.filter(function (o) {
        if (admFilter === "pending") return o.status === "pending_usdt" || o.status === "paid_usdt" || o.status === "usdt_received" || o.status === "baxs_processing";
        if (admFilter === "done") return o.status === "done";
        return true;
      });
      var q100 = calcQuoteLocal(100, cfg);

      A.app.innerHTML =
        '<section class="card ops cnh-adm">' +
          '<div class="card-head">' +
            '<h2>💴 USDT 直转人民币（BAXS）· 后台履约台</h2>' +
            '<div class="cnh-ahd-btns">' +
              '<a href="#/cnh" class="lab-btn pri">👀 打开内测下单页</a>' +
              '<a href="https://biz.baxs.ca/" target="_blank" rel="noopener" class="lab-btn">🏦 打开 BAXS 商户后台 ↗</a>' +
            "</div>" +
          "</div>" +
          (A.adNav ? A.adNav("labs") : "") +

          '<div class="cnh-baxs-note">' +
            '<b>📌 BAXS 实测备忘（LIQI TRADING CO., LTD.）：</b>' +
            '<span>换汇窗口 <b>' + esc(fx.windowText || "09:00–07:59 HKT") + '</b>（当前 ' + (fx.open ? "🟢 开放中" : "🟡 休市") + '）· 大陆个人卡 RMB Settlement <b>0 CNH 费</b> · 当前账户未开通 API，本台支持<b>逐项一键复制</b>与<b>批量打款 CSV 导出</b>。</span>' +
            '<span class="warn">⚠️ BAXS 提醒：商业注册证书将于 2026-12-31 到期，请及时在 BAXS 后台更新。</span>' +
          "</div>" +

          '<div class="cnh-akpis">' +
            '<div><small>总测试单</small><b>' + (st.total || 0) + " 笔</b></div>" +
            '<div><small>待核验 / 处理中</small><b>' + (st.pending || 0) + " 笔</b></div>" +
            '<div><small>已到账人民币</small><b class="ok">¥' + num(st.doneCnh, 2) + "</b></div>" +
            '<div><small>当前综合参考价</small><b class="pri">1 U ≈ ¥' + num(q100.effRate, 4) + "</b></div>" +
          "</div>" +

          '<div class="cnh-asec">' +
            '<h3>1️⃣ BAXS 充币地址与实时汇率配置</h3>' +
            '<p class="muted cnh-asub">从 <code>biz.baxs.ca → Crypto wallet → Deposit crypto</code> 复制对应网络地址填入（至少填 1 条即可在 <code>#/cnh</code> 开始测试，首推 TRC20）。</p>' +
            '<div class="cnh-af">' +
              '<label><span>Tron (TRC20) USDT 充币地址（推荐 · Gas 最低）</span><input id="ca-trc" type="text" value="' + esc(addrs.TRC20 || "") + '" placeholder="T 开头的 34 位波场充币地址"></label>' +
              '<div class="cnh-a2">' +
                '<label><span>Ethereum (ERC20) USDT 充币地址（可选）</span><input id="ca-erc" type="text" value="' + esc(addrs.ERC20 || "") + '" placeholder="0x 开头的 42 位以太坊充币地址"></label>' +
                '<label><span>Solana (SOL) USDT 充币地址（可选）</span><input id="ca-sol" type="text" value="' + esc(addrs.SOL || "") + '" placeholder="Solana Base58 充币地址"></label>' +
              "</div>" +
              '<div class="cnh-a3">' +
                '<label><span>USDT → USD 参考价</span><input id="ca-u2u" type="number" step="0.00001" value="' + esc(cfg.usdtToUsd) + '"></label>' +
                '<label><span>BAXS 换汇费 (bps, 30=0.3%)</span><input id="ca-cfee" type="number" step="1" value="' + esc(cfg.cryptoFeeBps) + '"></label>' +
                '<label><span>USD → CNH 参考汇率</span><input id="ca-u2c" type="number" step="0.0001" value="' + esc(cfg.usdToCnh) + '"></label>' +
              "</div>" +
              '<div class="cnh-a3">' +
                '<label><span>大陆打款费 (CNH, 默认 0)</span><input id="ca-rfee" type="number" step="0.01" value="' + esc(cfg.rmbTransferFee) + '"></label>' +
                '<label><span>平台加点 (bps, 测试填 0)</span><input id="ca-pfee" type="number" step="1" value="' + esc(cfg.platformFeeBps) + '"></label>' +
                '<label><span>最低 / 最高测试金额 (USDT)</span><div class="cnh-mm"><input id="ca-min" type="number" step="1" value="' + esc(cfg.minUsdt) + '"><span>–</span><input id="ca-max" type="number" step="1" value="' + esc(cfg.maxUsdt) + '"></div></label>' +
              "</div>" +
              '<label><span>顶部公告条（可选）</span><input id="ca-not" type="text" value="' + esc(cfg.notice || "") + '" placeholder="例如：首笔小额内测通道开放中，到账约 5–15 分钟"></label>' +
              '<div class="cnh-achk-row">' +
                '<label class="cnh-chk"><input id="ca-pause" type="checkbox"' + (cfg.paused ? " checked" : "") + "> 暂停新单</label>" +
                '<span class="cnh-live-est" id="ca-est">当前折算：1 USDT ≈ ¥' + num(q100.effRate, 4) + "</span>" +
              "</div>" +
              '<button type="button" class="btn" id="ca-save">💾 保存 BAXS 地址与汇率</button>' +
            "</div>" +
          "</div>" +

          '<div class="cnh-asec">' +
            '<div class="cnh-atbar">' +
              '<h3>2️⃣ 测试订单履约台（完整未脱敏收款信息）</h3>' +
              '<div class="cnh-atacts">' +
                '<div class="cnh-ftabs">' +
                  '<button type="button" class="' + (admFilter === "all" ? "on" : "") + '" data-ca-flt="all">全部 (' + allOrds.length + ")</button>" +
                  '<button type="button" class="' + (admFilter === "pending" ? "on" : "") + '" data-ca-flt="pending">待处理 (' + (st.pending || 0) + ")</button>" +
                  '<button type="button" class="' + (admFilter === "done" ? "on" : "") + '" data-ca-flt="done">已完成 (' + (st.done || 0) + ")</button>" +
                "</div>" +
                '<button type="button" class="cnh-mini pri" id="ca-csv">📥 导出 BAXS 批量 CSV</button>' +
              "</div>" +
            "</div>" +
            (shown.length
              ? ('<div class="cnh-aords">' + shown.map(function (o, idx) {
                  var r = o.recipient || {};
                  var q = o.quote || {};
                  var estCnh = o.actualCnh > 0 ? o.actualCnh : (q.cnhNet || 0);
                  return '<div class="cnh-aord">' +
                    '<div class="cnh-aord-hd">' +
                      '<div><b class="mono">' + esc(o.id) + "</b> <span class=\"muted\">" + bjTime(o.createdAt) + "</span></div>" +
                      statusBadge(o.status) +
                    "</div>" +
                    '<div class="cnh-aord-amt">' +
                      '<span>转入 <b>' + num(o.usdt, 2) + " USDT</b>（" + esc(o.net) + "）</span>" +
                      '<span>→ 预计实到 <b class="ok">¥' + num(estCnh, 2) + " CNH</b></span>" +
                      '<span>哈希：' + txLinkHtml(o.net, o.txHash) + "</span>" +
                    "</div>" +
                    '<div class="cnh-rec-grid">' +
                      '<div><small>收款人姓名</small><b>' + esc(r.name) + '</b><button type="button" class="cnh-cp1" data-cp-i="' + idx + '" data-cp-f="name">复制</button></div>' +
                      '<div><small>手机号</small><b class="mono">' + esc(r.mobile) + '</b><button type="button" class="cnh-cp1" data-cp-i="' + idx + '" data-cp-f="mobile">复制</button></div>' +
                      '<div><small>身份证号</small><b class="mono">' + esc(r.idCard) + '</b><button type="button" class="cnh-cp1" data-cp-i="' + idx + '" data-cp-f="idCard">复制</button></div>' +
                      '<div><small>收款银行</small><b>' + esc(r.bankName) + '</b><button type="button" class="cnh-cp1" data-cp-i="' + idx + '" data-cp-f="bankName">复制</button></div>' +
                      '<div class="wide"><small>银行卡号</small><b class="mono">' + esc(r.cardNo) + '</b><button type="button" class="cnh-cp1" data-cp-i="' + idx + '" data-cp-f="cardNo">复制</button></div>' +
                      (r.remarks ? ('<div class="wide"><small>客户备注</small><b>' + esc(r.remarks) + "</b></div>") : "") +
                    "</div>" +
                    '<div class="cnh-aord-ops">' +
                      '<button type="button" class="cnh-mini" data-cp-all="' + idx + '">📋 复制整单 5 项</button>' +
                      '<button type="button" class="cnh-mini" data-st-id="' + esc(o.id) + '" data-st-to="usdt_received">1. 确认 USDT 已到 BAXS</button>' +
                      '<button type="button" class="cnh-mini" data-st-id="' + esc(o.id) + '" data-st-to="baxs_processing">2. BAXS 换汇打款中</button>' +
                    "</div>" +
                    '<div class="cnh-aord-done">' +
                      '<input type="number" step="0.01" placeholder="实到人民币 CNH" value="' + esc(estCnh || "") + '" data-dn-cnh="' + esc(o.id) + '">' +
                      '<input type="text" placeholder="BAXS 打款参考号（选填）" value="' + esc(o.baxsRef || "") + '" data-dn-ref="' + esc(o.id) + '">' +
                      '<input type="text" placeholder="备注（选填）" value="' + esc(o.adminNote || "") + '" data-dn-note="' + esc(o.id) + '">' +
                      '<button type="button" class="btn cnh-dn-go" data-dn-go="' + esc(o.id) + '">✅ 标记人民币已到账</button>' +
                      '<button type="button" class="cnh-mini warn" data-st-id="' + esc(o.id) + '" data-st-to="refunded">↩️ 已退回</button>' +
                      '<button type="button" class="cnh-mini muted" data-st-id="' + esc(o.id) + '" data-st-to="cancelled">取消</button>' +
                    "</div>" +
                  "</div>";
                }).join("") + "</div>")
              : '<p class="cnh-empty">当前筛选下暂无测试订单；保存好 BAXS 充币地址后，点右上角「👀 打开内测下单页」即可发起第一笔实测！</p>') +
          "</div>" +
        "</section>";

      var updateAdmEst = function () {
        var tmp = {
          usdtToUsd: Number(g("ca-u2u").value),
          cryptoFeeBps: Number(g("ca-cfee").value),
          usdToCnh: Number(g("ca-u2c").value),
          rmbTransferFee: Number(g("ca-rfee").value),
          platformFeeBps: Number(g("ca-pfee").value)
        };
        var q = calcQuoteLocal(100, tmp);
        if (g("ca-est")) g("ca-est").textContent = "当前折算：1 USDT ≈ ¥" + num(q.effRate, 4) + "（100 U 实到 ¥" + num(q.cnhNet, 2) + "）";
      };
      ["ca-u2u", "ca-cfee", "ca-u2c", "ca-rfee", "ca-pfee"].forEach(function (eid) {
        if (g(eid)) g(eid).oninput = updateAdmEst;
      });

      g("ca-save").onclick = function () {
        adminPost({
          action: "admin_cfg",
          addrs: {
            TRC20: g("ca-trc").value.trim(),
            ERC20: g("ca-erc").value.trim(),
            SOL: g("ca-sol").value.trim()
          },
          usdtToUsd: Number(g("ca-u2u").value),
          cryptoFeeBps: Number(g("ca-cfee").value),
          usdToCnh: Number(g("ca-u2c").value),
          rmbTransferFee: Number(g("ca-rfee").value),
          platformFeeBps: Number(g("ca-pfee").value),
          minUsdt: Number(g("ca-min").value),
          maxUsdt: Number(g("ca-max").value),
          notice: g("ca-not").value.trim(),
          paused: g("ca-pause").checked
        }, g("ca-save"), id);
      };

      Array.prototype.forEach.call(document.querySelectorAll("[data-ca-flt]"), function (b) {
        b.onclick = function () {
          admFilter = b.getAttribute("data-ca-flt");
          pageAdmin(id);
        };
      });
      if (g("ca-csv")) g("ca-csv").onclick = function () { exportBaxsCsv(allOrds); };

      Array.prototype.forEach.call(document.querySelectorAll("[data-cp-i]"), function (b) {
        b.onclick = function () {
          var o = shown[Number(b.getAttribute("data-cp-i"))];
          var f = b.getAttribute("data-cp-f");
          if (o && o.recipient && o.recipient[f]) copyText(String(o.recipient[f]), b, "复制");
        };
      });
      Array.prototype.forEach.call(document.querySelectorAll("[data-cp-all]"), function (b) {
        b.onclick = function () {
          var o = shown[Number(b.getAttribute("data-cp-all"))];
          if (!o || !o.recipient) return;
          var r = o.recipient;
          var txt = "单号：" + o.id + "\n姓名：" + r.name + "\n手机：" + r.mobile + "\n身份证：" + r.idCard + "\n银行：" + r.bankName + "\n卡号：" + r.cardNo + (r.remarks ? ("\n备注：" + r.remarks) : "");
          copyText(txt, b, "📋 复制整单 5 项");
        };
      });
      Array.prototype.forEach.call(document.querySelectorAll("[data-st-id]"), function (b) {
        b.onclick = function () {
          var oid = b.getAttribute("data-st-id");
          var stTo = b.getAttribute("data-st-to");
          var noteEl = document.querySelector('[data-dn-note="' + oid + '"]');
          adminPost({ action: "admin_status", orderId: oid, status: stTo, adminNote: noteEl ? noteEl.value.trim() : "" }, b, id);
        };
      });
      Array.prototype.forEach.call(document.querySelectorAll("[data-dn-go]"), function (b) {
        b.onclick = function () {
          var oid = b.getAttribute("data-dn-go");
          var cnhEl = document.querySelector('[data-dn-cnh="' + oid + '"]');
          var refEl = document.querySelector('[data-dn-ref="' + oid + '"]');
          var noteEl = document.querySelector('[data-dn-note="' + oid + '"]');
          adminPost({
            action: "admin_status",
            orderId: oid,
            status: "done",
            actualCnh: cnhEl ? Number(cnhEl.value) : 0,
            baxsRef: refEl ? refEl.value.trim() : "",
            adminNote: noteEl ? noteEl.value.trim() : ""
          }, b, id);
        };
      });
    }, function () {
      if (A.isCurrent(id)) A.app.innerHTML = '<section class="card ops"><p class="nm-bad">读取后台数据失败，请刷新重试。</p></section>';
    });
  }

  function cleanup() {
    clearInterval(pollTimer);
    pollTimer = 0;
  }

  A.pages.cnh = function (id) {
    cleanup();
    rid = id;
    if (/^#\/cnh\/admin\b/.test(location.hash)) return pageAdmin(id);
    A.app.innerHTML = '<section class="card"><p class="muted">⏳ 正在打开 USDT → 人民币通道内测页…</p></section>';
    var sa = K() && K().silentAccount ? K().silentAccount() : Promise.resolve();
    sa.then(function () { account = K() ? (K().account() || "") : ""; }, function () {})
      .then(function () { return fetchPublic(""); })
      .then(function () {
        if (!A.isCurrent(id)) return;
        renderPublic();
        pollTimer = setInterval(function () {
          if (!A.isCurrent(id)) { cleanup(); return; }
          if (document.hidden || busy) return;
          var el = document.activeElement;
          if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
          if (!activeId) return;
          syncDraftFromDom();
          fetchPublic(activeId).then(function () { if (A.isCurrent(id)) renderPublic(); }, function () {});
        }, 15000);
      }, function () {
        if (A.isCurrent(id)) A.app.innerHTML = '<section class="card"><p class="muted">通道数据加载失败，请刷新重试。</p></section>';
      });
  };
})();
