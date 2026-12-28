// 🎫 销毁债券 24h 自动抢领前端模块（挂载于 #/power 第三页签 & #/power/admin 站长后台）
// 支持双池：poolId=0 固定价销毁债券 (burnBondFixed · 蓝海低气价) | poolId=1 涡轮销毁债券 (burnBond · 高速装箱)
(function () {
  "use strict";

  var A = window.AIL;
  var DAI = "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14";
  var SEL = {
    allow: "0xdd62ed3e",
    approve: "0x095ea7b3",
    deposit: "0xb6b55f25",
    withdraw: "0x2e1a7d4d",
    cancelIntent: "0xd55f960d",
    claimProtocolFee: "0x7018ce3e",
    setFeeBps: "0x72c27b62",
    setPaused: "0x16c38b3c"
  };

  var POOL_CFG = {
    0: {
      id: 0, key: "fixed", icon: "🌊", name: "固定价销毁债券", badge: "蓝海低 Gas · 强烈推荐",
      addr: "0x3f403751975e1eb06d95901f7ff246513444e71f",
      desc: "整点约 4 秒抢空 · 散户失败率 88% · 赢家仅 12–220 gwei（成本仅约 0.25 DAI！）",
      presets: [
        { id: "f500",  gwei: 500,  winDai: 5,  totDai: 10, abortDai: 0.2, label: "稳健 500 gwei",  sub: "Gas 约 0.08 DAI · 单时封顶 5 DAI" },
        { id: "f1500", gwei: 1500, winDai: 10, totDai: 20, abortDai: 0.5, label: "推荐 1,500 gwei", sub: "Gas 约 0.25 DAI · 秒压全网对手" },
        { id: "f5000", gwei: 5000, winDai: 20, totDai: 40, abortDai: 1.0, label: "极速 5,000 gwei", sub: "Gas 约 0.80 DAI · 区块头排必抢" }
      ],
      defPreset: "f1500"
    },
    1: {
      id: 1, key: "bond", icon: "⚡", name: "涡轮销毁债券", badge: "高速装箱 · 防撞限额",
      addr: "0x11b10c9827c5b7071e96fcaa143b4e6e86b17c69",
      desc: "整点 <1 秒抢空 · 散户失败率 91% · 机器人 10万–60万 gwei · 链上装箱防回滚白烧",
      presets: [
        { id: "b15w", gwei: 150000, winDai: 60,  totDai: 120, abortDai: 2.0, label: "捡漏 15万 gwei", sub: "单笔 Gas 约 25 DAI · 缝隙装箱" },
        { id: "b35w", gwei: 350000, winDai: 120, totDai: 240, abortDai: 3.0, label: "推荐 35万 gwei", sub: "单笔 Gas 约 55 DAI · 稳进前排" },
        { id: "b60w", gwei: 600000, winDai: 200, totDai: 400, abortDai: 5.0, label: "冲刺 60万 gwei", sub: "单笔 Gas 约 95 DAI · 强压大户" }
      ],
      defPreset: "b35w"
    }
  };

  var DURATIONS = [
    { h: 1,   label: "1 小时",     sub: "仅抢下个整点" },
    { h: 24,  label: "24 小时",    sub: "推荐 · 自动跨时接力" },
    { h: 72,  label: "3 天 (72h)", sub: "省心长效托管" },
    { h: 168, label: "7 天 (168h)", sub: "最长自动周期" }
  ];

  var state = {
    pageId: 0,
    account: null,
    data: null,
    poolId: 0,
    presetByPool: { 0: "f1500", 1: "b35w" },
    durationH: 24,
    selectedIdx: { 0: null, 1: null }, // Set of selected depositIndex per pool
    depStr: "10",
    busy: false,
    sayMsg: "",
    sayKind: "",
    sayTx: "",
    clockOff: 0
  };

  function K() { return A.otcKit; }
  function T(s) { try { return window.AIL_LANG_T ? window.AIL_LANG_T(s) : s; } catch (e) { return s; } }
  function u(v) { return K().u256(v); }
  function bi(x) { try { return BigInt(x || "0"); } catch (e) { return 0n; } }
  function fmtN(n, d) {
    var v = Number(n || 0);
    return isFinite(v) ? v.toLocaleString("en-US", { minimumFractionDigits: d || 0, maximumFractionDigits: d === undefined ? 2 : d }) : "—";
  }
  function fmtGwei(g) {
    var n = Number(g || 0);
    if (!n) return "—";
    return n >= 10000 ? ((n / 10000).toFixed(1).replace(/\.0$/, "") + T("万 gwei")) : (n.toLocaleString("en-US") + " gwei");
  }
  function parseStrictDaiWei(raw) {
    var s = String(raw == null ? "" : raw).trim();
    if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,18})?$/.test(s)) return null;
    var clean = s.replace(/,/g, "").split(".");
    try { return BigInt(clean[0]) * 10n ** 18n + BigInt((clean[1] || "").padEnd(18, "0")); } catch (e) { return null; }
  }
  function curPool() { return POOL_CFG[state.poolId] || POOL_CFG[0]; }
  function curPreset() {
    var pc = curPool(), id = state.presetByPool[pc.id] || pc.defPreset;
    for (var i = 0; i < pc.presets.length; i++) if (pc.presets[i].id === id) return pc.presets[i];
    return pc.presets[1];
  }

  function say(msg, kind, tx) {
    state.sayMsg = msg || ""; state.sayKind = kind || ""; state.sayTx = tx || "";
    var el = document.getElementById("pwbc-say");
    if (!el) return;
    if (!state.sayMsg) { el.hidden = true; el.innerHTML = ""; return; }
    el.hidden = false;
    el.className = "pw-say" + (state.sayKind ? " " + state.sayKind : "");
    el.innerHTML = "<span>" + A.esc(state.sayMsg) + "</span>" +
      (state.sayTx ? ' <a class="pw-txa" href="#/scan/tx/' + A.esc(state.sayTx) + '">' + T("查看链上记录") + " →</a>" : "");
  }

  function updateTabSub() {
    var el = document.getElementById("pw-tab-bond-sub");
    if (!el || !state.data || !state.data.queues) return;
    var tot = Number(state.data.queues.fixed.count || 0) + Number(state.data.queues.bond.count || 0);
    el.textContent = tot > 0 ? ("24h · " + T("已拼") + " " + tot + " " + T("户")) : ("24h · " + T("整点抢领"));
  }

  function paintClock() {
    var el = document.getElementById("pwbc-clock");
    if (!el) return;
    var nowMs = Date.now() + state.clockOff;
    var nextHrMs = (Math.floor(nowMs / 3600000) + 1) * 3600000;
    var left = Math.max(0, nextHrMs - nowMs);
    var sec = Math.floor(left / 1000);
    var m = Math.floor(sec / 60), s = sec % 60, d = Math.floor((left % 1000) / 100);
    var pad = function (n) { return n < 10 ? "0" + n : String(n); };
    if (left <= 60000) {
      el.className = "pwb-clock hot";
      el.textContent = pad(s) + "." + d + "s";
    } else {
      el.className = "pwb-clock";
      el.textContent = pad(m) + ":" + pad(s);
    }
    var lab = document.getElementById("pwbc-clab");
    if (lab) {
      var bj = new Date(nextHrMs + 8 * 3600000);
      lab.textContent = T("距离下小时整点放额") + " · " + pad(bj.getUTCHours()) + ":00:00 (UTC+8)";
    }
  }

  function getSelectedArray(pid) {
    var set = state.selectedIdx[pid];
    if (!set) return [];
    return Array.from(set).sort(function (a, b) { return a - b; });
  }

  function syncDefaultSelection() {
    if (!state.data || !state.data.user) return;
    [0, 1].forEach(function (pid) {
      var key = pid === 0 ? "fixed" : "bond";
      var deps = (state.data.user[key] && state.data.user[key].deposits) || [];
      if (state.selectedIdx[pid] === null) {
        var s = new Set();
        deps.forEach(function (d) { if (d.eligible && s.size < 16) s.add(Number(d.index)); });
        state.selectedIdx[pid] = s;
      }
    });
  }

  function buildSignerHref() {
    var pc = curPool(), pre = curPreset();
    var idxs = getSelectedArray(pc.id);
    var nowSec = Math.floor((Date.now() + state.clockOff) / 1000);
    var nextOpen = (Math.floor(nowSec / 3600) + 1) * 3600;
    var validUntil = nextOpen + (state.durationH - 1) * 3600 + 300;
    var nonce = (state.data && state.data.user && state.data.user.nonce !== undefined) ? String(state.data.user.nonce) : "";
    var priceNow = (state.data && state.data.chain && state.data.chain.pools[pc.key]) ? Number(state.data.chain.pools[pc.key].priceDai || 0.13) : 0.13;
    var maxPrice = Math.max(0.25, Number((priceNow * 1.6).toFixed(4)));
    var feePct = (state.data && state.data.chain) ? (Number(state.data.chain.feeBps || 150) / 100).toString() : "1.5";
    var addr = state.account ? state.account.toLowerCase() : "";
    return "/bond7702-signer#poolId=" + pc.id +
      "&indices=" + encodeURIComponent(idxs.join(",")) +
      "&validUntil=" + validUntil +
      "&nonce=" + encodeURIComponent(nonce) +
      "&maxGwei=" + pre.gwei +
      "&maxWinCost=" + pre.winDai +
      "&maxTotalCost=" + pre.totDai +
      "&maxAbort=" + pre.abortDai +
      "&maxPrice=" + maxPrice +
      "&maxFeePct=" + encodeURIComponent(feePct) +
      (addr ? ("&addr=" + encodeURIComponent(addr)) : "");
  }

  function fetchData(silent) {
    var q = state.account ? ("?a=" + encodeURIComponent(state.account)) : "";
    return fetch("/api/bond-claim" + q, { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        if (!j || !j.ok) return state.data;
        if (j.serverNowMs) state.clockOff = j.serverNowMs - Date.now();
        state.data = j;
        syncDefaultSelection();
        updateTabSub();
        if (A.isCurrent(state.pageId)) {
          if (silent && document.getElementById("pwbc-qfixed")) {
            var qf = document.getElementById("pwbc-qfixed"), qb = document.getElementById("pwbc-qbond");
            if (qf) qf.textContent = T("已拼") + " " + j.queues.fixed.count + "/40 " + T("户");
            if (qb) qb.textContent = T("已拼") + " " + j.queues.bond.count + "/40 " + T("户");
          } else {
            paint();
          }
        }
        return j;
      }).catch(function () { return state.data; });
  }

  function paint() {
    var box = document.getElementById("pw-pane-bond");
    if (!box) return;
    var d = state.data;
    var pc = curPool(), pre = curPreset();
    var ch = d && d.chain;
    var pFixed = ch && ch.pools ? ch.pools.fixed : null;
    var pBond = ch && ch.pools ? ch.pools.bond : null;
    var pCur = pc.id === 0 ? pFixed : pBond;
    var stFixed = (d && d.stats && d.stats.pools && d.stats.pools.fixed) || { medWinGwei: 60, retailFailPct: 88, recommendedGwei: 1500, estGasDai: 0.25 };
    var stBond  = (d && d.stats && d.stats.pools && d.stats.pools.bond)  || { medWinGwei: 150000, retailFailPct: 91, recommendedGwei: 350000, estGasDai: 55 };
    var stCur = pc.id === 0 ? stFixed : stBond;
    var qFixed = (d && d.queues && d.queues.fixed) ? d.queues.fixed.count : 0;
    var qBond  = (d && d.queues && d.queues.bond)  ? d.queues.bond.count  : 0;
    var qCur = pc.id === 0 ? qFixed : qBond;
    var poolReady = !!(d && d.poolReady && d.poolAddr && d.delegateAddr);
    var priceDai = pCur ? Number(pCur.priceDai || 0.128) : 0.128;
    var remLgns = pCur ? Number(pCur.remainingLgns || 0) : 0;
    var capLgns = pCur ? Number(pCur.capLgns || 50000) : 50000;
    var usedPct = capLgns > 0 ? Math.min(100, Math.max(0, Math.round(((capLgns - remLgns) / capLgns) * 100))) : 0;
    var prevTa = document.getElementById("pwbc-ticket-inp");
    var savedTa = prevTa ? prevTa.value : "";

    // User deposits scan card
    var uInfo = d && d.user;
    var scanHtml = "";
    if (!state.account) {
      scanHtml = '<div class="pw-conn"><div class="pw-conn-t"><b>🔍 ' + T("一键扫描我的可领销毁债券") + '</b><p class="muted">' +
        T("连接钱包后自动扫描您在固定价与涡轮双池的全部债券编号、每笔可领 LGNS 数量与是否可装箱抢领。") +
        '</p></div><button type="button" class="pw-node-btn ghost" id="pwbc-conn-btn">' + T("连接钱包扫描") + '</button></div>';
    } else if (!uInfo) {
      scanHtml = '<p class="muted" style="margin:0">' + T("正在扫描链上销毁债券持仓…") + '</p>';
    } else {
      var pUser = uInfo[pc.key] || { count: 0, totalClaimableLgns: 0, deposits: [] };
      var deps = pUser.deposits || [];
      var selSet = state.selectedIdx[pc.id] || new Set();
      var selCount = 0, selLgns = 0;
      deps.forEach(function (it) { if (it.eligible && selSet.has(Number(it.index))) { selCount++; selLgns += Number(it.claimableLgns || 0); } });
      var estValDai = selLgns * priceDai;
      var estFeeDai = estValDai * (Number((ch && ch.feeBps) || 150) / 10000);

      var rows = deps.length
        ? deps.map(function (it) {
            var checked = it.eligible && selSet.has(Number(it.index));
            var badge = it.eligible
              ? ('<span class="pwbc-tag ok">✅ ' + T("可自动抢领") + '</span>')
              : (it.reason === "exceeds_hourly_cap"
                ? ('<span class="pwbc-tag bad">⚠️ ' + T("超 5 万单小时硬顶") + '</span>')
                : ('<span class="pwbc-tag muted">' + T("低于 50 LGNS 起抢") + '</span>'));
            return '<label class="pwbc-dep' + (checked ? " on" : "") + (!it.eligible ? " off" : "") + '">' +
              '<input type="checkbox" data-bc-idx="' + Number(it.index) + '"' + (checked ? " checked" : "") + (!it.eligible ? " disabled" : "") + '>' +
              '<div class="pwbc-dep-m"><b>#' + Number(it.index) + ' · ' + fmtN(it.claimableLgns, 2) + ' LGNS</b><small>≈ ' + fmtN(Number(it.claimableLgns) * priceDai, 2) + ' DAI</small></div>' +
              badge +
            '</label>';
          }).join("")
        : ('<div class="pwbc-empty">' + T("当前钱包在") + '「' + T(pc.name) + '」' + T("暂无可领债券（可点上方切换到另一债券池查看，或先在官方确认是否有待释放债券）。") + '</div>');

      scanHtml =
        '<div class="pw-sec-h"><b>🔍 ' + T("我的") + T(pc.name) + '（' + T("共") + ' ' + Number(pUser.count || 0) + ' ' + T("笔 · 可领") + ' ' + fmtN(pUser.totalClaimableLgns, 2) + ' LGNS）</b>' +
        '<button type="button" class="pw-wchk" id="pwbc-rescan">↻ ' + T("重新扫描") + '</button></div>' +
        '<div class="pwbc-deps">' + rows + '</div>' +
        '<div class="pwbc-sel-sum">' +
          '<span>' + T("已勾选") + ' <b>' + selCount + '</b> ' + T("笔 · 合计") + ' <b>' + fmtN(selLgns, 2) + ' LGNS</b>（≈ ' + fmtN(estValDai, 2) + ' DAI）</span>' +
          '<span>' + T("抢中预计 1.5% 服务费 ≈") + ' <b>' + fmtN(estFeeDai, 2) + ' DAI</b></span>' +
        '</div>' +
        '<div class="pw-ufoot"><span class="mono pw-addr">' + A.short(state.account) + ' · Nonce ' + Number(uInfo.nonce) + ' · ' + T("钱包 DAI ") + fmtN(uInfo.daiBalDai, 2) + '</span>' +
        '<span class="pw-lk">' + (uInfo.isCleanEoa ? ("✅ " + T("纯净 EOA")) : ("⚠️ " + T("当前已挂 7702 委托"))) + '</span></div>';
    }

    // Active ticket status card
    var myT = d && d.myTickets ? d.myTickets[pc.key] : null;
    var ticketHtml = "";
    if (myT && (myT.state === "queued" || myT.state === "active")) {
      var doneCnt = (myT.doneIndices || []).length, totCnt = (myT.depositIndices || []).length;
      ticketHtml = '<div class="pwb-queued"><b>✅ ' + T("已加入") + '「' + T(pc.name) + '」' + T("24h 自动抢领车队！") + '</b>' +
        '<p>' + T("进度：已完成") + ' <b>' + doneCnt + '/' + totCnt + '</b> ' + T("笔 · 累计实领") + ' <b>' + fmtN(myT.claimedLgnsTotal, 2) + ' LGNS</b> · ' + T("累计实扣") + ' <b>' + fmtN(myT.chargedDaiTotal, 2) + ' DAI</b> · ' + T("Gas 上限") + ' ' + fmtGwei(myT.maxGasPriceGwei) + '</p>' +
        (myT.lastNote ? ('<p>' + A.esc(myT.lastNote) + (myT.lastExecTx ? (' <a href="#/scan/tx/' + A.esc(myT.lastExecTx) + '">' + T("查看链上凭证") + ' →</a>') : '') + '</p>') : '') +
        '<div class="pwb-acts">' +
          '<button type="button" class="pw-node-btn ghost" id="pwbc-cancel-q">' + T("签名退出队列") + '</button>' +
          (myT.intentKey ? '<button type="button" class="pw-node-btn ghost" id="pwbc-chain-cancel">⛓️ ' + T("链上立即作废意图") + '</button>' : '') +
        '</div></div>';
    } else if (myT && (myT.state === "done" || myT.state === "expired")) {
      ticketHtml = '<div class="pwb-queued ok"><b>' + (myT.state === "done" ? ("🎉 " + T("本批债券已全部抢领完成！")) : ("ℹ️ " + T("本批授权周期已结束"))) + '</b>' +
        '<p>' + T("累计实领") + ' <b>' + fmtN(myT.claimedLgnsTotal, 2) + ' LGNS</b> · ' + T("累计实扣") + ' <b>' + fmtN(myT.chargedDaiTotal, 2) + ' DAI</b>' +
        (myT.lastExecTx ? (' · <a href="#/scan/tx/' + A.esc(myT.lastExecTx) + '">' + T("链上凭证") + ' →</a>') : '') + '</p></div>';
    }

    var presetHtml = pc.presets.map(function (p) {
      return '<button type="button" class="pwb-preset' + (p.id === pre.id ? " on" : "") + '" data-bc-pre="' + p.id + '">' +
        '<b>' + T(p.label) + '</b><small>' + A.esc(T(p.sub)) + '</small></button>';
    }).join("");

    var durHtml = DURATIONS.map(function (dr) {
      return '<button type="button" class="pwbc-dur' + (dr.h === state.durationH ? " on" : "") + '" data-bc-dur="' + dr.h + '">' +
        '<b>' + T(dr.label) + '</b><small>' + T(dr.sub) + '</small></button>';
    }).join("");

    var runs = (d && Array.isArray(d.recentRuns)) ? d.recentRuns : [];
    var runsHtml = runs.length
      ? '<div class="pwb-runs">' + runs.slice(0, 5).map(function (r) {
          var pn = Number(r.poolId) === 0 ? T("固定价") : T("涡轮债");
          return '<div class="pwb-run"><span>' + pn + ' · #' + Number(r.windowId) + '</span><span>' + T("实领") + ' <b>' + fmtN(r.claimedLgns || 0, 1) + ' LGNS</b></span><span>' + fmtGwei(r.gasPriceGwei) + '</span>' +
            (r.execTx ? '<a href="#/scan/tx/' + A.esc(r.execTx) + '">' + T("链上凭证") + ' →</a>' : '') + '</div>';
        }).join("") + '</div>'
      : '<p class="muted pwb-empty-run">' + T("暂无实盘整点抢领记录（首个整点成交后自动公示发车哈希与实领明细）。") + '</p>';

    var availDai = uInfo ? Number(uInfo.poolAvailableDai || 0) : 0;
    var resDai = uInfo ? Number(uInfo.poolReservedDai || 0) : 0;

    box.innerHTML =
      '<header class="pwb-hero pwbc-hero">' +
        '<div class="pwb-htop">' +
          '<div class="pw-hleft">' +
            '<span class="pwb-hico pwbc-hico" aria-hidden="true">🎫</span>' +
            '<div><h2>' + T("销毁债券 24h 自动抢领 · 零转币只进不出") + '</h2><p class="pw-hsub">' + T("每小时整点 (:00:00) 各放 50,000 LGNS · 链上装箱防回滚 · 仅成功收实耗 Gas + 1.5% · 未领到 0 扣费") + '</p></div>' +
          '</div>' +
          '<span class="pwb-npill ok">🛡️ ' + T("只进不出白名单合约") + '</span>' +
        '</div>' +

        '<div class="pwbc-pools">' +
          [0, 1].map(function (pid) {
            var cfg = POOL_CFG[pid], on = pid === pc.id;
            var qn = pid === 0 ? qFixed : qBond;
            var st = pid === 0 ? stFixed : stBond;
            return '<button type="button" class="pwbc-pcard' + (on ? " on" : "") + '" data-bc-pool="' + pid + '">' +
              '<div class="pwbc-ptop"><b>' + cfg.icon + ' ' + T(cfg.name) + '</b><em>' + T(cfg.badge) + '</em></div>' +
              '<p>' + T(cfg.desc) + '</p>' +
              '<div class="pwbc-pfoot"><span id="pwbc-q' + cfg.key + '">' + T("已拼") + ' ' + qn + '/40 ' + T("户") + '</span><span>' + T("参考气价") + ' ' + fmtGwei(st.recommendedGwei) + '</span></div>' +
            '</button>';
          }).join("") +
        '</div>' +

        '<div class="pwb-cd">' +
          '<div class="pwb-clab" id="pwbc-clab">' + T("距离下小时整点放额 · :00:00 (UTC+8)") + '</div>' +
          '<div class="pwb-clock" id="pwbc-clock">--:--</div>' +
          '<div class="pwb-csub">' + T("每小时准点放 50,000 LGNS（约 $6,400 DAI）· 签一次最长自动接力 7 天 · 领完自动解绑") + '</div>' +
        '</div>' +

        '<div class="pw-bar-wrap">' +
          '<div class="pw-bar pwb-bar"><i style="transform:scaleX(' + (usedPct / 100).toFixed(4) + ')"></i></div>' +
          '<div class="pwb-kpis">' +
            '<div class="pwb-kpi"><span>' + T("本小时剩余额度") + '</span><b>' + fmtN(remLgns, 1) + ' LGNS</b></div>' +
            '<div class="pwb-kpi pwb-kpi-hi"><span>' + T("当前本池排队") + '</span><b>' + qCur + ' / 40 ' + T("户") + '</b></div>' +
            '<div class="pwb-kpi"><span>' + T("散户盲点失败率") + '</span><b>' + fmtN(stCur.retailFailPct, 1) + '%</b></div>' +
            '<div class="pwb-kpi"><span>' + T("当前 LGNS 价") + '</span><b>$' + fmtN(priceDai, 4) + '</b></div>' +
          '</div>' +
        '</div>' +
      '</header>' +

      '<section class="u2d-card pw-card" id="pwbc-scan-sec">' + scanHtml + '</section>' +

      '<section class="u2d-card pw-card pwb-steps">' +
        '<div class="pwb-step">' +
          '<div class="pwb-shd"><span class="pwb-snum">' + T("第一步") + '</span><b>' + T("选定自动接力周期与气价上限，存入可随时秒提的 DAI 押金") + '</b></div>' +
          '<p class="pwb-sd">' + T("仅在真正帮您把 LGNS 领进您钱包时，按实耗 Gas + 实领 LGNS 价值的 1.5% 结账（严格不超过封顶，双源价格防操纵）；装箱跳过或未领到严格 0 扣费！未预留押金 24×7 随时秒提。") + '</p>' +
          '<div class="pwbc-durs">' + durHtml + '</div>' +
          '<div class="pwb-presets">' + presetHtml + '</div>' +
          '<div class="pwb-dep-row">' +
            '<div class="pwb-bal-pill"><span>' + T("池内可用押金（预留") + ' ' + fmtN(resDai, 2) + ' DAI）</span><b>' + fmtN(availDai, 2) + ' DAI</b></div>' +
            '<div class="u2d-box pw-inp-box pwb-dinp"><input id="pwbc-dep-amt" type="text" inputmode="decimal" autocomplete="off" value="' + A.esc(state.depStr) + '" placeholder="' + T("建议") + ' ' + pre.winDai + '"><span class="pw-unit">DAI</span></div>' +
          '</div>' +
          '<div class="pwb-acts">' +
            '<button type="button" class="pwb-cta" id="pwbc-dep-btn"' + (poolReady && !state.busy ? "" : " disabled") + '>🔓 ' + T("存入 DAI 押金（未预留余额随时秒提）") + '</button>' +
            (poolReady && availDai > 0 ? '<button type="button" class="pw-node-btn ghost" id="pwbc-wd-btn">💸 ' + T("提取全部可用") + ' ' + fmtN(availDai, 2) + ' DAI</button>' : '') +
          '</div>' +
        '</div>' +

        '<div class="pwb-step">' +
          '<div class="pwb-shd"><span class="pwb-snum">' + T("第二步") + '</span><b>' + T("打开独立断网签名页，生成「只进不出授权码」入队") + '</b></div>' +
          '<div class="pwb-auto-pill">🛡️ ' + T("最高安全级别：白名单委托合约（") + (d && d.delegateAddr ? A.short(d.delegateAddr) : "0x3531…36C9") + T("）无任何 transfer / approve / burn 代码，只进不出，绝不可能转走您钱包里 1 分钱！") + '</div>' +
          '<ol class="pwb-mini3">' +
            '<li><b>' + T("在上方勾选要抢领的债券，点下方按钮打开断网签名页：") + '</b>' + T("债券编号、目标池、接力有效期与封顶参数已自动填好。") + '</li>' +
            '<li><b>' + T("开飞行模式断网 → 贴私钥生成并复制：") + '</b>' + T("生成瞬间本地立即清零销毁私钥，仅输出不含私钥的授权码。") + '</li>' +
            '<li><b>' + T("关飞行模式回本页粘贴提交：") + '</b>' + T("每个整点 (:00:00) 新加坡私有节点自动装箱抢领，全部领完或到期自动解绑。") + '</li>' +
          '</ol>' +
          '<div class="pwb-acts">' +
            '<a class="pwb-cta pwb-cta-link" id="pwbc-open-signer" href="' + A.esc(buildSignerHref()) + '" target="_blank" rel="noopener">🔐 ' + T("一键打开断网签名页（参数已自动填好 · 物理禁网）") + '</a>' +
          '</div>' +
          ticketHtml +
          '<div class="pwb-ta-hd"><span>' + T("粘贴不含私钥的授权码入队") + '</span><button type="button" class="pwb-paste-btn" id="pwbc-paste-ticket">📋 ' + T("一键粘贴授权码") + '</button></div>' +
          '<textarea id="pwbc-ticket-inp" class="pwb-ta" rows="3" spellcheck="false" placeholder="' + T("在此粘贴独立断网签名页复制出来的授权码（误贴私钥将被浏览器本地立即拦截）") + '">' + A.esc(savedTa) + '</textarea>' +
          '<button type="button" class="pwb-cta" id="pwbc-submit-ticket"' + (poolReady && !state.busy ? "" : " disabled") + '>✅ ' + T("核验授权码并加入 24h 自动抢领车队") + '</button>' +
          '<div class="pwb-meta-bar">' +
            '<span>Pool: <a class="mono" href="#/scan/address/' + A.esc((d && d.poolAddr) || "") + '">' + A.short((d && d.poolAddr) || "") + '</a> · Delegate: <a class="mono" href="#/scan/address/' + A.esc((d && d.delegateAddr) || "") + '">' + A.short((d && d.delegateAddr) || "") + '</a></span>' +
            '<span class="mono">Signer SHA256: ' + A.esc(((d && d.signerSha256) || "").slice(0, 16)) + '…</span>' +
          '</div>' +
        '</div>' +

        '<div class="pwb-step">' +
          '<div class="pwb-shd"><span class="pwb-snum">' + T("第三步") + '</span><b>' + T("每小时整点自动装箱抢领、自动解绑与实盘记录") + '</b></div>' +
          '<p class="pwb-sd">' + T("每小时 :59:15 自动以 12 gwei 预绑并锁单，:00:00 零毫秒发 68 字节装箱交易直抢 50,000 LGNS 额度；全部勾选债券领完或到期后自动广播解绑恢复纯净 EOA。") + '</p>' +
          runsHtml +
          '<div class="pwb-acts"><button type="button" class="pwb-cta sec" id="pwbc-check-eoa">🔍 ' + T("一键检查钱包 EOA 纯净度") + '</button></div>' +
        '</div>' +
        '<div class="pw-say" id="pwbc-say" hidden></div>' +
      '</section>' +

      '<section class="u2d-card pw-card pwb-risk">' +
        '<div class="pwb-rhd"><b>⚠️ ' + T("风险披露与透明规则说明（参与前必读）") + '</b></div>' +
        '<ol class="pwb-rlist">' +
          '<li><b>' + T("费用透明（0 领到 0 服务费，绝不超封顶）：") + '</b>' + T("仅在链上真实将 LGNS 领进您的钱包时，按实耗 Gas + 实领 LGNS 估值（官方价与 LGNS/DAI 深池交叉校验取较低价）的 1.5% 结算，严格不超过您的签名封顶；装箱因剩余额度不足被跳过严格 0 扣费；满额早退仅按签名上限（默认 0.2–5 DAI，可签 0）极低均摊且 0% 服务费。") + '</li>' +
          '<li><b>' + T("单笔超 50,000 LGNS 无法代领说明：") + '</b>' + T("官方销毁债券合约每小时全局限额 50,000 LGNS 且无单笔分拆领取接口，单笔可领金额大于 50,000 LGNS 的债券链上会必然回滚，本页已自动标红屏蔽，切勿白烧 Gas。") + '</li>' +
          '<li><b>' + T("同一钱包与 11:59 销毁拼车互斥及委托注意事项：") + '</b>' + T("EIP-7702 同一钱包同一时刻仅可绑定 1 个委托合约，请勿用同一钱包同时参加 11:59 销毁拼车与 24h 抢销毁债券；在全部领完并解绑恢复纯净 EOA 前，请勿用该钱包发起其他交易（防 Nonce 变动）或接收 ERC-721/1155 NFT。") + '</li>' +
          '<li><b>' + T("随时可链上取消与提现保障：") + '</b>' + T("未预留的 DAI 押金 24×7 随时可全额秒提；即使服务器离线，您也可以直接链上调用 cancelIntent 作废授权，任何超时未结算批次在 5 分钟后自动零扣费解锁，资金永不锁死。") + '</li>' +
        '</ol>' +
      '</section>';

    paintClock();
    if (state.sayMsg) say(state.sayMsg, state.sayKind, state.sayTx);
  }

  function doDeposit() {
    if (state.busy || !state.data || !state.data.poolReady) return;
    var amtWei = parseStrictDaiWei(state.depStr);
    if (!amtWei || amtWei <= 0n) { say(T("请输入有效的 DAI 存款金额"), "bad"); return; }
    state.busy = true; say(T("正在检查 DAI 授权并存入销毁债券抢领池…"), "");
    var poolAddr = state.data.poolAddr;
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      var a = String(K().account() || "").toLowerCase();
      if (a) state.account = a;
      return K().allowance(DAI, state.account, poolAddr).then(function (al) {
        if (al >= amtWei) return;
        say(T("第 1/2 步：请先在钱包确认授权 DAI 给销毁债券抢领池…"), "");
        return K().send(DAI, SEL.approve + u(poolAddr) + u(amtWei), function (m) { say(m, ""); }, T("授权 DAI 给销毁债券抢领池"));
      });
    }).then(function () {
      say(T("第 2/2 步：请在钱包确认存入 DAI 押金（随时可提）…"), "");
      return K().send(poolAddr, SEL.deposit + u(amtWei), function (m) { say(m, ""); }, T("存入销毁债券抢领池 DAI 押金"));
    }).then(function (h) {
      state.busy = false;
      say("🎉 " + T("DAI 押金已存入！请继续第二步打开断网签名页生成授权码入队。"), "ok", h || "");
      fetchData(false);
    }).catch(function (e) {
      state.busy = false;
      say(K().niceError(e), "bad");
      paint();
    });
  }

  function doWithdraw() {
    if (state.busy || !state.data || !state.data.poolReady || !state.data.user) return;
    var availWei = bi(state.data.user.poolAvailableWei);
    if (availWei <= 0n) { say(T("当前无可提可用余额"), "bad"); return; }
    state.busy = true; say(T("正在提取全部可用 DAI 押金…"), "");
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      return K().send(state.data.poolAddr, SEL.withdraw + u(availWei), function (m) { say(m, ""); }, T("提取销毁债券池可用 DAI 押金"));
    }).then(function (h) {
      state.busy = false;
      say("✅ " + T("已全额提取可用 DAI 押金回您的钱包！"), "ok", h || "");
      fetchData(false);
    }).catch(function (e) {
      state.busy = false;
      say(K().niceError(e), "bad");
      paint();
    });
  }

  function doSubmitTicket() {
    if (state.busy || !state.data || !state.data.poolReady) return;
    var ta = document.getElementById("pwbc-ticket-inp");
    var raw = ta ? ta.value.trim() : "";
    if (!raw) { say(T("请先在离线签名页生成授权码并粘贴到上方输入框"), "bad"); return; }
    if (/^\s*(0x)?[0-9a-fA-F]{64}\s*$/.test(raw) || /"(?:privateKey|privKey|mnemonic|seedPhrase|secretKey)"\s*:/i.test(raw)) {
      say("🛑 " + T("安全拦截：检测到您可能误粘贴了私钥或助记词！已立即在本地清空拦截。"), "bad");
      if (ta) ta.value = "";
      return;
    }
    var obj;
    try { obj = JSON.parse(raw); } catch (e) { say(T("授权码 JSON 格式有误，请完整复制签名页输出内容"), "bad"); return; }
    state.busy = true; say(T("正在服务端三重验签并校验勾选债券可领额度…"), "");
    fetch("/api/bond-claim", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "submit", ticket: obj })
    }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (res) {
        state.busy = false;
        if (!res.ok || !res.j || !res.j.ok) {
          say("❌ " + ((res.j && res.j.error) || T("入队校验失败")), "bad");
          return;
        }
        if (ta) ta.value = "";
        say("🎉 " + T("三重验签通过！您已加入 24h 整点自动抢领车队（当前本池") + " " + res.j.queueCount + " " + T("户），下个整点自动装箱发车！"), "ok");
        fetchData(false);
      }).catch(function (e) {
        state.busy = false;
        say(T("网络请求失败：") + String((e && e.message) || e), "bad");
      });
  }

  function doCancelQueue() {
    var pc = curPool();
    var myT = state.data && state.data.myTickets ? state.data.myTickets[pc.key] : null;
    if (state.busy || !state.account || !myT) return;
    var msg = "AiLGNS 退出销毁债券抢领队列\n地址：" + state.account + "\n池子：" + pc.id + "\n意图：" + myT.intentKey;
    var eth = A.wallet && A.wallet.get ? A.wallet.get() : window.ethereum;
    if (!eth) { say(T("未检测到钱包"), "bad"); return; }
    state.busy = true; say(T("请在钱包确认签名退出抢领队列…"), "");
    var hexMsg = "0x" + Array.prototype.map.call(new TextEncoder().encode(msg), function (b) { return b.toString(16).padStart(2, "0"); }).join("");
    A.wallets.ask(eth, { method: "personal_sign", params: [hexMsg, state.account] }).then(function (sig) {
      return fetch("/api/bond-claim", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "cancel", user: state.account, poolId: pc.id, sig: String(sig) })
      }).then(function (r) { return r.json(); });
    }).then(function (j) {
      state.busy = false;
      if (j && j.ok) { say("✅ " + T("已退出抢领队列，池内可用 DAI 押金随时可一键提现。"), "ok"); fetchData(false); }
      else say("❌ " + ((j && j.error) || T("退出失败")), "bad");
    }).catch(function (e) { state.busy = false; say(K().niceError(e), "bad"); });
  }

  function doChainCancel() {
    var pc = curPool();
    var myT = state.data && state.data.myTickets ? state.data.myTickets[pc.key] : null;
    if (state.busy || !state.data || !myT || !myT.intentKey) return;
    state.busy = true; say(T("正在发起链上永久作废意图交易 (cancelIntent)…"), "");
    try { K().useMarket("ailgns"); } catch (e) {}
    K().ready().then(function () {
      return K().send(state.data.poolAddr, SEL.cancelIntent + myT.intentKey.slice(2).padStart(64, "0"), function (m) { say(m, ""); }, T("链上永久作废销毁债券抢领意图"));
    }).then(function (h) {
      state.busy = false;
      say("✅ " + T("已在链上永久作废该授权意图！"), "ok", h || "");
      fetchData(false);
    }).catch(function (e) { state.busy = false; say(K().niceError(e), "bad"); });
  }

  function bindPaneEvents(pane) {
    if (!pane || pane.dataset.bcBound) return;
    pane.dataset.bcBound = "1";
    pane.addEventListener("input", function (e) {
      if (e.target && e.target.id === "pwbc-dep-amt") state.depStr = e.target.value;
    });
    pane.addEventListener("change", function (e) {
      if (e.target && e.target.hasAttribute("data-bc-idx")) {
        var idx = Number(e.target.getAttribute("data-bc-idx"));
        if (!state.selectedIdx[state.poolId]) state.selectedIdx[state.poolId] = new Set();
        if (e.target.checked) state.selectedIdx[state.poolId].add(idx);
        else state.selectedIdx[state.poolId].delete(idx);
        paint();
      }
    });
    pane.addEventListener("click", function (e) {
      var pb = e.target.closest("[data-bc-pool]");
      if (pb) {
        state.poolId = Number(pb.getAttribute("data-bc-pool")) === 1 ? 1 : 0;
        state.depStr = String(curPreset().winDai);
        paint();
        return;
      }
      var pr = e.target.closest("[data-bc-pre]");
      if (pr) {
        state.presetByPool[state.poolId] = pr.getAttribute("data-bc-pre");
        state.depStr = String(curPreset().winDai);
        paint();
        return;
      }
      var dr = e.target.closest("[data-bc-dur]");
      if (dr) {
        state.durationH = Number(dr.getAttribute("data-bc-dur")) || 24;
        paint();
        return;
      }
      if (e.target.closest("#pwbc-conn-btn")) {
        K().connect().then(function (a) { if (a) { state.account = String(a).toLowerCase(); state.selectedIdx = { 0: null, 1: null }; fetchData(false); } }).catch(function (err) { say(K().niceError(err), "bad"); });
        return;
      }
      if (e.target.closest("#pwbc-rescan")) { state.selectedIdx[state.poolId] = null; fetchData(false); return; }
      if (e.target.closest("#pwbc-dep-btn")) { doDeposit(); return; }
      if (e.target.closest("#pwbc-wd-btn")) { doWithdraw(); return; }
      if (e.target.closest("#pwbc-submit-ticket")) { doSubmitTicket(); return; }
      if (e.target.closest("#pwbc-cancel-q")) { doCancelQueue(); return; }
      if (e.target.closest("#pwbc-chain-cancel")) { doChainCancel(); return; }
      if (e.target.closest("#pwbc-check-eoa")) {
        if (!state.account) { say(T("请先连接钱包再核验 EOA 纯净度"), "bad"); return; }
        say(T("正在查询链上 eth_getCode 核验钱包纯净度…"), "");
        fetchData(false).then(function (j) {
          if (j && j.user && j.user.isCleanEoa) say("✅ " + T("链上实测通过：eth_getCode == 0x，当前为 100% 纯净 EOA！"), "ok");
          else if (j && j.user) say("⚠️ " + T("当前钱包仍挂有 7702 委托代码，若已领完等待约 1 分钟自动解绑，或确认是否仍在自动接力周期内。"), "warn");
        });
        return;
      }
      if (e.target.closest("#pwbc-open-signer")) {
        if (!state.account) {
          e.preventDefault();
          say(T("请先连接钱包扫描您的销毁债券后再打开签名页！"), "bad");
          return;
        }
        var sel = getSelectedArray(state.poolId);
        if (!sel.length) {
          e.preventDefault();
          say(T("请先在上方至少勾选 1 笔可领销毁债券（50~50,000 LGNS）！"), "bad");
          return;
        }
        e.target.closest("#pwbc-open-signer").setAttribute("href", buildSignerHref());
        return;
      }
      if (e.target.closest("#pwbc-paste-ticket")) {
        var ta = document.getElementById("pwbc-ticket-inp");
        if (navigator.clipboard && navigator.clipboard.readText) {
          navigator.clipboard.readText().then(function (t) {
            if (t && ta) { ta.value = t.trim(); say("✅ " + T("已粘贴授权码！直接点下方按钮核验入队即可。"), "ok"); }
            else say(T("剪贴板为空，请先在签名页点复制授权码。"), "bad");
          }).catch(function () { if (ta) ta.focus(); say(T("请直接长按下方输入框粘贴。"), ""); });
        } else { if (ta) ta.focus(); }
      }
    });
  }

  A.bondClaimUI = {
    init: function (pageId, acct) {
      state.pageId = pageId;
      state.account = acct || null;
      state.selectedIdx = { 0: null, 1: null };
      state.busy = false; state.sayMsg = ""; state.sayKind = ""; state.sayTx = "";
      var pane = document.getElementById("pw-pane-bond");
      bindPaneEvents(pane);
      paint();
      fetchData(false);
    },
    setAccount: function (acct) {
      state.account = acct || null;
      state.selectedIdx = { 0: null, 1: null };
      fetchData(false);
    },
    tick: function () { paintClock(); },
    refreshSilent: function () { fetchData(true); },
    onActivate: function () { paint(); fetchData(false); },
    renderAdminCard: function (container, adminKey) {
      if (!container || !adminKey) return;
      fetch("/api/bond-claim?admin=panel", { cache: "no-store", headers: { "x-key": adminKey } })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) {
          if (!d || !d.ok || !container) return;
          var p = d.pool || {}, qf = (d.queues && d.queues.fixed) || [], qb = (d.queues && d.queues.bond) || [];
          var hb = d.hb || null;
          var hbAge = hb && hb.ts ? Math.max(0, Math.round((Date.now() - Number(hb.ts)) / 1000)) : -1;
          var hbTxt = !hb ? "⏳ 待守护进程首次心跳" : (hbAge <= 300 ? ("🟢 24h 债券引擎在线（" + hbAge + "秒前 · " + (hb.dryRun ? "演练" : "实盘") + "）") : ("🔴 心跳超时 " + hbAge + " 秒"));
          container.innerHTML =
            '<section class="u2d-card pw-card" style="margin-top:14px">' +
              '<div class="pwb-adm-hd"><div><b>🎫 24h 销毁债券自动抢领池 · 监控总览</b><p class="muted">' + A.esc(hbTxt) + '</p></div>' +
              '<a class="pw-node-btn ghost" href="#/power?tab=bond">打开客户页 →</a></div>' +
              '<div class="pwb-adm-kpis" style="margin-top:10px">' +
                '<div class="u2d-card pw-card pwb-akpi"><span class="pwb-ak-l">⛽ 债券独立热中继余额</span><b class="pwb-ak-v">' + (p.relayerDai !== undefined ? fmtN(p.relayerDai, 2) + " DAI" : "—") + '</b><p class="pwb-ak-s mono">' + A.esc(p.relayer || "") + '</p></div>' +
                '<div class="u2d-card pw-card pwb-akpi"><span class="pwb-ak-l">💰 1.5% 平台可提收益</span><b class="pwb-ak-v ok-txt">' + (p.protocolFeeCreditDai !== undefined ? fmtN(p.protocolFeeCreditDai, 4) + " DAI" : "—") + '</b><p class="pwb-ak-s">客户托管押金：' + (p.totalUserBalancesDai !== undefined ? fmtN(p.totalUserBalancesDai, 2) + " DAI" : "—") + ' · ' + (p.invariantOk ? "✅ 守恒" : "—") + '</p></div>' +
              '</div>' +
              '<div class="pwb-adm-hstats" style="margin-top:10px">' +
                '<span>🌊 固定价排队：<b>' + qf.length + '/40 户</b></span>' +
                '<span>⚡ 涡轮债排队：<b>' + qb.length + '/40 户</b></span>' +
                '<span>主池：<a class="mono" href="#/scan/address/' + A.esc(d.poolAddr || "") + '">' + A.short(d.poolAddr || "") + '</a></span>' +
                '<span>7702 委托：<a class="mono" href="#/scan/address/' + A.esc(d.delegateAddr || "") + '">' + A.short(d.delegateAddr || "") + '</a></span>' +
              '</div>' +
            '</section>';
        }).catch(function () {});
    }
  };
})();
