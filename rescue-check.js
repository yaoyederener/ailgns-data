// 🛡️ 资产抢回 · 7702 反黑客护盾（#/rescue-check · 抢不到不收费）
// 严守零私钥铁律：免连钱包免签名、绝不索要私钥或助记词，所有输入先本地拦截疑似私钥/助记词
(function () {
  "use strict";
  var A = window.AIL;
  var ADDR_RE = /^0x[0-9a-fA-F]{40}$/;
  var ZERO_ADDR = "0x0000000000000000000000000000000000000000";
  var GROUP_LINK = "https://m.debox.pro/group?id=pnydd9dc&code=xh7jo4gp";
  var GROUP_QR_SRC = "icons/otc-group2-qr.png?v=2";
  var CS_QR_SRC = "icons/juzhang-cs-qr.jpg?v=1";
  var CS_ID = "@juzhang";
  var RAW_HEX64_RE = /(?:^|[^0-9a-fA-F])(?:0x)?[0-9a-fA-F]{64}(?![0-9a-fA-F])/;
  var WIF_KEY_RE = /\b[5KL][1-9A-HJ-NP-Za-km-z]{50,51}\b/;
  var KEYSTORE_RE = /"crypto"|"ciphertext"|"cipherparams"|"kdfparams"/i;
  var EN_WORDS_RE = /\b(?:(?:\d{1,2}[.)]\s*)?[a-z]{3,10}(?:[\s,;|/]+|$)){12,}/i;
  var SECRET_HINT_RE = /(私钥|助记词|恢复短语|mnemonic|private\s*key|seed\s*phrase|keystore)/i;

  var S = {
    rid: 0,
    trust: null,
    rules: { minDai: 500, splitClientPct: 70, splitPlatformPct: 30, gasFirst: true },
    victimInput: "",
    editAddrOpen: false,
    diagBusy: false,
    diagErr: "",
    diag: null,
    elig: null,
    safeClient: "",
    contact: "",
    note: "",
    applyBusy: false,
    applyErr: "",
    applyReqId: "",
    receipt: null,
    diagSeq: 0,
    applySeq: 0
  };

  function esc(s) {
    return String(s === undefined || s === null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }

  function hasLocalSecret(raw) {
    var s = String(raw || "");
    if (!s) return false;
    if (RAW_HEX64_RE.test(s)) return true;
    if (WIF_KEY_RE.test(s)) return true;
    if (KEYSTORE_RE.test(s) && s.indexOf("{") >= 0) return true;
    if (EN_WORDS_RE.test(s)) return true;
    if (SECRET_HINT_RE.test(s) && (/[0-9a-f]{32,}/i.test(s) || /(?:[\u4e00-\u9fff][\s,，]+){8,}/.test(s))) return true;
    return false;
  }

  function fmtN(v, dp) {
    if (v === null || v === undefined || !isFinite(Number(v))) return "—";
    var n = Number(v);
    var d = dp === undefined ? 2 : dp;
    try {
      return n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
    } catch (e) {
      return n.toFixed(d);
    }
  }

  function shortAddr(a) {
    var s = String(a || "");
    return s.length > 14 ? (s.slice(0, 6) + "…" + s.slice(-4)) : s;
  }

  function fmtDur(sec) {
    sec = Math.max(0, Math.floor(Number(sec) || 0));
    if (!sec) return "已可领取";
    var d = Math.floor(sec / 86400);
    var h = Math.floor((sec % 86400) / 3600);
    var m = Math.floor((sec % 3600) / 60);
    if (d > 0) return d + " 天 " + h + " 时";
    if (h > 0) return h + " 小时";
    return Math.max(1, m) + " 分钟";
  }

  function randReqId() {
    try {
      if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
        return "rck_" + crypto.randomUUID().replace(/-/g, "").slice(0, 28);
      }
    } catch (e) {}
    return "rck_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }

  function isValidAddr(v) {
    var s = String(v || "").trim();
    return ADDR_RE.test(s) && s.toLowerCase() !== ZERO_ADDR;
  }

  function renderTrustBarHtml() {
    var t = S.trust;
    var r = S.rules || { minDai: 500, splitClientPct: 70, splitPlatformPct: 30 };
    var guardHtml = '<span class="rck-trust-v">—</span><span class="rck-trust-s">正在同步链上守护状态</span>';
    if (t) {
      if (t.guardOnline === true) {
        guardHtml = '<span class="rck-trust-v is-ok">● 极速护盾在线</span><span class="rck-trust-s">Anubis 链 7702 同块拦截运行中</span>';
      } else if (t.guardOnline === false) {
        guardHtml = '<span class="rck-trust-v is-warn">● 守护维护同步中</span><span class="rck-trust-s">不影响提交免费诊断与排队</span>';
      } else {
        guardHtml = '<span class="rck-trust-v">● 链上直读就绪</span><span class="rck-trust-s">Anubis 主网实时诊断</span>';
      }
    }

    var queueCountTxt = (t && t.pendingLeads !== null && t.pendingLeads !== undefined && isFinite(Number(t.pendingLeads)))
      ? (Number(t.pendingLeads) > 0 ? ("当前待审 " + Number(t.pendingLeads) + " 户") : "当前队列畅通，审核快")
      : "按预计可追回估值优先排期";

    return '<div class="rck-trust-bar">' +
      '<div class="rck-trust-item">' +
        '<span class="rck-trust-k">批量抢回门槛</span>' +
        '<span class="rck-trust-v">满 ' + fmtN(r.minDai, 0) + ' <small>DAI</small></span>' +
        '<span class="rck-trust-s">抢不到不收费 · ' + esc(queueCountTxt) + '</span>' +
      '</div>' +
      '<div class="rck-trust-item">' +
        '<span class="rck-trust-k">成功后分账</span>' +
        '<span class="rck-trust-v">' + Number(r.splitClientPct) + '% <small>/ ' + Number(r.splitPlatformPct) + '%</small></span>' +
        '<span class="rck-trust-s">先扣实耗链上 Gas · 净额直达安全地址</span>' +
      '</div>' +
      '<div class="rck-trust-item">' +
        '<span class="rck-trust-k">7702 极速护盾</span>' +
        guardHtml +
      '</div>' +
    '</div>';
  }

  function renderHeroHtml(hasRes) {
    var showForm = !hasRes || S.editAddrOpen;
    var curAddr = S.diag ? S.diag.victim : S.victimInput;
    var compactRowHtml = hasRes
      ? '<div class="rck-compact-bar">' +
          '<div class="rck-compact-addr"><img class="rck-chain-ic" src="icons/tokens/chain-anubis.png" alt="Anubis"><span class="rck-muted-sm">诊断地址</span><b class="rck-nowrap">' + esc(shortAddr(curAddr)) + '</b></div>' +
          '<button type="button" id="rck-toggle-edit" class="rck-btn-sec rck-btn-sm"' + (S.applyBusy ? " disabled" : "") + '>' + (S.editAddrOpen ? "收起" : "更换地址") + '</button>' +
        '</div>'
      : "";

    var formHtml = '<form id="rck-diag-form" class="rck-q-row' + (hasRes && !S.editAddrOpen ? " is-mob-fold" : "") + '" autocomplete="off">' +
      '<input id="rck-victim-in" class="rck-inp" type="text" placeholder="粘贴 0x 开头的被盗钱包地址" value="' + esc(S.victimInput) + '" spellcheck="false" autocomplete="off" aria-label="被盗钱包地址">' +
      '<button type="submit" id="rck-diag-btn" class="' + (hasRes ? "rck-btn-sec rck-rediag-btn" : "rck-cta") + '"' + (S.diagBusy || S.applyBusy ? " disabled" : "") + '>' + (S.diagBusy ? "链上扫描中…" : (hasRes ? "重新诊断" : "一键免费链上诊断")) + '</button>' +
    '</form>';

    return '<section class="rck-card rck-hero">' +
      '<div class="rck-hero-top">' +
        '<div class="rck-eyebrow">' +
          '<img class="rck-chain-ic" src="icons/tokens/chain-anubis.png" alt="Anubis">' +
          '<span>资产抢回 · 7702 反黑客护盾</span>' +
        '</div>' +
        '<div class="rck-guard-strip" role="note">' +
          '<span class="rck-pill is-red">🚫 绝不索要私钥或助记词</span>' +
          '<span class="rck-pill is-ok">✓ 无需连接钱包或签名</span>' +
        '</div>' +
      '</div>' +
      (hasRes
        ? compactRowHtml
        : ('<h1 class="rck-h1">钱包被盗，能追回多少？</h1>' +
           '<p class="rck-lead">粘贴被盗钱包地址，查询恶意委托与资产估值，达标即可申请批量抢回。</p>')) +
      (showForm || hasRes ? formHtml : "") +
      (S.diagErr ? '<div class="rck-alert is-bad" role="alert">' + esc(S.diagErr) + '</div>' : "") +
      (hasRes ? "" : renderTrustBarHtml()) +
    '</section>';
  }

  function renderResultHtml() {
    if (!S.diag) return "";
    var d = S.diag;
    var el = S.elig || { eligible: false, status: "below", minDai: S.rules.minDai || 500, queueState: "none" };
    var c = d.code || {};
    var tb = d.turbine || {};
    var og = d.origin || {};
    var sp = d.spot || {};
    var val = d.valuation || {};

    var bannerCls = "is-ok";
    var bannerTitle = "✅ 未见恶意 7702 委托（普通钱包）";
    var bannerSubHtml = "未检测到扫币委托合约；若私钥或助记词已泄露，解锁资产仍存在被盗风险。";
    if (c.kind === "MALICIOUS_7702") {
      bannerCls = "is-bad";
      bannerTitle = "☠️ 检测到 7702 恶意扫币委托";
      bannerSubHtml = '黑客已绑定自动拦截合约 <span class="rck-nowrap">(' + esc(shortAddr(c.delegate)) + ')</span>，常规手动操作极难抢过。';
    } else if (c.kind === "UNKNOWN_7702") {
      bannerCls = "is-warn";
      bannerTitle = "⚠️ 检测到未知 7702 委托合约";
      bannerSubHtml = '该钱包委托给了未知合约 <span class="rck-nowrap">(' + esc(shortAddr(c.delegate)) + ')</span>，请勿继续转入新资金。';
    } else if (c.kind === "RESCUE_V4_7702") {
      bannerCls = "is-ok";
      bannerTitle = "🛡️ 已挂载本站官方 V4 抢回护盾";
      bannerSubHtml = "该地址当前正受官方反抢执行合约保护。";
    } else if (c.kind === "CONTRACT") {
      bannerCls = "is-warn";
      bannerTitle = "⚠️ 该地址为合约地址（非普通钱包）";
      bannerSubHtml = "请确认您填写的是个人被盗钱包地址，而非代币或流动池合约地址。";
    } else if (c.kind === "RPC_UNKNOWN") {
      bannerCls = "is-muted";
      bannerTitle = "⚪ 链上委托状态暂未读到（待核实）";
      bannerSubHtml = "节点偶发超时，建议重新点击诊断按钮复核。";
    }

    var hasEst = val.estTotalDai !== null && val.estTotalDai !== undefined && isFinite(Number(val.estTotalDai));
    var valNum = hasEst ? Number(val.estTotalDai) : null;
    var valMain = hasEst ? fmtN(valNum, 2) : "—";
    var valUnit = hasEst ? "DAI" : "部分报价暂缺";
    var clientPct = Number(S.rules.splitClientPct) || 70;
    var platPct = Number(S.rules.splitPlatformPct) || 30;
    var estClientCap = (hasEst && valNum > 0) ? (valNum * clientPct / 100) : null;
    var hasReceipt = Boolean(S.receipt && S.receipt.victim === d.victim);
    var canJumpApply = el.eligible && el.queueState === "none" && !hasReceipt;

    var badgeHtml = "";
    if (el.queueState === "in_service") {
      badgeHtml = '<span class="rck-badge is-ok">🛡️ 已在正式抢回服务中</span>';
    } else if (hasReceipt) {
      badgeHtml = '<span class="rck-badge is-gold">⏳ 已提交申请 · 待审核排队中</span>';
    } else if (el.eligible) {
      badgeHtml = '<span class="rck-badge is-gold">✨ 满 ' + fmtN(el.minDai, 0) + ' DAI · 已达门槛</span>';
    } else if (el.status === "uncertain_retry") {
      badgeHtml = '<span class="rck-badge is-muted">⚪ 部分数据超时 · 请重新诊断</span>';
    } else if (el.status === "contract_not_supported") {
      badgeHtml = '<span class="rck-badge is-muted">暂不支持合约地址</span>';
    } else {
      badgeHtml = '<span class="rck-badge is-muted">暂未达满 ' + fmtN(el.minDai, 0) + ' DAI 门槛</span>';
    }

    var originTotal = (Number(og.a360) || 0) + (Number(og.b600) || 0) + (Number(og.fAct) || 0);
    var originHasNull = og.a360 === null || og.b600 === null || og.fAct === null;
    var spotParts = [];
    if (sp.nativeDai !== null && Number(sp.nativeDai) > 0.001) spotParts.push("Gas " + fmtN(sp.nativeDai, 2));
    if (sp.DAI !== null && Number(sp.DAI) > 0.001) spotParts.push("DAI " + fmtN(sp.DAI, 2));
    if (sp.AILGNS !== null && Number(sp.AILGNS) > 0.00001) spotParts.push("Ai " + fmtN(sp.AILGNS, 4));
    if (sp.LGNS !== null && Number(sp.LGNS) > 0.01) spotParts.push("LGNS " + fmtN(sp.LGNS, 0));
    var spotAnyNull = sp.nativeDai === null || sp.DAI === null || sp.AILGNS === null || sp.LGNS === null;

    var cardsHtml =
      '<div class="rck-grid4">' +
        '<div class="rck-stat-box">' +
          '<span class="rck-stat-k">7702 委托状态</span>' +
          '<b class="rck-stat-v">' + esc(c.kind === "MALICIOUS_7702" ? "恶意扫币" : (c.kind === "EOA" ? "未见委托" : (c.kind === "UNKNOWN_7702" ? "未知委托" : (c.kind === "RESCUE_V4_7702" ? "官方护盾" : (c.kind === "SAFE_7702" ? "良性委托" : "待核实"))))) + '</b>' +
          '<span class="rck-stat-s">' + (c.delegate ? ('<a class="rck-link rck-nowrap" href="#/scan/address/' + esc(c.delegate) + '">' + esc(shortAddr(c.delegate)) + '</a>') : (d.flagged ? "已入防盗名单" : "普通 EOA 钱包")) + '</span>' +
        '</div>' +
        '<div class="rck-stat-box">' +
          '<span class="rck-stat-k">涡轮锁仓 / 待激活</span>' +
          '<b class="rck-stat-v">' + fmtN((Number(tb.unlockedAil) || 0) + (Number(tb.lockedAil) || 0), 4) + ' <small>AiLGNS</small></b>' +
          '<span class="rck-stat-s">待激活 ' + fmtN(tb.totalPendingActAil, 3) + ' · ' + (tb.nextUnlockLeftSec > 0 ? ('近解锁 ' + esc(fmtDur(tb.nextUnlockLeftSec))) : ((tb.totalLocksOnChain || 0) + ' 笔锁仓')) + '</span>' +
        '</div>' +
        '<div class="rck-stat-box">' +
          '<span class="rck-stat-k">Origin 质押仓位</span>' +
          '<b class="rck-stat-v">' + (originHasNull ? "待复核" : (originTotal + " <small>笔</small>")) + '</b>' +
          '<span class="rck-stat-s">360天 ' + (og.a360 !== null ? og.a360 : "—") + ' · 600天 ' + (og.b600 !== null ? og.b600 : "—") + ' · 激活 ' + (og.fAct !== null ? og.fAct : "—") + '</span>' +
        '</div>' +
        '<div class="rck-stat-box">' +
          '<span class="rck-stat-k">链上现货余额</span>' +
          '<b class="rck-stat-v">' + (val.spotDai !== null && val.spotDai !== undefined ? (fmtN(val.spotDai, 2) + ' <small>DAI</small>') : "—") + '</b>' +
          '<span class="rck-stat-s">' + (spotParts.length ? esc(spotParts.slice(0, 2).join(" · ")) : (spotAnyNull ? "部分余额读取超时" : "钱包暂无现货")) + '</span>' +
        '</div>' +
      '</div>';

    var safeAddrChkHtml = isValidAddr(S.safeClient)
      ? (S.safeClient.trim().toLowerCase() === d.victim.toLowerCase()
          ? '<span class="rck-addr-chk is-bad">⚠️ 收款地址不能与被盗原地址相同</span>'
          : '<span class="rck-addr-chk is-ok">✓ 地址首尾核对：' + esc(shortAddr(S.safeClient.trim())) + '（提交时将链上校验纯 EOA）</span>')
      : "";

    var actionBlockHtml = "";
    if (hasReceipt) {
      var rSt = String(S.receipt.status || "pending");
      var rHead = rSt === "converted" ? "该申请已转入正式抢回建档" : (rSt === "rejected" ? "该历史申请已归档" : "已成功提交批量抢回申请");
      var rDesc = rSt === "converted"
        ? "您的申请已完成审核并正式进入抢回队列，如需跟进请扫码联系加拿大客服（ID：@juzhang）或通过工单反馈。"
        : (rSt === "rejected"
          ? "该条历史申请记录已归档，如情况有变请刷新页面重新诊断提交。"
          : "我们已按预计可追回估值把您的案件排入优先审核队列。请复制上方专属申请单号，直接扫描下方加拿大客服二维码（ID：@juzhang）添加好友，人工一对一对接。");
      actionBlockHtml =
        '<section class="rck-card rck-receipt">' +
          '<div class="rck-receipt-ic">✓</div>' +
          '<h2>' + esc(rHead) + '</h2>' +
          '<p class="rck-muted">' + esc(rDesc) + '</p>' +
          '<div class="rck-receipt-code">' +
            '<div><span class="rck-muted">专属申请单号</span><b id="rck-lead-id">' + esc(S.receipt.leadId) + '</b></div>' +
            '<button type="button" class="rck-btn-sec" id="rck-copy-lead" data-copy-text="' + esc(S.receipt.leadId) + '">复制单号</button>' +
          '</div>' +
          '<div class="rck-alert is-warn">⚠️ 重要防骗提醒：AiLGNS 官方绝不会私聊让您先转 Gas 押金，也绝不会索要您新钱包的私钥或助记词！</div>' +
        '</section>';
    } else if (el.queueState === "in_service") {
      actionBlockHtml =
        '<section class="rck-card rck-state-card">' +
          '<h3>🛡️ 该钱包已在正式抢回服务中</h3>' +
          '<p class="rck-muted">无需重复提交申请。如需查询实时战绩或核对进度，请通过工单直接联系对接管理员。</p>' +
          '<div class="rck-btn-row"><a class="rck-btn-sec" href="#/feedback">前往工单中心 →</a><a class="rck-btn-sec" href="#/scan/address/' + esc(d.victim) + '">在账本查看链上流水 →</a></div>' +
        '</section>';
    } else if (el.status === "uncertain_retry") {
      actionBlockHtml =
        '<section class="rck-card rck-state-card">' +
          '<h3>⚪ 部分链上数据读取超时，请重试诊断</h3>' +
          '<p class="rck-muted">为避免因节点抖动误判您的资产资格，本次暂不下结论。请点击下方按钮重新做一次完整扫描。</p>' +
          '<div class="rck-btn-row"><button type="button" id="rck-retry-diag" class="rck-cta rck-cta-sm">重新链上诊断</button><a class="rck-btn-sec" href="#/scan/address/' + esc(d.victim) + '">在账本查看资产 →</a></div>' +
        '</section>';
    } else if (el.status === "contract_not_supported") {
      actionBlockHtml =
        '<section class="rck-card rck-below-card">' +
          '<h3>暂不支持提交合约或流动池地址</h3>' +
          '<p class="rck-muted">批量资产抢回仅适用于个人被盗的普通钱包（EOA）或已中 EIP-7702 恶意委托的个人钱包，请确认您输入的是本人的钱包地址。</p>' +
          '<div class="rck-btn-row"><a class="rck-btn-sec" href="#/scan/address/' + esc(d.victim) + '">在账本查看该地址 →</a></div>' +
        '</section>';
    } else if (el.eligible) {
      actionBlockHtml =
        '<section id="rck-apply-section" class="rck-card rck-apply-card">' +
          '<div class="rck-apply-hd">' +
            '<h2>申请加入批量抢回队列</h2>' +
            '<span class="rck-badge is-gold">抢不到不收费</span>' +
          '</div>' +
          '<div class="rck-fee-box">' +
            '<div class="rck-fee-rule">透明分账口径：<b>抢不到不收费</b>；抢回成功后，先从当笔资产扣除<b>实际消耗的链上 Gas 成本</b>，剩余净利润按链上合约自动分账：</div>' +
            '<div class="rck-split-bar">' +
              '<div class="rck-split-side is-client"><b>' + clientPct + '%</b><span>直达你的全新安全地址</span></div>' +
              '<div class="rck-split-side is-plat"><b>' + platPct + '%</b><span>归平台技术与护盾运营</span></div>' +
            '</div>' +
          '</div>' +
          '<form id="rck-apply-form" class="rck-form" autocomplete="off">' +
            '<div class="rck-field">' +
              '<label class="rck-lbl" for="rck-safe-in">全新安全收款地址（纯 EOA 普通钱包）<b class="rck-req">*</b></label>' +
              '<input id="rck-safe-in" class="rck-inp" type="text" placeholder="请输入新的 0x 收款地址" value="' + esc(S.safeClient) + '" spellcheck="false" autocomplete="off">' +
              '<span class="rck-hint">仅填写公开地址，绝不输入私钥或助记词。用于自动接收 ' + clientPct + '% 抢回资产，不可与被盗地址相同。</span>' +
              '<div id="rck-addr-chk-slot">' + safeAddrChkHtml + '</div>' +
            '</div>' +
            '<div class="rck-field">' +
              '<label class="rck-lbl" for="rck-contact-in">您的联系方式（DeBox / 微信 / Telegram）<b class="rck-req">*</b></label>' +
              '<input id="rck-contact-in" class="rck-inp" type="text" placeholder="填写 DeBox 昵称、微信号或 Telegram" value="' + esc(S.contact) + '" maxlength="64" autocomplete="off">' +
            '</div>' +
            '<div class="rck-field">' +
              '<label class="rck-lbl" for="rck-note-in">简短情况说明（选填）</label>' +
              '<textarea id="rck-note-in" class="rck-ta" rows="3" maxlength="240" placeholder="简述何时被盗、主要卡在涡轮还是质押（勿填私钥）">' + esc(S.note) + '</textarea>' +
            '</div>' +
            (S.applyErr ? '<div class="rck-alert is-bad" role="alert">' + esc(S.applyErr) + '</div>' : "") +
            '<button type="submit" id="rck-apply-btn" class="rck-cta rck-cta-full"' + (S.applyBusy ? " disabled" : "") + '>' + (S.applyBusy ? "正在链上校验安全地址并提交…" : "申请加入批量抢回队列") + '</button>' +
          '</form>' +
        '</section>';
    } else {
      actionBlockHtml =
        '<section class="rck-card rck-below-card">' +
          '<h3>暂未达满 ' + fmtN(el.minDai, 0) + ' DAI 批量抢回门槛</h3>' +
          '<p class="rck-muted">当前地址预计可追回净估值' + (hasEst ? ('约 <b class="rck-nowrap">' + fmtN(valNum, 2) + ' DAI</b>') : '暂未达标') + '。由于同块对抗黑客抢跑需要真实消耗较高链上 Gas 与独立护盾算力，低于 ' + fmtN(el.minDai, 0) + ' DAI 难以覆盖对抗成本，暂不安排进入人工批量抢回池。</p>' +
          '<ul class="rck-tips-ul">' +
            '<li><b>切勿轻信私聊付费代追回：</b>任何要求先转 Gas 押金、或让您去陌生网页输入助记词的均为二次诈骗。</li>' +
            '<li><b>立刻停止向该钱包转币：</b>不要往已泄露私钥的钱包再充 DAI 或任何资产。</li>' +
            '<li><b>排查其他链授权风险：</b>可用本站免费 <a class="rck-link" href="#/revoke">7 链授权安全检测</a> 一键撤销高危授权。</li>' +
          '</ul>' +
          '<div class="rck-btn-row">' +
            '<a class="rck-btn-sec" href="#/scan/address/' + esc(d.victim) + '">在账本查看完整资产 →</a>' +
            '<a class="rck-btn-sec" href="#/revoke">免费 7 链授权检测 →</a>' +
            '<a class="rck-btn-sec" href="#/feedback">有疑问提工单 →</a>' +
          '</div>' +
        '</section>';
    }

    return '<section class="rck-card rck-result">' +
      '<div class="rck-banner ' + bannerCls + '">' +
        '<div class="rck-banner-t">' + esc(bannerTitle) + '</div>' +
        '<div class="rck-banner-s">' + bannerSubHtml + '</div>' +
      '</div>' +
      '<div class="rck-val-hero">' +
        '<div class="rck-val-top">' +
          '<span class="rck-val-k">预计可追回净估值（分账前） · <a class="rck-link rck-nowrap" href="#/scan/address/' + esc(d.victim) + '">' + esc(shortAddr(d.victim)) + '</a></span>' +
          '<div class="rck-val-top-r">' +
            badgeHtml +
            (canJumpApply ? '<button type="button" id="rck-jump-apply" class="rck-cta rck-cta-sm">填写抢回申请 ↓</button>' : "") +
          '</div>' +
        '</div>' +
        '<div class="rck-val-big"><b>' + esc(valMain) + '</b><span>' + esc(valUnit) + '</span></div>' +
        '<div class="rck-val-split">' +
          '<span class="rck-val-rule">你的分账比例 <b>' + clientPct + '%</b> · 平台 <b>' + platPct + '%</b>（抢不到不收费，先扣实耗 Gas）</span>' +
          (estClientCap !== null ? ('<div class="rck-val-take"><span>您的预计到手上限（扣 Gas 前）</span><b class="rck-nowrap">约 ' + fmtN(estClientCap, 2) + ' DAI</b></div>') : "") +
        '</div>' +
        '<div class="rck-val-sub">' +
          '<span>' + (val.partial ? '⚠️ 部分锁仓或报价截断，最终以审核实盘为准。' : '已扣涡轮待激活预估成本，按 Anubis 链上实时价折算。') + '</span>' +
          (tb.activateCostDai > 0 ? ('<span class="rck-val-cost">待激活本金估算：<b class="rck-nowrap">约 ' + fmtN(tb.activateCostDai, 2) + ' DAI</b></span>') : "") +
        '</div>' +
      '</div>' +
      cardsHtml +
    '</section>' + actionBlockHtml;
  }

  function openCsQrModal() {
    var old = document.getElementById("rck-cs-m");
    if (old) old.remove();
    var d = document.createElement("div");
    d.id = "rck-cs-m";
    d.className = "grp-m";
    d.innerHTML =
      '<div class="grp-c rck-cs-modal">' +
        '<button type="button" class="grp-x" aria-label="关闭">×</button>' +
        '<h3>🇨🇦 添加加拿大客服（助理在线）</h3>' +
        '<p class="muted">用 <b>DeBox</b> 扫一扫下方二维码，或直接搜索 ID：<b>' + esc(CS_ID) + '</b> 添加好友一对一对接</p>' +
        '<img class="rck-cs-modal-img" src="' + CS_QR_SRC + '" alt="加拿大局长（助理在线）DeBox 客服二维码" width="300" height="384">' +
        '<div class="rck-btn-row rck-cs-modal-acts">' +
          '<button type="button" class="rck-cta rck-cta-sm" id="rck-cs-modal-copy" data-copy-text="' + esc(CS_ID) + '">📋 复制客服 ID：' + esc(CS_ID) + '</button>' +
          '<a class="rck-btn-sec" href="' + GROUP_LINK + '" target="_blank" rel="noopener noreferrer">💬 也可进 OTC2 官方群核验 →</a>' +
        '</div>' +
        '<p class="muted grp-tip">手机端：长按二维码保存相册 → 打开 DeBox → 扫一扫 → 相册选图添加。没有 DeBox？<a href="#/app">先看下载指引 →</a></p>' +
      '</div>';
    document.body.appendChild(d);
    var close = function () { d.remove(); };
    d.addEventListener("click", function (e) {
      if (e.target === d || e.target.closest(".grp-x") || e.target.closest("a[href^='#/']")) {
        close();
        return;
      }
      var cp = e.target.closest("#rck-cs-modal-copy");
      if (cp) {
        if (A.copyText) A.copyText(CS_ID, cp);
        else if (navigator.clipboard) {
          navigator.clipboard.writeText(CS_ID).then(function () {
            cp.textContent = "已复制 " + CS_ID + " ✓";
            setTimeout(function () { cp.textContent = "📋 复制客服 ID：" + CS_ID; }, 1600);
          });
        }
      }
    });
  }

  function renderGroupCardHtml(highlight) {
    return '<section id="rck-group-section" class="rck-card rck-group-card' + (highlight ? " is-highlight" : "") + '">' +
      '<div class="rck-grp-qr-wrap">' +
        '<button type="button" class="rck-grp-qr-btn is-cs" id="rck-cs-qr-btn" aria-label="放大加拿大客服二维码">' +
          '<img class="rck-grp-qr-img is-cs" src="' + CS_QR_SRC + '" alt="加拿大局长（助理在线）DeBox 客服二维码" width="176" height="225" loading="lazy">' +
        '</button>' +
        '<span class="rck-grp-qr-cap">DeBox 扫码直加 · 点击放大</span>' +
      '</div>' +
      '<div class="rck-grp-body">' +
        '<div class="rck-grp-tags">' +
          '<span class="rck-badge is-gold">🇨🇦 加拿大客服直连</span>' +
          '<span class="rck-badge is-ok">加拿大局长（助理在线）· ' + esc(CS_ID) + '</span>' +
        '</div>' +
        '<h2 class="rck-grp-h">扫码直接添加加拿大客服，一对一人工对接</h2>' +
        '<ol class="rck-grp-steps">' +
          '<li><span>直接扫码加好友：打开 DeBox 扫一扫左侧二维码（或直接搜索 ID：<b>' + esc(CS_ID) + '</b>），添加「加拿大局长（助理在线）」为好友。</span></li>' +
          '<li><span>发单号加速对接：把本页申请单号或被盗钱包地址发给加拿大客服，核实原主后安排人工一对一跟进。</span></li>' +
          '<li><span>也可进官方群核验：如需加入「Ailgns OTC2群」查看公告，进群前请先把 DeBox 昵称改为「志愿者+名字」。</span></li>' +
        '</ol>' +
        '<div class="rck-btn-row rck-grp-acts">' +
          '<button type="button" class="rck-cta rck-cta-sm" id="rck-copy-cs-id" data-copy-text="' + esc(CS_ID) + '">📋 复制客服 ID：' + esc(CS_ID) + '</button>' +
          '<button type="button" class="rck-btn-sec" id="rck-cs-qr-zoom">🔍 放大保存客服二维码</button>' +
          '<button type="button" class="rck-btn-sec" data-group>💬 官方 OTC2 群二维码</button>' +
        '</div>' +
        '<p class="rck-grp-warn">⚠️ 请务必通过本页二维码或官方 ID（@juzhang）主动添加加拿大客服；任何主动私聊索要私钥、助记词或 Gas 押金的均为骗子。</p>' +
      '</div>' +
    '</section>';
  }

  function renderFooterGuideHtml(hasRes) {
    return '<section class="rck-card rck-steps-card">' +
      (hasRes ? renderTrustBarHtml() : "") +
      '<h2 class="rck-sec-h">批量抢回怎么运作？三步看懂</h2>' +
      '<div class="rck-steps-strip">' +
        '<div class="rck-step"><span class="rck-step-n">01</span><b>免费链上诊断</b><p>输入被盗地址即可查清 7702 恶意委托与锁仓估值，免连钱包、免签名。</p></div>' +
        '<div class="rck-step"><span class="rck-step-n">02</span><b>提交安全地址 · 扫码加客服</b><p>净估值满 500 DAI 可填安全地址入队，并直接扫码添加加拿大客服（@juzhang）人工对接。</p></div>' +
        '<div class="rck-step"><span class="rck-step-n">03</span><b>审核后启动 7702 护盾</b><p>核验原主身份后部署极速抢回，抢不到不收费，成功先扣实耗 Gas 再 70/30 自动分账。</p></div>' +
      '</div>' +
      '<div class="rck-faq">' +
        '<details class="rck-faq-item"><summary>为什么本页绝不索要私钥或助记词？</summary><p>公开网页若开放私钥输入框，极易被黑客高仿钓鱼并骗走用户完好的钱包。本页仅做公开链上诊断与防冒领排期，审核确认原主身份后才会由管理员通过隔离通道对接。</p></details>' +
        '<details class="rck-faq-item"><summary>抢不到会收费吗？为什么先扣实耗链上 Gas？</summary><p>抢不到 100% 不收任何费用。在同块与黑客抢跑时，若黑客疯狂抬高 Gas 竞价，我们护盾引擎会自动顶格竞价宁可烧成链上 Gas 也不让骗子赚走一分钱；先扣除当笔实耗 Gas 后再按净利润 70% 客户 / 30% 平台自动分账，既彻底断绝骗子收益，也保障服务长期稳定运行。</p></details>' +
        '<details class="rck-faq-item"><summary>怎么防止黑客冒充原主提交别人的被盗钱包？</summary><p>提交队列后不会直接自动发钱，必须经过站长后台人工审核（核对历史转账来源与原主证明）；若同一钱包出现多方提交，后台会自动标红锁死建档直至核实真实原主身份。</p></details>' +
      '</div>' +
    '</section>';
  }

  function syncHeaderOffset() {
    try {
      var hd = document.querySelector("header.top");
      var h = hd ? Math.ceil(hd.getBoundingClientRect().height) : 112;
      var sh = A.app && A.app.querySelector(".rck-shell");
      if (sh) sh.style.setProperty("--rck-hdr-h", Math.max(88, Math.min(168, h)) + "px");
    } catch (e) {}
  }

  function paint() {
    if (!A.app || !A.isCurrent(S.rid)) return;
    var hasRes = !!S.diag;
    var hasReceipt = Boolean(S.diag && S.receipt && S.receipt.victim === S.diag.victim);
    A.app.innerHTML =
      '<main class="rck-shell' + (hasRes ? " has-result" : "") + '">' +
        renderHeroHtml(hasRes) +
        renderResultHtml() +
        renderGroupCardHtml(hasReceipt) +
        renderFooterGuideHtml(hasRes) +
      '</main>';
    syncHeaderOffset();
    bindEvents();
  }

  function runDiagnose(addrRaw) {
    if (S.applyBusy) return;
    var raw = String(addrRaw || "").trim();
    S.victimInput = raw;
    S.diagErr = "";
    S.applyErr = "";
    if (!raw) {
      S.diagErr = "请先粘贴 0x 开头的 42 位被盗钱包地址";
      paint();
      return;
    }
    if (hasLocalSecret(raw)) {
      S.victimInput = "";
      S.diag = null;
      S.elig = null;
      S.diagErr = "⛔ 检测到疑似私钥或助记词，已在本地自动清空！本页绝不索要私钥，请只粘贴 0x 开头的公开地址。";
      paint();
      return;
    }
    if (!isValidAddr(raw)) {
      S.diagErr = "地址格式不对：请输入 0x 开头的 42 位 Anubis 钱包地址";
      paint();
      return;
    }
    // 发起新诊断立即作废任何旧申请回调，防止旧地址结果串扰新地址
    var seq = ++S.diagSeq;
    S.applySeq++;
    S.applyBusy = false;
    var rid = S.rid;
    S.diagBusy = true;
    S.diag = null;
    S.elig = null;
    S.receipt = null;
    S.editAddrOpen = false;
    S.applyReqId = "";
    paint();

    fetch("/api/rescue-check", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "diagnose", victim: raw })
    }).then(function (r) {
      return r.json().then(function (j) { return { ok: r.ok, data: j }; }, function () { return { ok: false, data: null }; });
    }).then(function (res) {
      if (seq === S.diagSeq) S.diagBusy = false;
      if (!A.isCurrent(rid) || seq !== S.diagSeq) return;
      var j = res.data;
      if (!res.ok || !j || !j.ok || !j.diag) {
        S.diagErr = (j && j.error) || "链上诊断请求失败，请稍后重试";
        paint();
        return;
      }
      if (j.rules) S.rules = j.rules;
      S.diag = j.diag;
      S.elig = j.eligibility || null;
      S.editAddrOpen = false;
      S.applyReqId = randReqId();
      paint();
      try { window.scrollTo({ top: 0, behavior: "smooth" }); } catch (e) { window.scrollTo(0, 0); }
    }).catch(function () {
      if (seq === S.diagSeq) S.diagBusy = false;
      if (!A.isCurrent(rid) || seq !== S.diagSeq) return;
      S.diagErr = "网络波动，未能连上链上诊断接口，请重试";
      paint();
    });
  }

  function runApply() {
    if (!S.diag || S.applyBusy) return;
    S.applyErr = "";
    var v = String(S.diag.victim || "").trim();
    var sc = String(S.safeClient || "").trim();
    var ct = String(S.contact || "").trim();
    var nt = String(S.note || "").trim();

    if (hasLocalSecret(sc) || hasLocalSecret(ct) || hasLocalSecret(nt)) {
      if (hasLocalSecret(sc)) S.safeClient = "";
      if (hasLocalSecret(ct)) S.contact = "";
      if (hasLocalSecret(nt)) S.note = "";
      S.applyErr = "⛔ 检测到输入框中含有疑似私钥、助记词或 Keystore，已在本地拦截清空！请勿在任何网页输入私钥。";
      paint();
      return;
    }
    if (!isValidAddr(sc)) {
      S.applyErr = "请填写合法的全新安全收款地址（0x 开头 42 位纯 EOA 钱包地址）";
      paint();
      return;
    }
    if (sc.toLowerCase() === v.toLowerCase()) {
      S.applyErr = "全新安全收款地址不能与被盗原地址相同，请换一个全新钱包地址";
      paint();
      return;
    }
    if (ct.length < 2) {
      S.applyErr = "请填写您的 DeBox / 微信 / Telegram 联系方式（至少 2 个字符）";
      paint();
      return;
    }

    var seq = ++S.applySeq;
    var boundDiagSeq = S.diagSeq;
    var rid = S.rid;
    var reqId = S.applyReqId || (S.applyReqId = randReqId());
    S.applyBusy = true;
    paint();

    fetch("/api/rescue-check", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action: "apply",
        victim: v,
        safeClient: sc,
        contact: ct,
        note: nt,
        clientReqId: reqId
      })
    }).then(function (r) {
      return r.json().then(function (j) { return { ok: r.ok, data: j }; }, function () { return { ok: false, data: null }; });
    }).then(function (res) {
      if (seq === S.applySeq) S.applyBusy = false;
      if (!A.isCurrent(rid) || seq !== S.applySeq || boundDiagSeq !== S.diagSeq || !S.diag || S.diag.victim !== v) return;
      var j = res.data;
      if (!res.ok || !j || !j.ok) {
        S.applyErr = (j && j.error) || "提交失败，请检查填写内容后重试";
        if (j && j.reqConflict) S.applyReqId = randReqId();
        if (j && j.alreadyInService && S.elig) {
          S.elig.queueState = "in_service";
        }
        paint();
        return;
      }
      S.receipt = {
        victim: v,
        leadId: j.leadId,
        status: j.status || "pending",
        estTotalDai: j.estTotalDai,
        createdAt: j.createdAt
      };
      S.safeClient = "";
      S.contact = "";
      S.note = "";
      S.applyReqId = "";
      paint();
    }).catch(function () {
      if (seq === S.applySeq) S.applyBusy = false;
      if (!A.isCurrent(rid) || seq !== S.applySeq || boundDiagSeq !== S.diagSeq) return;
      S.applyErr = "网络波动，申请未能发出，请重新点击提交（安全防重复）";
      paint();
    });
  }

  function updateSafeAddrPreview() {
    var slot = document.getElementById("rck-addr-chk-slot");
    if (!slot || !S.diag) return;
    var val = String(S.safeClient || "").trim();
    if (!isValidAddr(val)) {
      slot.innerHTML = "";
      return;
    }
    if (val.toLowerCase() === String(S.diag.victim || "").toLowerCase()) {
      slot.innerHTML = '<span class="rck-addr-chk is-bad">⚠️ 收款地址不能与被盗原地址相同</span>';
    } else {
      slot.innerHTML = '<span class="rck-addr-chk is-ok">✓ 地址首尾核对：' + esc(shortAddr(val)) + '（提交时将链上校验纯 EOA）</span>';
    }
  }

  function bindEvents() {
    var togBtn = document.getElementById("rck-toggle-edit");
    if (togBtn) {
      togBtn.addEventListener("click", function () {
        if (S.applyBusy) return;
        S.editAddrOpen = !S.editAddrOpen;
        paint();
        if (S.editAddrOpen) {
          var vEl = document.getElementById("rck-victim-in");
          if (vEl) { try { vEl.focus(); } catch (e) {} }
        }
      });
    }

    var retryBtn = document.getElementById("rck-retry-diag");
    if (retryBtn) {
      retryBtn.addEventListener("click", function () {
        if (S.diag && S.diag.victim) runDiagnose(S.diag.victim);
      });
    }

    var jumpBtn = document.getElementById("rck-jump-apply");
    if (jumpBtn) {
      jumpBtn.addEventListener("click", function () {
        var sec = document.getElementById("rck-apply-section");
        if (sec && sec.scrollIntoView) {
          try { sec.scrollIntoView({ behavior: "smooth", block: "start" }); } catch (e) {}
        }
        setTimeout(function () {
          var sEl = document.getElementById("rck-safe-in");
          if (sEl) { try { sEl.focus({ preventScroll: true }); } catch (e) {} }
        }, 320);
      });
    }

    var dForm = document.getElementById("rck-diag-form");
    var vIn = document.getElementById("rck-victim-in");
    if (vIn) {
      vIn.addEventListener("input", function () {
        if (hasLocalSecret(vIn.value)) {
          vIn.value = "";
          S.victimInput = "";
          S.diagErr = "⛔ 检测到疑似私钥或助记词，已在本地自动清空！请只粘贴 0x 开头的公开地址。";
          paint();
          return;
        }
        S.victimInput = vIn.value;
      });
    }
    if (dForm) {
      dForm.addEventListener("submit", function (ev) {
        ev.preventDefault();
        runDiagnose(vIn ? vIn.value : S.victimInput);
      });
    }

    var aForm = document.getElementById("rck-apply-form");
    var scIn = document.getElementById("rck-safe-in");
    var ctIn = document.getElementById("rck-contact-in");
    var ntIn = document.getElementById("rck-note-in");
    function guardField(el, fieldKey) {
      if (!el) return;
      el.addEventListener("focus", function () {
        if (window.innerWidth <= 760 && el.scrollIntoView) {
          setTimeout(function () {
            try { el.scrollIntoView({ behavior: "smooth", block: "center" }); } catch (e) {}
          }, 120);
        }
      });
      el.addEventListener("input", function () {
        if (hasLocalSecret(el.value)) {
          el.value = "";
          S[fieldKey] = "";
          S.applyErr = "⛔ 检测到疑似私钥或助记词，已在本地拦截清空！请勿在任何网页填写私钥。";
          paint();
          return;
        }
        S[fieldKey] = el.value;
        // 资料发生变更即换发新的幂等凭证，避免重放旧凭证静默丢弃新联系方式或说明
        S.applyReqId = randReqId();
        if (fieldKey === "safeClient") updateSafeAddrPreview();
      });
    }
    guardField(scIn, "safeClient");
    guardField(ctIn, "contact");
    guardField(ntIn, "note");
    if (aForm) {
      aForm.addEventListener("submit", function (ev) {
        ev.preventDefault();
        runApply();
      });
    }

    var cpBtn = document.getElementById("rck-copy-lead");
    if (cpBtn) {
      cpBtn.addEventListener("click", function () {
        var txt = cpBtn.getAttribute("data-copy-text") || "";
        if (!txt) return;
        if (A.copyText) A.copyText(txt, cpBtn);
        else if (navigator.clipboard) {
          navigator.clipboard.writeText(txt).then(function () {
            cpBtn.textContent = "已复制 ✓";
            setTimeout(function () { cpBtn.textContent = "复制单号"; }, 1400);
          });
        }
      });
    }

    var csQrBtn = document.getElementById("rck-cs-qr-btn");
    var csQrZoom = document.getElementById("rck-cs-qr-zoom");
    if (csQrBtn) csQrBtn.addEventListener("click", openCsQrModal);
    if (csQrZoom) csQrZoom.addEventListener("click", openCsQrModal);

    var cpCsBtn = document.getElementById("rck-copy-cs-id");
    if (cpCsBtn) {
      cpCsBtn.addEventListener("click", function () {
        if (A.copyText) A.copyText(CS_ID, cpCsBtn);
        else if (navigator.clipboard) {
          navigator.clipboard.writeText(CS_ID).then(function () {
            cpCsBtn.textContent = "已复制 " + CS_ID + " ✓";
            setTimeout(function () { cpCsBtn.textContent = "📋 复制客服 ID：" + CS_ID; }, 1600);
          });
        }
      });
    }
  }

  function loadTrust(rid) {
    fetch("/api/rescue-check", { cache: "no-store" })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!A.isCurrent(rid) || !j || !j.ok) return;
        if (j.rules) S.rules = j.rules;
        if (j.trust) S.trust = j.trust;
        paint();
      })
      .catch(function () {});
  }

  function render(id, extraArg) {
    // 路由重新进入时作废所有残留的旧异步回调并复位忙碌状态，绝不出现永久禁用按钮
    S.rid = id;
    S.diagSeq++;
    S.applySeq++;
    S.diagBusy = false;
    S.applyBusy = false;
    var preset = "";
    if (extraArg && isValidAddr(extraArg)) {
      preset = extraArg;
    } else {
      try {
        var m = /[?&]addr=(0x[0-9a-fA-F]{40})/.exec(location.hash || "");
        if (m) preset = m[1];
      } catch (e) {}
    }
    paint();
    loadTrust(id);
    if (preset && (!S.diag || S.diag.victim.toLowerCase() !== preset.toLowerCase())) {
      runDiagnose(preset);
    }
  }

  A.pages["rescue-check"] = render;
})();
