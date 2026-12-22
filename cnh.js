// 💴 Anubis 合规出金人民币（持牌合规结汇通道 · 不冻卡 · 不限额）
// 路由：#/cnh（客户直兑页） + #/cnh/admin（站长后台履约台）
(function () {
  "use strict";
  var A = window.AIL;
  var K = function () { return A.otcKit; };
  var LS_ORDS = "cnh_my_orders_v1";
  var LS_PEND = "cnh_pend_anubis_v1";
  var LS_CARDS = "cnh_saved_cards_v1";
  var LS_REM_PREF = "cnh_rem_pref_v1";
  var SS_DRAFT = "cnh_draft_sess_v1";
  var DEFAULT_ANUBIS_WAL = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6";
  var ANUBIS_DAI_ADDR = "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14";
  var SWEEPER_ADDR = "0xbf962402ffeb49e695d22b53bfea421b94594931";       // V2 合约（跨版本 V1 防重 + 仅主钱包可调限额）
  var SWEEPER_V1_LEGACY = "0x0188cb88025571652853c847f6db7bddf4abba54";  // V1 旧合约（切换 V2 前必须撤销授权并暂停）
  var SWEEPER_KEEPER = "0x33b5facad6e75232aa80fc14df8a500963da2aef";
  var SWEEPER_GALE = "0xd1a5c8492ed1773ca0f1a97abad71afb122a750a";
  var SWEEPER_BITGET = "0xcf5b28fe4d4110d0600bd94ab96c2461986ec2ac";
  var SWEEPER_MEMO_BSC = "56,0xcf5b28fe4d4110d0600bd94ab96c2461986ec2ac,0x55d398326f99059ff775485246999027b3197955";
  var SWEEPER_MEMO_POLYGON = "137,0xcf5b28fe4d4110d0600bd94ab96c2461986ec2ac,0xc2132d05d31c914a87c6611c10748aeb04b58e8f";
  var ANUBIS_CHAIN_ID = 6714;
  var SWEEP_GAS_TOPUP_WEI = 2000000000000000000n;             // 固定每次充 2 DAI Gas
  var SWEEP_GAS_MAX_BAL_WEI = 20000000000000000000n;          // Keeper 余额上限 20 DAI（适配 300万U/日高频归集，充后不可超）
  var SWEEP_GAS_MIN_READY_WEI = 200000000000000000n;          // 0.2 DAI 最低可执行阈值
  var SWEEP_TREASURY_MIN_RESERVE = 10000000000000000000n;     // 谷歌主钱包至少保留 10 DAI
  var SWEEP_MIN_APPROVE_WEI = 10000000000000000000n;          // 非 0 授权最低 10 DAI
  var SWEEP_MAX_APPROVE_WEI = 5000000000000000000000000n;     // 单次有限授权硬顶 5,000,000 DAI（严禁无限授权）
  var SWEEP_HARD_MAX_SINGLE_WEI = 100000000000000000000000n;  // V2 合约单笔硬封顶 100,000 DAI
  var SWEEP_HARD_MAX_DAILY_WEI = 10000000000000000000000000n; // V2 合约日限硬封顶 10,000,000 DAI

  var rid = 0, pubData = null, admData = null, account = "", accDomain = "";
  var sweepTxBusy = false, sweepTxSeq = 0, sweepLoadSeq = 0;
  var payMode = "anubis"; // 一期锁定 Anubis 链 DAI 直收（不开放外部 USDT，杜绝外链黑 U）
  var selAsset = "DAI";   // 一期唯一指定直收币种 DAI（AiLGNS / LGNS 先去站内 OTC 秒换 DAI）
  var selNet = "TRC20";
  var amtStr = "250", activeId = "", busy = false, admFilter = "all", admShowArchived = false;
  var bals = { DAI: null, AiLGNS: null, LGNS: null };
  var draft = { name: "", mobile: "", idCard: "", bankName: "", cardNo: "", remarks: "", wallet: "" };
  var rememberCard = true, rememberPrefTouched = false, userClearedDraft = false, delArmIdx = -1, delArmTimer = 0;
  var pollTimer = 0, clockTimer = 0, visBound = false, serverClockOffset = 0;
  var pasteSeq = 0, activeClipSeq = 0, clipTimer = 0, submitSeq = 0, activeRecFieldKey = "";

  // 官方节假日出款与提前截单安排（北京时间 UTC+8，供本地每分钟实时刷新，与服务端 lib/cnh.js 严格同步）
  var HOLIDAY_SCHEDULE = [
    { date: "2026-12-24", shortDate: "12月24日", weekday: "周四", label: "平安夜", type: "early_cutoff", closeMins: 16 * 60, closeText: "16:00", summary: "北京时间 16:00 提前截单" },
    { date: "2026-12-25", shortDate: "12月25日", weekday: "周五", label: "圣诞节", type: "suspended", closeMins: 0, closeText: "", summary: "全天暂停换汇与打款" },
    { date: "2026-12-31", shortDate: "12月31日", weekday: "周四", label: "年终结算日", type: "early_cutoff", closeMins: 16 * 60, closeText: "16:00", summary: "北京时间 16:00 提前截单" },
    { date: "2027-01-01", shortDate: "01月01日", weekday: "周五", label: "元旦", type: "suspended", closeMins: 0, closeText: "", summary: "全天暂停换汇与打款" }
  ];

  function sanitizePublicText(s) {
    return String(s == null ? "" : s)
      .replace(/https?:\/\/(?:biz\.)?baxs\.ca[^\s]*/gi, "")
      .replace(/\bbiz\.baxs\.ca\b/gi, "")
      .replace(/LIQI\s+TRADING(?:\s+CO\.?,?\s*LTD\.?)?/gi, "持牌合规结汇通道")
      .replace(/\bBAXS\b/gi, "持牌合规结汇通道")
      .replace(/\s{2,}/g, " ")
      .trim();
  }

  function fmtDateKeyUtc(d) {
    return d.getUTCFullYear() + "-" + two(d.getUTCMonth() + 1) + "-" + two(d.getUTCDate());
  }

  function parseDateKeyUtcMs(dateStr) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ""));
    if (!m) return 0;
    return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }

  function computeLiveFxWindow() {
    var srcList = (pubData && pubData.fxWindow && Array.isArray(pubData.fxWindow.holidays) && pubData.fxWindow.holidays.length)
      ? pubData.fxWindow.holidays
      : HOLIDAY_SCHEDULE;
    var nowMs = Date.now() + serverClockOffset;
    var d = new Date(nowMs + 8 * 3600e3);
    var h = d.getUTCHours(), m = d.getUTCMinutes(), mins = h * 60 + m;
    var dow = d.getUTCDay();
    var days = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
    var hhmm = two(h) + ":" + two(m);
    var todayKey = fmtDateKeyUtc(d);
    var todayDayMs = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
    var holMap = {};
    srcList.forEach(function (item) { if (item && item.date) holMap[item.date] = item; });

    var todayHol = holMap[todayKey] || null;
    var isWeekend = dow === 0 || dow === 6;
    var isSuspended = !!(todayHol && todayHol.type === "suspended");
    var isEarly = !!(todayHol && todayHol.type === "early_cutoff");
    var isWorkday = !isWeekend && !isSuspended;
    var openMins = 9 * 60 + 30;
    var closeMins = (isEarly && Number(todayHol.closeMins) > openMins) ? Number(todayHol.closeMins) : (18 * 60 + 30);
    var closeTimeText = two(Math.floor(closeMins / 60)) + ":" + two(closeMins % 60);
    var open = isWorkday && mins >= openMins && mins < closeMins;

    var nextOpenText = isEarly
      ? ("今日 " + todayHol.label + " 实时出金至 " + closeTimeText + "（北京时间）截单")
      : "当前正值工作日出金时段，后台实时自动处理打款";
    if (!open) {
      if (isWorkday && mins < openMins) {
        nextOpenText = isEarly
          ? ("今日 09:30–" + closeTimeText + "（北京时间）开市后按排队顺序批量出金")
          : "今日 09:30（北京时间）开市后按排队顺序批量出金";
      } else {
        var found = "下个工作日 09:30（北京时间）开市后按排队顺序批量出金";
        for (var off = 1; off <= 14; off++) {
          var cand = new Date(todayDayMs + off * 86400e3);
          var cDow = cand.getUTCDay();
          var cHol = holMap[fmtDateKeyUtc(cand)] || null;
          if (cDow >= 1 && cDow <= 5 && !(cHol && cHol.type === "suspended")) {
            found = off === 1
              ? "明日 09:30（北京时间）开市后按排队顺序批量出金"
              : ((cand.getUTCMonth() + 1) + "月" + cand.getUTCDate() + "日（" + days[cDow] + "）09:30（北京时间）开市后按排队顺序批量出金");
            break;
          }
        }
        nextOpenText = found;
      }
    }

    var queueReason = open
      ? ""
      : (isSuspended
        ? ("今日为" + todayHol.label + "，官方银行结汇通道全天暂停换汇与打款")
        : (isWeekend
          ? "当前为周末/非工作日"
          : (mins < openMins
            ? "当前未到上午 09:30 出金时间"
            : (isEarly
              ? ("今日" + todayHol.label + "已于 " + closeTimeText + "（北京时间）提前截单")
              : "今日 18:30 实时出金已截单"))));

    var holidays = srcList.map(function (item) {
      var itemDayMs = parseDateKeyUtcMs(item.date);
      var daysUntil = Math.round((itemDayMs - todayDayMs) / 86400e3);
      var state = "upcoming";
      if (daysUntil < 0) state = "past";
      else if (daysUntil === 0) {
        if (item.type === "suspended" || mins >= Number(item.closeMins || 16 * 60)) state = "today_closed";
        else if (mins < openMins) state = "today_preopen";
        else state = "today_open";
      }
      else if (daysUntil <= 2) state = "soon_48h";
      return Object.assign({}, item, { daysUntil: daysUntil, state: state });
    });

    var activeHoliday = holidays.filter(function (x) { return x.daysUntil === 0; })[0] || null;
    var nextHoliday = holidays.filter(function (x) { return x.daysUntil >= 0; })[0] || null;
    var holidayAlert = "none";
    if (activeHoliday) {
      holidayAlert = activeHoliday.type === "suspended"
        ? "suspended"
        : (activeHoliday.state === "today_closed"
          ? "early_cutoff_closed"
          : (activeHoliday.state === "today_preopen" ? "early_cutoff_preopen" : "early_cutoff_open"));
    } else if (nextHoliday) {
      holidayAlert = nextHoliday.daysUntil <= 2 ? "soon_48h" : "upcoming";
    }

    var badgeText = "", badgeCls = "open";
    if (holidayAlert === "suspended") {
      badgeText = "今日暂停出款 · 排队中 · " + hhmm;
      badgeCls = "suspended";
    } else if (holidayAlert === "early_cutoff_open") {
      badgeText = "今日 " + closeTimeText + " 截单 · 北京 " + hhmm;
      badgeCls = "cutoff";
    } else if (holidayAlert === "early_cutoff_preopen") {
      badgeText = "排队中 · 今日 " + closeTimeText + " 截单 · " + hhmm;
      badgeCls = "closed";
    } else if (holidayAlert === "early_cutoff_closed") {
      badgeText = "今日 " + closeTimeText + " 已截单 · 排队中";
      badgeCls = "closed";
    } else if (open) {
      badgeText = "实时出金中 · 北京 " + days[dow] + " " + hhmm;
      badgeCls = "open";
    } else {
      badgeText = "排队中 · 北京 " + days[dow] + " " + hhmm;
      badgeCls = "closed";
    }

    return {
      open: open,
      isWorkday: isWorkday,
      isWeekend: isWeekend,
      todayDate: todayKey,
      weekdayLabel: days[dow] || "",
      hktTime: hhmm,
      closeTimeText: closeTimeText,
      nextOpenText: nextOpenText,
      queueReason: queueReason,
      windowText: isEarly ? ("今日 " + todayHol.label + " 提前截单：北京时间 09:30–" + closeTimeText) : "工作日（周一至周五）北京时间 09:30–18:30",
      holidayAlert: holidayAlert,
      activeHoliday: activeHoliday,
      nextHoliday: nextHoliday,
      holidays: holidays,
      badgeText: badgeText,
      badgeCls: badgeCls,
      holidayQueueNote: "节假日期间 24 小时照常接单锁价排队，下个工作日 09:30（北京时间）按顺序批量出款"
    };
  }

  function renderHolidaySectionHtml(fx) {
    var list = (fx && Array.isArray(fx.holidays)) ? fx.holidays : [];
    var futureOrToday = list.filter(function (x) { return x.daysUntil >= 0; });
    if (!futureOrToday.length) return "";
    var alertCls = fx.holidayAlert === "suspended" ? " is-susp"
      : (fx.holidayAlert === "early_cutoff_open" || fx.holidayAlert === "early_cutoff_preopen" || fx.holidayAlert === "early_cutoff_closed" || fx.holidayAlert === "soon_48h") ? " is-soon" : "";
    var pillText = "官方通知";
    if (fx.holidayAlert === "suspended" && fx.activeHoliday) pillText = "今日 " + fx.activeHoliday.label + " · 暂停出款";
    else if ((fx.holidayAlert === "early_cutoff_open" || fx.holidayAlert === "early_cutoff_preopen") && fx.activeHoliday) pillText = "今日 " + fx.activeHoliday.label + " · 16:00 截单";
    else if (fx.holidayAlert === "early_cutoff_closed" && fx.activeHoliday) pillText = "今日 16:00 已截单 · 排队中";
    else if (fx.holidayAlert === "soon_48h" && fx.nextHoliday) pillText = "临近提醒 · " + fx.nextHoliday.shortDate;
    else if (fx.nextHoliday) pillText = "12月–1月节假日安排";

    var cutDates = futureOrToday.filter(function (x) { return x.type === "early_cutoff"; }).map(function (x) { return x.date.slice(5).replace("-", "/"); });
    var suspDates = futureOrToday.filter(function (x) { return x.type === "suspended"; }).map(function (x) { return x.date.slice(5).replace("-", "/"); });
    var briefHtml = "";
    if (fx.activeHoliday) {
      briefHtml = '<span class="cnh-hb ' + (fx.activeHoliday.type === "suspended" ? "susp" : "cut") + '">今日（' + esc(fx.activeHoliday.label) + '）' + esc(fx.activeHoliday.summary) + '</span>';
    } else {
      if (cutDates.length) briefHtml += '<span class="cnh-hb cut">' + esc(cutDates.join("、")) + ' 16:00 提前截单</span>';
      if (suspDates.length) briefHtml += '<span class="cnh-hb susp">' + esc(suspDates.join("、")) + ' 全天暂停出款</span>';
    }

    var autoOpen = fx.holidayAlert === "suspended" || fx.holidayAlert === "early_cutoff_open" || fx.holidayAlert === "early_cutoff_preopen" || fx.holidayAlert === "early_cutoff_closed";

    var tilesHtml = list.map(function (item) {
      var stCls = item.state === "today_closed" ? " is-today-off"
        : (item.state === "today_open" || item.state === "today_preopen") ? " is-today-on"
        : item.state === "soon_48h" ? " is-soon"
        : item.state === "past" ? " is-past" : "";
      var tagCls = item.type === "suspended" ? "susp" : "cut";
      var tagTxt = item.type === "suspended" ? "全天暂停出款" : "16:00 提前截单";
      var relTxt = (item.state === "today_closed" || item.state === "today_open" || item.state === "today_preopen") ? "今日生效"
        : item.state === "soon_48h" ? (item.daysUntil === 1 ? "明日" : "后日")
        : item.state === "past" ? "已过" : "";
      return '<div class="cnh-hol-item' + stCls + '">' +
        '<div class="cnh-hol-d1"><b>' + esc(item.shortDate) + '</b>' + (relTxt ? ('<em>' + esc(relTxt) + '</em>') : '') + '</div>' +
        '<div class="cnh-hol-d2">' + esc(item.weekday) + " · " + esc(item.label) + '</div>' +
        '<div class="cnh-hol-act ' + tagCls + '">' + esc(tagTxt) + '</div>' +
      '</div>';
    }).join("");

    return '<details class="cnh-hol' + alertCls + '" id="cnh-hol-box"' + (autoOpen ? " open" : "") + '>' +
      '<summary class="cnh-hol-sum">' +
        '<div class="cnh-hol-sum-l">' +
          '<span class="cnh-hol-head">' +
            '<span class="cnh-hol-ico" aria-hidden="true">' +
              '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="14" height="13" rx="2.5"></rect><path d="M7 2.5v3M13 2.5v3M3 8.5h14"></path></svg>' +
            '</span>' +
            '<b class="cnh-hol-title">节假日出款与截单公告</b>' +
            '<em class="cnh-hol-pill" id="cnh-hol-pill">' + esc(pillText) + '</em>' +
          '</span>' +
          '<div class="cnh-hol-briefs" id="cnh-hol-brief">' + briefHtml + '</div>' +
        '</div>' +
        '<span class="cnh-hol-chev" aria-hidden="true">▾</span>' +
      '</summary>' +
      '<div class="cnh-hol-body">' +
        '<div class="cnh-hol-grid">' + tilesHtml + '</div>' +
        '<div class="cnh-hol-foot"><span>⏳ ' + esc(fx.holidayQueueNote) + '</span><span class="cnh-hol-tz">统一以北京时间（UTC+8）为准</span></div>' +
      '</div>' +
    '</details>';
  }

  function syncLiveWindowDom() {
    if (!pubData || !pubData.cfg || /^#\/cnh\/admin\b/.test(location.hash)) return;
    var fx = computeLiveFxWindow();
    pubData.fxWindow = fx;
    var pill = g("cnh-win-pill");
    if (pill) {
      pill.className = "cnh-win " + fx.badgeCls;
      pill.innerHTML = "<i></i>" + esc(fx.badgeText);
    }
    var qNotice = g("cnh-queue-strip");
    if (qNotice) {
      qNotice.className = "cnh-queue-strip" + (fx.holidayAlert === "suspended" ? " is-susp" : "");
      if (!fx.open) {
        qNotice.style.display = "";
        qNotice.innerHTML = '<b>⏳ ' + esc(fx.queueReason || "当前非实时出金时段") + '</b><span>照常锁价转入 DAI · 2 秒链上验真后排入优先队列，将于' + esc(fx.nextOpenText) + '。</span>';
      } else if (fx.holidayAlert === "early_cutoff_open") {
        qNotice.style.display = "";
        qNotice.innerHTML = '<b>⏰ ' + esc(fx.windowText) + '</b><span>请在北京时间 ' + esc(fx.closeTimeText) + ' 前完成转入以享当日出款，之后订单自动顺延至下个工作日批量出金。</span>';
      } else {
        qNotice.style.display = "none";
      }
    }
    var subWin = g("cnh-q-win");
    if (subWin) subWin.textContent = fx.windowText;
    var holBox = g("cnh-hol-box");
    if (holBox) {
      var wasOpen = holBox.open;
      var tmpWrap = document.createElement("div");
      tmpWrap.innerHTML = renderHolidaySectionHtml(fx);
      var nextBox = tmpWrap.firstChild;
      if (nextBox) {
        nextBox.open = wasOpen || fx.holidayAlert === "suspended" || fx.holidayAlert === "early_cutoff_open" || fx.holidayAlert === "early_cutoff_preopen" || fx.holidayAlert === "early_cutoff_closed";
        holBox.parentNode.replaceChild(nextBox, holBox);
      } else {
        holBox.parentNode.removeChild(holBox);
      }
    }
    updateQuoteDom();
    updateRecipientFieldWarns(false);
  }

  function cancelSmartParse() {
    clearTimeout(clipTimer);
    clipTimer = 0;
    activeClipSeq = 0;
    pasteSeq++;
  }

  function setRecipientInputsLocked(locked) {
    var cfg = pubData && pubData.cfg;
    var tok = getCurAnubisTok();
    var canSub = !!(cfg && !cfg.paused && tok && tok.ready);
    ["cnh-amt", "cnh-max", "cnh-fill-min", "cnh-smart-in", "cnh-name", "cnh-mob", "cnh-idcard", "cnh-bank", "cnh-card", "cnh-rem", "cnh-wal", "cnh-smart-paste", "cnh-pay-now", "cnh-save-chk", "cnh-save-now", "cnh-clear-rec"].forEach(function (eid) {
      if (g(eid)) g(eid).disabled = !!locked;
    });
    if (g("cnh-go")) g("cnh-go").disabled = !!locked || !canSub;
    if (g("cnh-go-manual")) g("cnh-go-manual").disabled = !!locked || !canSub;
    Array.prototype.forEach.call(document.querySelectorAll("[data-cnh-paste], [data-cnh-bk], [data-cnh-amt], [data-cnh-card-idx], [data-cnh-del-idx]"), function (b) {
      b.disabled = !!locked;
    });
  }

  var NET_META = {
    ANUBIS: { label: "Anubis 链", short: "Anubis", txUrl: "" },
    TRC20:  { label: "Tron (TRC20)", short: "TRC20", txUrl: "https://tronscan.org/#/transaction/" },
    ERC20:  { label: "Ethereum (ERC20)", short: "ERC20", txUrl: "https://etherscan.io/tx/" },
    SOL:    { label: "Solana (SOL)", short: "Solana", txUrl: "https://solscan.io/tx/" }
  };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function g(id) { return document.getElementById(id); }
  function low(s) { return String(s || "").toLowerCase(); }
  function pad(a) { return low(a).replace(/^0x/, "").padStart(64, "0"); }
  function shortAddr(a) { a = String(a || ""); return a.length > 12 ? (a.slice(0, 6) + "…" + a.slice(-4)) : a; }
  function two(n) { return (n < 10 ? "0" : "") + Math.max(0, Math.floor(n)); }
  function round2(v) { return Math.round((Number(v) || 0) * 100) / 100; }
  function round4(v) { return Math.round((Number(v) || 0) * 10000) / 10000; }
  function round6(v) { return Math.round((Number(v) || 0) * 1e6) / 1e6; }
  function num(v, d) {
    var n = Number(v);
    return isFinite(n) ? n.toLocaleString("en-US", { minimumFractionDigits: d == null ? 2 : d, maximumFractionDigits: d == null ? 2 : d }) : "—";
  }
  function fmtTok(v, sym) {
    var n = Number(v);
    if (!isFinite(n)) return "—";
    var d = sym === "AiLGNS" ? (n < 1 ? 4 : 3) : (sym === "LGNS" ? 2 : 2);
    return n.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: d });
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

  function toRawAmount(valStr, dec) {
    var s = String(valStr || "").trim().replace(/,/g, "");
    if (!/^\d+(\.\d+)?$/.test(s)) return 0n;
    var parts = s.split(".");
    var intP = parts[0] || "0";
    var fracP = (parts[1] || "").slice(0, dec);
    while (fracP.length < dec) fracP += "0";
    return BigInt(intP) * (10n ** BigInt(dec)) + BigInt(fracP || "0");
  }

  function rawToFloat(raw, dec) {
    if (raw == null) return null;
    try {
      var b = BigInt(raw);
      if (dec === 9) return Number(b) / 1e9;
      return Number(b / (10n ** 12n)) / 1e6;
    } catch (e) { return null; }
  }

  function syncDraftFromDom() {
    if (g("cnh-name")) draft.name = g("cnh-name").value;
    if (g("cnh-mob")) draft.mobile = g("cnh-mob").value;
    if (g("cnh-idcard")) draft.idCard = g("cnh-idcard").value;
    if (g("cnh-bank")) draft.bankName = g("cnh-bank").value;
    if (g("cnh-card")) draft.cardNo = g("cnh-card").value;
    if (g("cnh-rem")) draft.remarks = g("cnh-rem").value;
    if (g("cnh-wal")) draft.wallet = g("cnh-wal").value;
  }

  function loadRememberPref() {
    if (rememberPrefTouched) return rememberCard;
    try {
      var v = localStorage.getItem(LS_REM_PREF);
      return v === "0" ? false : true;
    } catch (e) { return rememberCard; }
  }
  function saveRememberPref(on) {
    rememberPrefTouched = true;
    rememberCard = !!on;
    try { localStorage.setItem(LS_REM_PREF, rememberCard ? "1" : "0"); } catch (e) {}
    if (!rememberCard) clearSessionDraft();
  }
  function sanitizeSavedCard(raw) {
    if (!raw || typeof raw !== "object") return null;
    var name = cleanSingleField("name", raw.name || "");
    var mobile = cleanSingleField("mobile", raw.mobile || "");
    var idCard = cleanSingleField("idCard", raw.idCard || "");
    var bankName = cleanPasteStr(raw.bankName || "")
      .replace(/^(?:收款银行|开户银行|开户网点|开户行|所属银行|银行名称|银行)\s*[:：]\s*/, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 40);
    var cardNo = cleanSingleField("cardNo", raw.cardNo || "");
    var remarks = cleanPasteStr(raw.remarks || "").trim().slice(0, 60);
    if (!/^[\u4e00-\u9fa5·]{2,20}$/.test(name)) return null;
    if (!/^1[3-9]\d{9}$/.test(mobile)) return null;
    if (!/^\d{17}[\dX]$/.test(idCard)) return null;
    if (bankName.length < 2) return null;
    if (!/^\d{12,22}$/.test(cardNo)) return null;
    return {
      name: name,
      mobile: mobile,
      idCard: idCard,
      bankName: bankName,
      cardNo: cardNo,
      remarks: remarks,
      updatedAt: Number(raw.updatedAt) || Date.now()
    };
  }
  function loadSavedCards() {
    try {
      var arr = JSON.parse(localStorage.getItem(LS_CARDS) || "[]");
      if (!Array.isArray(arr)) return [];
      var out = [], seen = {};
      arr.forEach(function (item) {
        var c = sanitizeSavedCard(item);
        if (c && !seen[c.cardNo]) {
          seen[c.cardNo] = true;
          out.push(c);
        }
      });
      out.sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); });
      return out.slice(0, 5);
    } catch (e) { return []; }
  }
  function saveCardLocal(rec) {
    var c = sanitizeSavedCard(rec);
    if (!c) return false;
    c.updatedAt = Date.now();
    var list = loadSavedCards().filter(function (x) { return x.cardNo !== c.cardNo; });
    list.unshift(c);
    try {
      localStorage.setItem(LS_CARDS, JSON.stringify(list.slice(0, 5)));
      return true;
    } catch (e) { return false; }
  }
  function deleteSavedCard(cardNo) {
    var target = cleanSingleField("cardNo", cardNo || "");
    if (!target) return false;
    var list = loadSavedCards().filter(function (x) { return x.cardNo !== target; });
    try {
      if (!list.length) localStorage.removeItem(LS_CARDS);
      else localStorage.setItem(LS_CARDS, JSON.stringify(list));
      return true;
    } catch (e) { return false; }
  }
  function maskSavedCardLabel(c) {
    var nm = c && c.name ? (c.name.slice(0, 1) + "*") : "*";
    var bkRaw = String((c && c.bankName) || "");
    var bk = bkRaw === "中国银行" ? "中行" : bkRaw.replace(/^中国/, "").replace(/银行$/, "");
    if (!bk) bk = bkRaw.slice(0, 6);
    var tail = c && c.cardNo ? c.cardNo.slice(-4) : "****";
    return nm + " · " + bk + " " + tail;
  }
  function hasDraftRecipient() {
    return !!(
      String(draft.name || "").trim() ||
      String(draft.mobile || "").trim() ||
      String(draft.idCard || "").trim() ||
      String(draft.bankName || "").trim() ||
      String(draft.cardNo || "").trim()
    );
  }
  function saveSessionDraft() {
    if (!rememberCard) return;
    try {
      if (!hasDraftRecipient()) {
        sessionStorage.removeItem(SS_DRAFT);
        return;
      }
      sessionStorage.setItem(SS_DRAFT, JSON.stringify({
        name: String(draft.name || ""),
        mobile: String(draft.mobile || ""),
        idCard: String(draft.idCard || ""),
        bankName: String(draft.bankName || ""),
        cardNo: String(draft.cardNo || ""),
        remarks: String(draft.remarks || "")
      }));
    } catch (e) {}
  }
  function clearSessionDraft() {
    try { sessionStorage.removeItem(SS_DRAFT); } catch (e) {}
  }
  function loadSessionDraft() {
    try {
      var raw = JSON.parse(sessionStorage.getItem(SS_DRAFT) || "null");
      if (!raw || typeof raw !== "object") return null;
      var d = {
        name: String(raw.name || ""),
        mobile: String(raw.mobile || ""),
        idCard: String(raw.idCard || ""),
        bankName: String(raw.bankName || ""),
        cardNo: String(raw.cardNo || ""),
        remarks: String(raw.remarks || "")
      };
      if (!d.name.trim() && !d.mobile.trim() && !d.idCard.trim() && !d.bankName.trim() && !d.cardNo.trim()) return null;
      return d;
    } catch (e) { return null; }
  }
  function hydrateRecipientOnEnter() {
    rememberCard = loadRememberPref();
    if (hasDraftRecipient()) return false;
    var sd = rememberCard ? loadSessionDraft() : null;
    if (sd) {
      draft.name = sd.name;
      draft.mobile = sd.mobile;
      draft.idCard = sd.idCard;
      draft.bankName = sd.bankName;
      draft.cardNo = sd.cardNo;
      draft.remarks = sd.remarks;
      return true;
    }
    if (rememberCard && !userClearedDraft) {
      var cards = loadSavedCards();
      if (cards.length) {
        var c = cards[0];
        draft.name = c.name;
        draft.mobile = c.mobile;
        draft.idCard = c.idCard;
        draft.bankName = c.bankName;
        draft.cardNo = c.cardNo;
        draft.remarks = c.remarks || "";
        return true;
      }
    }
    return false;
  }
  function syncSavedCardActiveUi(cards) {
    var list = Array.isArray(cards) ? cards : loadSavedCards();
    var curCardNo = cleanSingleField("cardNo", g("cnh-card") ? g("cnh-card").value : draft.cardNo);
    Array.prototype.forEach.call(document.querySelectorAll("[data-cnh-card-idx]"), function (b) {
      var idx = Number(b.getAttribute("data-cnh-card-idx"));
      var c = list[idx];
      var chip = b.parentNode;
      if (chip && chip.classList) chip.classList.toggle("on", !!(c && curCardNo && c.cardNo === curCardNo));
    });
  }
  function applySavedCard(card, quiet, cardsSnapshot) {
    if (busy || !card) return false;
    cancelSmartParse();
    userClearedDraft = false;
    draft.name = card.name;
    draft.mobile = card.mobile;
    draft.idCard = card.idCard;
    draft.bankName = card.bankName;
    draft.cardNo = card.cardNo;
    draft.remarks = card.remarks || "";
    var pairs = [
      ["cnh-name", draft.name],
      ["cnh-mob", draft.mobile],
      ["cnh-idcard", draft.idCard],
      ["cnh-bank", draft.bankName],
      ["cnh-card", draft.cardNo],
      ["cnh-rem", draft.remarks]
    ];
    pairs.forEach(function (pair) {
      var el = g(pair[0]);
      if (el) {
        el.value = pair[1];
        if (!quiet && pair[1]) {
          el.classList.remove("cnh-flash");
          void el.offsetWidth;
          el.classList.add("cnh-flash");
        }
      }
    });
    if (g("cnh-smart-in")) g("cnh-smart-in").value = "";
    saveSessionDraft();
    activeRecFieldKey = "";
    syncSavedCardActiveUi(cardsSnapshot);
    updateRecipientFieldWarns(true);
    var msgEl = g("cnh-smart-msg");
    if (msgEl && !quiet) {
      msgEl.className = "cnh-smart-msg ok";
      msgEl.innerHTML = '<span>✅ 已一键填入本机常用收款卡：</span><b data-nolang>' + esc(maskSavedCardLabel(card)) + "</b>";
    }
    return true;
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
  var memPend = {};
  var SENDING_TTL_MS = 180e3;

  function loadPendMap() {
    var m = {};
    Object.keys(memPend).forEach(function (k) { if (memPend[k]) m[k] = memPend[k]; });
    try {
      var raw = JSON.parse(localStorage.getItem(LS_PEND) || "null");
      if (raw && typeof raw === "object") {
        if (raw.orderId && raw.tx) {
          if (!m[raw.orderId] || Number(raw.t || 0) >= Number(m[raw.orderId].t || 0)) m[raw.orderId] = raw;
        } else {
          Object.keys(raw).forEach(function (k) {
            var v = raw[k];
            if (v && (!m[k] || Number(v.t || 0) >= Number(m[k].t || 0))) m[k] = v;
          });
        }
      }
    } catch (e) {}
    return m;
  }
  function savePendMap(m) {
    memPend = {};
    Object.keys(m || {}).forEach(function (k) { if (m[k]) memPend[k] = m[k]; });
    try {
      var keys = Object.keys(memPend);
      if (!keys.length) localStorage.removeItem(LS_PEND);
      else localStorage.setItem(LS_PEND, JSON.stringify(memPend));
      return true;
    } catch (e) {
      return false;
    }
  }
  function addPendAnubis(obj) {
    if (!obj || !obj.orderId) return false;
    var m = loadPendMap();
    m[obj.orderId] = obj;
    return savePendMap(m);
  }
  function markPendVerified(orderId, txHash) {
    if (!orderId) return;
    var m = loadPendMap();
    var cur = m[orderId] || { orderId: orderId, tx: txHash || "" };
    if (txHash && cur.tx && low(cur.tx) !== low(txHash)) return;
    m[orderId] = Object.assign({}, cur, { status: "verified", tx: txHash || cur.tx || "", t: Date.now() });
    savePendMap(m);
  }
  function releaseSendingLock(orderId, lockId) {
    if (!orderId || !lockId) return;
    var m = loadPendMap();
    var cur = m[orderId];
    if (!cur || cur.status !== "sending" || cur.lockId !== lockId || cur.tx) return;
    delete m[orderId];
    savePendMap(m);
  }
  function gcPendByServerOrders(orders) {
    if (!Array.isArray(orders) || !orders.length) return;
    var m = loadPendMap();
    var changed = false;
    orders.forEach(function (o) {
      if (o && o.id && o.status && o.status !== "pending_usdt" && m[o.id]) {
        delete m[o.id];
        changed = true;
      }
    });
    if (changed) savePendMap(m);
  }
  function getPendForOrder(orderId) {
    if (!orderId) return null;
    var m = loadPendMap();
    var p = m[orderId];
    if (!p || !p.orderId) return null;
    if (p.status === "sending" && !p.tx && (Date.now() - Number(p.t || 0)) > SENDING_TTL_MS) return null;
    return (p.tx || p.status === "verified" || p.status === "sending") ? p : null;
  }
  function loadPendAnubis() {
    var m = loadPendMap();
    var list = Object.keys(m).map(function (k) { return m[k]; }).filter(function (x) {
      return x && x.orderId && x.tx && x.status !== "verified";
    });
    if (!list.length) return null;
    list.sort(function (a, b) { return Number(b.t || 0) - Number(a.t || 0); });
    return list[0];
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

  function getCurAnubisTok() {
    var list = (pubData && pubData.cfg && pubData.cfg.anubisTokens) || [];
    return list.filter(function (x) { return x.id === selAsset; })[0] || list[0] || { id: "DAI", sym: "DAI", dec: 18, priceUsd: 1, spreadBps: 0, quick: [10, 50, 100, 500, 1000], ready: false };
  }

  function calcQuoteLocal(asset, amount, prices, cfg) {
    var a = round6(Number(amount) || 0);
    var px = (asset === "USDT" || asset === "DAI") ? 1 : round6(Number((prices && prices[asset]) || 0));
    if (!(a > 0) || !(px > 0) || !cfg) {
      return { asset: asset, amount: 0, tokenPriceUsd: px, equivUsdt: 0, usdGross: 0, spreadBps: 0, spreadUsd: 0, platformFeeBps: 0, platformFeeUsd: 0, baxsFeeBps: 0, baxsCryptoFeeUsd: 0, platformTotalBps: 0, totalFeeBps: 0, usdNet: 0, cnhGross: 0, rmbTransferFee: (cfg && cfg.rmbTransferFee) || 0, cnhNet: 0, effRate: 0, effCnhPerToken: 0 };
    }
    var equivUsdt = round2(a * px);
    var usdGross = round4(a * px * Number(cfg.usdtToUsd || 0.99881));
    var baxsFeeBps = Math.min(200, Math.max(0, Number(cfg.cryptoFeeBps != null ? cfg.cryptoFeeBps : 30)));
    var daiCapBps = Math.min(200, Math.max(30, Number(cfg.daiCapBps != null ? cfg.daiCapBps : 200)));
    var platCapBps = Math.min(200, Math.max(0, Number(cfg.platformCapBps != null ? cfg.platformCapBps : 200)));
    var cfgPlatBps = Math.min(200, Math.max(0, Number(cfg.platformFeeBps != null ? cfg.platformFeeBps : 170)));
    var spreadBps = 0;
    var platformFeeBps = 0;
    if (asset === "USDT" || asset === "DAI") {
      var rawPlat = Math.min(platCapBps, cfgPlatBps + (asset === "DAI" ? Number(cfg.daiSpreadBps || 0) : 0));
      platformFeeBps = Math.max(0, Math.min(rawPlat, Math.max(0, daiCapBps - baxsFeeBps)));
    } else {
      spreadBps = Math.min(platCapBps, Math.max(0, Number(cfg.tokenSpreadBps != null ? cfg.tokenSpreadBps : 100)));
      platformFeeBps = Math.max(0, Math.min(cfgPlatBps, platCapBps - spreadBps));
    }
    var platformTotalBps = spreadBps + platformFeeBps;
    var totalFeeBps = platformTotalBps + baxsFeeBps;
    var spreadUsd = round4(usdGross * (spreadBps / 10000));
    var platformFeeUsd = round4(usdGross * (platformFeeBps / 10000));
    var baxsCryptoFeeUsd = round4(usdGross * (baxsFeeBps / 10000));
    var usdNet = Math.max(0, round4(usdGross - spreadUsd - platformFeeUsd - baxsCryptoFeeUsd));
    var cnhGross = round2(usdNet * Number(cfg.usdToCnh || 6.668));
    var rmbFee = Number(cfg.rmbTransferFee || 0);
    var cnhNet = Math.max(0, round2(cnhGross - rmbFee));
    return {
      asset: asset,
      amount: a,
      tokenPriceUsd: px,
      equivUsdt: equivUsdt,
      usdGross: usdGross,
      spreadBps: spreadBps,
      spreadUsd: spreadUsd,
      platformFeeBps: platformFeeBps,
      platformFeeUsd: platformFeeUsd,
      baxsFeeBps: baxsFeeBps,
      baxsCryptoFeeUsd: baxsCryptoFeeUsd,
      platformTotalBps: platformTotalBps,
      totalFeeBps: totalFeeBps,
      usdNet: usdNet,
      cnhGross: cnhGross,
      rmbTransferFee: rmbFee,
      cnhNet: cnhNet,
      effRate: equivUsdt > 0 ? round4(cnhNet / equivUsdt) : 0,
      effCnhPerToken: a > 0 ? round4(cnhNet / a) : 0
    };
  }

  function refreshWalletBalances() {
    var kit = K();
    if (!account || !kit || !kit.balance || !pubData || !pubData.cfg) return Promise.resolve();
    var toks = pubData.cfg.anubisTokens || [];
    if (A.nameOf && !accDomain) {
      A.nameOf(account).then(function (nm) {
        if (nm) { accDomain = nm; if (A.isCurrent(rid) && !/^#\/cnh\/admin\b/.test(location.hash)) updateBalDom(); }
      }, function () {});
    }
    return Promise.all(toks.map(function (t) {
      return kit.balance(t.addr, account).then(function (w) {
        bals[t.id] = rawToFloat(w, t.dec);
      }, function () {});
    })).then(function () {
      if (A.isCurrent(rid) && !/^#\/cnh\/admin\b/.test(location.hash)) updateBalDom();
    });
  }

  function updateBalDom() {
    var wEl = g("cnh-wal-who");
    if (wEl && account) {
      var gn = accDomain && A.nameGen ? (A.nameGen(account) || A.nameGen(accDomain)) : 0;
      if (accDomain && gn > 0 && A.nameHtml) wEl.innerHTML = A.nameHtml(account, accDomain, "", gn) + ' <span class="muted">(' + esc(shortAddr(account)) + ")</span>";
      else wEl.textContent = accDomain ? (accDomain + " (" + shortAddr(account) + ")") : shortAddr(account);
    }
    ["DAI", "AiLGNS", "LGNS"].forEach(function (sym) {
      var el = g("cnh-bal-" + sym);
      if (el) el.textContent = bals[sym] != null ? ("余额 " + fmtTok(bals[sym], sym)) : (account ? "读取中…" : "连接查看余额");
    });
    var curBalEl = g("cnh-cur-bal");
    if (curBalEl && payMode === "anubis") {
      curBalEl.textContent = bals[selAsset] != null ? ("可用 " + fmtTok(bals[selAsset], selAsset) + " " + selAsset) : "";
    }
    var maxEl = g("cnh-max");
    if (maxEl && payMode === "anubis") {
      maxEl.hidden = !(bals[selAsset] > 0);
    }
  }

  var pubFetchSeq = 0;
  function fetchPublic(extraId, forceRefresh) {
    var reqSeq = ++pubFetchSeq;
    var reqAcc = low(account);
    var ids = loadSavedIds();
    if (extraId && ids.indexOf(extraId) < 0) ids.unshift(extraId);
    var qs = [];
    if (ids.length) qs.push("orders=" + encodeURIComponent(ids.slice(0, 20).join(",")));
    if (account) qs.push("a=" + encodeURIComponent(account));
    if (forceRefresh) qs.push("refresh=1");
    return fetch("/api/cnh" + (qs.length ? ("?" + qs.join("&")) : "")).then(function (r) { return r.json(); }).then(function (j) {
      if (reqSeq !== pubFetchSeq || low(account) !== reqAcc) return pubData;
      if (j && j.ok) {
        if (Number(j.now) > 1e12) serverClockOffset = Number(j.now) - Date.now();
        pubData = j;
        var nets = (j.cfg && j.cfg.nets) || [];
        var cur = nets.filter(function (x) { return x.id === selNet; })[0];
        if (!cur || !cur.ready) {
          var firstReady = nets.filter(function (x) { return x.ready; })[0];
          if (firstReady) selNet = firstReady.id;
        }
        if (j.cfg) {
          payMode = "anubis";
          selAsset = "DAI";
        }
        if (!activeId && j.orders && j.orders.length) activeId = j.orders[0].id;
        gcPendByServerOrders(j.orders || []);
      }
      return pubData;
    });
  }

  function txLinkHtml(net, hash) {
    if (!hash) return '<span class="muted">尚未提交</span>';
    var shortH = hash.length > 22 ? (hash.slice(0, 10) + "…" + hash.slice(-8)) : hash;
    // Anubis 链严守全站中文账本规范：绝不跳外部官方浏览器
    if (net === "ANUBIS") {
      return '<a class="cnh-txlk mono" href="#/scan/tx/' + esc(hash) + '">' + esc(shortH) + "（中文账本）›</a>";
    }
    var m = NET_META[net];
    if (m && m.txUrl) {
      return '<a class="cnh-txlk mono" href="' + esc(m.txUrl + hash) + '" target="_blank" rel="noopener">' + esc(shortH) + " ↗</a>";
    }
    return '<code class="mono">' + esc(shortH) + "</code>";
  }

  function statusBadge(st) {
    var meta = (pubData && pubData.statusMeta && pubData.statusMeta[st]) || (admData && admData.statusMeta && admData.statusMeta[st]) || { label: st, tone: "muted" };
    return '<span class="cnh-st ' + esc(meta.tone || "muted") + '">' + esc(meta.label || st) + "</span>";
  }

  function defaultAmtForAsset(sym) {
    if (sym === "AiLGNS") return "0.3";
    if (sym === "LGNS") return "2500";
    return "250";
  }

  function calcMinTokenForCnh(asset, minCnh, prices, cfg) {
    var target = Number(minCnh || 1500);
    if (!(target > 0)) return 0;
    var q1 = calcQuoteLocal(asset, 1, prices, cfg);
    if (!(q1.effCnhPerToken > 0)) return 0;
    var raw = (target + Number((cfg && cfg.rmbTransferFee) || 0)) / q1.effCnhPerToken;
    // 略上取整防汇率小数截断刚好差 1 分
    var step = asset === "AiLGNS" ? 1000 : (asset === "LGNS" ? 1 : 1);
    return Math.ceil(raw * 1.003 * step) / step;
  }

  function updateQuoteDom() {
    if (!pubData || !pubData.cfg) return;
    var cfg = pubData.cfg;
    var activeAsset = payMode === "anubis" ? selAsset : "USDT";
    var q = calcQuoteLocal(activeAsset, amtStr, pubData.prices, cfg);

    var outEl = g("cnh-q-cnh");
    if (outEl) {
      outEl.textContent = "";
      var yenSm = document.createElement("small");
      yenSm.textContent = "¥";
      outEl.appendChild(yenSm);
      outEl.appendChild(document.createTextNode(q.cnhNet > 0 ? num(q.cnhNet, 2) : "0.00"));
    }

    var rateEl = g("cnh-q-rate");
    if (rateEl) {
      if (q.cnhNet > 0) {
        rateEl.textContent = "";
        var rateNum = document.createElement("span");
        rateNum.setAttribute("data-nolang", "");
        rateNum.textContent = "1 " + activeAsset + " ≈ ¥" + num(q.effCnhPerToken, 4);
        var rateNote = document.createElement("span");
        rateNote.textContent = " · 已含全部费用，不再另扣";
        rateEl.appendChild(rateNum);
        rateEl.appendChild(rateNote);
      } else {
        rateEl.textContent = "输入 DAI 数量实时计算实到金额";
      }
    }

    var eqEl = g("cnh-amt-eq");
    if (eqEl) {
      eqEl.textContent = q.equivUsdt > 0 ? ("≈ $" + num(q.equivUsdt, 2) + " USD") : "";
    }

    var minCnh = Number(cfg.minCnh != null ? cfg.minCnh : 1500);
    var minEl = g("cnh-min-hint");
    if (minEl) {
      if (minCnh > 0 && q.cnhNet < minCnh) {
        var needTok = calcMinTokenForCnh(activeAsset, minCnh, pubData.prices, cfg);
        var lack = Math.max(0, round2(minCnh - q.cnhNet));
        minEl.className = "cnh-min-hint show";
        minEl.innerHTML =
          '<span>⚠️ 单笔最低起兑 <b>¥' + num(minCnh, 0) + ' 人民币</b>' +
          (q.cnhNet > 0 ? ('（当前预计 ¥' + num(q.cnhNet, 2) + '，还差 ¥' + num(lack, 2) + '）') : '') + '</span>' +
          (needTok > 0
            ? ('<button type="button" class="cnh-min-fill" id="cnh-fill-min"' + (busy ? " disabled" : "") + '>⚡ 一键凑满 ¥' + num(minCnh, 0) + '（约 ' + fmtTok(needTok, activeAsset) + ' ' + esc(activeAsset) + '）</button>')
            : "");
        var fmBtn = g("cnh-fill-min");
        if (fmBtn) {
          fmBtn.onclick = function () {
            if (busy) return;
            amtStr = String(needTok);
            var amtInEl = g("cnh-amt");
            if (amtInEl) amtInEl.value = amtStr;
            Array.prototype.forEach.call(document.querySelectorAll("[data-cnh-amt]"), function (b) {
              b.classList.toggle("on", Number(b.getAttribute("data-cnh-amt")) === Number(amtStr));
            });
            updateQuoteDom();
            updateRecipientFieldWarns(false);
          };
        }
      } else {
        minEl.className = "cnh-min-hint";
        minEl.innerHTML = "";
      }
    }

    var goBtn = g("cnh-go");
    var ctaMeta = g("cnh-cta-meta");
    var fxNow = computeLiveFxWindow();
    if (ctaMeta) {
      ctaMeta.className = "cnh-opus-eta " + (fxNow.open ? "open" : "queue");
      if (fxNow.open) {
        ctaMeta.innerHTML = fxNow.holidayAlert === "early_cutoff_open"
          ? ('<strong>1–3 小时</strong><p>今日 <b>' + esc(fxNow.closeTimeText) + '</b> 前完成转入，一般 1–3 小时内合规直付到卡，最快约 30 分钟。</p><p class="cnh-opus-eta-sub">超时后订单自动锁价排队，顺延至下个工作日 09:30（北京时间）起按顺序出款。</p>')
          : '<strong>1–3 小时</strong><p>工作日实时出金时段，一般 1–3 小时内合规直付到卡，最快约 30 分钟。</p><p class="cnh-opus-eta-sub">夜间、周末及法定节假日照常锁价接单，下个工作日 09:30（北京时间）按顺序出款。</p>';
      } else {
        ctaMeta.innerHTML = '<strong>锁价排队</strong><p><span>' + esc(fxNow.queueReason || "当前非实时出金时段") + '</span><span>，现在下单自动锁价，将于</span><span>' + esc(fxNow.nextOpenText || "下个工作日 09:30（北京时间）按顺序批量出金") + '</span><span>。</span></p><p class="cnh-opus-eta-sub">工作日实时出金时段为周一至周五 09:30–18:30（北京时间），一般 1–3 小时到账。</p>';
      }
    }
    if (goBtn && !busy && payMode === "anubis" && cfg.anubisReady && !cfg.paused) {
      var dispAmt = Number(amtStr) > 0 ? (amtStr + " DAI") : "DAI";
      goBtn.textContent = "";
      var spHead = document.createElement("span");
      spHead.textContent = fxNow.open ? "确认出金 · 转入 " : "确认排队出金 · 转入 ";
      goBtn.appendChild(spHead);
      var spAmt = document.createElement("span");
      spAmt.setAttribute("data-nolang", "");
      spAmt.textContent = dispAmt;
      goBtn.appendChild(spAmt);
      if (q.cnhNet > 0) {
        var spMid = document.createElement("span");
        spMid.textContent = "，实到 ";
        goBtn.appendChild(spMid);
        var emCnh = document.createElement("em");
        emCnh.setAttribute("data-nolang", "");
        emCnh.textContent = "¥ " + num(q.cnhNet, 2);
        goBtn.appendChild(emCnh);
      }
    }
  }

  function cleanPasteStr(s) {
    return String(s == null ? "" : s)
      .replace(/[\u200B-\u200D\uFEFF\u00A0]/g, " ")
      .replace(/[\uFF01-\uFF5E]/g, function (ch) { return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0); })
      .replace(/\u3000/g, " ");
  }

  function isValidCnId18(id) {
    var s = String(id || "").toUpperCase();
    if (!/^[1-8]\d{5}(19\d{2}|20[0-2]\d)(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])\d{3}[\dX]$/.test(s)) return false;
    var w = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2];
    var map = "10X98765432";
    var sum = 0;
    for (var i = 0; i < 17; i++) sum += Number(s[i]) * w[i];
    return map[sum % 11] === s[17];
  }

  var BANK_ALIASES = [
    ["中国工商银行", ["中国工商银行", "工商银行", "工行", "ICBC"]],
    ["中国建设银行", ["中国建设银行", "建设银行", "建行", "CCB"]],
    ["中国农业银行", ["中国农业银行", "农业银行", "农行", "ABC"]],
    ["中国银行", ["中国银行", "中行", "BOC"]],
    ["招商银行", ["招商银行", "招行", "CMB"]],
    ["交通银行", ["交通银行", "交行", "BOCOM"]],
    ["中国邮政储蓄银行", ["中国邮政储蓄银行", "邮政储蓄银行", "邮储银行", "中国邮政", "邮储", "PSBC"]],
    ["平安银行", ["平安银行", "平安", "PAB"]],
    ["浦发银行", ["上海浦东发展银行", "浦东发展银行", "浦发银行", "浦发", "SPDB"]],
    ["中信银行", ["中信银行", "中信", "CITIC"]],
    ["兴业银行", ["兴业银行", "兴业", "CIB"]],
    ["中国民生银行", ["中国民生银行", "民生银行", "民生", "CMBC"]],
    ["中国光大银行", ["中国光大银行", "光大银行", "光大", "CEB"]],
    ["广发银行", ["广发银行", "广东发展银行", "广发", "CGB"]],
    ["华夏银行", ["华夏银行", "华夏", "HXB"]],
    ["浙商银行", ["浙商银行", "CZB"]],
    ["渤海银行", ["渤海银行", "CBHB"]],
    ["北京银行", ["北京银行"]],
    ["上海银行", ["上海银行"]],
    ["宁波银行", ["宁波银行"]],
    ["江苏银行", ["江苏银行"]],
    ["杭州银行", ["杭州银行"]],
    ["南京银行", ["南京银行"]],
    ["农村商业银行", ["农村商业银行", "农商银行", "农商行"]]
  ];

  function matchBankInText(txt) {
    var s = cleanPasteStr(txt);
    // 先剔除字段标签词与「银行卡/银行账号」，避免把「收款银行卡号」「收款人张三工商银行」吞入银行名
    var cleaned = s
      .replace(/(?:收款人姓名|收款人|开户人|开户名|持卡人|户名|姓名|手机号|手机|电话|身份证号|身份证|银行卡号|银行卡|银行账号|收款银行|开户银行|开户网点|开户行|所属银行|银行名称)\s*[:：]?/g, " ")
      .replace(/(?:的|为|是)(?=[\u4e00-\u9fa5]{2,18}银行)/g, " ");
    var up = cleaned.toUpperCase();
    // 1) 优先在独立分词中保留完整「…银行」全称（如「重庆农村商业银行」「中信百信银行」），绝不用简称子串静默改写真实开户行
    var segs = cleaned.split(/[\s,，;；:：、|/\\()（）\[\]【】\r\n]+/).filter(Boolean);
    for (var si = 0; si < segs.length; si++) {
      var fullM = segs[si].match(/^([\u4e00-\u9fa5]{2,20}银行)/);
      if (fullM && !/^(?:收款|开户|所属|个人|借记|储蓄)银行$/.test(fullM[1])) return fullM[1];
    }
    var anyM = cleaned.match(/([\u4e00-\u9fa5]{2,20}银行)/);
    if (anyM && !/^(?:收款|开户|所属|个人|借记|储蓄)银行$/.test(anyM[1])) return anyM[1];
    // 2) 仅在未出现完整银行名时，按常见简称/英文代码标准化
    for (var i = 0; i < BANK_ALIASES.length; i++) {
      var std = BANK_ALIASES[i][0];
      var keys = BANK_ALIASES[i][1];
      for (var j = 0; j < keys.length; j++) {
        var k = keys[j];
        if (/^[A-Z]+$/.test(k)) {
          if (new RegExp("(^|[^A-Z])" + k + "([^A-Z]|$)").test(up)) return std;
        } else if (cleaned.indexOf(k) >= 0) {
          return std;
        }
      }
    }
    return "";
  }

  function cleanSingleField(field, raw) {
    var s = cleanPasteStr(raw).trim();
    if (field === "name") {
      return s.replace(/^(?:收款人姓名|收款人|开户人|开户名|持卡人|户名|姓名)\s*[:：]\s*/, "").replace(/\s+/g, "").trim();
    }
    if (field === "mobile") {
      return s.replace(/^(?:手机号|手机|电话|联系电话)\s*[:：]\s*/, "").replace(/[\s\-()（）]/g, "").replace(/^\+?86(?=1[3-9]\d{9}$)/, "");
    }
    if (field === "idCard") {
      return s.replace(/^(?:身份证号|身份证|证件号)\s*[:：]\s*/, "").replace(/[\s\-]/g, "").toUpperCase();
    }
    if (field === "bankName") {
      var b = s.replace(/^(?:收款银行|开户银行|开户网点|开户行|所属银行|银行名称|银行)\s*[:：]\s*/, "").replace(/\s+/g, " ").trim();
      var std = matchBankInText(b);
      return std || b;
    }
    if (field === "cardNo") {
      return s.replace(/^(?:银行卡号|收款账号|收款卡号|借记卡号|储蓄卡号|卡号|账号)\s*[:：]\s*/, "").replace(/[\s\-]/g, "");
    }
    return s;
  }

  // 智能解析银行 App / 微信复制的整段收款信息（自动识别姓名、手机号、身份证、银行、银行卡号）
  function parseBankClipboard(raw) {
    var text = cleanPasteStr(raw).trim();
    var out = { name: "", mobile: "", idCard: "", bankName: "", cardNo: "" };
    if (!text) return out;

    var lines = text.split(/[\r\n]+/).map(function (x) { return x.trim(); }).filter(Boolean);

    // 1) 优先按带标签的行精确提取（如「户名：张三」「卡号：6222 ...」「开户行：...」）
    lines.forEach(function (ln) {
      var mn = ln.match(/(?:收款人姓名|收款人|开户人|开户名|持卡人|户名|姓名)[ \t]*[:：\s][ \t]*([\u4e00-\u9fa5·]{2,10})/);
      if (mn && !out.name && !/银行|支行|分行|卡号|账号/.test(mn[1])) out.name = mn[1];

      var mm = ln.match(/(?:手机号|手机|电话|联系电话)[ \t]*[:：\s][ \t]*(?:\+?86[ \t\-]?)?(1[3-9](?:[ \t\-]?\d){9})(?!\d)/);
      if (mm && !out.mobile) out.mobile = mm[1].replace(/[ \t\-]/g, "");

      var mi = ln.match(/(?:身份证号|身份证|证件号)[ \t]*[:：\s][ \t]*([\d \t\-]{17,22}[\dXx])(?![\dXx])/);
      if (mi && !out.idCard) {
        var cid = mi[1].replace(/[ \t\-]/g, "").toUpperCase();
        if (/^\d{17}[\dX]$/.test(cid)) out.idCard = cid;
      }

      var mc = ln.match(/(?:银行卡号|收款账号|收款卡号|借记卡号|储蓄卡号|卡号|账号)[ \t]*[:：\s][ \t]*([\d][\d \t\-]{11,28}\d)(?!\d)/);
      if (mc && !out.cardNo) {
        var cnum = mc[1].replace(/[ \t\-]/g, "");
        if (/^\d{12,22}$/.test(cnum) && cnum !== out.idCard) out.cardNo = cnum;
      }

      var mb = ln.match(/(?:收款银行|开户银行|开户网点|开户行|所属银行|银行名称)[ \t]*[:：\s][ \t]*([^\s,，;；]{2,40})/) ||
        ln.match(/(?:^|[\s,，;；])银行[ \t]*[:：][ \t]*([^\s,，;；]{2,40})/);
      if (mb && !out.bankName) {
        var rawB = mb[1].trim();
        if (rawB && !/^\d+$/.test(rawB)) out.bankName = matchBankInText(rawB) || rawB;
      }
    });

    // 2) 全文智能匹配银行名
    if (!out.bankName) out.bankName = matchBankInText(text);

    // 3) 按行扫描数字段（先提取独立连续数字，再提取按 3–4 位分组的带空格/横杠卡号或手机号，绝不把同行卡号和手机号误拼在一起！）
    var cardCands = [];
    lines.forEach(function (ln) {
      var seenToks = [];
      var pushTok = function (t) { if (t && seenToks.indexOf(t) < 0) seenToks.push(t); };
      // 3a) 独立连续数字（不跨空格合并相邻字段）
      (ln.match(/(?:^|[^\d])(?:\+?86[ \t\-]?)?1[3-9]\d{9}(?!\d)/g) || []).forEach(function (t) { pushTok(t.replace(/^[^\d+]+/, "")); });
      (ln.match(/(?:^|[^\d])\d{17}[\dXx](?![\dXx])/g) || []).forEach(function (t) { pushTok(t.replace(/^[^\d]+/, "")); });
      (ln.match(/(?:^|[^\d])\d{12,22}(?!\d)/g) || []).forEach(function (t) { pushTok(t.replace(/^[^\d]+/, "")); });
      // 3b) 带空格/横杠分组的手机号（如 +86 138-0013-8000）与银行卡号（如 6225 8801 2345 6789）
      (ln.match(/(?:\+?86[ \t\-]?)?1[3-9]\d[ \t\-]\d{4}[ \t\-]\d{4}(?!\d)/g) || []).forEach(pushTok);
      (ln.match(/\d{4}(?:[ \t\-]\d{4}){2,4}(?:[ \t\-]\d{1,4})?(?!\d)/g) || []).forEach(pushTok);
      seenToks.forEach(function (tok) {
        var rawNoSep = tok.replace(/[ \t\-]/g, "").toUpperCase();
        var no86 = rawNoSep.replace(/^\+?86(?=1[3-9]\d{9}$)/, "");
        if (no86 === out.idCard || no86 === out.cardNo || no86 === out.mobile) return;

        // 优先检查 18 位身份证（带 X 或通过 ISO 7064 校验位）
        if (!out.idCard && /^\d{17}[\dX]$/.test(rawNoSep) && (/X$/.test(rawNoSep) || isValidCnId18(rawNoSep))) {
          out.idCard = rawNoSep;
          return;
        }
        // 检查 11 位手机号
        if (!out.mobile && /^1[3-9]\d{9}$/.test(no86)) {
          out.mobile = no86;
          return;
        }
        // 其余 12–22 位纯数字作为银行卡候选
        if (/^\d{12,22}$/.test(rawNoSep)) {
          cardCands.push(rawNoSep);
        }
      });
    });
    if (!out.cardNo && cardCands.length) {
      cardCands.sort(function (a, b) {
        var sa = (/^(62|4|5|9|60)/.test(a) ? 2 : 0) + (a.length >= 16 && a.length <= 19 ? 2 : 0);
        var sb = (/^(62|4|5|9|60)/.test(b) ? 2 : 0) + (b.length >= 16 && b.length <= 19 ? 2 : 0);
        return sb - sa;
      });
      out.cardNo = cardCands[0];
    }

    // 4) 若未通过标签匹配到中文姓名，先移除完整银行名/简称与网点名，再移除字段标签后推断 2–5 字姓名
    if (!out.name) {
      var badKw = /银行|支行|分行|网点|储蓄|借记|信用|卡号|账号|户名|姓名|收款|开户|手机|电话|身份|证件|人民币|备注|信息|复制|中国|股份有限公司|有限公司|股份|金融|转账|汇款|联行|清算/;
      var stripped = text.replace(/[\u4e00-\u9fa5]{2,18}(?:银行|支行|分行|网点)/g, " ");
      for (var bi = 0; bi < BANK_ALIASES.length; bi++) {
        var bKeys = BANK_ALIASES[bi][1];
        for (var bj = 0; bj < bKeys.length; bj++) {
          if (!/^[A-Z]+$/.test(bKeys[bj]) && stripped.indexOf(bKeys[bj]) >= 0) {
            stripped = stripped.split(bKeys[bj]).join(" ");
          }
        }
      }
      stripped = stripped.replace(/(?:收款人姓名|收款人|开户人|开户名|持卡人|户名|姓名|手机号|手机|电话|身份证号|身份证|证件号|银行卡号|收款账号|收款卡号|卡号|账号|收款银行|开户银行|开户网点|开户行|所属银行|银行名称|银行)\s*[:：]?/g, " ");
      var parts = stripped.split(/[\s,，;；:：、|/\\()（）\[\]【】\r\n]+/).filter(Boolean);
      for (var p = 0; p < parts.length; p++) {
        var seg = parts[p].trim();
        if (/^[\u4e00-\u9fa5·]{2,5}$/.test(seg) && !badKw.test(seg)) {
          out.name = seg;
          break;
        }
      }
    }

    return out;
  }

  function applySmartBankParse(rawText, quiet) {
    var parsed = parseBankClipboard(rawText);
    var map = [
      ["name", "cnh-name", "姓名"],
      ["mobile", "cnh-mob", "手机号"],
      ["idCard", "cnh-idcard", "身份证"],
      ["bankName", "cnh-bank", "银行"],
      ["cardNo", "cnh-card", "银行卡号"]
    ];
    var filled = [];
    map.forEach(function (row) {
      var k = row[0], eid = row[1], lb = row[2];
      if (!parsed[k]) return;
      draft[k] = parsed[k];
      var el = g(eid);
      if (el) {
        el.value = parsed[k];
        el.classList.remove("cnh-flash");
        void el.offsetWidth;
        el.classList.add("cnh-flash");
      }
      filled.push(lb);
    });
    if (filled.length) {
      activeRecFieldKey = "";
      userClearedDraft = false;
      saveSessionDraft();
      syncSavedCardActiveUi();
      updateRecipientFieldWarns(true);
    }
    var msgEl = g("cnh-smart-msg");
    if (msgEl && !quiet) {
      if (filled.length) {
        var missing = map.filter(function (row) { return !(g(row[1]) && g(row[1]).value.trim()); }).map(function (row) { return row[2]; });
        msgEl.className = "cnh-smart-msg ok";
        msgEl.textContent = "✅ 已自动填入：" + filled.join("、") + (missing.length ? ("（还差 " + missing.join("、") + " 请补充）") : "（5 项已全部就绪！）");
      } else {
        msgEl.className = "cnh-smart-msg warn";
        msgEl.textContent = "未识别出标准银行卡字段，请核对后直接粘贴到对应输入框即可";
      }
    }
    return filled.length;
  }

  function cnhGuard() {
    return (typeof window !== "undefined" && window.AIL_CNH_GUARD) ? window.AIL_CNH_GUARD : null;
  }

  function updateRecipientFieldWarns(strictCardLen) {
    var gd = cnhGuard();
    var nameEl = g("cnh-name");
    var nameWarn = g("cnh-name-warn");
    if (nameEl && nameWarn) {
      var nm = cleanSingleField("name", nameEl.value || "");
      var trad = (gd && gd.detectTradName && nm) ? gd.detectTradName(nm) : null;
      if (trad && trad.hasTrad) {
        var nextTradKey = trad.tradChars.join(",") + "|" + trad.simplified;
        if (nameWarn.hidden || nameWarn.dataset.tradKey !== nextTradKey) {
          nameWarn.dataset.tradKey = nextTradKey;
          nameWarn.className = "cnh-field-warn err";
          nameWarn.hidden = false;
          nameWarn.textContent = "";
          var sp = document.createElement("span");
          sp.appendChild(document.createTextNode("⚠️ 检测到繁体字（"));
          var bChars = document.createElement("b");
          bChars.setAttribute("data-nolang", "");
          bChars.textContent = trad.tradChars.join("、");
          sp.appendChild(bChars);
          sp.appendChild(document.createTextNode("），银行实名校验要求与大陆身份证一致的简体中文"));
          var btn = document.createElement("button");
          btn.type = "button";
          btn.className = "cnh-mini pri cnh-trad-fix";
          btn.appendChild(document.createTextNode("一键转为简体："));
          var bSimp = document.createElement("span");
          bSimp.setAttribute("data-nolang", "");
          bSimp.textContent = trad.simplified;
          btn.appendChild(bSimp);
          btn.onmousedown = function (e) { if (e && e.preventDefault) e.preventDefault(); };
          btn.onclick = function () {
            if (busy) return;
            var curEl = g("cnh-name");
            if (!curEl) return;
            cancelSmartParse();
            var curClean = cleanSingleField("name", curEl.value || "");
            var curGd = cnhGuard();
            var res = curGd && curGd.detectTradName ? curGd.detectTradName(curClean) : trad;
            var nextName = (res && res.simplified) ? res.simplified : trad.simplified;
            curEl.value = nextName;
            draft.name = nextName;
            userClearedDraft = false;
            saveSessionDraft();
            syncSavedCardActiveUi();
            activeRecFieldKey = "";
            curEl.classList.remove("cnh-flash");
            void curEl.offsetWidth;
            curEl.classList.add("cnh-flash");
            updateRecipientFieldWarns(false);
          };
          nameWarn.appendChild(sp);
          nameWarn.appendChild(btn);
        }
      } else {
        delete nameWarn.dataset.tradKey;
        nameWarn.className = "cnh-field-warn";
        nameWarn.hidden = true;
        nameWarn.textContent = "";
      }
    }

    var cardEl = g("cnh-card");
    var cardWarn = g("cnh-card-warn");
    if (cardEl && cardWarn) {
      var cNo = cleanSingleField("cardNo", cardEl.value || "");
      if (!cNo) {
        cardWarn.className = "cnh-field-warn";
        cardWarn.hidden = true;
        cardWarn.textContent = "";
      } else if (gd && gd.checkMainlandDebitCard) {
        var digitsOnly = /^\d+$/.test(cNo);
        if (!digitsOnly) {
          cardWarn.className = "cnh-field-warn err";
          cardWarn.hidden = false;
          cardWarn.textContent = "⛔ 银行卡号应为纯数字（16–19 位大陆银联 62 开头个人一类储蓄卡）";
        } else if (cNo.length >= 16) {
          var chk = gd.checkMainlandDebitCard(cNo);
          if (!chk.ok) {
            cardWarn.className = "cnh-field-warn err";
            cardWarn.hidden = false;
            cardWarn.textContent = "⛔ " + chk.error;
          } else if (chk.warns && chk.warns.length) {
            cardWarn.className = "cnh-field-warn warn";
            cardWarn.hidden = false;
            cardWarn.textContent = "⚠️ " + chk.warns.join("；");
          } else {
            cardWarn.className = "cnh-field-warn";
            cardWarn.hidden = true;
            cardWarn.textContent = "";
          }
        } else if (cNo.length >= 6 && gd.detectCardPrefixIssue) {
          var pfx = gd.detectCardPrefixIssue(cNo);
          if (pfx) {
            cardWarn.className = "cnh-field-warn err";
            cardWarn.hidden = false;
            cardWarn.textContent = "⛔ " + pfx.error;
          } else if (strictCardLen) {
            cardWarn.className = "cnh-field-warn err";
            cardWarn.hidden = false;
            cardWarn.textContent = "⛔ 请填写完整的 16–19 位中国大陆银联 62 开头个人一类储蓄卡号（当前 " + cNo.length + " 位）";
          } else {
            cardWarn.className = "cnh-field-warn";
            cardWarn.hidden = true;
            cardWarn.textContent = "";
          }
        } else if (strictCardLen) {
          cardWarn.className = "cnh-field-warn err";
          cardWarn.hidden = false;
          cardWarn.textContent = "⛔ 请填写完整的 16–19 位中国大陆银联 62 开头个人一类储蓄卡号（当前 " + cNo.length + " 位）";
        } else {
          cardWarn.className = "cnh-field-warn";
          cardWarn.hidden = true;
          cardWarn.textContent = "";
        }
      }
    }
    syncRecipientStepStates();
  }

  function syncRecipientStepStates(nextFocusKey) {
    if (typeof nextFocusKey === "string") activeRecFieldKey = nextFocusKey;
    var gd = cnhGuard();
    var defs = [
      { key: "name", rowId: "cnh-f-name", inId: "cnh-name" },
      { key: "mobile", rowId: "cnh-f-mobile", inId: "cnh-mob" },
      { key: "idCard", rowId: "cnh-f-idCard", inId: "cnh-idcard" },
      { key: "bankName", rowId: "cnh-f-bankName", inId: "cnh-bank" },
      { key: "cardNo", rowId: "cnh-f-cardNo", inId: "cnh-card" }
    ];
    var doneMap = {};
    var doneCnt = 0;
    var firstTodo = "";
    defs.forEach(function (f) {
      var el = g(f.inId);
      var raw = el ? el.value : (draft[f.key] || "");
      var ok = false;
      if (f.key === "name") {
        var nm = cleanSingleField("name", raw);
        ok = /^[\u4e00-\u9fa5·]{2,20}$/.test(nm) && !(gd && gd.detectTradName && gd.detectTradName(nm).hasTrad);
      } else if (f.key === "mobile") {
        ok = /^1[3-9]\d{9}$/.test(cleanSingleField("mobile", raw));
      } else if (f.key === "idCard") {
        ok = /^\d{17}[\dX]$/.test(cleanSingleField("idCard", raw));
      } else if (f.key === "bankName") {
        var bn = cleanPasteStr(raw).replace(/^(?:收款银行|开户银行|开户网点|开户行|所属银行|银行名称|银行)\s*[:：]\s*/, "").replace(/\s+/g, " ").trim();
        ok = bn.length >= 2 && bn.length <= 40;
      } else if (f.key === "cardNo") {
        var cn = cleanSingleField("cardNo", raw);
        ok = (gd && gd.checkMainlandDebitCard) ? !!gd.checkMainlandDebitCard(cn).ok : /^\d{16,19}$/.test(cn);
      }
      doneMap[f.key] = ok;
      if (ok) doneCnt++;
      else if (!firstTodo) firstTodo = f.key;
    });

    var lampKey = activeRecFieldKey || firstTodo;
    defs.forEach(function (f) {
      var row = g(f.rowId);
      if (!row) return;
      var st = (f.key === lampKey) ? "active" : (doneMap[f.key] ? "done" : "todo");
      row.classList.toggle("is-active", st === "active");
      row.classList.toggle("is-done", st === "done");
      row.classList.toggle("is-todo", st === "todo");
      var stEl = row.querySelector(".cnh-opus-fst");
      if (stEl && row.dataset.cnhSt !== st) {
        row.dataset.cnhSt = st;
        stEl.textContent = st === "active" ? "正在填写" : (st === "done" ? "已填" : "待填");
      }
    });

    var meter = g("cnh-fill-meter");
    if (meter) meter.style.setProperty("--n", String(doneCnt));
    var cntEl = g("cnh-fill-cnt");
    if (cntEl) cntEl.textContent = String(doneCnt) + " / 5";

    var dg = pubData && pubData.domainGate;
    var domOk = !!(account && dg && dg.wallet === low(account) && dg.ok === true);
    var s2 = g("cnh-step-2");
    if (s2) {
      var s2Done = doneCnt === 5;
      var s2Act = !s2Done && (domOk || !!activeRecFieldKey);
      s2.classList.toggle("is-done", s2Done);
      s2.classList.toggle("is-active", s2Act);
      s2.classList.toggle("is-todo", !s2Done && !s2Act);
    }
    var s3 = g("cnh-step-3");
    var readyGo = domOk && doneCnt === 5;
    if (s3) {
      s3.classList.toggle("is-active", readyGo);
      s3.classList.toggle("is-todo", !readyGo);
    }
    var goBtn = g("cnh-go");
    if (goBtn) goBtn.classList.toggle("is-active", readyGo && !busy);
  }

  function localValidateRecipient() {
    var name = cleanSingleField("name", g("cnh-name") ? g("cnh-name").value : draft.name);
    var mobile = cleanSingleField("mobile", g("cnh-mob") ? g("cnh-mob").value : draft.mobile);
    var idCard = cleanSingleField("idCard", g("cnh-idcard") ? g("cnh-idcard").value : draft.idCard);
    // 提交校验仅做去前缀与去多余空白，绝不用别名子串静默改写用户填写的真实开户行全称（如「重庆农村商业银行」「中信百信银行」）
    var bankName = cleanPasteStr(g("cnh-bank") ? g("cnh-bank").value : draft.bankName)
      .replace(/^(?:收款银行|开户银行|开户网点|开户行|所属银行|银行名称|银行)\s*[:：]\s*/, "")
      .replace(/\s+/g, " ")
      .trim();
    var cardNo = cleanSingleField("cardNo", g("cnh-card") ? g("cnh-card").value : draft.cardNo);
    var remarks = cleanPasteStr(g("cnh-rem") ? g("cnh-rem").value : draft.remarks).trim();
    var gd = cnhGuard();
    if (!/^[\u4e00-\u9fa5·]{2,20}$/.test(name)) return { ok: false, error: "请先填写真实中文收款人姓名（需与银行卡开户名一致）" };
    if (gd && gd.detectTradName) {
      var trad = gd.detectTradName(name);
      if (trad.hasTrad) {
        updateRecipientFieldWarns(true);
        return { ok: false, error: "收款人姓名包含繁体字（" + trad.tradChars.join("、") + "），请先点上方「一键转为简体：" + trad.simplified + "」后再提交" };
      }
    }
    if (!/^1[3-9]\d{9}$/.test(mobile)) return { ok: false, error: "请先填写有效的 11 位中国大陆手机号" };
    if (!/^\d{17}[\dX]$/.test(idCard)) return { ok: false, error: "请先填写有效的 18 位中国大陆身份证号" };
    if (bankName.length < 2 || bankName.length > 40) return { ok: false, error: "请先填写或点选有效的收款银行名称" };
    if (gd && gd.checkMainlandDebitCard) {
      var cardChk = gd.checkMainlandDebitCard(cardNo);
      if (!cardChk.ok) {
        updateRecipientFieldWarns(true);
        return { ok: false, error: cardChk.error };
      }
    } else if (!/^\d{16,19}$/.test(cardNo)) {
      return { ok: false, error: "请先填写有效的 16–19 位中国大陆银联 62 开头个人一类储蓄卡号" };
    }
    return { ok: true, recipient: { name: name, mobile: mobile, idCard: idCard, bankName: bankName, cardNo: cardNo, remarks: remarks } };
  }

  function say(txt) { var el = g("cnh-say"); if (el) el.textContent = txt || ""; }

  function verifyAnubisTxApi(orderId, txHash, parentSub, parentRid) {
    var myRid = parentRid > 0 ? parentRid : rid;
    var owned = !(parentSub > 0);
    var stale = (!owned && parentSub !== submitSeq) || !A.isCurrent(myRid);
    var mySub = stale ? 0 : (owned ? (++submitSeq) : parentSub);
    if (!stale) {
      busy = true;
      setRecipientInputsLocked(true);
      say("⏳ 正在直连 Anubis 链核验转账回执并锁单…");
    }
    var releaseVerLock = function () {
      if (stale || mySub !== submitSeq) return false;
      busy = false;
      setRecipientInputsLocked(false);
      return true;
    };
    return fetch("/api/cnh", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "verify_anubis", orderId: orderId, txHash: txHash })
    }).then(function (r) { return r.json(); }).then(function (j) {
      if (!j || !j.ok) {
        if (owned) releaseVerLock();
        if (!stale && A.isCurrent(myRid)) {
          say("⚠️ " + ((j && j.error) || "链上核验暂未完成，可稍后点「立即补验到账」重试"));
        }
        return false;
      }
      markPendVerified(orderId, txHash);
      saveOrderId(orderId);
      // 立即用服务端返回的已核验订单更新本地内存态，即使后续 fetchPublic 失败也绝不回退显示待付款按钮！
      if (j.order && pubData && Array.isArray(pubData.orders)) {
        var replaced = false;
        pubData.orders = pubData.orders.map(function (xo) {
          if (xo && xo.id === orderId) { replaced = true; return j.order; }
          return xo;
        });
        if (!replaced) pubData.orders.unshift(j.order);
      }
      if (stale || !A.isCurrent(myRid)) return true;
      activeId = orderId;
      say("✅ Anubis 链上已自动核验到账！持牌合规结汇通道将尽快完成换汇并直付您的银行卡。");
      return fetchPublic(orderId).then(function () {
        if (owned) releaseVerLock();
        if (!A.isCurrent(myRid)) return true;
        if (owned) {
          renderPublic();
          refreshWalletBalances();
          var card = g("cnh-act-card");
          if (card && card.scrollIntoView) card.scrollIntoView({ behavior: "smooth", block: "start" });
        }
        return true;
      }, function () {
        if (owned) {
          releaseVerLock();
          if (A.isCurrent(myRid)) renderPublic();
        }
        return true;
      });
    }, function () {
      if (owned) releaseVerLock();
      if (!stale && A.isCurrent(myRid)) {
        say("⚠️ 网络波动，你的链上转账已发出，请点上方「立即补验到账」重试。");
      }
      return false;
    });
  }

  function sendAnubisTokenForOrder(order, tok, parentSub, parentRid) {
    var myLockId = "";
    var sentBroadcast = false;
    var myOrderId = order && order.id ? order.id : "";
    var scopedSay = function (txt) {
      if (parentRid > 0 && !A.isCurrent(parentRid)) return;
      if (parentSub > 0 && parentSub !== submitSeq) return;
      say(txt);
    };
    return Promise.resolve().then(function () {
      var kit = K();
      if (!kit) throw new Error("钱包组件加载中，请稍候重试");
      if (!order || !order.id || !order.wallet) throw new Error("订单缺少已签名的付款钱包绑定，无法自动转入，请重新下单");
      var existPend = getPendForOrder(order.id);
      if (existPend) {
        if (existPend.status === "verified") throw new Error("该订单已完成到账核验，禁止重复转入，请刷新状态查看");
        if (existPend.tx) throw new Error("该订单已有已广播待补验的链上转账，禁止重复转入，请点击「立即补验到账」");
        throw new Error("该订单正在另一个窗口或刚发起转账确认中（防双标签重复付款），请先核对钱包记录后再操作");
      }
      var cfgAddr = pubData && pubData.cfg && pubData.cfg.anubisAddr;
      if (!/^0x[0-9a-fA-F]{40}$/.test(cfgAddr || "") || low(order.depositAddr) !== low(cfgAddr)) {
        throw new Error("订单收款专户与官方配置不一致，已安全拦截转账，请刷新页面核对");
      }
      var amtNum = Number(order.tokenAmt);
      if (!Number.isFinite(amtNum) || !(amtNum > 0)) throw new Error("转出数量无效");
      var rawAmt = toRawAmount(String(round6(amtNum)), tok.dec);
      if (rawAmt <= 0n) throw new Error("转出数量无效");
      if (!kit.connect) throw new Error("未检测到钱包");
      // 发起任何异步操作前同步写入跨标签页 sending 互斥锁（存储不可写时 fail-closed 拒发，防重复扣款！）
      myLockId = "lk_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8);
      var lockSaved = addPendAnubis({ orderId: order.id, status: "sending", lockId: myLockId, tx: "", asset: tok.sym, amt: order.tokenAmt, t: Date.now() });
      if (!lockSaved) {
        releaseSendingLock(order.id, myLockId);
        myLockId = "";
        throw new Error("浏览器本地存储不可用，为防重复转账已暂停一键直转，请释放存储空间或用单号手动核验");
      }
      return kit.connect().then(function () { return { kit: kit, rawAmt: rawAmt }; });
    }).then(function (ctx) {
      var kit = ctx.kit, rawAmt = ctx.rawAmt;
      if (parentSub > 0 && parentSub !== submitSeq) throw new Error("会话已变更，已取消转账");
      account = kit.account();
      if (!account) throw new Error("请先连接钱包");
      if (low(account) !== low(order.wallet)) {
        throw new Error("当前连接钱包（" + shortAddr(account) + "）与下单签名钱包（" + shortAddr(order.wallet) + "）不一致，请切回原付款钱包后再转入");
      }
      if (kit.M && kit.M().chain !== "anubis" && kit.useMarket) kit.useMarket("ailgns");
      return Promise.all([
        kit.balance(tok.addr, account),
        tok.id === "DAI" ? Promise.resolve(null) : kit.balance(ANUBIS_DAI_ADDR, account)
      ]).then(function (bs) { return { kit: kit, rawAmt: rawAmt, bs: bs }; });
    }).then(function (ctx) {
      var kit = ctx.kit, rawAmt = ctx.rawAmt, bs = ctx.bs;
      if (parentSub > 0 && parentSub !== submitSeq) throw new Error("会话已变更，已取消转账");
      var curPend = getPendForOrder(order.id);
      if (!curPend || curPend.status !== "sending" || curPend.lockId !== myLockId || curPend.tx) {
        throw new Error("检测到该订单已在其他窗口发起转账或状态变更，已自动中止防重复付款");
      }
      var curAcc = kit.account ? kit.account() : account;
      if (!curAcc || low(curAcc) !== low(order.wallet)) {
        throw new Error("检测到钱包账户已切换，请切回原签名钱包（" + shortAddr(order.wallet) + "）后再转入");
      }
      var tokBal = bs[0];
      var gasDaiBal = tok.id === "DAI" ? bs[0] : bs[1];
      var gasBuf = 5n * (10n ** 16n); // 0.05 DAI Gas 预留
      if (tok.id === "DAI") {
        if (tokBal < rawAmt + gasBuf) throw new Error("Anubis DAI 余额不足（需 " + order.tokenAmt + " DAI，另留少量付 Gas）");
      } else {
        if (tokBal < rawAmt) throw new Error("钱包 " + tok.sym + " 余额不足：需要 " + order.tokenAmt + " " + tok.sym);
        if (gasDaiBal != null && gasDaiBal < gasBuf) throw new Error("Anubis 链 Gas（DAI）不足，请保留至少 0.05 DAI 付 Gas");
      }
      scopedSay("✍️ 请在钱包确认转入 " + order.tokenAmt + " " + tok.sym + " 至官方专户…");
      var callData = "0xa9059cbb" + pad(order.depositAddr) + rawAmt.toString(16).padStart(64, "0");
      sentBroadcast = true;
      return kit.send(tok.addr, callData, scopedSay, "直转人民币 · 转入 " + order.tokenAmt + " " + tok.sym);
    }).then(function (rc) {
      if (!rc || !rc.transactionHash) throw new Error("未拿到链上交易哈希，请检查钱包转账记录");
      addPendAnubis({ orderId: order.id, status: "pending_verify", lockId: myLockId, tx: rc.transactionHash, asset: tok.sym, amt: order.tokenAmt, t: Date.now() });
      return verifyAnubisTxApi(order.id, rc.transactionHash, parentSub, parentRid);
    }, function (e) {
      var userRejected = e && (e.code === 4001 || /reject|cancel|denied|拒绝|取消/i.test(String(e.message || e)));
      if (myOrderId && myLockId && (!sentBroadcast || userRejected)) {
        releaseSendingLock(myOrderId, myLockId);
      }
      throw e;
    });
  }

  function utf8hex(s) {
    var bytes = new TextEncoder().encode(String(s || ""));
    var h = "0x";
    for (var i = 0; i < bytes.length; i++) h += (bytes[i] < 16 ? "0" : "") + bytes[i].toString(16);
    return h;
  }

  function buildCnhOrderSignTextLocal(wallet, tokenAmt, recipient, tsSec, depositAddr) {
    var r = recipient || {};
    var card = String(r.cardNo || "");
    return (
      "AiLGNS 合规出金下单确认 (ailgns.dev · Anubis)\n" +
      "官方专户: " + low(depositAddr) + "\n" +
      "付款钱包: " + low(wallet) + "\n" +
      "转出数量: " + round6(Number(tokenAmt) || 0) + " DAI\n" +
      "收款人: " + String(r.name || "") + " / " + String(r.mobile || "") + "\n" +
      "身份证: " + String(r.idCard || "") + "\n" +
      "收款银行: " + String(r.bankName || "") + "\n" +
      "收款卡号: " + card + "\n" +
      "时间戳: " + Math.floor(Number(tsSec) || 0)
    );
  }

  function signOrderWithWallet(walletAddr, tokenAmt, recipient, depositAddr) {
    var eth = (A.wallet && A.wallet.get && A.wallet.get()) || window.ethereum;
    if (!eth) return Promise.reject(new Error("未检测到钱包签名接口，请用钱包内置浏览器打开本页"));
    var tsSec = Math.floor(Date.now() / 1000);
    var msg = buildCnhOrderSignTextLocal(walletAddr, tokenAmt, recipient, tsSec, depositAddr);
    var askFn = (A.wallets && A.wallets.ask)
      ? function (p) { return A.wallets.ask(eth, { method: "personal_sign", params: p }); }
      : function (p) { return eth.request({ method: "personal_sign", params: p }); };
    var hexMsg = utf8hex(msg);
    return askFn([hexMsg, walletAddr]).catch(function (e) {
      if (e && (e.code === 4001 || /reject|cancel|拒绝|取消/i.test(String(e.message || e)))) throw e;
      return askFn([walletAddr, hexMsg]);
    }).then(function (sig) {
      if (!sig || typeof sig !== "string") throw new Error("未拿到有效钱包签名，请重试");
      return { sig: sig, sigTs: tsSec };
    });
  }

  function startAnubisConvert(manualOnly) {
    if (busy || !pubData || !pubData.cfg) return;
    var cfg = pubData.cfg;
    var tok = getCurAnubisTok();
    if (cfg.paused || !tok || !tok.ready) {
      A.errTip(cfg.paused ? "通道当前暂停接单，请稍后再试" : "Anubis 收款钱包暂未就绪，请稍后再试", g("cnh-go") || A.app);
      return;
    }
    if (activeClipSeq > 0) {
      A.errTip("正在读取剪贴板银行卡信息，请等待 1 秒后再点提交", g("cnh-go") || A.app);
      return;
    }
    // 提交瞬间递增 pasteSeq 使任何延迟事件彻底失效
    cancelSmartParse();
    syncDraftFromDom();
    var q = calcQuoteLocal("DAI", amtStr, pubData.prices, cfg);
    var minCnh = Number(cfg.minCnh != null ? cfg.minCnh : 1500);
    if (!(q.amount > 0)) { A.errTip("请输入大于 0 的 DAI 数量", g("cnh-go")); return; }
    if (minCnh > 0 && q.cnhNet < minCnh) { A.errTip("当前预计实到 ¥" + num(q.cnhNet, 2) + "，单笔最低起兑为 ¥" + num(minCnh, 0) + " 人民币", g("cnh-go")); return; }
    if (q.equivUsdt < cfg.minUsdt) { A.errTip("当前折合 $" + num(q.equivUsdt, 2) + "，最低起兑为 $" + cfg.minUsdt, g("cnh-go")); return; }
    if (q.equivUsdt > cfg.maxUsdt) { A.errTip("当前折合 $" + num(q.equivUsdt, 2) + "，单笔风控上限为 $" + cfg.maxUsdt, g("cnh-go")); return; }
    var vr = localValidateRecipient();
    if (!vr.ok) { A.errTip(vr.error, g("cnh-go")); return; }

    var kit = K();
    if (!kit || !kit.connect) {
      A.errTip("为防止他人冒领资金，请在您的 Anubis 钱包浏览器（如 TokenPocket / OKX / MetaMask）打开本页完成钱包签名下单", g("cnh-go"));
      return;
    }

    // 冻结界面金额与收款人表单，并将规范化后的不可变快照同步回显，保证“所见即所签、所签即所建单”
    var snapRec = Object.freeze({
      name: vr.recipient.name,
      mobile: vr.recipient.mobile,
      idCard: vr.recipient.idCard,
      bankName: vr.recipient.bankName,
      cardNo: vr.recipient.cardNo,
      remarks: vr.recipient.remarks
    });
    draft.name = snapRec.name;
    draft.mobile = snapRec.mobile;
    draft.idCard = snapRec.idCard;
    draft.bankName = snapRec.bankName;
    draft.cardNo = snapRec.cardNo;
    draft.remarks = snapRec.remarks;
    if (g("cnh-name")) g("cnh-name").value = snapRec.name;
    if (g("cnh-mob")) g("cnh-mob").value = snapRec.mobile;
    if (g("cnh-idcard")) g("cnh-idcard").value = snapRec.idCard;
    if (g("cnh-bank")) g("cnh-bank").value = snapRec.bankName;
    if (g("cnh-card")) g("cnh-card").value = snapRec.cardNo;

    var signedAmt = round6(q.amount);
    var myRid = rid;
    busy = true;
    var mySub = ++submitSeq;
    setRecipientInputsLocked(true);
    var payWallet = "";

    var releaseOwnLock = function () {
      if (mySub !== submitSeq) return false;
      busy = false;
      setRecipientInputsLocked(false);
      return true;
    };

    say("🔗 正在连接付款钱包并切换到 Anubis 链…");
    Promise.resolve().then(function () {
      return kit.connect();
    }).then(function () {
      if (mySub !== submitSeq || !A.isCurrent(myRid)) throw new Error("会话已变更，请重试");
      account = kit.account() || account;
      if (!account) throw new Error("请先连接付款钱包");
      payWallet = low(account);
      if (kit.M && kit.M().chain !== "anubis" && kit.useMarket) kit.useMarket("ailgns");
      say("✍️ 第 1 步（0 Gas）：请在钱包签名确认付款钱包与收款银行卡归属…");
      return signOrderWithWallet(payWallet, signedAmt, snapRec, cfg.anubisAddr);
    }).then(function (signed) {
      if (mySub !== submitSeq || !A.isCurrent(myRid)) throw new Error("会话已变更，请重试");
      say("📝 正在校验签名并生成合规出金单号…");
      return fetch("/api/cnh", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          net: "ANUBIS",
          asset: "DAI",
          tokenAmt: signedAmt,
          wallet: payWallet,
          sig: signed.sig,
          sigTs: signed.sigTs,
          manual: !!manualOnly,
          recipient: snapRec
        })
      }).then(function (r) { return r.json(); });
    }).then(function (j) {
      if (j && j.ok && j.order && j.order.id) saveOrderId(j.order.id);
      if (mySub !== submitSeq || !A.isCurrent(myRid)) return;
      if (!j || !j.ok || !j.order) throw new Error((j && j.error) || "创建订单失败");
      var srvAmt = Number(j.order.tokenAmt);
      if (!Number.isFinite(srvAmt) || Math.round(srvAmt * 1e6) !== Math.round(signedAmt * 1e6) || low(j.order.wallet) !== payWallet || low(j.order.depositAddr) !== low(cfg.anubisAddr)) {
        throw new Error("服务端返回订单金额或专户与本次签名不一致，已安全中止自动转账");
      }
      activeId = j.order.id;
      if (rememberCard) saveCardLocal(snapRec);
      clearSessionDraft();
      userClearedDraft = true;
      draft = { name: "", mobile: "", idCard: "", bankName: "", cardNo: "", remarks: "", wallet: payWallet || account || "" };
      if (manualOnly) {
        // 保持 busy 锁直到 fetchPublic 刷新完全结束，绝不提前解锁引发并发跨单污染！
        say("⏳ 订单已生成，正在刷新单据…");
        return fetchPublic(j.order.id).then(function () {
          if (!releaseOwnLock()) return;
          say("");
          if (!A.isCurrent(myRid)) return;
          renderPublic();
          var card = g("cnh-act-card");
          if (card && card.scrollIntoView) card.scrollIntoView({ behavior: "smooth", block: "start" });
        }, function () {
          if (!releaseOwnLock()) return;
          say("");
          if (A.isCurrent(myRid)) renderPublic();
        });
      }
      return sendAnubisTokenForOrder(j.order, tok, mySub, myRid).then(function (verOk) {
        if (!releaseOwnLock()) return;
        if (A.isCurrent(myRid)) {
          var prevSay = g("cnh-say") ? g("cnh-say").textContent : "";
          renderPublic();
          if (prevSay) say(prevSay);
          if (verOk) {
            refreshWalletBalances();
            var card = g("cnh-act-card");
            if (card && card.scrollIntoView) card.scrollIntoView({ behavior: "smooth", block: "start" });
          }
        }
      });
    }).catch(function (e) {
      if (!releaseOwnLock()) return;
      say("");
      fetchPublic(activeId).then(function () {
        if (mySub === submitSeq && !busy && A.isCurrent(myRid)) renderPublic();
      }, function () {});
      A.errTip((kit && kit.niceError) ? kit.niceError(e) : String((e && e.message) || e), g("cnh-go") || A.app);
    });
  }

  function renderActiveOrderCard(o) {
    if (!o) return "";
    var meta = (pubData && pubData.statusMeta && pubData.statusMeta[o.status]) || { label: o.status, step: 1, tone: "wait" };
    var step = Number(meta.step || 0);
    var isAnubis = o.net === "ANUBIS";
    var assetSym = o.asset || (isAnubis ? "DAI" : "USDT");
    var tokAmt = o.tokenAmt || o.usdt || 0;
    var stepDefs = [
      { title: "转入 " + assetSym, sub: isAnubis ? "Anubis 链直付" : (o.net + " 转账") },
      { title: "链上验真", sub: isAnubis ? "约 2 秒自动核验" : "链上核验" },
      { title: "持牌结汇", sub: "一般 1–3 小时" },
      { title: "人民币到卡", sub: "直付储蓄卡" }
    ];
    var canSubmitTx = (o.status === "pending_usdt" || o.status === "paid_usdt");
    var isRejected = !!o.bankRejected;
    var r = o.recipient || {};
    var showCnh = o.actualCnh > 0 ? o.actualCnh : (o.quote ? o.quote.cnhNet : 0);

    return '<div class="cnh-opus-act' + (isRejected ? " is-rej" : "") + '" id="cnh-act-card">' +
      '<div class="cnh-act-hd">' +
        '<div><small>当前合规出金单号</small><b class="mono" data-nolang>' + esc(o.id) + '</b> <button type="button" class="cnh-opus-mini" id="cnh-cp-oid">复制单号</button></div>' +
        (isRejected ? '<span class="cnh-st warn">银行退单 · 请换卡重付</span>' : statusBadge(o.status)) +
      "</div>" +
      (step > 0
        ? ('<ol class="cnh-opus-track">' + stepDefs.map(function (stObj, idx) {
            var numIdx = idx + 1;
            var cls = (o.status === "done" || numIdx < step) ? "is-done" : (numIdx === step ? "is-active" : "is-todo");
            var subTxt = (numIdx === step && o.status !== "done")
              ? (isRejected ? "待换卡" : (o.status === "pending_usdt" && numIdx === 1 ? "待转入" : "处理中"))
              : (cls === "is-done" ? "已完成" : stObj.sub);
            return '<li class="' + cls + '" data-n="' + numIdx + '"><b>' + esc(stObj.title) + '</b><span class="cnh-opus-tsub">' + esc(subTxt) + '</span></li>';
          }).join("") + "</ol>")
        : "") +
      (isRejected
        ? ('<div class="cnh-reject-bar">' +
            '<div class="cnh-reject-t">⚠️ <b>本笔人民币打款已被收款行退单（您的资金 100% 安全，未丢失！）</b></div>' +
            '<p>收款行校验未通过已退回，常见原因为收款人姓名含繁体字，或所填银行卡为信用卡 / 外币卡（如万事达、Visa）而非大陆银联 62 开头一类储蓄卡。请提交工单告知本单号、您的<b>简体中文姓名</b>及一张<b>本人大陆银联 62 开头一类储蓄卡</b>，站长核对资金退回状态后立即免费重付！</p>' +
            '<div class="cnh-reject-acts"><a class="cnh-mini pri" href="#/feedback">📮 点这里提工单更换储蓄卡 →</a></div>' +
          '</div>')
        : (o.chainVerified
          ? ('<div class="cnh-verified-bar">✅ <b>Anubis 链上已自动核验到账</b>（区块 #' + esc(o.chainBlock) + ' · 实收 ' + fmtTok(tokAmt, assetSym) + ' ' + esc(assetSym) + '），' +
              ((pubData && pubData.fxWindow && !pubData.fxWindow.open && o.status === "usdt_received")
                ? (esc(pubData.fxWindow.queueReason || "当前为排队时段") + '，您的订单已排入优先出款队列，将于' + esc(pubData.fxWindow.nextOpenText || "下个工作日 09:30（北京时间）批量出金") + '，后台全程帮您操作！')
                : '后台正全程帮您完成合规结汇并直付收款银行卡！') + '</div>')
          : "")) +
      (!o.chainVerified && o.status === "usdt_received" && pubData && pubData.fxWindow && !pubData.fxWindow.open
        ? ('<div class="cnh-warn-bar">⏳ <b>排队中 · 已锁定优先名额：</b>' + esc(pubData.fxWindow.queueReason || "当前非实时出金时段") + '，将于' + esc(pubData.fxWindow.nextOpenText || "下个工作日 09:30（北京时间）按顺序批量出金") + '，后台全程帮您操作，无需重复提交。</div>')
        : "") +
      '<div class="cnh-opus-ordsum">' +
        '<div><small>转出资产</small><b data-nolang>' + fmtTok(tokAmt, assetSym) + " " + esc(assetSym) + "</b></div>" +
        '<div><small>' + (o.status === "done" ? "实际到账人民币" : "预计实到银行卡") + '</small><b class="jade" data-nolang>¥' + num(showCnh, 2) + "</b></div>" +
        '<div><small>收款人 / 银行</small><b data-nolang>' + esc(r.name || "—") + " · " + esc(r.bankName || "—") + "</b></div>" +
        '<div><small>收款卡号（已脱敏）</small><b class="mono" data-nolang>' + esc(r.cardNo || "—") + "</b></div>" +
      "</div>" +
      ((o.status === "pending_usdt" || o.status === "paid_usdt")
        ? ('<div class="cnh-dep">' +
            '<div class="cnh-dep-hd"><span>📥 请转入 <b>' + fmtTok(tokAmt, assetSym) + " " + esc(assetSym) + "</b> 至官方专户</span><em>" + (isAnubis ? "Anubis 链" : ("仅限 " + esc(o.net) + " 网络")) + "</em></div>" +
            '<div class="cnh-dep-addr"><code class="mono" data-nolang>' + esc(o.depositAddr) + '</code><button type="button" class="cnh-cp-big" id="cnh-cp-dep">📋 复制地址</button></div>' +
            (isAnubis && o.status === "pending_usdt"
              ? (function () {
                  var po = getPendForOrder(o.id);
                  if (po && po.status === "verified") return '<button type="button" class="btn cnh-pay-now" id="cnh-act-rec">✅ 已核验到账 · 点击刷新订单状态</button>';
                  if (po && po.tx) return '<button type="button" class="btn cnh-pay-now" id="cnh-act-rec">⚡ 已转出待核验 · 立即补验到账（防重复转入）</button>';
                  if (po && po.status === "sending") return '<button type="button" class="btn cnh-pay-now" disabled>⏳ 钱包转出确认中（3 分钟防重锁）…</button>';
                  return '<button type="button" class="btn cnh-pay-now" id="cnh-pay-now">⚡ 直接拉起钱包一键转入 ' + fmtTok(tokAmt, assetSym) + " " + esc(assetSym) + "</button>";
                })()
              : "") +
            '<p class="cnh-dep-warn">⚠️ ' + (isAnubis
              ? ('请确保在 <b>Anubis 公链</b> 转入正确的 <b>' + esc(assetSym) + '</b>，到账后系统直连链上 2 秒自动核验！')
              : ('仅转入 <b>' + esc(o.net) + '</b> 链上的 USDT（最小 > 1 USDT，预计 0–3 分钟到账）；请勿转错公链。')) + "</p>" +
          "</div>")
        : "") +
      (canSubmitTx
        ? ('<div class="cnh-txbox">' +
            '<label><span>' + (isAnubis ? "已从其他钱包转出？粘贴 Anubis 交易哈希（0x...）立即自动核验" : ("转出后请粘贴 " + esc(o.net) + " 交易哈希（TxHash）提交核验")) + '</span>' +
              '<input id="cnh-tx-in" type="text" value="' + esc(o.txHash || "") + '" placeholder="' + (isAnubis ? "0x 开头的 66 位交易哈希" : "粘贴钱包转账详情里的交易哈希") + '">' +
            "</label>" +
            '<button type="button" class="btn cnh-tx-go" id="cnh-tx-go">' + (isAnubis ? "🔍 立即链上自动核验到账" : (o.txHash ? "🔄 更新转账哈希" : "✅ 我已转出 USDT，提交核验")) + "</button>" +
          "</div>")
        : "") +
      '<div class="cnh-act-meta">' +
        '<div><span>下单时间</span><b data-nolang>' + bjTime(o.createdAt) + "</b></div>" +
        '<div><span>链上转账哈希</span><b>' + txLinkHtml(o.net, o.txHash) + "</b></div>" +
        (o.baxsRef ? ('<div><span>银行结汇回执号</span><b class="mono" data-nolang>' + esc(o.baxsRef) + "</b></div>") : "") +
        (sanitizePublicText(o.adminNote) ? ('<div><span>处理说明</span><b>' + esc(sanitizePublicText(o.adminNote)) + "</b></div>") : "") +
      "</div>" +
    "</div>";
  }

  function renderDomainGateHtml() {
    var dg = pubData && pubData.domainGate;
    var walLabel = account ? (accDomain ? (accDomain + " (" + shortAddr(account) + ")") : shortAddr(account)) : "";
    if (account && dg && dg.wallet === low(account) && dg.ok === true) {
      var listTxt = (dg.domains || []).slice(0, 3).map(function (d) {
        return esc(d.domain || "已注册域名") + (d.bound ? (d.boundNameMask ? ("（已绑 " + esc(d.boundNameMask) + "）") : "（已绑定）") : "（可绑新姓名）");
      }).join("、");
      return '<section class="cnh-opus-card cnh-opus-step is-done is-folded" id="cnh-step-1">' +
        '<header id="cnh-domgate">' +
          '<div class="cnh-opus-folded-l">' +
            '<h2 data-n="1">核验域名</h2>' +
            '<span class="cnh-opus-folded-tag"><span>已通过 · 持有 ' + esc(dg.selfCount || 1) + (dg.hasMore ? "+" : "") + ' 枚自注册 .ailgns</span>' + (listTxt ? (' <span data-nolang>（' + listTxt + '）</span>') : '') + '</span>' +
          '</div>' +
          '<div class="cnh-opus-domacts">' +
            '<span class="cnh-opus-walchip" id="cnh-wal-who" data-nolang>' + esc(walLabel) + '</span>' +
            (dg.unboundCount === 0 && !dg.hasMore ? '<a class="cnh-opus-mini" href="#/names">再注册 1 枚</a>' : "") +
            '<button type="button" class="cnh-opus-mini" id="cnh-conn">刷新余额</button>' +
          '</div>' +
        '</header>' +
      '</section>';
    }

    var rowCls = "cnh-opus-domrow";
    var titleTxt = "需连接钱包并核验自注册 .ailgns 域名";
    var subTxt = "付款钱包须亲手新注册并持续持有至少 1 枚 .ailgns 域名（买来或转赠均不算），1 个域名永久只绑定 1 个收款人姓名。";
    var actsHtml = '<button type="button" class="cnh-mini pri" id="cnh-conn">' + (account ? "刷新余额" : "连接钱包") + '</button><a class="cnh-opus-mini" href="#/names">去注册域名 →</a>';

    if (account && (!dg || dg.wallet !== low(account))) {
      titleTxt = "正在核验当前钱包的自注册 .ailgns 域名资格…";
      subTxt = "已连接钱包：" + walLabel;
      actsHtml = '<button type="button" class="cnh-opus-mini" id="cnh-conn">刷新余额</button>';
    } else if (account && dg && dg.ok === false) {
      rowCls += " is-warn";
      titleTxt = dg.hasNonSelfDomain ? "检测到当前钱包仅持有买来或转赠的域名（不可用于出金）" : "当前钱包尚未亲手注册 .ailgns 域名";
      subTxt = "须由当前付款钱包亲手新注册至少 1 枚 .ailgns 域名并持续持有（5 DAI/年起），1 枚域名永久只绑定 1 个姓名。";
      actsHtml = '<a class="cnh-mini pri" href="#/names">去注册域名（5 DAI 起）→</a><button type="button" class="cnh-opus-mini" id="cnh-dom-recheck">重新核验</button><button type="button" class="cnh-opus-mini" id="cnh-conn">刷新余额</button>';
    } else if (account && dg) {
      titleTxt = "链上域名资格核验繁忙";
      subTxt = dg.reason || "请稍后点击重新核验";
      actsHtml = '<button type="button" class="cnh-mini pri" id="cnh-dom-recheck">重新核验</button><button type="button" class="cnh-opus-mini" id="cnh-conn">刷新余额</button>';
    }

    return '<section class="cnh-opus-card cnh-opus-step is-active" id="cnh-step-1">' +
      '<header>' +
        '<h2 data-n="1">核验域名</h2>' +
        '<p id="cnh-wal-who">' + (account ? esc(walLabel) : "未连接钱包 · 核验通过自动收起") + '</p>' +
      '</header>' +
      '<div class="cnh-opus-body">' +
        '<div class="' + rowCls + '" id="cnh-domgate">' +
          '<div class="cnh-opus-domtxt"><b>' + esc(titleTxt) + '</b><small>' + esc(subTxt) + '</small></div>' +
          '<div class="cnh-opus-domacts">' + actsHtml + '</div>' +
        '</div>' +
      '</div>' +
    '</section>';
  }

  function renderPublic() {
    cancelSmartParse();
    if (!pubData || !pubData.cfg) {
      A.app.innerHTML = '<section class="card"><p class="muted">⏳ 正在读取 Anubis 合规出金实时汇率…</p></section>';
      return;
    }
    payMode = "anubis";
    selAsset = "DAI";
    var cfg = pubData.cfg;
    var fx = computeLiveFxWindow();
    pubData.fxWindow = fx;
    var anubisToks = cfg.anubisTokens || [];
    var curTok = getCurAnubisTok();
    var orders = pubData.orders || [];
    var activeOrd = orders.filter(function (x) { return x.id === activeId; })[0] || null;
    var pendAnubis = loadPendAnubis();
    var minCnh = Number(cfg.minCnh != null ? cfg.minCnh : 1500);
    var quickList = (curTok && curTok.quick && curTok.quick.length) ? curTok.quick : [250, 500, 1000, 5000, 10000];
    var savedCards = loadSavedCards();
    var curCardNo = cleanSingleField("cardNo", draft.cardNo || "");
    var canSubmit = !cfg.paused && !busy && curTok.ready;
    var pubNotice = sanitizePublicText(cfg.notice || "");
    var showQueueStrip = !fx.open || fx.holidayAlert === "early_cutoff_open";
    var showJumpOrd = !!(activeOrd && (activeOrd.bankRejected || (activeOrd.status !== "done" && activeOrd.status !== "cancelled")));
    var jumpMeta = activeOrd ? ((pubData.statusMeta && pubData.statusMeta[activeOrd.status]) || { label: activeOrd.status }) : null;

    A.app.innerHTML =
      '<div class="cnh cnh-opus">' +
        '<section class="cnh-opus-card cnh-opus-quote">' +
          '<div class="cnh-opus-qhd">' +
            '<div class="cnh-opus-qhd-l">' +
              '<img src="icons/tokens/chain-anubis.png?v=4" width="34" height="34" alt="Anubis">' +
              '<h1>DAI 换人民币，直接到银行卡</h1>' +
            '</div>' +
            '<div class="cnh-opus-qhd-r">' +
              '<span class="cnh-win ' + esc(fx.badgeCls) + '" id="cnh-win-pill"><i></i>' + esc(fx.badgeText) + '</span>' +
              '<button type="button" class="cnh-help-mob" id="cnh-help-mob" aria-label="在线客服" title="在线客服">' +
                '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H11l-4.2 3.4c-.5.4-1.3 0-1.3-.6V16A2.5 2.5 0 0 1 4 13.5z" fill="currentColor"></path><circle cx="9" cy="9.6" r="1.2" fill="#fff"></circle><circle cx="12" cy="9.6" r="1.2" fill="#fff"></circle><circle cx="15" cy="9.6" r="1.2" fill="#fff"></circle></svg>' +
              '</button>' +
            '</div>' +
          '</div>' +

          '<div class="cnh-opus-paycol">' +
            '<div class="cnh-opus-lbl">' +
              '<label for="cnh-amt">输入转出 Anubis DAI</label>' +
              '<span class="cnh-opus-bal-r">' +
                '<span class="cnh-lim" id="cnh-cur-bal">' + (bals.DAI != null ? ("可用 " + fmtTok(bals.DAI, "DAI") + " DAI") : "") + '</span>' +
                '<button type="button" class="cnh-max-pill" id="cnh-max"' + (bals.DAI > 0 ? "" : " hidden") + '>全部</button>' +
                '<a href="#/otc">去 OTC 换 DAI →</a>' +
              '</span>' +
            '</div>' +
            '<div class="cnh-opus-amount">' +
              '<img src="icons/tokens/dai.png?v=1" width="26" height="26" alt="DAI">' +
              '<input id="cnh-amt" type="number" inputmode="decimal" step="any" value="' + esc(amtStr) + '" placeholder="约 230 DAI 起">' +
              '<span class="cnh-opus-unit">DAI</span>' +
            '</div>' +
            '<div class="cnh-opus-qchips">' +
              quickList.map(function (v) {
                return '<button type="button" class="' + (Number(amtStr) === Number(v) ? "on" : "") + '" data-cnh-amt="' + esc(v) + '">' + esc(v) + '</button>';
              }).join("") +
            '</div>' +
          '</div>' +

          '<div class="cnh-opus-netbox">' +
            '<div class="cnh-opus-net-hd">' +
              '<span>预计实到银行卡（人民币）</span>' +
              '<em>下单自动锁价</em>' +
            '</div>' +
            '<output class="cnh-opus-net" id="cnh-q-cnh"><small>¥</small>0.00</output>' +
            '<p class="cnh-opus-net-sub" id="cnh-q-rate">输入 DAI 数量实时计算实到金额</p>' +
          '</div>' +

          '<div class="cnh-opus-span">' +
            '<div class="cnh-min-hint" id="cnh-min-hint"></div>' +
            (showJumpOrd
              ? ('<button type="button" class="cnh-opus-jump' + (activeOrd.bankRejected ? " is-rej" : "") + '" id="cnh-jump-ord">' +
                  '<div class="cnh-opus-jump-l">' + (activeOrd.bankRejected
                    ? ('<span>⚠️ 订单 <b class="mono" data-nolang>' + esc(activeOrd.id) + '</b></span><span class="cnh-opus-jump-st">已被银行退单（资金安全，请换卡重付）</span>')
                    : ('<span>📌 当前进行中订单 <b class="mono" data-nolang>' + esc(activeOrd.id) + '</b></span><span class="cnh-opus-jump-st">' + esc(jumpMeta.label || activeOrd.status) + '</span>')) + '</div>' +
                  '<span class="cnh-opus-jump-r">查看进度 ↓</span>' +
                '</button>')
              : "") +
            (pubNotice ? ('<div class="cnh-notice">📣 ' + esc(pubNotice) + '</div>') : "") +
            '<div class="cnh-queue-strip' + (fx.holidayAlert === "suspended" ? " is-susp" : "") + '" id="cnh-queue-strip"' + (showQueueStrip ? "" : ' style="display:none"') + '>' +
              (!fx.open
                ? ('<b>⏳ ' + esc(fx.queueReason || "当前非实时出金时段") + '</b><span>照常锁价转入 DAI · 2 秒链上验真后排入优先队列，将于' + esc(fx.nextOpenText) + '。</span>')
                : ('<b>⏰ ' + esc(fx.windowText) + '</b><span>请在北京时间 ' + esc(fx.closeTimeText) + ' 前完成转入以享当日出款，之后订单自动顺延至下个工作日批量出金。</span>')) +
            '</div>' +
            renderHolidaySectionHtml(fx) +
            (pendAnubis && pendAnubis.orderId && pendAnubis.tx
              ? ('<div class="cnh-pend"><span>⚡ 检测到一笔 Anubis DAI 转账待补验（单号 <b class="mono" data-nolang>' + esc(pendAnubis.orderId) + "</b> · " + esc(pendAnubis.amt) + " " + esc(pendAnubis.asset) + '）</span><button type="button" class="cnh-rec" id="cnh-rec-go">立即补验到账</button></div>')
              : "") +
          '</div>' +

          '<ul class="cnh-opus-trust" aria-label="合规保障">' +
            '<li>正规持牌合规结汇</li>' +
            '<li>银行直付不冻卡</li>' +
            '<li>报价即实到金额</li>' +
            '<li>¥' + num(minCnh, 0) + ' 起 · 不限额</li>' +
          '</ul>' +
        '</section>' +

        renderDomainGateHtml() +

        '<section class="cnh-opus-card cnh-opus-step is-todo" id="cnh-step-2">' +
          '<header>' +
            '<h2 data-n="2">填写收款信息</h2>' +
            '<p>按 1 到 5 顺序填写本人大陆银联储蓄卡，高亮框即当前待填项。</p>' +
          '</header>' +
          '<div class="cnh-opus-body">' +
            '<div class="cnh-opus-meter" id="cnh-fill-meter" style="--n:0"><span>已填 <b id="cnh-fill-cnt" data-nolang>0 / 5</b></span></div>' +
            (savedCards.length
              ? ('<div class="cnh-saved-box" id="cnh-saved-box">' +
                  '<div class="cnh-saved-hd">' +
                    '<b>⚡ 常用收款卡（仅存本机 · 点击一键填入）</b>' +
                    '<span class="cnh-saved-cnt">已存 ' + savedCards.length + '/5 张</span>' +
                  '</div>' +
                  '<div class="cnh-saved-list">' +
                    savedCards.map(function (c, idx) {
                      var isOn = !!(curCardNo && c.cardNo === curCardNo);
                      return '<div class="cnh-saved-chip' + (isOn ? " on" : "") + '">' +
                        '<button type="button" class="cnh-saved-use" data-nolang data-cnh-card-idx="' + idx + '">' + esc(maskSavedCardLabel(c)) + '</button>' +
                        '<button type="button" class="cnh-saved-del" data-cnh-del-idx="' + idx + '" aria-label="删除常用卡" title="删除常用卡">×</button>' +
                      '</div>';
                    }).join("") +
                  '</div>' +
                '</div>')
              : "") +
            '<div class="cnh-opus-tools">' +
              '<details class="cnh-opus-fold inline-fold" id="cnh-smart-det">' +
                '<summary><span>整段粘贴自动拆分（已从银行 App 复制？）</span><span class="cnh-opus-fold-act">展开 ▾</span></summary>' +
                '<div class="cnh-opus-smart-body">' +
                  '<div class="cnh-smart-acts">' +
                    '<button type="button" class="cnh-mini pri" id="cnh-smart-paste">一键粘贴识别</button>' +
                    '<button type="button" class="cnh-opus-mini" id="cnh-copy-filled">复制已填 5 项</button>' +
                  '</div>' +
                  '<textarea id="cnh-smart-in" rows="2" spellcheck="false" placeholder="直接粘贴整段银行卡信息（户名、卡号、开户行、手机号、身份证），自动识别拆分填入下方 5 项…"></textarea>' +
                '</div>' +
              '</details>' +
            '</div>' +
            '<div class="cnh-smart-msg" id="cnh-smart-msg"></div>' +

            '<form class="cnh-opus-fields" id="cnh-rec-form" autocomplete="on" novalidate>' +
              '<div class="cnh-opus-field is-todo" id="cnh-f-name" data-n="1">' +
                '<label for="cnh-name">简体姓名 <i>*</i></label>' +
                '<div class="cnh-opus-fcell"><input id="cnh-name" name="name" type="text" autocomplete="name" spellcheck="false" value="' + esc(draft.name) + '" placeholder="与大陆身份证一致的简体中文姓名"><button type="button" class="cnh-opus-pin" data-cnh-paste="name">粘贴</button></div>' +
                '<span class="cnh-opus-fst">待填</span>' +
                '<div class="cnh-field-warn cnh-opus-fwarn" id="cnh-name-warn" hidden></div>' +
              '</div>' +

              '<div class="cnh-opus-field is-todo" id="cnh-f-mobile" data-n="2">' +
                '<label for="cnh-mob">大陆手机号 <i>*</i></label>' +
                '<div class="cnh-opus-fcell"><input id="cnh-mob" name="tel" type="tel" inputmode="tel" autocomplete="tel" spellcheck="false" value="' + esc(draft.mobile) + '" placeholder="11 位手机号（自动去 +86）"><button type="button" class="cnh-opus-pin" data-cnh-paste="mobile">粘贴</button></div>' +
                '<span class="cnh-opus-fst">待填</span>' +
              '</div>' +

              '<div class="cnh-opus-field is-todo" id="cnh-f-idCard" data-n="3">' +
                '<label for="cnh-idcard">身份证号 <i>*</i></label>' +
                '<div class="cnh-opus-fcell"><input id="cnh-idcard" name="cnh_idcard" type="text" autocomplete="on" spellcheck="false" value="' + esc(draft.idCard) + '" placeholder="18 位大陆身份证号（末位 X 自动大写）"><button type="button" class="cnh-opus-pin" data-cnh-paste="idCard">粘贴</button></div>' +
                '<span class="cnh-opus-fst">待填</span>' +
              '</div>' +

              '<div class="cnh-opus-field is-todo" id="cnh-f-bankName" data-n="4">' +
                '<label for="cnh-bank">收款银行 <i>*</i></label>' +
                '<div class="cnh-opus-fcell"><input id="cnh-bank" name="cnh_bank_name" type="text" autocomplete="on" spellcheck="false" value="' + esc(draft.bankName) + '" placeholder="例如：中国工商银行 / 招商银行"><button type="button" class="cnh-opus-pin" data-cnh-paste="bankName">粘贴</button></div>' +
                '<span class="cnh-opus-fst">待填</span>' +
                '<div class="cnh-opus-banks">' +
                  (pubData.banks || []).slice(0, 8).map(function (b) {
                    var shortB = b === "中国银行" ? "中行" : b.replace(/^中国/, "").replace(/银行$/, "");
                    return '<button type="button" class="cnh-bk" data-cnh-bk="' + esc(b) + '">' + esc(shortB) + '</button>';
                  }).join("") +
                '</div>' +
              '</div>' +

              '<div class="cnh-opus-field is-todo" id="cnh-f-cardNo" data-n="5">' +
                '<label for="cnh-card">储蓄卡号 <i>*</i></label>' +
                '<div class="cnh-opus-fcell"><input id="cnh-card" name="cnh_bank_card" type="text" inputmode="numeric" autocomplete="on" spellcheck="false" value="' + esc(draft.cardNo) + '" placeholder="大陆银联 62 开头一类储蓄卡（不支持信用卡/外币卡）"><button type="button" class="cnh-opus-pin" data-cnh-paste="cardNo">粘贴</button></div>' +
                '<span class="cnh-opus-fst">待填</span>' +
                '<div class="cnh-field-warn cnh-opus-fwarn" id="cnh-card-warn" hidden></div>' +
              '</div>' +

              '<details class="cnh-opus-fold">' +
                '<summary><span>选填项（备注、到账通知钱包）</span><span class="cnh-opus-fold-act">展开 ▾</span></summary>' +
                '<div class="cnh-opus-opt-grid">' +
                  '<label><span>备注（选填）</span><input id="cnh-rem" name="cnh_remarks" type="text" autocomplete="on" spellcheck="false" value="' + esc(draft.remarks) + '" placeholder="如：个人合规结汇"></label>' +
                  '<label><span>到账通知钱包（选填）</span><input id="cnh-wal" name="cnh_notify_wallet" type="text" autocomplete="on" spellcheck="false" value="' + esc(draft.wallet || account || "") + '" placeholder="连接钱包自动填入，到账提醒"></label>' +
                '</div>' +
              '</details>' +

              '<div class="cnh-opus-recfoot">' +
                '<label class="cnh-save-chk"><input type="checkbox" id="cnh-save-chk"' + (rememberCard ? " checked" : "") + '><span>记住收款卡到本机（下次一键填入）</span></label>' +
                '<div class="cnh-rec-acts">' +
                  '<button type="button" class="cnh-opus-mini" id="cnh-save-now">💾 保存当前信息</button>' +
                  '<button type="button" class="cnh-opus-mini muted" id="cnh-clear-rec">清空重填</button>' +
                '</div>' +
              '</div>' +
            '</form>' +
          '</div>' +
        '</section>' +

        '<section class="cnh-opus-card cnh-opus-step is-todo" id="cnh-step-3">' +
          '<header>' +
            '<h2 data-n="3">确认到账时间</h2>' +
            '<p>提交后自动拉起钱包转入 DAI，后台全程帮您合规结汇直付。</p>' +
          '</header>' +
          '<div class="cnh-opus-body">' +
            '<div class="cnh-opus-eta ' + (fx.open ? "open" : "queue") + '" id="cnh-cta-meta"></div>' +
            '<button type="button" class="cnh-opus-cta" id="cnh-go"' + (!canSubmit ? " disabled" : "") + '>' +
              (cfg.paused ? "通道暂时维护中" : (curTok.ready
                ? (fx.open ? ("确认出金 · 转入 " + esc(amtStr || "0") + " DAI") : ("确认排队出金 · 转入 " + esc(amtStr || "0") + " DAI"))
                : "请先在后台开启 Anubis 收款钱包")) +
            '</button>' +
            (curTok.ready && !cfg.paused
              ? '<button type="button" class="cnh-opus-manual" id="cnh-go-manual">先签名建单，稍后从本钱包手动转入 Anubis DAI</button>'
              : "") +
            '<p class="cnh-say muted" id="cnh-say"></p>' +
          '</div>' +
        '</section>' +

        '<section class="cnh-opus-card cnh-opus-step ' + (activeOrd ? "is-active" : "is-todo") + '" id="cnh-step-4">' +
          '<header>' +
            '<h2 data-n="4">查看进度</h2>' +
            '<p>下单后实时追踪链上验真、合规结汇与人民币到卡全流程。</p>' +
          '</header>' +
          '<div class="cnh-opus-body">' +
            (activeOrd
              ? renderActiveOrderCard(activeOrd)
              : ('<ol class="cnh-opus-track">' +
                  '<li class="is-todo" data-n="1"><b>转入 DAI</b><span class="cnh-opus-tsub">Anubis 链直付</span></li>' +
                  '<li class="is-todo" data-n="2"><b>链上验真</b><span class="cnh-opus-tsub">约 2 秒自动核验</span></li>' +
                  '<li class="is-todo" data-n="3"><b>持牌结汇</b><span class="cnh-opus-tsub">一般 1–3 小时</span></li>' +
                  '<li class="is-todo" data-n="4"><b>人民币到卡</b><span class="cnh-opus-tsub">直付个人储蓄卡</span></li>' +
                '</ol>' +
                '<p class="cnh-opus-refund">🛡️ <b>资金安全承诺：</b>如因姓名或银行卡原因导致通道行退单，您的资金 100% 安全，不会丢失，提交工单更换本人一类储蓄卡即可免费重付。</p>')) +

            '<div class="cnh-opus-lk">' +
              '<input id="cnh-find-in" type="text" placeholder="输入 CNH-... 订单号查询实时进度">' +
              '<button type="button" id="cnh-find-go">查询订单</button>' +
            '</div>' +

            (orders.length
              ? ('<div class="cnh-olist">' + orders.map(function (o) {
                  var on = o.id === activeId;
                  var cnhVal = o.actualCnh > 0 ? o.actualCnh : (o.quote ? o.quote.cnhNet : 0);
                  var sym = o.asset || (o.net === "ANUBIS" ? "DAI" : "USDT");
                  var amtV = o.tokenAmt || o.usdt || 0;
                  return '<button type="button" class="cnh-orow' + (on ? " on" : "") + '" data-cnh-oid="' + esc(o.id) + '">' +
                    '<div class="cnh-ol"><b class="mono" data-nolang>' + esc(o.id) + '</b><small data-nolang>' + bjTime(o.createdAt) + " · " + esc(o.net === "ANUBIS" ? "Anubis" : o.net) + " · " + esc((o.recipient && o.recipient.bankName) || "") + "</small></div>" +
                    '<div class="cnh-or"><b data-nolang>' + fmtTok(amtV, sym) + " " + esc(sym) + " → ¥" + num(cnhVal, 2) + "</b>" + (o.bankRejected ? '<span class="cnh-st warn">银行退单 · 请换卡</span>' : statusBadge(o.status)) + "</div>" +
                  "</button>";
                }).join("") + "</div>")
              : '<p class="cnh-empty">暂无本机记录；下单后可随时在此查看链上验真、排队状态与人民币打款进度。</p>') +

            '<ol class="cnh-opus-rules">' +
              '<li><b>正规持牌合规结汇：</b>资金经持牌合规通道直付本人大陆个人储蓄卡，远离散户黑资冻卡风险；单笔最低实到 <b>¥' + num(minCnh, 0) + '</b>，大额不限额。</li>' +
              '<li><b>实名与储蓄卡要求：</b>收款人姓名须填写与大陆身份证一致的<b>简体中文</b>，收款卡须为本人<b>中国大陆银联 62 开头个人一类储蓄卡</b>（不支持信用卡及万事达/Visa 等外币卡）。</li>' +
              '<li><b>自注册域名安全防线：</b>付款钱包须亲手新注册并持续持有至少 1 枚 <b>.ailgns</b> 域名（买来或转赠均不算），且 1 枚自注册域名永久只绑定 1 个收款人中文姓名。</li>' +
            '</ol>' +
          '</div>' +
        '</section>' +
      '</div>';

    updateQuoteDom();
    updateRecipientFieldWarns(false);

    // 模式切换
    Array.prototype.forEach.call(document.querySelectorAll("[data-cnh-mode]"), function (b) {
      b.onclick = function () {
        syncDraftFromDom();
        payMode = b.getAttribute("data-cnh-mode");
        amtStr = payMode === "anubis" ? defaultAmtForAsset(selAsset) : "250";
        renderPublic();
      };
    });

    // Anubis 币种切换
    Array.prototype.forEach.call(document.querySelectorAll("[data-cnh-asset]"), function (b) {
      b.onclick = function () {
        syncDraftFromDom();
        selAsset = b.getAttribute("data-cnh-asset");
        amtStr = defaultAmtForAsset(selAsset);
        renderPublic();
      };
    });

    // 手机端内联在线客服入口（防悬浮球遮挡价格数字）
    var helpMob = g("cnh-help-mob");
    if (helpMob) {
      helpMob.onclick = function () {
        var fab = document.querySelector(".cb-fab");
        if (fab && fab.click) fab.click();
      };
    }

    // 连接钱包 / 刷新余额
    var connBtn = g("cnh-conn");
    if (connBtn) {
      connBtn.onclick = function () {
        var kit = K();
        if (!kit || !kit.connect) { A.errTip("未检测到钱包，请在钱包内置浏览器打开", connBtn); return; }
        connBtn.disabled = true;
        kit.connect().then(function () {
          account = kit.account() || "";
          if (kit.M && kit.M().chain !== "anubis" && kit.useMarket) kit.useMarket("ailgns");
          if (account && !draft.wallet) draft.wallet = account;
          return fetchPublic("").then(refreshWalletBalances);
        }).then(function () {
          connBtn.disabled = false;
          if (A.isCurrent(rid)) renderPublic();
        }, function (e) {
          connBtn.disabled = false;
          A.errTip((kit.niceError ? kit.niceError(e) : String((e && e.message) || e)), connBtn);
        });
      };
    }

    // 重新核验自注册域名防线
    var domRecheck = g("cnh-dom-recheck");
    if (domRecheck) {
      domRecheck.onclick = function () {
        domRecheck.disabled = true;
        fetchPublic("", true).then(function () {
          domRecheck.disabled = false;
          if (A.isCurrent(rid)) renderPublic();
        }, function () {
          domRecheck.disabled = false;
        });
      };
    }

    // 金额输入 & 快捷按钮 & 全部按钮
    var amtIn = g("cnh-amt");
    if (amtIn) {
      amtIn.oninput = function () {
        amtStr = amtIn.value;
        Array.prototype.forEach.call(document.querySelectorAll("[data-cnh-amt]"), function (b) {
          b.classList.toggle("on", Number(b.getAttribute("data-cnh-amt")) === Number(amtStr));
        });
        updateQuoteDom();
    updateRecipientFieldWarns(false);
      };
    }
    Array.prototype.forEach.call(document.querySelectorAll("[data-cnh-amt]"), function (b) {
      b.onclick = function () {
        amtStr = b.getAttribute("data-cnh-amt");
        if (amtIn) amtIn.value = amtStr;
        Array.prototype.forEach.call(document.querySelectorAll("[data-cnh-amt]"), function (x) { x.classList.toggle("on", x === b); });
        updateQuoteDom();
    updateRecipientFieldWarns(false);
      };
    });
    var jumpOrdBtn = g("cnh-jump-ord");
    if (jumpOrdBtn) {
      jumpOrdBtn.onclick = function () {
        var card = g("cnh-act-card") || g("cnh-step-4");
        if (card && card.scrollIntoView) card.scrollIntoView({ behavior: "smooth", block: "start" });
      };
    }

    var maxBtn = g("cnh-max");
    if (maxBtn && payMode === "anubis") {
      maxBtn.onclick = function () {
        if (!(bals[selAsset] > 0)) return;
        var avail = selAsset === "DAI" ? Math.max(0, bals.DAI - 0.1) : bals[selAsset];
        var d = selAsset === "AiLGNS" ? 4 : 2;
        amtStr = String(Math.floor(avail * Math.pow(10, d)) / Math.pow(10, d));
        if (amtIn) amtIn.value = amtStr;
        Array.prototype.forEach.call(document.querySelectorAll("[data-cnh-amt]"), function (b) {
          b.classList.toggle("on", Number(b.getAttribute("data-cnh-amt")) === Number(amtStr));
        });
        updateQuoteDom();
        updateRecipientFieldWarns(false);
      };
    }

    // 外部 USDT 网络切换
    Array.prototype.forEach.call(document.querySelectorAll("[data-cnh-net]"), function (b) {
      b.onclick = function () {
        syncDraftFromDom();
        selNet = b.getAttribute("data-cnh-net");
        renderPublic();
      };
    });

    // 表单防误提交 + 银行快捷点选 + 常用收款卡保存/调用/删除 + 草稿同步（共享版本号防异步竞态覆盖收款人）
    var recForm = g("cnh-rec-form");
    var recIdToKey = { "cnh-name": "name", "cnh-mob": "mobile", "cnh-idcard": "idCard", "cnh-bank": "bankName", "cnh-card": "cardNo" };
    if (recForm) {
      recForm.onsubmit = function (e) { if (e && e.preventDefault) e.preventDefault(); return false; };
      recForm.addEventListener("focusin", function (e) {
        if (busy) return;
        var tid = e && e.target && e.target.id;
        if (tid && recIdToKey[tid]) syncRecipientStepStates(recIdToKey[tid]);
      });
      recForm.addEventListener("focusout", function (e) {
        if (busy) return;
        syncDraftFromDom();
        if (hasDraftRecipient()) userClearedDraft = false;
        saveSessionDraft();
        syncSavedCardActiveUi(savedCards);
        updateRecipientFieldWarns(!!(e && e.target && e.target.id === "cnh-card"));
        var myRid = rid;
        setTimeout(function () {
          if (!A.isCurrent(myRid) || !recForm || g("cnh-rec-form") !== recForm) return;
          var ae = document.activeElement;
          if (!ae || !recForm.contains(ae) || !recIdToKey[ae.id]) syncRecipientStepStates("");
        }, 0);
      });
    }
    Array.prototype.forEach.call(document.querySelectorAll("[data-cnh-bk]"), function (b) {
      b.onclick = function () {
        if (busy) return;
        cancelSmartParse();
        var inp = g("cnh-bank");
        if (inp) {
          inp.value = b.getAttribute("data-cnh-bk");
          draft.bankName = inp.value;
          userClearedDraft = false;
          saveSessionDraft();
          syncSavedCardActiveUi(savedCards);
          activeRecFieldKey = "";
          updateRecipientFieldWarns(false);
        }
      };
    });
    var onRecFieldChange = function () {
      if (busy) return;
      cancelSmartParse();
      syncDraftFromDom();
      if (hasDraftRecipient()) userClearedDraft = false;
      saveSessionDraft();
      syncSavedCardActiveUi(savedCards);
      updateRecipientFieldWarns(false);
    };
    ["cnh-name", "cnh-mob", "cnh-idcard", "cnh-bank", "cnh-card", "cnh-rem", "cnh-wal"].forEach(function (eid) {
      var el = g(eid);
      if (!el) return;
      el.oninput = onRecFieldChange;
      el.onchange = onRecFieldChange;
    });

    // 常用收款卡一键调用与两步防误删
    delArmIdx = -1;
    clearTimeout(delArmTimer);
    delArmTimer = 0;
    Array.prototype.forEach.call(document.querySelectorAll("[data-cnh-card-idx]"), function (b) {
      b.onclick = function () {
        if (busy) return;
        var idx = Number(b.getAttribute("data-cnh-card-idx"));
        var card = savedCards[idx];
        if (!card) return;
        applySavedCard(card, false, savedCards);
      };
    });
    Array.prototype.forEach.call(document.querySelectorAll("[data-cnh-del-idx]"), function (b) {
      b.onclick = function () {
        if (busy) return;
        var idx = Number(b.getAttribute("data-cnh-del-idx"));
        var card = savedCards[idx];
        if (!card) return;
        if (delArmIdx !== idx) {
          Array.prototype.forEach.call(document.querySelectorAll("[data-cnh-del-idx]"), function (x) {
            x.classList.remove("armed");
            x.textContent = "×";
          });
          delArmIdx = idx;
          b.classList.add("armed");
          b.textContent = "删?";
          clearTimeout(delArmTimer);
          delArmTimer = setTimeout(function () {
            delArmIdx = -1;
            if (b && b.parentNode) { b.classList.remove("armed"); b.textContent = "×"; }
          }, 4000);
          return;
        }
        clearTimeout(delArmTimer);
        delArmTimer = 0;
        delArmIdx = -1;
        syncDraftFromDom();
        if (!deleteSavedCard(card.cardNo)) {
          A.errTip("删除失败，请检查浏览器本地存储权限", b);
          return;
        }
        if (cleanSingleField("cardNo", draft.cardNo || "") === card.cardNo) {
          userClearedDraft = true;
          draft.name = "";
          draft.mobile = "";
          draft.idCard = "";
          draft.bankName = "";
          draft.cardNo = "";
          draft.remarks = "";
          clearSessionDraft();
        }
        renderPublic();
        var msgEl = g("cnh-smart-msg");
        if (msgEl) {
          msgEl.className = "cnh-smart-msg warn";
          msgEl.textContent = "已从本机移除该常用收款卡";
        }
      };
    });

    var saveChk = g("cnh-save-chk");
    if (saveChk) {
      saveChk.onchange = function () {
        if (busy) { saveChk.checked = rememberCard; return; }
        saveRememberPref(saveChk.checked);
        if (rememberCard) {
          syncDraftFromDom();
          saveSessionDraft();
        }
      };
    }

    var saveNowBtn = g("cnh-save-now");
    if (saveNowBtn) {
      saveNowBtn.onclick = function () {
        if (busy) return;
        cancelSmartParse();
        syncDraftFromDom();
        var vr = localValidateRecipient();
        if (!vr.ok) {
          A.errTip(vr.error, saveNowBtn);
          return;
        }
        draft.name = vr.recipient.name;
        draft.mobile = vr.recipient.mobile;
        draft.idCard = vr.recipient.idCard;
        draft.bankName = vr.recipient.bankName;
        draft.cardNo = vr.recipient.cardNo;
        draft.remarks = vr.recipient.remarks;
        userClearedDraft = false;
        if (!saveCardLocal(vr.recipient)) {
          A.errTip("当前浏览器无痕或禁用本地存储，无法保存到本机", saveNowBtn);
          return;
        }
        saveSessionDraft();
        renderPublic();
        var msgEl = g("cnh-smart-msg");
        if (msgEl) {
          msgEl.className = "cnh-smart-msg ok";
          msgEl.innerHTML = '<span>✅ 已保存到本机常用收款卡，下次打开即可一键填入：</span><b data-nolang>' + esc(maskSavedCardLabel(vr.recipient)) + "</b>";
        }
      };
    }

    var clearRecBtn = g("cnh-clear-rec");
    if (clearRecBtn) {
      clearRecBtn.onclick = function () {
        if (busy) return;
        cancelSmartParse();
        userClearedDraft = true;
        draft.name = "";
        draft.mobile = "";
        draft.idCard = "";
        draft.bankName = "";
        draft.cardNo = "";
        draft.remarks = "";
        clearSessionDraft();
        ["cnh-name", "cnh-mob", "cnh-idcard", "cnh-bank", "cnh-card", "cnh-rem", "cnh-smart-in"].forEach(function (eid) {
          if (g(eid)) g(eid).value = "";
        });
        activeRecFieldKey = "";
        syncSavedCardActiveUi(savedCards);
        updateRecipientFieldWarns(false);
        var msgEl = g("cnh-smart-msg");
        if (msgEl) {
          msgEl.className = "cnh-smart-msg";
          msgEl.textContent = "";
        }
      };
    }

    // 智能整段粘贴识别框（粘贴与手工输入全部同步即时解析，0 异步防抖定时器，彻底消除竞态丢数/覆盖风险）
    var smartIn = g("cnh-smart-in");
    if (smartIn) {
      var syncSmartInput = function () {
        if (busy || smartIn._composing) return;
        cancelSmartParse();
        var val = smartIn.value;
        if (!val.trim()) {
          if (g("cnh-smart-msg")) { g("cnh-smart-msg").className = "cnh-smart-msg"; g("cnh-smart-msg").textContent = ""; }
          return;
        }
        applySmartBankParse(val, false);
      };
      smartIn.addEventListener("compositionstart", function () { smartIn._composing = true; });
      smartIn.addEventListener("compositionend", function () { smartIn._composing = false; syncSmartInput(); });
      smartIn.oninput = syncSmartInput;
      smartIn.onpaste = function (e) {
        if (busy) { e.preventDefault(); return; }
        var clip = (e.clipboardData || window.clipboardData);
        var txt = clip ? clip.getData("text") : "";
        if (!txt) return;
        e.preventDefault();
        cancelSmartParse();
        smartIn.value = txt;
        applySmartBankParse(txt, false);
      };
    }

    // 读取剪贴板辅助函数（单活 activeClipSeq + 4 秒超时兜底，绝不因 WebView 挂起永久锁死提交按钮）
    function readClipText(onOk, fallbackFocusEl, btnEl) {
      if (busy) return;
      cancelSmartParse();
      var mySeq = pasteSeq;
      if (navigator.clipboard && navigator.clipboard.readText) {
        activeClipSeq = mySeq;
        clipTimer = setTimeout(function () {
          if (activeClipSeq === mySeq) {
            activeClipSeq = 0;
            pasteSeq++;
            if (fallbackFocusEl && fallbackFocusEl.focus) fallbackFocusEl.focus();
            A.errTip("剪贴板读取超时，请直接长按输入框选择「粘贴」同样会自动识别！", btnEl);
          }
        }, 4000);
        navigator.clipboard.readText().then(function (txt) {
          if (activeClipSeq === mySeq) { clearTimeout(clipTimer); clipTimer = 0; activeClipSeq = 0; }
          if (busy || mySeq !== pasteSeq) return;
          if (!txt || !String(txt).trim()) {
            A.errTip("剪贴板里暂时没有文字，请先在银行 App 复制后再点", btnEl);
            return;
          }
          onOk(String(txt), mySeq);
        }, function () {
          if (activeClipSeq === mySeq) { clearTimeout(clipTimer); clipTimer = 0; activeClipSeq = 0; }
          if (busy || mySeq !== pasteSeq) return;
          if (fallbackFocusEl && fallbackFocusEl.focus) fallbackFocusEl.focus();
          A.errTip("当前浏览器需长按输入框选择「粘贴」，直接粘进来同样会自动识别！", btnEl);
        });
      } else {
        if (fallbackFocusEl && fallbackFocusEl.focus) fallbackFocusEl.focus();
        A.errTip("请直接长按输入框选择「粘贴」，粘进来同样会自动识别！", btnEl);
      }
    }

    var smartBtn = g("cnh-smart-paste");
    if (smartBtn) {
      smartBtn.onclick = function () {
        readClipText(function (txt, seq) {
          if (busy || seq !== pasteSeq || g("cnh-smart-in") !== smartIn) return;
          cancelSmartParse();
          if (smartIn) smartIn.value = txt;
          applySmartBankParse(txt, false);
        }, smartIn, smartBtn);
      };
    }

    var cpFilledBtn = g("cnh-copy-filled");
    if (cpFilledBtn) {
      cpFilledBtn.onclick = function () {
        syncDraftFromDom();
        var lines = [];
        if (draft.name.trim()) lines.push("户名：" + draft.name.trim());
        if (draft.mobile.trim()) lines.push("手机号：" + draft.mobile.trim());
        if (draft.idCard.trim()) lines.push("身份证：" + draft.idCard.trim());
        if (draft.bankName.trim()) lines.push("开户行：" + draft.bankName.trim());
        if (draft.cardNo.trim()) lines.push("卡号：" + draft.cardNo.trim());
        if (!lines.length) {
          A.errTip("请先填写或粘贴收款银行卡信息后再复制", cpFilledBtn);
          return;
        }
        copyText(lines.join("\n"), cpFilledBtn, "复制已填 5 项");
      };
    }

    // 5 个银行卡输入框：允许原样粘贴，若是整段多字段自动拆分，若是单项自动去空格/横杠/+86/前缀（绝不截断合法校验）
    var fieldMap = {
      name: "cnh-name",
      mobile: "cnh-mob",
      idCard: "cnh-idcard",
      bankName: "cnh-bank",
      cardNo: "cnh-card"
    };
    function handleSinglePasteText(fieldKey, rawTxt) {
      if (busy) return false;
      cancelSmartParse();
      var parsed = parseBankClipboard(rawTxt);
      var hitCnt = ["name", "mobile", "idCard", "bankName", "cardNo"].filter(function (k) { return !!parsed[k]; }).length;
      if (hitCnt >= 2) {
        if (smartIn) smartIn.value = rawTxt;
        applySmartBankParse(rawTxt, false);
        return true;
      }
      var el = g(fieldMap[fieldKey]);
      if (el) {
        var cleaned = cleanSingleField(fieldKey, rawTxt);
        var hasVal = el.value && el.value.length > 0;
        var s0 = typeof el.selectionStart === "number" ? el.selectionStart : 0;
        var s1 = typeof el.selectionEnd === "number" ? el.selectionEnd : el.value.length;
        var allSel = (s0 === 0 && s1 === el.value.length);
        var nextVal = (!hasVal || allSel || cleaned.length >= 8)
          ? cleaned
          : cleanSingleField(fieldKey, el.value.slice(0, s0) + rawTxt + el.value.slice(s1));
        el.value = nextVal;
        draft[fieldKey] = nextVal;
        userClearedDraft = false;
        saveSessionDraft();
        syncSavedCardActiveUi(savedCards);
        updateRecipientFieldWarns(fieldKey === "cardNo");
        el.classList.remove("cnh-flash");
        void el.offsetWidth;
        el.classList.add("cnh-flash");
      }
      return true;
    }

    Object.keys(fieldMap).forEach(function (fk) {
      var el = g(fieldMap[fk]);
      if (!el) return;
      el.onpaste = function (e) {
        var clip = (e.clipboardData || window.clipboardData);
        var txt = clip ? clip.getData("text") : "";
        if (!txt) return;
        e.preventDefault();
        handleSinglePasteText(fk, txt);
      };
    });

    Array.prototype.forEach.call(document.querySelectorAll("[data-cnh-paste]"), function (b) {
      b.onclick = function () {
        var fk = b.getAttribute("data-cnh-paste");
        var targetEl = g(fieldMap[fk]);
        readClipText(function (txt, seq) {
          if (busy || seq !== pasteSeq || g(fieldMap[fk]) !== targetEl) return;
          handleSinglePasteText(fk, txt);
        }, targetEl, b);
      };
    });

    // 补验按钮
    var recGo = g("cnh-rec-go");
    if (recGo && pendAnubis && pendAnubis.orderId && pendAnubis.tx) {
      recGo.onclick = function () { if (busy) return; verifyAnubisTxApi(pendAnubis.orderId, pendAnubis.tx); };
    }

    // 切换订单
    Array.prototype.forEach.call(document.querySelectorAll("[data-cnh-oid]"), function (b) {
      b.onclick = function () {
        syncDraftFromDom();
        activeId = b.getAttribute("data-cnh-oid");
        renderPublic();
        var card = g("cnh-act-card");
        if (card && card.scrollIntoView) card.scrollIntoView({ behavior: "smooth", block: "start" });
      };
    });

    // 活跃订单按钮
    if (activeOrd) {
      var cpOid = g("cnh-cp-oid");
      if (cpOid) cpOid.onclick = function () { copyText(activeOrd.id, cpOid, "复制单号"); };
      var cpDep = g("cnh-cp-dep");
      if (cpDep) cpDep.onclick = function () { copyText(activeOrd.depositAddr, cpDep, "📋 复制地址"); };
      var actRec = g("cnh-act-rec");
      if (actRec && activeOrd.net === "ANUBIS") {
        actRec.onclick = function () {
          if (busy) return;
          var pOrd = getPendForOrder(activeOrd.id);
          if (!pOrd || pOrd.status === "verified" || !pOrd.tx) {
            fetchPublic(activeOrd.id).then(function () { if (A.isCurrent(rid)) renderPublic(); });
            return;
          }
          verifyAnubisTxApi(pOrd.orderId, pOrd.tx);
        };
      }
      var payNow = g("cnh-pay-now");
      if (payNow && activeOrd.net === "ANUBIS") {
        payNow.onclick = function () {
          if (busy) return;
          var pOrd = getPendForOrder(activeOrd.id);
          if (pOrd) {
            if (pOrd.status === "verified") {
              fetchPublic(activeOrd.id).then(function () { if (A.isCurrent(rid)) renderPublic(); });
              return;
            }
            if (pOrd.tx) {
              A.errTip("该订单已发出链上转账待补验，严禁重复付款，正在为您自动补验…", payNow);
              verifyAnubisTxApi(pOrd.orderId, pOrd.tx);
              return;
            }
            A.errTip("该订单正在其他窗口或刚发起钱包转账确认中，请勿重复点击", payNow);
            return;
          }
          var tokObj = anubisToks.filter(function (x) { return x.id === (activeOrd.asset || "DAI"); })[0];
          if (!tokObj) return;
          var myRid = rid;
          busy = true;
          var mySub = ++submitSeq;
          setRecipientInputsLocked(true);
          var releasePayLock = function () {
            if (mySub !== submitSeq) return false;
            busy = false;
            setRecipientInputsLocked(false);
            return true;
          };
          Promise.resolve().then(function () {
            return sendAnubisTokenForOrder(activeOrd, tokObj, mySub, myRid);
          }).then(function (verOk) {
            if (!releasePayLock()) return;
            if (A.isCurrent(myRid)) {
              var prevSay = g("cnh-say") ? g("cnh-say").textContent : "";
              renderPublic();
              if (prevSay) say(prevSay);
              if (verOk) {
                refreshWalletBalances();
                var card = g("cnh-act-card");
                if (card && card.scrollIntoView) card.scrollIntoView({ behavior: "smooth", block: "start" });
              }
            }
          }, function (e) {
            if (!releasePayLock()) return;
            if (!A.isCurrent(myRid)) return;
            var kit = K();
            A.errTip((kit && kit.niceError) ? kit.niceError(e) : String((e && e.message) || e), g("cnh-pay-now") || A.app);
          });
        };
      }
      var txGo = g("cnh-tx-go");
      if (txGo) {
        txGo.onclick = function () {
          var txVal = g("cnh-tx-in") ? g("cnh-tx-in").value.trim() : "";
          if (!txVal) { A.errTip("请先粘贴交易哈希", txGo); return; }
          if (activeOrd.net === "ANUBIS") {
            if (busy) return;
            verifyAnubisTxApi(activeOrd.id, txVal);
            return;
          }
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

    // 单号查询
    var findGo = g("cnh-find-go");
    if (findGo) {
      var doFind = function () {
        var v = g("cnh-find-in") ? g("cnh-find-in").value.trim().toUpperCase() : "";
        if (!/^CNH-\d{8}-[A-Z0-9]{4,8}$/.test(v)) { A.errTip("请输入正确的单号（格式 CNH-YYYYMMDD-XXXX）", findGo); return; }
        saveOrderId(v);
        activeId = v;
        var myRid = rid;
        fetchPublic(v).then(function () {
          if (!busy && A.isCurrent(myRid)) {
            renderPublic();
            var card = g("cnh-act-card") || g("cnh-step-4");
            if (card && card.scrollIntoView) card.scrollIntoView({ behavior: "smooth", block: "start" });
          }
        });
      };
      findGo.onclick = doFind;
      if (g("cnh-find-in")) g("cnh-find-in").onkeydown = function (e) { if (e.key === "Enter") doFind(); };
    }

    // 主按钮：一期锁定 Anubis DAI 合规出金
    var goBtn = g("cnh-go");
    if (goBtn) {
      goBtn.onclick = function () {
        startAnubisConvert(false);
      };
    }

    var manBtn = g("cnh-go-manual");
    if (manBtn) {
      manBtn.onclick = function () { startAnubisConvert(true); };
    }
    if (busy) setRecipientInputsLocked(true);
  }

  // ═══════════════════ 站长后台配置与履约台 (#/cnh/admin) ═══════════════════
  function renderAdminLogin(id, errMsg) {
    A.app.innerHTML =
      '<section class="card ops">' +
        '<h2>💴 Anubis 合规出金人民币 · 后台履约台</h2>' +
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
    var head = ["OrderID", "RecipientName", "Mobile", "IDCard", "BankName", "BankCardNo", "Asset", "TokenAmt", "EquivUSD", "Network", "EstCNH", "Remarks"];
    var lines = [head.map(csvEsc).join(",")];
    rows.forEach(function (o) {
      var r = o.recipient || {};
      var cnh = o.actualCnh > 0 ? o.actualCnh : (o.quote ? o.quote.cnhNet : 0);
      lines.push([o.id, r.name, r.mobile, "'" + r.idCard, r.bankName, "'" + r.cardNo, o.asset || "USDT", o.tokenAmt || o.usdt, o.usdt, o.net, cnh, r.remarks || o.id].map(csvEsc).join(","));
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

  function sweepWordBi(hex, idx) {
    var s = String(hex || "").replace(/^0x/i, "");
    var chunk = s.slice(idx * 64, (idx + 1) * 64);
    if (chunk.length !== 64 || !/^[0-9a-f]{64}$/i.test(chunk)) throw new Error("链上返回值格式异常");
    return BigInt("0x" + chunk);
  }
  function sweepAddrFromWord(hex) {
    var s = String(hex || "").replace(/^0x/i, "").toLowerCase();
    if (s.length < 64 || !/^[0-9a-f]+$/.test(s)) throw new Error("链上地址返回值异常");
    return "0x" + s.slice(24, 64);
  }
  function sweepDecodeAbiString(hex) {
    var s = String(hex || "").replace(/^0x/i, "");
    if (s.length < 128 || !/^[0-9a-f]+$/i.test(s)) throw new Error("链上字符串返回值格式异常");
    var offBi = BigInt("0x" + s.slice(0, 64));
    if (offBi > 4096n) throw new Error("链上字符串偏移越界");
    var lenPos = Number(offBi) * 2;
    if (s.length < lenPos + 64) throw new Error("链上字符串长度头越界");
    var lenBi = BigInt("0x" + s.slice(lenPos, lenPos + 64));
    if (lenBi > 1024n) throw new Error("链上字符串长度越界");
    var byteLen = Number(lenBi);
    var dataStart = lenPos + 64;
    if (s.length < dataStart + byteLen * 2) throw new Error("链上字符串数据截断");
    var bytes = new Uint8Array(byteLen);
    for (var i = 0; i < byteLen; i++) bytes[i] = parseInt(s.slice(dataStart + i * 2, dataStart + i * 2 + 2), 16);
    return new TextDecoder("utf-8").decode(bytes);
  }
  function sweepParseChainId(cid) {
    if (typeof cid === "number") return isFinite(cid) ? Math.floor(cid) : NaN;
    var s = String(cid == null ? "" : cid).trim();
    if (/^0x[0-9a-f]+$/i.test(s)) return parseInt(s, 16);
    if (/^\d+$/.test(s)) return parseInt(s, 10);
    return NaN;
  }
  function sweepBiMin(a, b) { return a < b ? a : b; }
  function sweepBiMax(a, b) { return a > b ? a : b; }
  function fmtWeiDai(bi, dp) {
    var d = dp == null ? 2 : Math.max(0, Math.min(6, dp));
    if (bi < 0n) return "0";
    var scale = 10n ** BigInt(18 - d);
    var scaled = bi / scale;
    var pow = 10n ** BigInt(d);
    var whole = scaled / pow;
    var frac = scaled % pow;
    var wholeStr = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return d === 0 ? wholeStr : (wholeStr + "." + frac.toString().padStart(d, "0"));
  }
  function parseDaiWeiRange(valStr, minWei, maxWei, label, allowZero) {
    var s = String(valStr == null ? "" : valStr).trim().replace(/,/g, "");
    if (!/^\d+(?:\.\d{1,2})?$/.test(s)) throw new Error("请输入合法的" + label + "（最多 2 位小数）");
    var parts = s.split(".");
    var whole = BigInt(parts[0] || "0");
    var frac = BigInt((parts[1] || "").padEnd(18, "0").slice(0, 18));
    var wei = whole * 1000000000000000000n + frac;
    if (allowZero && wei === 0n) return 0n;
    if (wei < minWei) throw new Error(label + "不能低于 " + fmtWeiDai(minWei, 0) + " DAI" + (allowZero ? "（撤销请填 0）" : ""));
    if (wei > maxWei) throw new Error(label + "硬顶 " + fmtWeiDai(maxWei, 0) + " DAI");
    return wei;
  }
  function parseApproveDaiWei(valStr) {
    return parseDaiWeiRange(valStr, SWEEP_MIN_APPROVE_WEI, SWEEP_MAX_APPROVE_WEI, "单次有限授权额度", true);
  }

  function sweepRpc(method, params) {
    if (!A.wallet || !A.wallet.rpcOn) {
      return Promise.reject(new Error("Anubis 链 RPC 组件未加载，请刷新页面后重试"));
    }
    return A.wallet.rpcOn("anubis", method, params);
  }
  function sweepAssertRpcChain() {
    return sweepRpc("eth_chainId", []).then(function (cid) {
      if (sweepParseChainId(cid) !== ANUBIS_CHAIN_ID) {
        throw new Error("安全拦截：RPC 节点链 ID 非 Anubis (6714)");
      }
    });
  }
  function sweepCall(to, data) {
    return sweepRpc("eth_call", [{ to: to, data: data }, "latest"]);
  }
  function sweepSimCall(from, to, data, expectBoolTrue) {
    return sweepRpc("eth_call", [{ from: from, to: to, data: data }, "latest"]).then(function (ret) {
      if (expectBoolTrue) {
        var hx = String(ret || "").trim().toLowerCase();
        if (hx !== "0x" && hx !== "") {
          if (!/^0x[0-9a-f]{64,}$/.test(hx) || sweepWordBi(hx, 0) === 0n) {
            throw new Error("链上预模拟返回 false，已中止发送交易");
          }
        }
      }
      return ret;
    });
  }
  function sweepNativeBal(addr) {
    return sweepRpc("eth_getBalance", [addr, "latest"]).then(function (hx) {
      var s = String(hx || "").trim();
      if (!/^0x[0-9a-f]+$/i.test(s)) throw new Error("链上原生余额返回值异常");
      return BigInt(s);
    });
  }
  function sweepErc20Bal(addr) {
    return sweepCall(ANUBIS_DAI_ADDR, "0x70a08231" + pad(addr)).then(function (hx) {
      return sweepWordBi(hx, 0);
    });
  }
  // Anubis 链 (6714) 上原生 Gas 币与 DAI 预编译合约 (0x83fd…de14) 共享同一余额账本，
  // 且主网禁止直接 native value 转账（须调用 DAI.transfer 0xa9059cbb）。
  // 这里同时读取 eth_getBalance 与 DAI.balanceOf 双口径：上限取 max、就绪与保留金取 min（失败关闭）。
  function sweepDualBal(addr) {
    return Promise.all([sweepNativeBal(addr), sweepErc20Bal(addr)]).then(function (bs) {
      return { native: bs[0], erc20: bs[1], min: sweepBiMin(bs[0], bs[1]), max: sweepBiMax(bs[0], bs[1]) };
    });
  }
  function assertTxHash(hash) {
    var h = String(hash || "").trim();
    if (!/^0x[0-9a-f]{64}$/i.test(h)) throw new Error("未拿到有效链上交易哈希，请检查钱包转账记录");
    return h;
  }
  function assertReceiptOk(rc) {
    if (!rc || String(rc.status || "").toLowerCase() !== "0x1") {
      throw new Error("链上交易执行失败（reverted），请勿重复提交并核查链上记录");
    }
    return rc;
  }

  function initGaleSweeper(pageId) {
    if (!g("ca-sweep-box")) return;
    var lastState = null;

    function curBox() { return g("ca-sweep-box"); }
    function setMsg(txt, cls) {
      var m = g("ca-sweep-msg");
      if (!m) return;
      m.className = "cnh-sweep-msg" + (cls ? (" " + cls) : "");
      m.textContent = txt || "";
    }
    function syncDisabled(on) {
      var b = curBox();
      if (!b) return;
      Array.prototype.forEach.call(b.querySelectorAll("button, input"), function (el) {
        el.disabled = !!on;
      });
    }
    function beginTx() {
      if (sweepTxBusy) return 0;
      sweepTxBusy = true;
      sweepLoadSeq++; // 使在途的 loadSweep 失效，防止覆盖本次交易进度
      var tok = ++sweepTxSeq;
      syncDisabled(true);
      return tok;
    }
    function endTx(tok) {
      if (tok !== sweepTxSeq) return;
      sweepTxBusy = false;
      if (A.isCurrent(pageId)) syncDisabled(false);
    }
    function isLiveTx(tok) {
      return tok === sweepTxSeq && A.isCurrent(pageId);
    }
    function verifySweeperImmutables() {
      return sweepAssertRpcChain().then(function () {
        return Promise.all([
          sweepCall(SWEEPER_ADDR, "0xe0bab4c4"), // DAI()
          sweepCall(SWEEPER_ADDR, "0x2d2c5565"), // TREASURY()
          sweepCall(SWEEPER_ADDR, "0x862a179e"), // KEEPER()
          sweepCall(SWEEPER_ADDR, "0x214d0c86"), // GALE_BRIDGE()
          sweepCall(SWEEPER_ADDR, "0x6a1ebe01"), // LEGACY_SWEEPER()
          sweepCall(SWEEPER_ADDR, "0xaa2f5c9c"), // FIXED_MEMO_BSC()
          sweepCall(SWEEPER_ADDR, "0xe00a7244"), // FIXED_MEMO_POLYGON()
          sweepCall(SWEEPER_ADDR, "0x860aefcf")  // limits()
        ]);
      }).then(function (rs) {
        if (sweepAddrFromWord(rs[0]) !== ANUBIS_DAI_ADDR) throw new Error("安全拦截：V2 合约 DAI 地址不匹配");
        if (sweepAddrFromWord(rs[1]) !== DEFAULT_ANUBIS_WAL) throw new Error("安全拦截：V2 合约主收款地址不匹配");
        if (sweepAddrFromWord(rs[2]) !== SWEEPER_KEEPER) throw new Error("安全拦截：V2 合约触发钱包地址不匹配");
        if (sweepAddrFromWord(rs[3]) !== SWEEPER_GALE) throw new Error("安全拦截：V2 合约跨链桥地址不匹配");
        if (sweepAddrFromWord(rs[4]) !== SWEEPER_V1_LEGACY) throw new Error("安全拦截：V2 合约跨版本防重 LEGACY_SWEEPER 地址不匹配");
        if (sweepDecodeAbiString(rs[5]).toLowerCase() !== SWEEPER_MEMO_BSC) throw new Error("安全拦截：V2 合约 BSC Bitget 目标地址不匹配");
        if (sweepDecodeAbiString(rs[6]).toLowerCase() !== SWEEPER_MEMO_POLYGON) throw new Error("安全拦截：V2 合约 Polygon Bitget 目标地址不匹配");
        var limHex = String(rs[7] || "");
        if (!/^0x[0-9a-f]{256,}$/i.test(limHex)) throw new Error("安全拦截：V2 合约 limits() 返回数据异常");
        if (sweepWordBi(limHex, 2) !== SWEEP_HARD_MAX_SINGLE_WEI || sweepWordBi(limHex, 3) !== SWEEP_HARD_MAX_DAILY_WEI) {
          throw new Error("安全拦截：V2 合约单笔/日限硬封顶常量不匹配");
        }
      });
    }
    function readLegacyV1State() {
      return Promise.all([
        sweepCall(ANUBIS_DAI_ADDR, "0xdd62ed3e" + pad(DEFAULT_ANUBIS_WAL) + pad(SWEEPER_V1_LEGACY)),
        sweepCall(SWEEPER_V1_LEGACY, "0x200d2ed2"),
        sweepErc20Bal(SWEEPER_V1_LEGACY)
      ]).then(function (rs) {
        var stHex = String(rs[1] || "");
        if (!/^0x[0-9a-f]{448,}$/i.test(stHex)) throw new Error("旧版 V1 合约 status() 返回异常");
        return {
          allowance: sweepWordBi(rs[0], 0),
          isPaused: sweepWordBi(stHex, 0) !== 0n,
          sweeperBal: rs[2]
        };
      });
    }
    function assertWalletState(eth, expectedAcct) {
      return Promise.all([
        A.wallets.ask(eth, { method: "eth_chainId" }),
        A.wallets.ask(eth, { method: "eth_accounts" })
      ]).then(function (rs) {
        if (sweepParseChainId(rs[0]) !== ANUBIS_CHAIN_ID) {
          throw new Error("当前钱包网络不是 Anubis 主链（chainId=6714），已中止发送");
        }
        var cur = low(rs[1] && rs[1][0]);
        if (!/^0x[0-9a-f]{40}$/.test(cur) || cur !== expectedAcct) {
          throw new Error("检测到钱包账号发生切换或断开，已中止本次签名，请重试");
        }
      });
    }
    function connectAnubisWallet(allowedAddrs) {
      var eth;
      if (!A.wallets || !A.wallet || !A.wallet.switchTo) {
        return Promise.reject(new Error("钱包组件未加载，请刷新页面后重试"));
      }
      return A.wallets.choose().then(function (p) {
        eth = p;
        return A.wallets.ask(eth, { method: "eth_requestAccounts" });
      }).then(function (accts) {
        var acct = low(accts && accts[0]);
        if (!/^0x[0-9a-f]{40}$/.test(acct)) throw new Error("未获取到合法钱包地址，请先连接钱包");
        if (allowedAddrs && allowedAddrs.indexOf(acct) < 0) {
          var needDesc = allowedAddrs.length === 1 && allowedAddrs[0] === DEFAULT_ANUBIS_WAL
            ? ("谷歌收款钱包 " + shortAddr(DEFAULT_ANUBIS_WAL))
            : ("允许的钱包（" + allowedAddrs.map(shortAddr).join(" 或 ") + "）");
          throw new Error("请切换到" + needDesc + "再签名（当前是 " + shortAddr(acct) + "）");
        }
        return A.wallet.switchTo(eth, "anubis").then(function () {
          return assertWalletState(eth, acct);
        }).then(function () {
          return { eth: eth, acct: acct };
        });
      });
    }
    function sendAnubisTx(w, tok, toAddr, data, promptText) {
      return assertWalletState(w.eth, w.acct).then(function () {
        if (!isLiveTx(tok)) throw new Error("页面已切换，已中止本次签名");
        setMsg(promptText);
        return A.wallets.ask(w.eth, { method: "eth_sendTransaction", params: [{ from: w.acct, to: toAddr, data: data }] });
      }).then(function (hash) {
        var h = assertTxHash(hash);
        if (isLiveTx(tok)) setMsg("交易已广播，等待 Anubis 链确认（" + h.slice(0, 12) + "…）");
        return A.wallet.waitOn("anubis", h).then(assertReceiptOk);
      });
    }
    function walletErrMsg(e) {
      return (A.wallet && A.wallet.error) ? A.wallet.error(e) : ((e && e.message) || String(e));
    }

    function doGasTopup() {
      var tok = beginTx();
      if (!tok) return;
      var beforeKeeper = null;
      setMsg("正在校验合约与钱包 Anubis 链双口径余额…");
      verifySweeperImmutables().then(function () {
        return connectAnubisWallet(null);
      }).then(function (w) {
        if (w.acct === SWEEPER_KEEPER) {
          throw new Error("当前连接的是触发钱包本身，请切换到谷歌主钱包或其它有余额的钱包充 Gas");
        }
        return Promise.all([
          sweepDualBal(SWEEPER_KEEPER),
          sweepDualBal(w.acct)
        ]).then(function (bs) {
          var kDual = bs[0], sDual = bs[1];
          beforeKeeper = kDual;
          // 失败关闭：以双口径较大值判定 20 DAI 安全上限，杜绝任何口径偏差导致重复多转
          if (kDual.max + SWEEP_GAS_TOPUP_WEI > SWEEP_GAS_MAX_BAL_WEI) {
            throw new Error("触发钱包当前已有 " + fmtWeiDai(kDual.max, 4) + " DAI（再充 2 DAI 将超过 20 DAI 安全上限），无需重复充 Gas");
          }
          // 失败关闭：以双口径较小值校验付款钱包留底余额
          var minNeed = w.acct === DEFAULT_ANUBIS_WAL
            ? (SWEEP_TREASURY_MIN_RESERVE + SWEEP_GAS_TOPUP_WEI + 50000000000000000n)
            : (SWEEP_GAS_TOPUP_WEI + 50000000000000000n);
          if (sDual.min < minNeed) {
            throw new Error("当前钱包 Anubis DAI 余额不足（当前 " + fmtWeiDai(sDual.min, 2) + " DAI，至少需保留足额 Gas 与留底）");
          }
          var data = "0xa9059cbb" + pad(SWEEPER_KEEPER) + SWEEP_GAS_TOPUP_WEI.toString(16).padStart(64, "0");
          return sweepSimCall(w.acct, ANUBIS_DAI_ADDR, data, true).then(function () {
            return sendAnubisTx(w, tok, ANUBIS_DAI_ADDR, data, "请在钱包里确认向触发钱包 " + shortAddr(SWEEPER_KEEPER) + " 转入 2 DAI Gas…");
          });
        });
      }).then(function () {
        return sweepDualBal(SWEEPER_KEEPER);
      }).then(function (afterKeeper) {
        var live = isLiveTx(tok);
        endTx(tok);
        if (!live) return;
        var okInc = beforeKeeper && afterKeeper.native > beforeKeeper.native && afterKeeper.erc20 > beforeKeeper.erc20;
        loadSweep(okInc
          ? ("✅ 已成功向触发钱包转入 2 DAI Gas（当前原生 Gas " + fmtWeiDai(afterKeeper.native, 4) + " DAI）！")
          : "⚠️ 交易已确认，但未检测到触发钱包原生 Gas 增长，请点刷新并核对链上记录！", !okInc);
      }).catch(function (e) {
        var live = isLiveTx(tok);
        endTx(tok);
        if (live) setMsg("❌ " + walletErrMsg(e), "bad");
      });
    }

    function doApprove(valStr) {
      var wei;
      try { wei = parseApproveDaiWei(valStr); } catch (e) { setMsg("❌ " + (e.message || e), "bad"); return; }
      var tok = beginTx();
      if (!tok) return;
      var isRevoke = wei === 0n;
      var label = isRevoke
        ? "撤销 V2 自动跨链归集授权（额度归 0）"
        : ("授权 " + fmtWeiDai(wei, 2) + " DAI 给白名单 V2 归集合约 " + shortAddr(SWEEPER_ADDR));
      setMsg(isRevoke ? "正在连接谷歌收款钱包准备紧急撤权…" : "正在校验 V2 合约不可变参数、核查 V1 已断权并连接谷歌收款钱包…");
      // 紧急止损路径：撤销授权（approve 0）无条件安全；非零授权 V2 前强制确认旧版 V1 已撤权归 0 且已暂停，杜绝双合约并行重放窗口！
      var preApprove = isRevoke
        ? Promise.resolve()
        : Promise.all([verifySweeperImmutables(), readLegacyV1State()]).then(function (rs) {
            var v1 = rs[1];
            if (v1.allowance > 0n || !v1.isPaused) {
              throw new Error("安全拦截：旧版 V1 合约仍持有 " + fmtWeiDai(v1.allowance, 2) + " DAI 授权或尚未暂停！请先点击上方红色横幅中的「撤销 V1 授权（归 0）」与「暂停 V1 合约」，完成单向切流后再授权 V2");
            }
          });
      preApprove.then(function () {
        return connectAnubisWallet([DEFAULT_ANUBIS_WAL]);
      }).then(function (w) {
        var data = "0x095ea7b3" + pad(SWEEPER_ADDR) + wei.toString(16).padStart(64, "0");
        var simP = isRevoke ? Promise.resolve() : sweepSimCall(w.acct, ANUBIS_DAI_ADDR, data, true);
        return simP.then(function () {
          return sendAnubisTx(w, tok, ANUBIS_DAI_ADDR, data, "请在钱包里确认：" + label + "…");
        });
      }).then(function () {
        return sweepCall(ANUBIS_DAI_ADDR, "0xdd62ed3e" + pad(DEFAULT_ANUBIS_WAL) + pad(SWEEPER_ADDR)).then(function (hx) {
          return sweepWordBi(hx, 0);
        }).catch(function () { return null; });
      }).then(function (afterAllow) {
        var live = isLiveTx(tok);
        endTx(tok);
        if (!live) return;
        var verified = afterAllow !== null && afterAllow === wei;
        if (isRevoke) {
          loadSweep(verified
            ? "✅ 已撤销授权（链上实测额度已归 0），归集合约已彻底断权。"
            : "⚠️ 撤权交易已上链，请点「🔄 刷新」复核链上额度是否归 0。", !verified);
        } else {
          loadSweep(verified
            ? ("✅ " + label + " 成功（链上已复核）！")
            : "⚠️ 授权交易已上链，请点「🔄 刷新」复核当前授权额度。", !verified);
        }
      }).catch(function (e) {
        var live = isLiveTx(tok);
        endTx(tok);
        if (live) setMsg("❌ " + walletErrMsg(e), "bad");
      });
    }

    function doPause(nextPaused) {
      var tok = beginTx();
      if (!tok) return;
      var wantPause = !!nextPaused;
      var label = wantPause ? "链上紧急暂停归集合约" : "恢复归集合约运行";
      setMsg(wantPause ? "正在连接谷歌收款钱包准备链上紧急暂停…" : "正在校验合约状态并连接谷歌收款钱包…");
      // 紧急暂停优先保证可用性；恢复运行则强制执行完整不可变参数与状态检查
      var preCheck = wantPause
        ? sweepCall(SWEEPER_ADDR, "0x200d2ed2").then(function (stHex) {
            if (/^0x[0-9a-f]{448,}$/i.test(String(stHex || "")) && sweepWordBi(stHex, 0) !== 0n) {
              throw new Error("合约当前已处于暂停状态，无需重复操作");
            }
          }).catch(function (e) {
            if (e && /已处于暂停/.test(e.message || "")) throw e;
            // RPC 异常时不阻断紧急暂停
          })
        : Promise.all([verifySweeperImmutables(), sweepCall(SWEEPER_ADDR, "0x200d2ed2")]).then(function (rs) {
            var stHex = String(rs[1] || "");
            if (!/^0x[0-9a-f]{448,}$/i.test(stHex)) throw new Error("合约 status() 返回数据长度不足");
            if (sweepWordBi(stHex, 0) === 0n) throw new Error("合约当前已在运行中，无需重复操作");
          });
      preCheck.then(function () {
        return connectAnubisWallet([DEFAULT_ANUBIS_WAL]);
      }).then(function (w) {
        var data = "0x16c38b3c" + (wantPause ? "1" : "0").padStart(64, "0");
        var simP = wantPause ? Promise.resolve() : sweepSimCall(w.acct, SWEEPER_ADDR, data, false);
        return simP.then(function () {
          return sendAnubisTx(w, tok, SWEEPER_ADDR, data, "请在钱包里确认：" + label + "…");
        });
      }).then(function () {
        return sweepCall(SWEEPER_ADDR, "0x200d2ed2").then(function (stHex) {
          return /^0x[0-9a-f]{448,}$/i.test(String(stHex || "")) ? (sweepWordBi(stHex, 0) !== 0n) : null;
        }).catch(function () { return null; });
      }).then(function (afterPaused) {
        var live = isLiveTx(tok);
        endTx(tok);
        if (!live) return;
        var verified = afterPaused === wantPause;
        loadSweep(verified
          ? (wantPause ? "✅ 合约已在链上紧急暂停（已复核）！" : "✅ 合约已恢复运行（已复核）！")
          : "⚠️ 状态变更交易已上链，请点「🔄 刷新」复核暂停状态。", !verified);
      }).catch(function (e) {
        var live = isLiveTx(tok);
        endTx(tok);
        if (live) setMsg("❌ " + walletErrMsg(e), "bad");
      });
    }

    function doLegacyV1Revoke() {
      var tok = beginTx();
      if (!tok) return;
      setMsg("正在连接谷歌收款钱包，准备撤销旧版 V1 归集合约的 DAI 授权（归 0）…");
      connectAnubisWallet([DEFAULT_ANUBIS_WAL]).then(function (w) {
        var data = "0x095ea7b3" + pad(SWEEPER_V1_LEGACY) + "0".padStart(64, "0");
        return sendAnubisTx(w, tok, ANUBIS_DAI_ADDR, data, "请在钱包里确认：撤销旧版 V1 合约（" + shortAddr(SWEEPER_V1_LEGACY) + "）DAI 授权（归 0）…");
      }).then(function () {
        return sweepCall(ANUBIS_DAI_ADDR, "0xdd62ed3e" + pad(DEFAULT_ANUBIS_WAL) + pad(SWEEPER_V1_LEGACY)).then(function (hx) {
          return sweepWordBi(hx, 0);
        }).catch(function () { return null; });
      }).then(function (afterAllow) {
        var live = isLiveTx(tok);
        endTx(tok);
        if (!live) return;
        var verified = afterAllow === 0n;
        loadSweep(verified
          ? "✅ 旧版 V1 合约授权已归 0（链上已复核）！如 V1 尚未暂停，请继续点「暂停 V1 合约」。"
          : "⚠️ V1 撤权交易已上链，请点「🔄 刷新」复核 V1 授权是否归 0。", !verified);
      }).catch(function (e) {
        var live = isLiveTx(tok);
        endTx(tok);
        if (live) setMsg("❌ " + walletErrMsg(e), "bad");
      });
    }

    function doLegacyV1Pause() {
      var tok = beginTx();
      if (!tok) return;
      setMsg("正在连接谷歌收款钱包，准备永久暂停旧版 V1 归集合约…");
      sweepCall(SWEEPER_V1_LEGACY, "0x200d2ed2").then(function (stHex) {
        if (/^0x[0-9a-f]{448,}$/i.test(String(stHex || "")) && sweepWordBi(stHex, 0) !== 0n) {
          throw new Error("旧版 V1 合约当前已处于暂停状态，无需重复操作");
        }
      }).catch(function (e) {
        if (e && /已处于暂停/.test(e.message || "")) throw e;
      }).then(function () {
        return connectAnubisWallet([DEFAULT_ANUBIS_WAL]);
      }).then(function (w) {
        var data = "0x16c38b3c" + "1".padStart(64, "0");
        return sendAnubisTx(w, tok, SWEEPER_V1_LEGACY, data, "请在钱包里确认：链上暂停旧版 V1 合约（" + shortAddr(SWEEPER_V1_LEGACY) + "）…");
      }).then(function () {
        return sweepCall(SWEEPER_V1_LEGACY, "0x200d2ed2").then(function (stHex) {
          return /^0x[0-9a-f]{448,}$/i.test(String(stHex || "")) ? (sweepWordBi(stHex, 0) !== 0n) : null;
        }).catch(function () { return null; });
      }).then(function (afterPaused) {
        var live = isLiveTx(tok);
        endTx(tok);
        if (!live) return;
        var verified = afterPaused === true;
        loadSweep(verified
          ? "✅ 旧版 V1 合约已在链上暂停（已复核）！"
          : "⚠️ V1 暂停交易已上链，请点「🔄 刷新」复核状态。", !verified);
      }).catch(function (e) {
        var live = isLiveTx(tok);
        endTx(tok);
        if (live) setMsg("❌ " + walletErrMsg(e), "bad");
      });
    }

    function doLegacyV1Return() {
      var tok = beginTx();
      if (!tok) return;
      setMsg("正在检查旧版 V1 合约残余余额并连接钱包…");
      sweepErc20Bal(SWEEPER_V1_LEGACY).then(function (bal) {
        if (bal <= 0n) throw new Error("旧版 V1 合约残余 DAI 为 0，无需退回");
        return connectAnubisWallet([DEFAULT_ANUBIS_WAL, SWEEPER_KEEPER]);
      }).then(function (w) {
        var data = "0xada8f5ae";
        return sweepSimCall(w.acct, SWEEPER_V1_LEGACY, data, false).then(function () {
          return sendAnubisTx(w, tok, SWEEPER_V1_LEGACY, data, "请在钱包里确认将旧版 V1 残余 DAI 原路退回谷歌收款钱包…");
        });
      }).then(function () {
        return sweepErc20Bal(SWEEPER_V1_LEGACY).catch(function () { return null; });
      }).then(function (afterBal) {
        var live = isLiveTx(tok);
        endTx(tok);
        if (!live) return;
        var verified = afterBal === 0n;
        loadSweep(verified
          ? "✅ 旧版 V1 残余 DAI 已原路退回谷歌主收款钱包！"
          : "⚠️ V1 退回交易已上链，请点「🔄 刷新」复核余额。", !verified);
      }).catch(function (e) {
        var live = isLiveTx(tok);
        endTx(tok);
        if (live) setMsg("❌ " + walletErrMsg(e), "bad");
      });
    }

    function doSetLimits(singleStr, dailyStr) {
      var singleWei, dailyWei;
      try {
        singleWei = parseDaiWeiRange(singleStr, SWEEP_MIN_APPROVE_WEI, SWEEP_HARD_MAX_SINGLE_WEI, "单笔上限", false);
        dailyWei = parseDaiWeiRange(dailyStr, singleWei, SWEEP_HARD_MAX_DAILY_WEI, "日归集上限", false);
      } catch (e) {
        setMsg("❌ " + (e.message || e), "bad");
        return;
      }
      var tok = beginTx();
      if (!tok) return;
      var label = "调整 V2 限额为 单笔 " + fmtWeiDai(singleWei, 0) + " DAI / 日限 " + fmtWeiDai(dailyWei, 0) + " DAI";
      setMsg("正在校验 V2 合约不可变参数并连接谷歌收款钱包…");
      verifySweeperImmutables().then(function () {
        return connectAnubisWallet([DEFAULT_ANUBIS_WAL]);
      }).then(function (w) {
        var data = "0xc4590d3f" + singleWei.toString(16).padStart(64, "0") + dailyWei.toString(16).padStart(64, "0");
        return sweepSimCall(w.acct, SWEEPER_ADDR, data, false).then(function () {
          return sendAnubisTx(w, tok, SWEEPER_ADDR, data, "请在钱包里确认：" + label + "…");
        });
      }).then(function () {
        return sweepCall(SWEEPER_ADDR, "0x860aefcf").then(function (hx) {
          if (!/^0x[0-9a-f]{256,}$/i.test(String(hx || ""))) return null;
          return { maxSingle: sweepWordBi(hx, 0), dailyCap: sweepWordBi(hx, 1) };
        }).catch(function () { return null; });
      }).then(function (afterLim) {
        var live = isLiveTx(tok);
        endTx(tok);
        if (!live) return;
        var verified = afterLim && afterLim.maxSingle === singleWei && afterLim.dailyCap === dailyWei;
        loadSweep(verified
          ? ("✅ " + label + " 成功（链上已复核）！")
          : "⚠️ 限额变更交易已上链，请点「🔄 刷新」复核最新限额。", !verified);
      }).catch(function (e) {
        var live = isLiveTx(tok);
        endTx(tok);
        if (live) setMsg("❌ " + walletErrMsg(e), "bad");
      });
    }

    function doReturn() {
      var tok = beginTx();
      if (!tok) return;
      setMsg("正在校验合约残余余额并连接钱包…");
      Promise.all([
        verifySweeperImmutables(),
        sweepErc20Bal(SWEEPER_ADDR)
      ]).then(function (rs) {
        if (rs[1] <= 0n) throw new Error("合约当前残余 DAI 余额为 0，无需退回");
        return connectAnubisWallet([DEFAULT_ANUBIS_WAL, SWEEPER_KEEPER]);
      }).then(function (w) {
        var data = "0xada8f5ae";
        return sweepSimCall(w.acct, SWEEPER_ADDR, data, false).then(function () {
          return sendAnubisTx(w, tok, SWEEPER_ADDR, data, "请在钱包里确认将合约残余 DAI 原路退回谷歌收款钱包…");
        });
      }).then(function () {
        return sweepErc20Bal(SWEEPER_ADDR).catch(function () { return null; });
      }).then(function (afterBal) {
        var live = isLiveTx(tok);
        endTx(tok);
        if (!live) return;
        var verified = afterBal === 0n;
        loadSweep(verified
          ? "✅ 合约残余 DAI 已全部原路退回谷歌主收款钱包（合约余额已归 0）！"
          : "⚠️ 退回交易已上链，请点「🔄 刷新」复核合约残余余额。", !verified);
      }).catch(function (e) {
        var live = isLiveTx(tok);
        endTx(tok);
        if (live) setMsg("❌ " + walletErrMsg(e), "bad");
      });
    }

    function loadSweep(bannerMsg, bannerWarn) {
      var mySeq = ++sweepLoadSeq;
      sweepAssertRpcChain().then(function () {
        return Promise.all([
          sweepCall(SWEEPER_ADDR, "0x200d2ed2"),
          sweepCall(SWEEPER_ADDR, "0x860aefcf"),
          sweepDualBal(SWEEPER_KEEPER),
          sweepErc20Bal(SWEEPER_ADDR),
          readLegacyV1State()
        ]);
      }).then(function (rs) {
        var box = curBox();
        if (!A.isCurrent(pageId) || mySeq !== sweepLoadSeq || !box) return;
        var stHex = String(rs[0] || "");
        var limHex = String(rs[1] || "");
        if (!/^0x[0-9a-f]{448,}$/i.test(stHex)) throw new Error("V2 合约 status() 返回数据长度不足");
        if (!/^0x[0-9a-f]{256,}$/i.test(limHex)) throw new Error("V2 合约 limits() 返回数据长度不足");
        var isPaused = sweepWordBi(stHex, 0) !== 0n;
        var treasuryBal = sweepWordBi(stHex, 1);
        var allowance = sweepWordBi(stHex, 2);
        var todayUsed = sweepWordBi(stHex, 3);
        var todayRem = sweepWordBi(stHex, 4);
        var totalAll = sweepWordBi(stHex, 5);
        var countAll = Number(sweepWordBi(stHex, 6));
        var curMaxSingle = sweepWordBi(limHex, 0);
        var curDailyCap = sweepWordBi(limHex, 1);
        var keeperDual = rs[2];
        var sweeperBal = rs[3];
        var v1 = rs[4];
        var v1Active = v1.allowance > 0n || !v1.isPaused;
        var v1NeedAction = v1Active || v1.sweeperBal > 0n;
        lastState = {
          isPaused: isPaused,
          treasuryBal: treasuryBal,
          allowance: allowance,
          keeperDual: keeperDual,
          sweeperBal: sweeperBal,
          curMaxSingle: curMaxSingle,
          curDailyCap: curDailyCap,
          v1: v1
        };

        var isUnlimited = allowance > 1000000000000000000000000000n;
        var allowTxt = isUnlimited ? "无限（建议改有限额度）" : (fmtWeiDai(allowance, 2) + " DAI");
        var gasOk = keeperDual.min >= SWEEP_GAS_MIN_READY_WEI;
        var canTopupGas = keeperDual.max + SWEEP_GAS_TOPUP_WEI <= SWEEP_GAS_MAX_BAL_WEI;
        var allowOk = allowance >= SWEEP_MIN_APPROVE_WEI;
        var allowLow = allowOk && !isUnlimited && allowance < 50000000000000000000000n;
        var treasuryCanSweep = treasuryBal >= (SWEEP_TREASURY_MIN_RESERVE + SWEEP_MIN_APPROVE_WEI);
        var dayCanSweep = todayRem >= SWEEP_MIN_APPROVE_WEI;
        var cfgReady = !isPaused && !v1Active && gasOk && allowOk;
        var cardCls = "cnh-sweep-card" + (isPaused ? " paused" : (v1Active ? " warn" : (cfgReady ? ((allowLow || !treasuryCanSweep || !dayCanSweep) ? " warn" : " ready") : " warn")));
        var badge = isPaused
          ? '<span class="cnh-st warn">⏸ V2 链上已暂停</span>'
          : v1Active
            ? '<span class="cnh-st warn">⚠️ 请先停用旧版 V1 再切 V2</span>'
            : !cfgReady
              ? ('<span class="cnh-st wait">⏳ V2 待开通' + (!gasOk && !allowOk ? "（缺 Gas + 未授权）" : (!gasOk ? "（缺 Gas）" : "（未授权）")) + "</span>")
              : !dayCanSweep
                ? '<span class="cnh-st wait">🟡 V2 就绪（今日日限已满）</span>'
                : !treasuryCanSweep
                  ? '<span class="cnh-st wait">🟡 V2 就绪（金库余额待入账）</span>'
                  : allowLow
                    ? '<span class="cnh-st wait">⚠️ V2 授权额度偏低</span>'
                    : '<span class="cnh-st ok">✅ V2 链上已就绪</span>';

        var v1Banner = v1NeedAction
          ? ('<div class="cnh-sweep-v1warn">' +
              '<div class="cnh-sweep-v1hd">🚨 <b>单向切流红线：检测到旧版 V1 合约（<a class="mono" href="#/scan/' + SWEEPER_V1_LEGACY + '">' + shortAddr(SWEEPER_V1_LEGACY) + '</a>）尚未彻底停用！</b></div>' +
              '<p>当前 V1 授权：<b>' + fmtWeiDai(v1.allowance, 2) + ' DAI</b> · V1 暂停状态：<b>' + (v1.isPaused ? "已暂停 ✅" : "运行中 ⚠️") + '</b>' + (v1.sweeperBal > 0n ? (' · V1 残余：<b>' + fmtWeiDai(v1.sweeperBal, 2) + ' DAI</b>') : "") + '。由于 V1 无法反向查重 V2，授权 V2 前必须先将 V1 授权归 0 并暂停 V1：</p>' +
              '<div class="cnh-sweep-step">' +
                (v1.allowance > 0n ? '<button type="button" class="cnh-mini warn" id="ca-sweep-v1-rev">🛑 1. 撤销 V1 授权（归 0）</button>' : '<span class="cnh-st ok">✅ V1 授权已归 0</span>') +
                (!v1.isPaused ? '<button type="button" class="cnh-mini warn" id="ca-sweep-v1-pause">⏸ 2. 暂停 V1 合约</button>' : '<span class="cnh-st ok">✅ V1 已暂停</span>') +
                (v1.sweeperBal > 0n ? '<button type="button" class="cnh-mini warn" id="ca-sweep-v1-ret">↩️ 退回 V1 残余 ' + fmtWeiDai(v1.sweeperBal, 2) + " DAI</button>" : "") +
              "</div>" +
            "</div>")
          : "";

        box.className = cardCls;
        box.innerHTML =
          '<div class="cnh-bot-hd">' +
            '<div class="cnh-sweep-title"><img src="icons/tokens/chain-anubis.png?v=4" width="18" height="18" alt=""><b>Anubis DAI → GaleBridge → Bitget 自动跨链归集 V2</b> ' + badge + "</div>" +
            '<div class="cnh-bot-acts">' +
              '<a class="cnh-mini" href="#/scan/' + SWEEPER_ADDR + '">V2 合约 ' + shortAddr(SWEEPER_ADDR) + " ›</a>" +
              '<button type="button" class="cnh-mini" id="ca-sweep-ref">🔄 刷新</button>' +
            "</div>" +
          "</div>" +
          v1Banner +
          '<p class="cnh-sweep-sec">🔒 <b>V2 零垫资升级 · 无管理员 · 不可升级 · 跨版本防重 · 零留存</b>：仅允许独立触发钱包（<a class="mono" href="#/scan/' + SWEEPER_KEEPER + '">' + shortAddr(SWEEPER_KEEPER) + '</a>）按已链上验真订单，在下方有限授权内将谷歌钱包（<code>' + shortAddr(DEFAULT_ANUBIS_WAL) + '</code>）的 DAI 经 GaleBridge 约 16 秒直充永久锁死的站长 Bitget（<code>' + shortAddr(SWEEPER_BITGET) + '</code> · BSC / Polygon 按实时池深自动择优）；链上跨查 V1（<code>' + shortAddr(SWEEPER_V1_LEGACY) + '</code>）永久防重，留底 <b>≥10 DAI</b>，当前单笔上限 <b>' + fmtWeiDai(curMaxSingle, 0) + ' DAI</b>（硬顶 10万），当前日上限 <b>' + fmtWeiDai(curDailyCap, 0) + ' DAI</b>（硬顶 1,000万）。</p>' +
          '<div class="cnh-bot-grid">' +
            '<div><small>谷歌收款钱包 DAI</small><b>' + fmtWeiDai(treasuryBal, 2) + " DAI</b></div>" +
            '<div><small>V2 当前已授权有限额度</small><b class="' + (allowOk && !allowLow ? "ok" : "warn") + '">' + esc(allowTxt) + "</b></div>" +
            '<div><small>触发钱包 Keeper Gas</small><b class="' + (gasOk ? "ok" : "warn") + '">' + fmtWeiDai(keeperDual.min, 4) + " DAI" + (gasOk ? "" : " <small>需≥0.2</small>") + "</b></div>" +
            '<div><small>V2 今日已归集 / 历史累计</small><b>' + fmtWeiDai(todayUsed, 2) + " / " + fmtWeiDai(totalAll, 2) + " DAI <small>(" + countAll + "笔 · 剩" + fmtWeiDai(todayRem, 0) + ")</small></b></div>" +
          "</div>" +
          '<div class="cnh-sweep-steps">' +
            '<div class="cnh-sweep-step">' +
              '<span class="cnh-sweep-sl">① 触发钱包 Gas</span>' +
              (canTopupGas
                ? '<button type="button" class="cnh-mini' + (gasOk ? "" : " pri") + '" id="ca-sweep-gas">⛽ 一键转 2 DAI 给触发钱包</button>'
                : '<span class="cnh-st ok">✅ Gas 充足（' + fmtWeiDai(keeperDual.min, 2) + " DAI）</span>") +
              '<button type="button" class="cnh-mini" id="ca-sweep-cpk">📋 复制 Keeper 地址</button>' +
            "</div>" +
            '<div class="cnh-sweep-step">' +
              '<span class="cnh-sweep-sl">② V2 有限授权</span>' +
              '<button type="button" class="cnh-mini" data-sw-ap="50000">授权 5万 DAI</button>' +
              '<button type="button" class="cnh-mini pri" data-sw-ap="200000">✅ 授权 20万 DAI（推荐）</button>' +
              '<button type="button" class="cnh-mini" data-sw-ap="500000">授权 50万 DAI</button>' +
              '<button type="button" class="cnh-mini" data-sw-ap="1000000">授权 100万 DAI</button>' +
              (allowance > 0n ? '<button type="button" class="cnh-mini warn" data-sw-ap="0">🛑 撤销 V2 授权（归 0）</button>' : "") +
            "</div>" +
            '<div class="cnh-sweep-cust">' +
              '<input id="ca-sweep-amt" type="number" inputmode="decimal" min="0" max="5000000" step="0.01" placeholder="自定义 V2 有限授权（10–5,000,000 DAI，填 0 撤销）">' +
              '<button type="button" class="cnh-mini" id="ca-sweep-go">按自定义额度授权</button>' +
              '<button type="button" class="cnh-mini ' + (isPaused ? "pri" : "warn") + '" id="ca-sweep-pause">' + (isPaused ? "▶ 恢复 V2 合约" : "⏸ 紧急暂停 V2") + "</button>" +
              (sweeperBal > 0n ? '<button type="button" class="cnh-mini warn" id="ca-sweep-ret">↩️ 退回 V2 残余 ' + fmtWeiDai(sweeperBal, 2) + " DAI</button>" : "") +
            "</div>" +
            '<div class="cnh-sweep-step">' +
              '<span class="cnh-sweep-sl">③ 合约限额调节</span>' +
              '<button type="button" class="cnh-mini" data-sw-lim="50000,3000000">5万 / 300万（默认）</button>' +
              '<button type="button" class="cnh-mini" data-sw-lim="50000,5000000">5万 / 500万</button>' +
              '<button type="button" class="cnh-mini" data-sw-lim="100000,10000000">10万 / 1,000万（硬顶）</button>' +
            "</div>" +
            '<div class="cnh-sweep-cust">' +
              '<input id="ca-sweep-ls" type="number" inputmode="decimal" min="10" max="100000" step="1" value="' + esc(fmtWeiDai(curMaxSingle, 0).replace(/,/g, "")) + '" placeholder="单笔上限 (10–100,000)">' +
              '<input id="ca-sweep-ld" type="number" inputmode="decimal" min="10" max="10000000" step="1" value="' + esc(fmtWeiDai(curDailyCap, 0).replace(/,/g, "")) + '" placeholder="日上限 (单笔–10,000,000)">' +
              '<button type="button" class="cnh-mini" id="ca-sweep-lgo">⚙️ 保存链上限额（仅谷歌钱包）</button>' +
            "</div>" +
          "</div>" +
          '<p class="cnh-sweep-msg' + (bannerMsg ? (bannerWarn ? " bad" : " ok") : "") + '" id="ca-sweep-msg">' + esc(bannerMsg || "") + "</p>";

        if (g("ca-sweep-ref")) g("ca-sweep-ref").onclick = function () { if (!sweepTxBusy) loadSweep(""); };
        if (g("ca-sweep-v1-rev")) g("ca-sweep-v1-rev").onclick = doLegacyV1Revoke;
        if (g("ca-sweep-v1-pause")) g("ca-sweep-v1-pause").onclick = doLegacyV1Pause;
        if (g("ca-sweep-v1-ret")) g("ca-sweep-v1-ret").onclick = doLegacyV1Return;
        if (g("ca-sweep-gas")) g("ca-sweep-gas").onclick = doGasTopup;
        if (g("ca-sweep-cpk")) g("ca-sweep-cpk").onclick = function () { copyText(SWEEPER_KEEPER, g("ca-sweep-cpk"), "📋 复制 Keeper 地址"); };
        Array.prototype.forEach.call(box.querySelectorAll("[data-sw-ap]"), function (b) {
          b.onclick = function () { doApprove(b.getAttribute("data-sw-ap")); };
        });
        Array.prototype.forEach.call(box.querySelectorAll("[data-sw-lim]"), function (b) {
          b.onclick = function () {
            var p = String(b.getAttribute("data-sw-lim") || "").split(",");
            if (p.length === 2) doSetLimits(p[0], p[1]);
          };
        });
        if (g("ca-sweep-go") && g("ca-sweep-amt")) {
          g("ca-sweep-go").onclick = function () { doApprove(g("ca-sweep-amt").value); };
        }
        if (g("ca-sweep-lgo") && g("ca-sweep-ls") && g("ca-sweep-ld")) {
          g("ca-sweep-lgo").onclick = function () { doSetLimits(g("ca-sweep-ls").value, g("ca-sweep-ld").value); };
        }
        if (g("ca-sweep-pause")) {
          g("ca-sweep-pause").onclick = function () { doPause(!(lastState && lastState.isPaused)); };
        }
        if (g("ca-sweep-ret")) g("ca-sweep-ret").onclick = doReturn;
        if (sweepTxBusy) syncDisabled(true);
      }).catch(function (e) {
        var box = curBox();
        if (!A.isCurrent(pageId) || mySeq !== sweepLoadSeq || !box) return;
        box.className = "cnh-sweep-card warn";
        box.innerHTML =
          '<div class="cnh-bot-hd">' +
            '<b>⚡ Anubis DAI → GaleBridge → Bitget 自动跨链归集 V2</b>' +
            '<div class="cnh-bot-acts">' +
              '<button type="button" class="cnh-mini" id="ca-sweep-retry">🔄 重试读取</button>' +
              '<button type="button" class="cnh-mini warn" id="ca-sweep-em-rev">🛑 撤销 V2 授权（归 0）</button>' +
              '<button type="button" class="cnh-mini warn" id="ca-sweep-em-pause">⏸ 紧急暂停 V2</button>' +
              '<button type="button" class="cnh-mini warn" id="ca-sweep-em-v1rev">🛑 撤销 V1 授权</button>' +
              '<button type="button" class="cnh-mini warn" id="ca-sweep-em-v1pause">⏸ 暂停 V1</button>' +
            "</div>" +
          "</div>" +
          '<p class="cnh-sweep-msg bad" id="ca-sweep-msg">读取链上合约失败：' + esc((e && e.message) || e) + "（仍可直接点上方应急按钮撤权或暂停）</p>";
        if (g("ca-sweep-retry")) g("ca-sweep-retry").onclick = function () { if (!sweepTxBusy) loadSweep(""); };
        if (g("ca-sweep-em-rev")) g("ca-sweep-em-rev").onclick = function () { doApprove("0"); };
        if (g("ca-sweep-em-pause")) g("ca-sweep-em-pause").onclick = function () { doPause(true); };
        if (g("ca-sweep-em-v1rev")) g("ca-sweep-em-v1rev").onclick = doLegacyV1Revoke;
        if (g("ca-sweep-em-v1pause")) g("ca-sweep-em-v1pause").onclick = doLegacyV1Pause;
        if (sweepTxBusy) syncDisabled(true);
      });
    }
    loadSweep("");
  }

  function pageAdmin(id) {
    rid = id;
    var k = adminKey();
    if (!k) return renderAdminLogin(id);
    A.app.innerHTML = '<section class="card ops"><h2>💴 Anubis 合规出金人民币 · 后台履约台</h2>' + (A.adNav ? A.adNav("labs") : "") + '<p class="muted">⏳ 正在读取后台订单…</p></section>';
    fetch("/api/cnh?admin=1" + (admShowArchived ? "&archived=1" : ""), { headers: { "x-key": k } }).then(function (r) { return r.json(); }).then(function (d) {
      if (!A.isCurrent(id)) return;
      if (!d || !d.ok) {
        if (d && /口令/.test(d.error || "")) { clearBadKey(); renderAdminLogin(id, d.error); return; }
        A.app.innerHTML = '<section class="card ops"><p class="nm-bad">' + esc((d && d.error) || "读取失败") + "</p></section>";
        return;
      }
      admData = d;
      var cfg = d.cfg || {}, addrs = cfg.addrs || {}, fx = d.fxWindow || {}, st = d.stats || {}, px = d.prices || {}, bot = d.botState || {};
      var botAgeSec = bot.updatedAt ? Math.max(0, Math.round((Number(d.now || Date.now()) - Number(bot.updatedAt)) / 1000)) : -1;
      var botOnline = botAgeSec >= 0 && botAgeSec <= 300;
      var botBal = bot.baxsBal || {};
      var botBadge = bot.circuitOpen
        ? '<span class="cnh-st warn">🛑 已安全熔断</span>'
        : bot.pausedByAdmin
          ? '<span class="cnh-st wait">⏸ 已远程暂停</span>'
          : botOnline
            ? ('<span class="cnh-st ok">🟢 7×24 在线 · ' + (bot.mode === "live" ? "实盘全自动" : "模拟演练") + "</span>")
            : '<span class="cnh-st muted">⚪ 未连接 / 离线</span>';
      var botCard =
        '<div class="cnh-bot-card' + (bot.circuitOpen ? " danger" : (bot.pausedByAdmin ? " paused" : (botOnline ? " online" : ""))) + '">' +
          '<div class="cnh-bot-hd">' +
            '<div><b>🤖 Mac mini 7×24 全自动打款引擎</b> ' + botBadge + '</div>' +
            '<div class="cnh-bot-acts">' +
              (bot.pausedByAdmin || bot.circuitOpen
                ? '<button type="button" class="cnh-mini pri" id="ca-bot-resume">▶ 恢复自动打款' + (bot.circuitOpen ? "并解除熔断" : "") + "</button>"
                : '<button type="button" class="cnh-mini warn" id="ca-bot-pause">⏸ 远程一键急停</button>') +
            "</div>" +
          "</div>" +
          '<div class="cnh-bot-grid">' +
            '<div><small>窗口状态</small><b>A出款 ' + (bot.workerAOk ? "🟢" : "⚪") + " · B审计 " + (bot.workerBOk ? "🟢" : "⚪") + "</b></div>" +
            '<div><small>BAXS 可用 CNH 池</small><b class="ok">¥' + num(botBal.cnh, 2) + (botBal.cnhFrozen > 0 ? (" <small>冻 ¥" + num(botBal.cnhFrozen, 0) + "</small>") : "") + "</b></div>" +
            '<div><small>BAXS USD / USDT</small><b>$' + num(botBal.usd, 2) + " / " + num(botBal.usdt, 2) + " U</b></div>" +
            '<div><small>今日自动已付 / 心跳</small><b>¥' + num(bot.dailyAutoCnh, 2) + " · " + (botAgeSec >= 0 ? (botAgeSec < 60 ? (botAgeSec + "秒前") : (Math.round(botAgeSec / 60) + "分钟前")) : "未上报") + "</b></div>" +
          "</div>" +
          (bot.circuitOpen ? ('<p class="cnh-bot-err">🛑 熔断原因：' + esc(bot.circuitReason || "未知异常") + "</p>") : "") +
          (bot.pausedByAdmin && bot.pauseReason ? ('<p class="cnh-bot-note">⏸ 暂停备注：' + esc(bot.pauseReason) + "</p>") : "") +
          (bot.note ? ('<p class="cnh-bot-note">📝 ' + esc(bot.note) + "</p>") : "") +
        "</div>";
      var allOrds = d.orders || [];
      var shown = admShowArchived ? allOrds : allOrds.filter(function (o) {
        if (admFilter === "pending") return o.status === "pending_usdt" || o.status === "paid_usdt" || o.status === "usdt_received" || o.status === "baxs_processing";
        if (admFilter === "done") return o.status === "done";
        return true;
      });
      var archCnt = Number(st.archived || 0);
      var q100 = calcQuoteLocal("DAI", 100, px, cfg);

      A.app.innerHTML =
        '<section class="card ops cnh-adm">' +
          '<div class="card-head">' +
            '<h2>💴 币种直转人民币（Anubis × BAXS）· 后台履约台</h2>' +
            '<div class="cnh-ahd-btns">' +
              '<a href="#/cnh" class="lab-btn pri">👀 打开内测下单页</a>' +
              '<a href="https://biz.baxs.ca/" target="_blank" rel="noopener" class="lab-btn">🏦 打开 BAXS 商户后台 ↗</a>' +
            "</div>" +
          "</div>" +
          (A.adNav ? A.adNav("labs") : "") +

          '<div class="cnh-adm-note">' +
            '<b>📌 实时链路与 BAXS 备忘（LIQI TRADING CO., LTD.）：</b>' +
            '<span>Anubis 链上实时价：<b>AiLGNS $' + num(px.AiLGNS, 2) + '</b> · <b>LGNS $' + num(px.LGNS, 6) + '</b> · BAXS 换汇窗口 <b>' + esc(fx.windowText || "09:00–07:59 HKT") + '</b>（当前 ' + (fx.open ? "🟢 开放中" : "🟡 休市") + '）· 大陆个人卡 <b>0 CNH</b>。</span>' +
            '<span class="warn">⚠️ BAXS 提醒：商业注册证书将于 2026-12-31 到期，请及时在 BAXS 后台更新。</span>' +
          "</div>" +
          botCard +
          '<div class="cnh-sweep-card" id="ca-sweep-box"><div class="cnh-bot-hd"><b>⚡ Anubis DAI → GaleBridge → Bitget 自动跨链归集</b><span class="cnh-st muted">⏳ 正在读取链上合约状态…</span></div></div>' +

          '<div class="cnh-akpis">' +
            '<div><small>今日净收入 (1.7%)</small><b class="ok">+$' + num(st.todayFeeUsd || 0, 2) + '</b><small class="muted">' + ((st.todayDone || 0) > 0 ? ('结汇 $' + num(st.todayVolUsd || 0, 0) + ' · ' + st.todayDone + ' 笔') : '今日暂无完结单') + '</small></div>' +
            '<div><small>累计净收入 (1.7%)</small><b class="ok">+$' + num(st.doneFeeUsd || 0, 2) + '</b><small class="muted">结汇 $' + num(st.doneUsdt || 0, 0) + ' · ¥' + num(st.doneCnh || 0, 2) + ' (' + (st.done || 0) + '笔)</small></div>' +
            '<div><small>待核验 / 进行中</small><b>' + (st.pending || 0) + ' 笔</b><small class="muted">' + (((st.inFlightVolUsd || st.inFlightDai) || 0) > 0 ? ('在途本金 $' + num(st.inFlightVolUsd || st.inFlightDai, 2) + ' · 预计净费 $' + num(st.inFlightFeeUsd || 0, 2)) : ('真实有效单 ' + (st.total || 0) + ' 笔')) + '</small></div>' +
            '<div><small>当前稳定币折算</small><b class="pri">1 U ≈ ¥' + num(q100.effRate, 4) + '</b><small class="muted">本金不计营收 · 仅计平台净服务费</small></div>' +
          "</div>" +

          '<div class="cnh-asec">' +
            '<h3>1️⃣ Anubis 链直收（DAI / AiLGNS / LGNS）+ BAXS 充币地址与汇率</h3>' +
            '<div class="cnh-af">' +
              '<div class="cnh-anubis-box">' +
                '<div class="cnh-ab-hd"><b><img src="icons/tokens/chain-anubis.png?v=4" width="16" height="16" alt=""> Anubis 链一键直兑收款设置</b><label class="cnh-chk"><input id="ca-an-en" type="checkbox"' + (cfg.anubisEnabled ? " checked" : "") + '> 开启 Anubis 直兑</label></div>' +
                '<label><span>Anubis 直收钱包（收 DAI / AiLGNS / LGNS，默认站长主收款钱包）</span>' +
                  '<div class="cnh-in-btn"><input id="ca-an-addr" type="text" value="' + esc(cfg.anubisAddr || "") + '" placeholder="0x 开头的 42 位 Anubis 钱包地址"><button type="button" class="cnh-mini" id="ca-an-def">填入默认 0xEdb9…</button></div>' +
                "</label>" +
                '<div class="cnh-a2">' +
                  '<label><span>DAI 额外折算加点 (bps, 默认 0)</span><input id="ca-dsp" type="number" min="0" max="200" step="1" value="' + esc(cfg.daiSpreadBps) + '"></label>' +
                  '<label><span>AiLGNS / LGNS 平台 OTC 费 (bps, 默认 100=1%)</span><input id="ca-tsp" type="number" min="0" max="200" step="1" value="' + esc(cfg.tokenSpreadBps) + '"></label>' +
                "</div>" +
              "</div>" +
              '<label><span>BAXS · Tron (TRC20) USDT 充币地址（可选 · 外部 U 推荐）</span><input id="ca-trc" type="text" value="' + esc(addrs.TRC20 || "") + '" placeholder="T 开头的 34 位波场充币地址"></label>' +
              '<div class="cnh-a2">' +
                '<label><span>BAXS · Ethereum (ERC20) USDT 地址（可选）</span><input id="ca-erc" type="text" value="' + esc(addrs.ERC20 || "") + '" placeholder="0x 开头的 42 位以太坊充币地址"></label>' +
                '<label><span>BAXS · Solana (SOL) USDT 地址（可选）</span><input id="ca-sol" type="text" value="' + esc(addrs.SOL || "") + '" placeholder="Solana Base58 充币地址"></label>' +
              "</div>" +
              '<div class="cnh-a3">' +
                '<label><span>USDT → USD 参考价</span><input id="ca-u2u" type="number" step="0.00001" value="' + esc(cfg.usdtToUsd) + '"></label>' +
                '<label><span>BAXS 换汇费 (bps, 30=0.3%)</span><input id="ca-cfee" type="number" step="1" value="' + esc(cfg.cryptoFeeBps) + '"></label>' +
                '<label><span>USD → CNH 参考汇率</span><input id="ca-u2c" type="number" step="0.0001" value="' + esc(cfg.usdToCnh) + '"></label>' +
              "</div>" +
              '<div class="cnh-a3">' +
                '<label><span>大陆打款费 (CNH, 默认 0)</span><input id="ca-rfee" type="number" step="0.01" value="' + esc(cfg.rmbTransferFee) + '"></label>' +
                '<label><span>平台服务费 (bps, 默认 170=1.7%, 最高 200)</span><input id="ca-pfee" type="number" min="0" max="200" step="1" value="' + esc(cfg.platformFeeBps) + '"></label>' +
                '<label><span>最低起兑人民币 (¥CNH, 默认 1500)</span><input id="ca-min-cnh" type="number" min="0" max="50000" step="100" value="' + esc(cfg.minCnh != null ? cfg.minCnh : 1500) + '"></label>' +
              "</div>" +
              '<div class="cnh-a2">' +
                '<label><span>最低 / 最高折合美元 ($USD)</span><div class="cnh-mm"><input id="ca-min" type="number" step="1" value="' + esc(cfg.minUsdt) + '"><span>–</span><input id="ca-max" type="number" step="1" value="' + esc(cfg.maxUsdt) + '"></div></label>' +
                '<label><span>顶部公告条（可选）</span><input id="ca-not" type="text" value="' + esc(cfg.notice || "") + '" placeholder="例如：Anubis 链 DAI / AiLGNS / LGNS 一键直转人民币内测开放中"></label>' +
              "</div>" +
              '<div class="cnh-achk-row">' +
                '<label class="cnh-chk"><input id="ca-pause" type="checkbox"' + (cfg.paused ? " checked" : "") + "> 暂停全通道新单</label>" +
                '<span class="cnh-live-est" id="ca-est">当前折算：1 U ≈ ¥' + num(q100.effRate, 4) + "</span>" +
              "</div>" +
              '<button type="button" class="btn" id="ca-save">💾 保存全部地址与汇率配置</button>' +
            "</div>" +
          "</div>" +

          '<div class="cnh-asec">' +
            '<div class="cnh-atbar">' +
              '<h3>2️⃣ ' + (admShowArchived ? ("已自动归档的测试 / 超时废单（" + archCnt + " 笔）") : "真实订单履约台（超 24h 未付及测试废单自动归档）") + '</h3>' +
              '<div class="cnh-atacts">' +
                '<div class="cnh-ftabs">' +
                  '<button type="button" class="' + (!admShowArchived && admFilter === "all" ? "on" : "") + '" data-ca-flt="all">真实单 (' + (st.total || 0) + ")</button>" +
                  '<button type="button" class="' + (!admShowArchived && admFilter === "pending" ? "on" : "") + '" data-ca-flt="pending">待处理 (' + (st.pending || 0) + ")</button>" +
                  '<button type="button" class="' + (!admShowArchived && admFilter === "done" ? "on" : "") + '" data-ca-flt="done">已完成 (' + (st.done || 0) + ")</button>" +
                  (archCnt > 0 || admShowArchived ? ('<button type="button" class="' + (admShowArchived ? "on" : "") + '" id="ca-arch-tog">🗂 已归档 (' + archCnt + ")</button>") : "") +
                "</div>" +
                (!admShowArchived ? '<button type="button" class="cnh-mini pri" id="ca-csv">📥 导出 BAXS 批量 CSV</button>' : "") +
              "</div>" +
            "</div>" +
            (admShowArchived ? '<div class="cnh-adm-note"><span class="warn">🗂 当前为已自动归档的历史测试单 / 超 24 小时未付款草稿单（不计入真实订单统计）；点左侧「真实单」即可返回履约台。</span></div>' : "") +
            (shown.length
              ? ('<div class="cnh-aords">' + shown.map(function (o, idx) {
                  var r = o.recipient || {};
                  var q = o.quote || {};
                  var sym = o.asset || "USDT";
                  var tokAmt = o.tokenAmt || o.usdt || 0;
                  var estCnh = o.actualCnh > 0 ? o.actualCnh : (q.cnhNet || 0);
                  var platFee = round2(Number(q.platformFeeUsd || 0) + Number(q.spreadUsd || 0));
                  var baxsFee = round2(Number(q.baxsCryptoFeeUsd || 0));
                  var feePct = ((Number(q.platformTotalBps || q.platformFeeBps || 170)) / 100).toFixed(2).replace(/\.00$/, "");
                  return '<div class="cnh-aord">' +
                    '<div class="cnh-aord-hd">' +
                      '<div><b class="mono">' + esc(o.id) + "</b> <span class=\"muted\">" + bjTime(o.createdAt) + "</span>" + (o.chainVerified ? (' <span class="cnh-vtag">✅ 链上已核验 #' + esc(o.chainBlock) + "</span>") : "") + "</div>" +
                      statusBadge(o.status) +
                    "</div>" +
                    '<div class="cnh-aord-amt">' +
                      '<span>实收 <b>' + fmtTok(tokAmt, sym) + " " + esc(sym) + "</b>（" + esc(o.net === "ANUBIS" ? "Anubis" : o.net) + " · 折合 $" + num(o.usdt, 2) + "）</span>" +
                      '<span>→ 预计打款 <b class="ok">¥' + num(estCnh, 2) + " CNH</b></span>" +
                      (platFee > 0 ? ('<span>平台净费(' + esc(feePct) + '%) <b class="ok">+$' + num(platFee, 2) + '</b>' + (baxsFee > 0 ? (' · 通道费 $' + num(baxsFee, 2)) : '') + "</span>") : "") +
                      '<span>哈希：' + txLinkHtml(o.net, o.txHash) + "</span>" +
                      (o.baxsRef || o.baxsStatus ? ('<span>BAXS：<b>' + esc(o.baxsRef || "待生成") + "</b>" + (o.baxsStatus ? (" · " + esc(o.baxsStatus)) : "") + "</span>") : "") +
                      (o.visionCheck && o.visionCheck.model ? ('<span>👁 本地视觉双审：' + esc(o.visionCheck.model) + "</span>") : "") +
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
                      '<button type="button" class="cnh-mini" data-st-id="' + esc(o.id) + '" data-st-to="usdt_received">1. 确认资产已到账</button>' +
                      '<button type="button" class="cnh-mini" data-st-id="' + esc(o.id) + '" data-st-to="baxs_processing">2. BAXS 换汇打款中</button>' +
                    "</div>" +
                    '<div class="cnh-aord-done">' +
                      '<input type="number" step="0.01" placeholder="实到人民币 CNH" value="' + esc(estCnh || "") + '" data-dn-cnh="' + esc(o.id) + '">' +
                      '<input type="text" placeholder="BAXS 打款参考号（选填）" value="' + esc(o.baxsRef || "") + '" data-dn-ref="' + esc(o.id) + '">' +
                      '<input type="text" placeholder="备注（选填）" value="' + esc(o.adminNote || "") + '" data-dn-note="' + esc(o.id) + '">' +
                      '<button type="button" class="btn cnh-dn-go" data-dn-go="' + esc(o.id) + '">✅ 标记人民币已到账</button>' +
                      ((o.net === "ANUBIS" && (o.chainVerified || o.status === "usdt_received" || o.status === "baxs_processing" || o.status === "done"))
                        ? '<span class="cnh-st muted" title="已链上核验的零垫资订单硬性不可退款/取消，如银行退票请换同名人卡重付">🔒 不可退币</span>'
                        : ('<button type="button" class="cnh-mini warn" data-st-id="' + esc(o.id) + '" data-st-to="refunded">↩️ 已退回</button>' +
                           '<button type="button" class="cnh-mini muted" data-st-id="' + esc(o.id) + '" data-st-to="cancelled">取消</button>')) +
                    "</div>" +
                  "</div>";
                }).join("") + "</div>")
              : ('<p class="cnh-empty">' + (admShowArchived ? "当前没有已归档的历史测试/废单。" : "当前筛选下暂无真实订单；已取消废单与超 24 小时未付款草稿单均已自动归档隐藏。") + "</p>")) +
          "</div>" +
        "</section>";

      if (g("ca-an-def")) {
        g("ca-an-def").onclick = function () { if (g("ca-an-addr")) g("ca-an-addr").value = DEFAULT_ANUBIS_WAL; };
      }
      if (g("ca-bot-pause")) {
        g("ca-bot-pause").onclick = function () {
          adminPost({ action: "admin_bot_pause", paused: true, reason: "站长在 #/cnh/admin 手动急停" }, g("ca-bot-pause"), id);
        };
      }
      if (g("ca-bot-resume")) {
        g("ca-bot-resume").onclick = function () {
          var payload = { action: "admin_bot_pause", paused: false, clearCircuit: !!bot.circuitOpen };
          if (bot.circuitOpen && bot.ctrlUpdatedAt !== undefined) payload.expectedCtrlUpdatedAt = Number(bot.ctrlUpdatedAt || 0);
          adminPost(payload, g("ca-bot-resume"), id);
        };
      }
      try { initGaleSweeper(id); } catch (e) {}

      var updateAdmEst = function () {
        var tmp = {
          daiSpreadBps: Number(g("ca-dsp").value),
          tokenSpreadBps: Number(g("ca-tsp").value),
          usdtToUsd: Number(g("ca-u2u").value),
          cryptoFeeBps: Number(g("ca-cfee").value),
          usdToCnh: Number(g("ca-u2c").value),
          rmbTransferFee: Number(g("ca-rfee").value),
          platformFeeBps: Number(g("ca-pfee").value),
          daiCapBps: 200,
          platformCapBps: 200
        };
        var qd = calcQuoteLocal("DAI", 100, px, tmp);
        var qa = calcQuoteLocal("AiLGNS", 1, px, tmp);
        if (g("ca-est")) g("ca-est").textContent = "DAI 总扣 " + (qd.totalFeeBps / 100).toFixed(2) + "%（1 DAI ≈ ¥" + num(qd.effRate, 4) + "）· 币种平台 " + (qa.platformTotalBps / 100).toFixed(2) + "% 封顶 + BAXS " + (qa.baxsFeeBps / 100).toFixed(2) + "%";
      };
      ["ca-dsp", "ca-tsp", "ca-u2u", "ca-cfee", "ca-u2c", "ca-rfee", "ca-pfee"].forEach(function (eid) {
        if (g(eid)) g(eid).oninput = updateAdmEst;
      });

      g("ca-save").onclick = function () {
        adminPost({
          action: "admin_cfg",
          anubisEnabled: g("ca-an-en").checked,
          anubisAddr: g("ca-an-addr").value.trim(),
          daiSpreadBps: Number(g("ca-dsp").value),
          tokenSpreadBps: Number(g("ca-tsp").value),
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
          minCnh: Number(g("ca-min-cnh") ? g("ca-min-cnh").value : 1500),
          maxUsdt: Number(g("ca-max").value),
          notice: g("ca-not").value.trim(),
          paused: g("ca-pause").checked
        }, g("ca-save"), id);
      };

      Array.prototype.forEach.call(document.querySelectorAll("[data-ca-flt]"), function (b) {
        b.onclick = function () { admShowArchived = false; admFilter = b.getAttribute("data-ca-flt"); pageAdmin(id); };
      });
      if (g("ca-arch-tog")) {
        g("ca-arch-tog").onclick = function () { admShowArchived = true; pageAdmin(id); };
      }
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

  function onVisibilityRefresh() {
    if (!document.hidden && A.isCurrent(rid) && !/^#\/cnh\/admin\b/.test(location.hash)) {
      syncLiveWindowDom();
    }
  }

  function cleanup() {
    clearInterval(pollTimer);
    pollTimer = 0;
    clearInterval(clockTimer);
    clockTimer = 0;
    if (visBound) {
      document.removeEventListener("visibilitychange", onVisibilityRefresh);
      visBound = false;
    }
    clearTimeout(delArmTimer);
    delArmTimer = 0;
    delArmIdx = -1;
    cancelSmartParse();
    submitSeq++;
    sweepLoadSeq++;
    sweepTxSeq++;
    sweepTxBusy = false;
    admShowArchived = false;
    activeRecFieldKey = "";
    busy = false;
  }

  A.pages.cnh = function (id) {
    cleanup();
    rid = id;
    if (/^#\/cnh\/admin\b/.test(location.hash)) return pageAdmin(id);
    hydrateRecipientOnEnter();
    A.app.innerHTML = '<section class="card"><p class="muted">⏳ 正在打开 Anubis 合规出金人民币…</p></section>';
    var sa = K() && K().silentAccount ? K().silentAccount() : Promise.resolve();
    sa.then(function () { account = K() ? (K().account() || "") : ""; }, function () {})
      .then(function () { return fetchPublic(""); })
      .then(function () {
        if (!A.isCurrent(id)) return;
        renderPublic();
        refreshWalletBalances();
        clockTimer = setInterval(function () {
          if (!A.isCurrent(id)) { cleanup(); return; }
          if (!document.hidden) syncLiveWindowDom();
        }, 60000);
        if (!visBound) {
          document.addEventListener("visibilitychange", onVisibilityRefresh);
          visBound = true;
        }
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
