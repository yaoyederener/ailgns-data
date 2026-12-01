// 点对点抵押借款（AilgnsLoanEscrow，双向）：借款人押币挂单，出借人接单；出借人存 DAI 挂单，借款人押币接单。本金都直接到借款人钱包，
// 到期前还款抵押币退回，到期没还抵押币归出借人。合约不看价格、不清算；手续费为本金的 1%，出借人接单时另付。
// 复用 otc.js 暴露的 A.otcKit（钱包、发交易、读链、数字格式）；先只开 AiLGNS 抵押，LGNS / gLGNS 后面加
(function () {
  "use strict";

  var A = window.AIL, W = A.wallet;
  var ANUBIS_DAI = "0x83fd06F0846d9D90B3016bF670Efe2E0B11cDe14", FEE_RECIPIENT = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6", EXPLORER = "#/scan";
  // loan 空着表示还没部署（显示「即将上线」）；otc：复用 otc.js 的哪个市场设置（链、钱包切链）；pair：DEX 池子，只用来显示抵押品现值参考
  var MARKETS = {
    ailgns: { sym: "AiLGNS", otc: "ailgns", loan: "0x242ab392571d325d814a48892ac16115a6d285dc", token: "0x256EdB652db43E721EC6A12B6b51b6967D3bb8cB", dec: 18, pair: "0x0a1Cce65d995C6C5100e6F5bA3c388Ef34CEcaf0", pairDai: 1, eg: ["1", "500", "520"] },
    lgns: { sym: "LGNS", otc: "lgns", loan: "0x439cb33e9c5d7a26dd1fa503efe6fd3033ac173b", liveTax: true, token: "0x4D1D808a081FdAc440703b3765FC61f8028C06B8", dec: 9, pair: "0x32a4586797e3f561f41c0f47ca57ed08d64f3dc0", pairDai: 1, eg: ["10000", "500", "520"] },
    glgns: { sym: "gLGNS", otc: "glgns", loan: "0x00e674bb1559557966a6c2244c36d12a63218a5f", token: "0xf140a92c156e76f5a1d3d6f96284b250330f8f4c", dec: 18, pair: "0x8c4ea5dac01e2e8fb67f50201aa2e10a6949c58d", pairDai: 0, eg: ["0.01", "500", "520"] }
  };
  // 旧的单向合约（已下架，不在标签里，只能从 #/lend/old 进去撤单 / 还款 / 取回，不能再挂新单）
  MARKETS.old = { sym: "AiLGNS", otc: "ailgns", loan: "0x8d84d678d195e770caad263d1c37967ec796165c", legacy: true, token: MARKETS.ailgns.token, dec: 18, pair: MARKETS.ailgns.pair, pairDai: 1, eg: ["1", "500", "520"] };
  var MKEYS = ["ailgns", "lgns", "glgns"];
  var SEL = { request: "0x2fedd319", fund: "0xa65e2cfd", offer: "0x992001bd", take: "0x4fd9efc4", repay: "0x371fd8e6", claim: "0x379607f5", cancel: "0x40e58ee5", count: "0x9d11ed75", get: "0x86b20104", approve: "0x095ea7b3", allowance: "0xdd62ed3e", balanceOf: "0x70a08231" };
  var FEE_BPS = 100n, BOOK_SHOW = 8;
  var TERMS = [[86400, "1 天"], [3 * 86400, "3 天"], [7 * 86400, "7 天"], [15 * 86400, "15 天"], [30 * 86400, "30 天"], [60 * 86400, "60 天"], [90 * 86400, "90 天"]];
  var TERM_DEFAULT = 30 * 86400;
  /* 站长 2026-11-18：指导利息改成「月息 5%，按天折算，最低 2%」（以前月息 10%、不足一个月按一个月算：借 7 天也收 10%，31 天直接跳成 2 个月）。
     最低 2% 是因为出借人每笔要另付本金 1% 的手续费，纯按天算的话借 7 天只有 1.17%，扣完手续费等于白借。只是参考，利息由双方自己协商 */
  var GUIDE_MONTHLY = 0.05, GUIDE_MIN = 0.02;
  // 指导抵押率：期限越长币价波动越大，抵押要越多（按 DEX 市价算，只是参考）：1–7 天 130%，8–30 天 150%，31–90 天 200%
  function guideOver(term) { return term <= 7 * 86400 ? 1.30 : term <= 30 * 86400 ? 1.50 : 2.00; }
  function guideRate(term) { return Math.max(GUIDE_MIN, GUIDE_MONTHLY * term / (30 * 86400)); } /* 这笔借款整个期限的指导利率（不是年化） */
  function guideRepay(p, term) { return p + p * BigInt(Math.round(guideRate(term) * 1e6)) / 1000000n; }
  var STATUS = ["挂单中", "借款中", "已还清", "已违约", "已撤单 / 已退回"];
  var REASONS = {
    REPAY_LT_PRINCIPAL: "到期还款金额不能少于本金", BAD_TERM: "借款期限要在 1 天到 90 天之间",
    NOT_OPEN: "这张借款单已经被接走或撤销，请刷新", OWN_LOAN: "不能接自己的借款单", NOT_ACTIVE: "这笔借款不在借款中状态，请刷新",
    NOT_DUE: "还没到还款截止时间，不能领取抵押品", NOT_MAKER: "只有挂单人自己能撤单", NO_LOAN: "没有这张单", ZERO_AMOUNT: "数量不能为 0",
    NOT_OFFER: "这不是出借单，请刷新", NOT_REQUEST: "这不是借款单，请刷新"
  };
  var MK = "ailgns", M = MARKETS.ailgns, LOAN = "", mkt = null, openBook = {}, timer = null, freshNext = false, oweT = null;
  var formKeep = null, formGoAt = 0; // formGoAt：客户最近一次点「我要借 / 我要出借」的时间；formKeep：表单状态快照（bind 里设）：借款单新数据一到整页重画时，把客户选的方向、填的数、期限、光标原样放回去
  // Anubis 链 LGNS 卖进 DEX 要扣动态手续费（约 50%）：抵押品按扣费后实际能卖到的价算，不然出借人会高估抵押品
  var SELL_TAX = null;
  function loadTax() {
    if (SELL_TAX !== null) return Promise.resolve();
    return fetch("/api/sell-tax").then(function (r) { return r.json(); }).then(function (j) { if (j && j.lgns > 0 && j.lgns < 0.95) SELL_TAX = j.lgns; }).catch(function () {});
  }
  function taxOf() { return SELL_TAX === null ? 0.5 : SELL_TAX; }
  function val(raw) { return raw && M.liveTax ? raw * (1 - taxOf()) * 0.997 : raw; } // 0.997：池子 0.3%
  function K() { return A.otcKit; }
  function useMarket(k) { MK = MARKETS[k] ? k : "ailgns"; M = MARKETS[MK]; LOAN = M.loan; K().useMarket(M.otc); }

  // ---------- 数字 ----------
  function fee(p) { return (p * FEE_BPS) / 10000n; }
  function u256(v) { return K().u256(v); }
  function daiN(v) { return Number(v) / 1e18; }
  function dai(v, d) { return A.fmt(daiN(v), d === undefined ? 2 : d); }
  function tokN(v) { return Number(v) / Math.pow(10, M.dec); }
  function tok(v) { return A.fmt(tokN(v), M.dec === 18 ? 4 : 2); }
  function days(sec) { return sec % 86400 === 0 ? sec / 86400 + " 天" : (sec / 86400).toFixed(1) + " 天"; }
  // 利息和年化（只是把借款人填的数字换算一下，不是平台定的利率）
  function interest(l) {
    var i = daiN(l.repayAmount - l.principal), r = daiN(l.principal) ? i / daiN(l.principal) : 0, apr = l.term ? r * 365 * 86400 / Number(l.term) : 0;
    return { i: i, pct: r * 100, apr: apr * 100 };
  }
  // 抵押品现值 / 本金（按 DEX 市价，只是参考）
  function ratio(l) { return mkt ? tokN(l.collateral) * mkt / daiN(l.principal) * 100 : null; }
  function words(h) { var out = []; for (var i = 2; i < h.length; i += 64) out.push(h.slice(i, i + 64)); return out; }
  function parse(r, from) {
    if (!r || r === "0x") return [];
    var w = words(r), n = Number(BigInt("0x" + w[1])), list = [];
    if (M.legacy) { // 旧合约每条 9 个字：没有 isOffer
      for (var j = 0; j < n; j++) {
        var q = w.slice(2 + j * 9, 11 + j * 9);
        list.push({ id: from + j, borrower: "0x" + q[0].slice(24), lender: "0x" + q[1].slice(24), isOffer: false, status: Number(BigInt("0x" + q[2])), expiry: Number(BigInt("0x" + q[3])), term: Number(BigInt("0x" + q[4])), due: Number(BigInt("0x" + q[5])),
          collateral: BigInt("0x" + q[6]), principal: BigInt("0x" + q[7]), repayAmount: BigInt("0x" + q[8]) });
      }
      return list;
    }
    for (var i = 0; i < n; i++) {
      var o = w.slice(2 + i * 10, 12 + i * 10);
      list.push({ id: from + i, borrower: "0x" + o[0].slice(24), lender: "0x" + o[1].slice(24), isOffer: BigInt("0x" + o[2]) === 1n, status: Number(BigInt("0x" + o[3])), expiry: Number(BigInt("0x" + o[4])), term: Number(BigInt("0x" + o[5])), due: Number(BigInt("0x" + o[6])),
        collateral: BigInt("0x" + o[7]), principal: BigInt("0x" + o[8]), repayAmount: BigInt("0x" + o[9]) });
    }
    return list;
  }
  function niceError(e) {
    var msg = (e && (e.message || e.reason)) || "";
    for (var k in REASONS) if (msg.indexOf(k) >= 0) return REASONS[k];
    return K().niceError(e);
  }

  // ---------- 读链 ----------
  function readLoans() {
    var k = K();
    return k.read(LOAN, SEL.count).then(function (h) {
      var count = Number(BigInt(h)), from = Math.max(0, count - 1000);
      if (!count) return [];
      return k.read(LOAN, SEL.get + u256(from) + u256(count - from)).then(function (r) { return parse(r, from); });
    });
  }
  function marketPrice() {
    return K().read(M.pair, "0x0902f1ac").then(function (h) { return Number(A.word(h, M.pairDai)) / 1e18 / (Number(A.word(h, 1 - M.pairDai)) / Math.pow(10, M.dec)); }).catch(function () { return null; });
  }
  function loadBook(fresh) {
    var mk = MK;
    return fetch("/api/book?m=lend_" + mk + (fresh ? "&fresh=1" : "")).then(function (r) { return r.json(); }).then(function (j) {
      if (!j || j.error || !j.orders) throw new Error("book");
      try { localStorage.setItem("lend:book:" + mk, JSON.stringify(j)); } catch (e) { /* 存不下就算了 */ }
      return { loans: parse(j.orders, j.from), mkt: j.reserves ? Number(A.word(j.reserves, M.pairDai)) / 1e18 / (Number(A.word(j.reserves, 1 - M.pairDai)) / Math.pow(10, M.dec)) : null };
    }).catch(function () { return Promise.all([readLoans(), marketPrice()]).then(function (r) { return { loans: r[0], mkt: r[1] }; }); });
  }
  function savedBook() {
    try { var j = JSON.parse(localStorage.getItem("lend:book:" + MK) || "null"); return j && j.orders ? { loans: parse(j.orders, j.from), mkt: j.reserves ? Number(A.word(j.reserves, M.pairDai)) / 1e18 / (Number(A.word(j.reserves, 1 - M.pairDai)) / Math.pow(10, M.dec)) : null } : null; } catch (e) { return null; }
  }
  function allowanceTo(token, who) { return K().read(token, SEL.allowance + u256(who) + u256(LOAN)).then(BigInt); }
  function ensureAllowance(token, amount, say, label) {
    var k = K();
    return allowanceTo(token, k.account()).then(function (a) {
      if (a >= amount) return;
      return k.send(token, SEL.approve + u256(LOAN) + u256(amount), say, "授权 " + label + " 给借款合约");
    });
  }
  function toTokWei(str) { return K().toWei(str, M.dec); }

  function marketTabs(prefix) {
    if (M.legacy) return "";
    return '<nav class="mkt-tabs" aria-label="选择抵押币">' + MKEYS.map(function (k) {
      return '<a href="' + prefix + (k === "ailgns" && prefix === "#/lend" ? "" : "/" + k) + '"' + (k === MK ? ' class="on"' : "") + "><b>" + MARKETS[k].sym + " 抵押</b><small>Anubis 链" + (MARKETS[k].loan ? "" : " · 即将上线") + "</small></a>";
    }).join("") + "</nav>";
  }

  // ---------- 页面 ----------
  function render(id) {
    var k = K(), app = A.app;
    if (timer) { clearInterval(timer); timer = null; }
    if (!LOAN) {
      app.innerHTML = '<h1>借贷</h1><p class="sub sub-x">点对点抵押借款：押币借 DAI，条件自己定，愿意的人接单；合约只认时间和数字，不看价格、不清算。</p>' + marketTabs("#/lend") +
        '<section class="card" style="text-align:center;padding:36px 18px"><h2>' + M.sym + " 抵押借款即将上线</h2><p class=\"muted\">借款合约部署完成后开放。</p></section>";
      return;
    }
    var saved = savedBook(), shown = null;
    if (saved) { shown = saved; mkt = val(saved.mkt); draw(id, saved.loans); }
    else app.innerHTML = '<h1>借贷</h1>' + marketTabs("#/lend") + '<div class="loading">正在读取借款单…</div>';
    var fresh = freshNext; freshNext = false;
    Promise.all([loadBook(fresh), k.silentAccount(), M.liveTax ? loadTax() : null]).then(function (r) {
      if (!A.isCurrent(id)) return;
      shown = r[0]; mkt = val(r[0].mkt); draw(id, r[0].loans);
      timer = setInterval(function () {
        if (!A.isCurrent(id)) { clearInterval(timer); timer = null; return; }
        if (busy()) return;
        loadBook(false).then(function (b) { if (A.isCurrent(id) && !busy()) { mkt = val(b.mkt); draw(id, b.loans); } }).catch(function () {});
      }, 15000);
    }, function () {
      if (A.isCurrent(id) && shown === null) app.innerHTML = '<h1>借贷</h1>' + marketTabs("#/lend") + '<div class="card err">借款单读取失败，请稍后刷新。</div>';
    });
    function busy() {
      var m = document.getElementById("otc-modal");
      if (m && !m.hidden) return true;
      return Array.prototype.some.call(app.querySelectorAll("input"), function (i) { return i === document.activeElement || (i.value && i.type !== "hidden"); });
    }
  }

  /* 站长 2026-12-01（方案 A+B 的 B）：借款人自己的、还在「借款中」的单 → 借贷页最上面一张红框大卡片：倒计时 + 「还款 X DAI」按钮（和「我的借贷」里的还款按钮走同一个流程）。
     到期没还抵押币全部归出借人，机器人几分钟内就划走；每个页面顶部那条还款提醒见 app.js repayBar */
  function oweLeft(due) {
    var s = Math.floor(due - Date.now() / 1000), p = function (n) { return (n < 10 ? "0" : "") + n; };
    if (s <= 0) return "已过还款截止时间";
    var d = Math.floor(s / 86400); s %= 86400;
    return "还剩 " + (d ? d + " 天 " : "") + p(Math.floor(s / 3600)) + ":" + p(Math.floor(s % 3600 / 60)) + ":" + p(s % 60);
  }
  function oweHtml(owe) {
    if (!owe.length) return "";
    var now = Date.now() / 1000;
    return '<section class="card rp-card' + (owe[0].due - now < 86400 ? " rp-hot" : "") + '" id="rp-card"><div class="rp-h">⚠️ 你有 ' + owe.length + " 笔借款要还</div>" + owe.map(function (l) {
      var v = mkt ? tokN(l.collateral) * mkt : null, late = l.due <= now;
      return '<div class="rp-one"><div class="rp-cd" data-due="' + l.due + '">' + oweLeft(l.due) + "</div>" +
        (late ? '<p class="rp-late">机器人几分钟内就会把抵押币划给出借人，现在马上还还来得及</p>' : "") +
        "<p>借款 #" + l.id + "：应还 <b>" + dai(l.repayAmount) + " DAI</b>，截止 <b>" + A.timeBJ(l.due * 1000) + "</b>（北京时间）。到期没还，你押的 <b>" + tok(l.collateral) + " " + M.sym + (v ? "（约 " + A.fmt(v, 0) + " DAI）" : "") + "</b>会全部归出借人。不会自动扣款，要你自己点下面的按钮还。</p>" +
        '<button type="button" class="nm-go" data-repay="' + l.id + '">还款 ' + dai(l.repayAmount) + " DAI</button></div>";
    }).join("") + "</section>";
  }
  function oweTick(id) { // 每秒走一下倒计时；离开这一页 / 卡片没了就停
    clearInterval(oweT);
    if (!document.getElementById("rp-card")) return;
    oweT = setInterval(function () {
      var c = document.getElementById("rp-card");
      if (!A.isCurrent(id) || !c) { clearInterval(oweT); return; }
      c.querySelectorAll(".rp-cd[data-due]").forEach(function (x) { x.textContent = oweLeft(Number(x.getAttribute("data-due"))); });
    }, 1000);
  }
  function draw(id, loans) {
    var k = K(), app = A.app, account = k.account(), now = Date.now() / 1000;
    var open = loans.filter(function (l) { return l.status === 0 && l.expiry > now && !l.isOffer; }).sort(function (a, b) { return interest(b).apr - interest(a).apr; });
    var offers = loans.filter(function (l) { return l.status === 0 && l.expiry > now && l.isOffer; }).sort(function (a, b) { return interest(a).apr - interest(b).apr; }); // 出借单按年化从低到高：借款人先看便宜的
    var active = loans.filter(function (l) { return l.status === 1; }).sort(function (a, b) { return a.due - b.due; });
    var mine = account ? loans.filter(function (l) { return l.borrower === account || l.lender === account; }).reverse().slice(0, 30) : [];
    var owe = account ? active.filter(function (l) { return l.borrower === account; }) : []; // 我借的、还没还的（已按还款截止时间排好）
    function who(a) { return a === account ? '<b style="color:var(--gold)">我</b>' : A.short(a); }
    function ratioTd(l) { var r = ratio(l); return r === null ? "—" : '<span class="' + (r >= 150 ? "up" : r >= 110 ? "warn" : "down") + '" title="' + (r >= 150 ? "抵押较足" : r >= 110 ? "抵押偏薄：币价跌 " + Math.max(1, Math.round(100 - 10000 / r)) + "% 就不够还款" : "抵押不足：借款人很可能不还") + '">' + r.toFixed(0) + "%" + (r < 110 ? " ⚠️" : "") + "</span>"; }
    function openRow(l, i) {
      var it = interest(l);
      var act = l.borrower === account ? '<button class="ghost act-btn" data-cancel="' + l.id + '">撤单</button>' : '<button class="act-btn btn-buy" data-fund="' + l.id + '">出借</button>';
      return '<tr' + (i >= BOOK_SHOW ? ' class="bk-x"' : "") + '><td class="act">' + act + '</td><td data-l="抵押">' + tok(l.collateral) + " " + M.sym + '</td><td data-l="借款 DAI" class="price"><b>' + dai(l.principal) + '</b></td><td data-l="到期还 DAI">' + dai(l.repayAmount) + '</td>' +
        '<td data-l="利息">' + A.fmt(it.i, 2) + " DAI（" + it.pct.toFixed(1) + "% · 年化 " + it.apr.toFixed(0) + '%）</td><td data-l="期限">' + days(l.term) + '</td><td data-l="抵押率参考">' + ratioTd(l) + '</td><td data-l="挂单剩余">' + k.left(l.expiry - now) + '</td><td data-l="借款人" class="l mono">' + who(l.borrower) + "</td></tr>";
    }
    function offerRow(l, i) {
      var it = interest(l);
      var act = l.lender === account ? '<button class="ghost act-btn" data-cancel="' + l.id + '">撤单</button>' : '<button class="act-btn btn-sell" data-take="' + l.id + '">借入</button>';
      return '<tr' + (i >= BOOK_SHOW ? ' class="bk-x"' : "") + '><td class="act">' + act + '</td><td data-l="出借 DAI" class="price"><b>' + dai(l.principal) + '</b></td><td data-l="要求抵押">' + tok(l.collateral) + " " + M.sym + '</td><td data-l="到期还 DAI">' + dai(l.repayAmount) + '</td>' +
        '<td data-l="利息">' + A.fmt(it.i, 2) + " DAI（" + it.pct.toFixed(1) + "% · 年化 " + it.apr.toFixed(0) + '%）</td><td data-l="期限">' + days(l.term) + '</td><td data-l="抵押率参考">' + ratioTd(l) + '</td><td data-l="挂单剩余">' + k.left(l.expiry - now) + '</td><td data-l="出借人" class="l mono">' + who(l.lender) + "</td></tr>";
    }
    function activeRow(l, i) {
      var act = l.borrower === account ? '<button class="act-btn" data-repay="' + l.id + '">还款</button>' : l.lender === account && l.due <= now ? '<button class="act-btn btn-sell" data-claim="' + l.id + '">领取抵押品</button>' : l.due <= now ? '<span class="muted">已逾期</span>' : "";
      return '<tr' + (i >= BOOK_SHOW ? ' class="bk-x"' : "") + '><td class="act">' + act + '</td><td data-l="抵押">' + tok(l.collateral) + " " + M.sym + '</td><td data-l="借款 DAI">' + dai(l.principal) + '</td><td data-l="应还 DAI" class="price"><b>' + dai(l.repayAmount) + '</b></td><td data-l="还款截止">' + A.timeBJ(l.due * 1000) + (l.due > now ? "（还剩 " + k.left(l.due - now) + "）" : '<span class="down">（已到期）</span>') + '</td><td data-l="抵押率参考">' + ratioTd(l) + '</td><td data-l="借款人 / 出借人" class="l mono">' + who(l.borrower) + " / " + who(l.lender) + "</td></tr>";
    }
    function book(key, title, list, hint, head, row, fold) {
      var isOpen = openBook[key], more = list.length - BOOK_SHOW;
      var body = (list.length ? '<div class="tbl-wrap"><table class="cards book"><thead><tr>' + head + "</tr></thead><tbody>" + list.map(row).join("") + "</tbody></table></div>" +
          (more > 0 ? '<button type="button" class="ghost book-more" data-book="' + key + '">' + (isOpen ? "收起 ▴" : "展开其余 " + more + " 笔 ▾") + "</button>" : "") : '<div class="empty">暂无</div>');
      // fold：整块可以收起。站长 2026-11-18：「借款中」默认展开（以前默认收起），点标题收起 / 再点展开；客户自己收起过就记在 openBook，刷新列表不会又弹开
      if (fold) return '<details class="card bk-fold' + (isOpen ? " bk-open" : "") + '" id="book-' + key + '" data-fold="' + key + '"' + (openBook["fold:" + key] !== false ? " open" : "") + '><summary><h2>' + title + ' <small class="muted book-n">' + list.length + ' 笔</small></h2><span class="muted">' + hint + '</span></summary>' + body + "</details>";
      return '<section class="card' + (isOpen ? " bk-open" : "") + '" id="book-' + key + '"><div class="card-head"><h2>' + title + ' <small class="muted book-n">' + list.length + ' 笔</small></h2><span class="muted">' + hint + "</span></div>" + body + "</section>";
    }
    var html = (M.legacy
      ? '<h1>借贷 · 旧合约</h1><p class="sub sub-x">这是已下架的旧借款合约 <span class="mono">' + A.short(LOAN) + '</span>，<b>不能再挂新单</b>；之前在这里挂的单可以照常接单、撤单、还款、到期取回。新挂单请到 <a href="#/lend">借贷</a>。</p>'
      : '<h1>借贷</h1><p class="sub sub-x">点对点抵押借款，双向挂单：借款人押 ' + M.sym + ' 挂单借 DAI，出借人挂单等人来借，条件（借多少、还多少、借几天）都由挂单人自己定。合约只认时间和数字：<b>到期前还上抵押币退回，到期没还抵押币归出借人</b>，不看价格、不清算。</p>' + marketTabs("#/lend") +
      '<div class="otc-acts"><button type="button" class="oa-sell" data-goform="borrow">我有 ' + M.sym + '，想借 DAI</button><button type="button" class="oa-buy" data-goform="lend">我有 DAI，想出借</button>' + (account && mine.length ? '<button type="button" class="ghost" data-gomine>我的借贷</button>' : "") + "</div>");
    /* 站长 2026-12-01：「借贷板块…下面解释也去掉，多余，客户能看懂」——市场标签下面那条黄色说明（手续费 1% · 左边红色 / 右边绿色 · 市价 · 钱包地址 / 连接钱包）整条去掉。
       手续费在挂单簿标题「实付本金 + 1%」、下单表单、确认弹窗和规则里都还写着；没连钱包的客户在表单「可用余额：连接钱包后显示」和下单时都能连 */
    if (M.legacy) html = html.replace(/<div class="otc-acts">[\s\S]*?<\/div>/, ""); // 旧合约页不显示「我要借 / 我要出借」
    html += book("open", "想借 DAI 的人（已押 " + M.sym + "）", open, "你有 DAI 就可以出借给他 · 按年化从高到低 · 实付本金 + 1%", '<th class="l">操作</th><th>抵押</th><th>借款 DAI</th><th>到期还</th><th>利息</th><th>期限</th><th>抵押率参考</th><th>挂单剩余</th><th class="l">借款人</th>', openRow);
    html += book("offers", "想出借 DAI 的人", offers, "你押够要求的 " + M.sym + " 就能把 DAI 借走 · 按年化从低到高", '<th class="l">操作</th><th>出借 DAI</th><th>要求抵押</th><th>到期还</th><th>利息</th><th>期限</th><th>抵押率参考</th><th>挂单剩余</th><th class="l">出借人</th>', offerRow);
    html += book("active", "借款中", active, "按还款截止时间排序", '<th class="l">操作</th><th>抵押</th><th>借款 DAI</th><th>应还</th><th>还款截止（北京时间）</th><th>抵押率参考</th><th class="l">借款人 / 出借人</th>', activeRow, true);
    if (!M.legacy) html += '<div id="otc-tot"></div>' + form(k);
    if (mine.length) html += myLoans(mine, now);
    html += '<div class="kpis kpis-2"><div class="kpi"><div class="k">借款合约</div><div class="v" style="font-size:16px"><a class="mono" target="_blank" rel="noopener" href="' + EXPLORER + "/address/" + LOAN + '">' + A.short(LOAN) + ' ↗</a></div><div class="d"><a target="_blank" rel="noopener" href="https://github.com/yaoyederener/ailgns-data/blob/main/contracts/AilgnsLoanEscrow.sol">开源源码 ↗</a> · <a target="_blank" rel="noopener" href="https://github.com/yaoyederener/ailgns-data/blob/main/contracts/VERIFY.md">编译参数与核对 ↗</a></div></div>' +
      '<div class="kpi"><div class="k">规则</div><div class="v" style="font-size:16px">金额不限 · 期限 1–90 天</div><div class="d">借多少、押多少、还多少由挂单人自己填（利息可以为 0）· 建议抵押率 1–7 天 130%、8–30 天 150%、31–90 天 200% · 没有管理员，部署后任何人改不了</div></div></div>';
    html += '<section class="card" id="ln-terms"><div class="card-head"><h2>借款约定</h2><span class="muted">接单即视为双方同意，全部由合约执行</span></div><ol class="addr-tips">' +
      '<li><b>利息自行协商。</b>借多少、到期还多少由挂单人填写，接单方认可就成交；页面的指导价（月息 5%，按天折算，最低 2%）只是参考。</li>' +
      '<li><b>指导价怎么算。</b>默认期限 30 天：抵押率 150%、利息 5%（月息 5% 按天折算，最低 2%；1–7 天抵押率 130%，31–90 天 200%）；1% 手续费由出借人另付。到期还多少挂单时就写死，提前还款不退利息。</li>' +
      '<li><b>逾期不还，抵押币自动划给出借人。</b>到还款截止时间未还清约定金额，合约把全部抵押的 ' + M.sym + ' 划给出借人，借款结束；没有宽限期，划转后不能再还。</li>' +
      '<li><b>按时还清，抵押币原路退回。</b>还款金额付给出借人，抵押币同一笔交易退回借款地址。</li>' +
      '<li><b>手续费</b>为本金的 1%，由出借人在接单（或挂出借单）时另付；挂单、撤单、还款、违约划转都不收费。</li>' +
      '<li>合约不看币价、不清算、没有管理员。抵押币涨跌的风险由双方自行承担，本站只提供链上托管撮合。</li></ol></section>';
    html += '<section class="card" id="ln-howto"><div class="card-head"><h2>还款怎么操作</h2></div><ul class="addr-tips">' +
      '<li><b>可以提前还。</b>接单后任何时候都能还，还的金额就是挂单时写好的「到期还款」数，提前还不打折、不加钱。</li>' +
      '<li><b>不会自动扣款。</b>合约没法从你钱包里扣 DAI：你要自己到「我的借贷」点「还款」，钱包里有足够的 DAI，确认一笔授权、一笔还款，DAI 直接付给出借人，抵押的 ' + M.sym + ' 同一笔交易里退回你钱包。</li>' +
      '<li><b>用哪个钱包还？</b>点「还款」时连接的钱包付 DAI，抵押币退回的永远是<b>当初借款的那个地址</b>。所以用借款钱包还最省事；用别的钱包替他还也行，钱照样付给出借人，币退给借款人。</li>' +
      '<li><b>到期没还会怎样？</b>到了还款截止时间，抵押币就归出借人（机器人几分钟内自动划转），没有宽限期，之后不能再还。到期前请把 DAI 准备好。</li>' +
      '<li>还款截止时间在「借款中」列表和「我的借贷」里都按北京时间显示。</li></ul></section>';
    html += '<p class="note"><b>出借前请自己判断风险：</b>合约不会清算。抵押币跌了借款人可能不还，到期你拿到的只是那些抵押币，可能不值借出去的钱。「抵押率参考」按 DEX 市价换算，只是参考。<b>借款人请记好还款截止时间：</b>到期没还抵押币直接归出借人，没有宽限期。本站只提供链上托管撮合，不参与借贷、不承诺收益；智能合约未经第三方审计，请先小额试用。</p>';
    html += '<div class="modal" id="otc-modal" hidden></div>';
    var keep = formKeep ? formKeep() : null; formKeep = null; // 重画前记下表单（先用缓存画、网络数据回来再画一次；站长 12-01 报「我要出借 DAI」没跳到挂单，老访客点完后第二次画又回到借款）
    app.innerHTML = oweHtml(owe) + html;
    oweTick(id);
    bind(id, loans, keep);
    if (!M.legacy && A.fillTotals) A.fillTotals();
    if (!M.legacy && k.deboxCard) k.deboxCard(id, { title: "借贷成交 / 还款 / 到期提醒，DeBox 私信秒通知", on: "这个钱包的借贷成交、还款、到期前 24 小时和 1 小时提醒、逾期划转都会私信到你的 DeBox" });
  }

  function myLoans(list, now) {
    return '<section class="card" id="otc-mine"><div class="card-head"><h2>我的借贷</h2></div><div class="tbl-wrap"><table class="cards"><thead><tr><th>#</th><th class="l">我是</th><th>抵押</th><th>借款 / 应还</th><th class="l">状态</th><th></th></tr></thead><tbody>' +
      list.map(function (l) {
        var k = K(), role = l.isOffer ? (l.lender === k.account() ? "出借人" : "借款人") : (l.borrower === k.account() ? "借款人" : "出借人");
        var st = (l.status === 0 ? (l.isOffer ? "出借挂单中" : "借款挂单中") : STATUS[l.status]) + (l.status === 0 ? "，" + A.timeBJ(l.expiry * 1000) + " 前无人接单自动退回" : l.status === 1 ? "，" + A.timeBJ(l.due * 1000) + " 前还款（北京时间）" : "");
        var maker = l.isOffer ? "出借人" : "借款人";
        var act = l.status === 0 && role === maker ? '<button class="ghost act-btn" data-cancel="' + l.id + '">' + (l.expiry <= now ? "取回" : "撤单") + "</button>"
          : l.status === 1 && role === "借款人" ? '<button class="act-btn" data-repay="' + l.id + '">还款 ' + dai(l.repayAmount) + ' DAI</button>'
          : l.status === 1 && role === "出借人" && l.due <= now ? '<button class="act-btn btn-sell" data-claim="' + l.id + '">领取抵押品</button>' : "";
        return "<tr><td data-l=\"#\">" + l.id + '</td><td data-l="我是" class="l">' + role + '</td><td data-l="抵押">' + tok(l.collateral) + " " + M.sym + '</td><td data-l="借款 / 应还">' + dai(l.principal) + " / " + dai(l.repayAmount) + ' DAI</td><td data-l="状态" class="l">' + st + '</td><td class="act">' + act + "</td></tr>";
      }).join("") + "</tbody></table></div></section>";
  }

  function form(k) {
    return '<section class="card" id="otc-form"><div class="card-head"><h2 id="ln-title">押 ' + M.sym + ' 借 DAI</h2><span class="muted" id="ln-hint">抵押币先存进合约，没人接单前随时可撤</span></div>' +
      '<div class="seg" id="otc-side"><button data-side="borrow" class="on"><span class="lns-s">我有 ' + M.sym + '</span><span class="lns-b">想借 DAI</span></button><button data-side="lend"><span class="lns-s">我有 DAI</span><span class="lns-b">想出借</span></button></div>' +
      '<div class="form-grid" id="ln-grid"><label id="ln-col-l">抵押数量（' + M.sym + '）<input id="ln-col" inputmode="decimal" placeholder="例如 ' + M.eg[0] + '"></label>' +
      '<label id="ln-p-l">借款金额（DAI）<input id="ln-p" inputmode="decimal" placeholder="例如 ' + M.eg[1] + '"></label>' +
      '<label id="ln-r-l">到期还款（DAI，含利息）<input id="ln-r" inputmode="decimal" placeholder="例如 ' + M.eg[2] + '"></label></div>' +
      '<div class="qty-pick" id="ln-pick"></div><div class="guide" id="ln-guide" hidden></div>' +
      '<div class="dur"><span class="dur-t">借款期限 <small class="muted">从接单那一刻起算</small></span><input type="hidden" id="ln-term" value="' + TERM_DEFAULT + '">' +
      /* 站长 2026-11-18：借款期限改成拖动条（合约允许 1–90 天），默认 30 天；手机上拖不准就点两头的 − ＋，或者直接点下面的刻度 */
      '<div class="lnr-row"><button type="button" class="lnr-b" data-step="-1" aria-label="少一天">−</button>' +
      '<div class="lnr-mid"><b class="lnr-v" id="ln-term-v">' + Math.round(TERM_DEFAULT / 86400) + ' 天</b><input type="range" id="ln-term-r" min="1" max="90" step="1" value="' + Math.round(TERM_DEFAULT / 86400) + '" aria-label="借款期限（天）">' +
      '<div class="lnr-ticks">' + [1, 30, 60, 90].map(function (d) { return '<button type="button" data-day="' + d + '">' + d + " 天</button>"; }).join("") + "</div></div>" +
      '<button type="button" class="lnr-b" data-step="1" aria-label="多一天">＋</button></div></div>' +
      /* 站长 2026-11-18：挂单有效期和 OTC 挂单一样——默认 30 天一行字，旁边一个「自定义」（OTC 的 durSlider 直接拿来用） */
      '<div class="dur" id="otc-durbox"><input type="hidden" id="otc-dur" value="' + k.DUR_DEFAULT + '"></div>' +
      '<p class="note" id="otc-sum">三格填任意一格，另外两格按指导价自动算（都可以再改）</p><div id="dbx-slot"></div><button id="otc-create" style="padding:12px 22px">发布借款单（存入 ' + M.sym + '）</button><p class="note" id="otc-st"></p></section>';
  }

  function bind(id, loans, keep) {
    var k = K(), app = A.app, side = "borrow";
    var col = document.getElementById("ln-col"), pIn = document.getElementById("ln-p"), rIn = document.getElementById("ln-r"), sum = document.getElementById("otc-sum"), st = document.getElementById("otc-st"), pick = document.getElementById("ln-pick"), guideEl = document.getElementById("ln-guide");
    // 指导价（站长 2026-12-01：「客户输入 1 个数值后，其它数值按照 5% 自动出来」「抵押率默认 150%，利息 5%，手续费 1% 另算」）：
    // 抵押数量、借款 / 出借金额、到期还款三格，客户先填哪一格都行，另外两格按指导价自动算：
    //   本金 ↔ 抵押：抵押品现值 = 本金 × 建议抵押率（默认 30 天 150%；1–7 天 130%，31–90 天 200%），按 DEX 市价换算；抵押往上取整、本金往下取整，抵押率不会被四舍五入弄到 150% 以下
    //   本金 ↔ 到期还款：到期还款 = 本金 ×（1 + 利率），利率按月息 5% 一天一天算、最低 2%（默认 30 天正好 5%）
    //   1% 手续费不算在这三格里，出借人另付（下面明细和指导价里写清楚）
    // 客户自己填过的格子不再被覆盖（清空了才恢复自动）；正在输入的那一格永远不替客户改；点「全部按指导价」只留最后填的那一格，其它两格重新算
    var man = { c: false, p: false, r: false }, src = "c";
    function guide() {
      if (!guideEl) return;
      var term = Number(document.getElementById("ln-term").value), over = guideOver(term), rate = BigInt(Math.round(guideRate(term) * 1e6));
      var c = toTokWei(col.value), p = k.toWei(pIn.value), r = k.toWei(rIn.value), pr = null, from = "";
      if (man.p && p && p > 0n) { pr = p; from = "p"; } // 本金自己填了：就用它
      else { // 本金没自己填：从最后填的那一格倒推（另一格也填了就退而用它）
        (src === "r" ? ["r", "c"] : ["c", "r"]).forEach(function (f) {
          if (pr) return;
          if (f === "c" && man.c && c && c > 0n && mkt) { pr = k.toWei((Math.floor(tokN(c) * mkt / over * 100 + 1e-6) / 100).toFixed(2)); from = "c"; } // 本金往下取到分，抵押率不会低于建议值
          if (f === "r" && man.r && r && r > 0n) { pr = r * 1000000n / (1000000n + rate); pr -= pr % 10n ** 16n; from = "r"; } // 往下截到分：格子里显示的本金就是拿来算抵押的本金
        });
        if (pr && pr > 0n && !editing(pIn)) pIn.value = floorDai(pr);
      }
      if (!pr || pr <= 0n) { // 没有能算的来源（比如把唯一填的那格清空了）：之前自动算出来的格子也清掉，免得留着对不上的旧数
        if (!man.p && !editing(pIn)) pIn.value = ""; if (!man.r && !editing(rIn)) rIn.value = ""; if (!man.c && !editing(col)) col.value = "";
        guideEl.hidden = true; return;
      }
      var g = from === "r" ? r : pr + pr * rate / 1000000n; // 从到期还款倒推的：到期还就是客户填的数
      var cs = from === "c" ? col.value.trim() : mkt ? ceilTok(Number(pr) / 1e18 * over / mkt) : null; // 抵押：客户填的原样显示；算出来的往上取整（字符串直接写进格子，不再过一遍浮点）
      var cl = from === "c" ? c : cs ? toTokWei(cs) : null, fe = fee(pr);
      if (!man.r && !editing(rIn)) rIn.value = floorDai(g);
      if (!man.c && !editing(col) && cs) col.value = cs;
      guideEl.hidden = false;
      guideEl.innerHTML = '<div class="guide-head"><span class="guide-tag">指导价</span><b class="num">利息 ' + (guideRate(term) * 100).toFixed(2).replace(/\.?0+$/, "") + "% · 抵押率 " + Math.round(over * 100) + '%</b><small>' + days(term) + " · 手续费 1% 由出借人另付</small>" +
        '<button type="button" class="ghost" id="ln-guse">全部按指导价</button></div>' +
        "<p>" + (cl && mkt ? "抵押 <b>" + cs + " " + M.sym + "</b>（现值约 " + A.fmt(tokN(cl) * mkt, 2) + " DAI）" : "抵押：市价还没读到，请自己填") + " · 借款 <b>" + dai(pr) + " DAI</b> · 到期还 <b>" + dai(g) + " DAI</b>（利息 " + dai(g - pr) + "）· 手续费 " + dai(fe) + " DAI，出借人实付 " + dai(pr + fe) + " DAI</p>" +
        '<p class="muted">三格填哪一格都行，另外两格按上面的比例自动算；你自己改过的数字不会被覆盖，点「全部按指导价」重新算。利息按月息 ' + (GUIDE_MONTHLY * 100) + "% 一天一天算（最低 " + (GUIDE_MIN * 100) + "%），按 " + M.sym + (M.liveTax ? " 扣掉 DEX 卖出手续费（链上实测约 " + Math.round(taxOf() * 100) + "%）后实际能卖到的价 " : " 当前市价 ") + (mkt ? A.fmt(mkt, M.dec === 9 ? 5 : 2) : "—") + ' DAI 算，只是参考：借多少、押多少、利息多少都由双方自己协商。抵押率建议 1–7 天 130%、8–30 天 150%、31–90 天 200%：合约不清算，币价跌破借款金额时借款人多半不还，抵押越足出借人越安全。</p>';
      document.getElementById("ln-guse").onclick = function () { // 只留最后填的那一格；那一格是空的 / 算不出本金，就留指导框现在用的来源格
        var v = { c: mkt ? c : null, p: p, r: r }[src], keepF = v && v > 0n ? src : from;
        if (!keepF) return;
        man = { c: false, p: false, r: false }; man[keepF] = true; src = keepF; guide(); calc();
      };
    }
    function typed(f, el) { src = f; man[f] = !!el.value.trim(); guide(); calc(); } // 客户在某一格打字：这格算「自己填的」（清空了就恢复自动）
    function editing(el) { return document.activeElement === el; } // 光标正在这一格：不替客户改它
    function ceilTok(n) { var d = M.dec === 18 ? 4 : 2, m = Math.pow(10, d); return (Math.ceil(n * m - 1e-9) / m).toFixed(d).replace(/\.?0+$/, ""); } // 抵押往上取整到显示的位数（去掉末尾的 0）
    function floorDai(v) { var n = Number(v) / 1e18; return (Math.round(n * 100) / 100).toString(); }
    if (!st) { st = document.createElement("p"); st.className = "note"; (document.getElementById("otc-mine") || app).appendChild(st); } // 旧合约页没有表单：提示放在「我的借贷」下面
    function say(t, bad) { st.className = "note" + (bad ? " down" : ""); st.innerHTML = t; if (bad) AIL.errTip(st.textContent, st); }
    function reload() { if (A.isCurrent(id)) { freshNext = true; render(id); } if (A.repayRefresh) A.repayRefresh(); } // 顶部那条还款提醒也跟着重查（直接读链）
    app.querySelectorAll("#rp-card [data-repay]").forEach(function (b) { b.addEventListener("click", function () { var c = document.getElementById("rp-card"); if (c && st) c.appendChild(st); }, true); });
    var tc = document.getElementById("otc-top-c");
    if (tc) tc.onclick = function () { k.connect().then(reload, function (e) { say(niceError(e), true); }); };
    app.querySelectorAll("details[data-fold]").forEach(function (d) { d.ontoggle = function () { openBook["fold:" + d.getAttribute("data-fold")] = d.open; }; });
    app.querySelectorAll(".book-more").forEach(function (b) {
      b.onclick = function () {
        var key = b.getAttribute("data-book"), sec = b.closest("section, details"), n = sec.querySelectorAll("tr.bk-x").length;
        openBook[key] = !openBook[key]; sec.classList.toggle("bk-open", openBook[key]);
        b.textContent = openBook[key] ? "收起 ▴" : "展开其余 " + n + " 笔 ▾";
        if (!openBook[key]) sec.scrollIntoView({ block: "start" });
      };
    });
    app.querySelectorAll("[data-goform]").forEach(function (b) {
      b.onclick = function () {
        var sd = b.getAttribute("data-goform"), t = document.querySelector('#otc-side [data-side="' + sd + '"]'); formGoAt = Date.now();
        if (t) t.click();
        var f = document.getElementById("otc-form"); f.scrollIntoView({ behavior: "smooth", block: "start" });
        f.classList.remove("flash", "flash-sell", "flash-buy"); void f.offsetWidth; f.classList.add("flash", sd === "lend" ? "flash-buy" : "flash-sell");
      };
    });
    if (!col) { bindActions(); return; } // 旧合约页：只有撤单 / 还款 / 领取 / 出借
    function setSide(sd) {
      if (sd === side) return; // 已经在这一边：不清客户填的数（引导卡、「我有…」按钮只负责滚过去）
      side = sd;
      document.querySelectorAll("#otc-side button").forEach(function (x) { x.classList.toggle("on", x.getAttribute("data-side") === sd); });
      var lend = sd === "lend";
      document.getElementById("ln-title").textContent = lend ? "出借 DAI（等人押 " + M.sym + " 来借）" : "押 " + M.sym + " 借 DAI";
      document.getElementById("ln-hint").textContent = lend ? "本金 + 1% 手续费先存进合约，没人借前随时可撤" : "抵押币先存进合约，没人接单前随时可撤";
      document.getElementById("ln-col-l").firstChild.textContent = lend ? "要求借款人抵押（" + M.sym + "）" : "抵押数量（" + M.sym + "）";
      document.getElementById("ln-p-l").firstChild.textContent = lend ? "出借金额（DAI）" : "借款金额（DAI）";
      document.getElementById("ln-r-l").firstChild.textContent = lend ? "到期收回（DAI，含利息）" : "到期还款（DAI，含利息）";
      document.getElementById("otc-create").textContent = lend ? "发布出借单（存入 DAI）" : "发布借款单（存入 " + M.sym + "）";
      var eh = document.getElementById("ln-exp-hint"); if (eh) eh.textContent = lend ? "没人来借就自动退回 DAI" : "没人接单就自动退回抵押币";
      document.getElementById("ln-grid").classList.toggle("lend-first", lend); // 有 DAI 的先填 DAI
      man = { c: false, p: false, r: false }; src = lend ? "p" : "c"; col.value = ""; pIn.value = ""; rIn.value = ""; guideEl.hidden = true;
      showPick(); calc();
    }
    document.querySelectorAll("#otc-side button").forEach(function (b) { b.onclick = function () { setSide(b.getAttribute("data-side")); }; });
    var gm = app.querySelector("[data-gomine]");
    if (gm) gm.onclick = function () { var x = document.getElementById("otc-mine"); if (x) x.scrollIntoView({ behavior: "smooth", block: "start" }); };

    // 余额和「最大」
    var pickSeq = 0;
    function showPick() {
      var my = ++pickSeq; // 切过方向以后，上一个方向的余额晚回来就丢掉（不然出借表单上会显示「可用 X AiLGNS 最大」）
      if (side === "lend") { // 出借：显示 DAI 余额
        if (!k.account()) { pick.innerHTML = ""; return; }
        k.balance(ANUBIS_DAI, k.account()).then(function (b) { if (my === pickSeq) pick.innerHTML = '<span class="muted">钱包里有 ' + dai(b) + " DAI</span>"; }).catch(function () { if (my === pickSeq) pick.innerHTML = ""; });
        return;
      }
      if (!k.account()) { pick.innerHTML = '<span class="muted">可用余额：</span><a href="#" id="ln-c">连接钱包后显示</a>'; document.getElementById("ln-c").onclick = function (e) { e.preventDefault(); k.connect().then(function () { showPick(); }, function (x) { say(niceError(x), true); }); }; return; }
      k.balance(M.token, k.account()).then(function (b) {
        if (my !== pickSeq) return;
        pick.innerHTML = '<span class="muted">可用 ' + tok(b) + " " + M.sym + '</span> <button type="button" class="ghost" id="ln-max" style="padding:4px 10px">最大</button>';
        document.getElementById("ln-max").onclick = function () { col.value = String(tokN(b)); typed("c", col); };
      }).catch(function () { if (my === pickSeq) pick.innerHTML = ""; });
    }
    function calc() {
      var c = toTokWei(col.value), p = k.toWei(pIn.value), r = k.toWei(rIn.value);
      if (!c || !p || !r || c <= 0n || p <= 0n) { sum.textContent = "三格填任意一格，另外两格按指导价自动算（都可以再改）"; return null; }
      var term = Number(document.getElementById("ln-term").value), l = { collateral: c, principal: p, repayAmount: r, term: term }, it = interest(l), ra = ratio(l);
      var warn = r < p ? '<br><span class="down">到期还款不能少于本金</span>' : ra !== null && ra < 100 ? '<br><span class="down">抵押品现值低于借款金额，很难有人接单</span>' : ra !== null && ra < guideOver(term) * 100 - 1e-6 ? '<br><span class="warn">抵押率低于 ' + days(term) + '期限的建议值 ' + Math.round(guideOver(term) * 100) + '%，出借人可能嫌风险大</span>' : "";
      sum.innerHTML = (side === "lend"
        ? "借款人押 <b>" + tok(c) + " " + M.sym + "</b> 就能借走 <b>" + dai(p) + " DAI</b>，" + days(term) + "后还你 <b>" + dai(r) + " DAI</b>（利息 " + A.fmt(it.i, 2) + " DAI，" + it.pct.toFixed(1) + "%，年化约 " + it.apr.toFixed(0) + "%）" +
          (ra === null ? "" : "；抵押率参考 " + ra.toFixed(0) + "%") + "。你现在需存入 <b>" + dai(p + fee(p)) + " DAI</b>（含 1% 手续费 " + dai(fee(p)) + "），没人借撤单全额退回。"
        : "押 <b>" + tok(c) + " " + M.sym + "</b>，借 <b>" + dai(p) + " DAI</b>，" + days(term) + "后还 <b>" + dai(r) + " DAI</b>（利息 " + A.fmt(it.i, 2) + " DAI，" + it.pct.toFixed(1) + "%，年化约 " + it.apr.toFixed(0) + "%）" +
          (ra === null ? "" : "；抵押率参考 " + ra.toFixed(0) + "%") + "。出借人实付 " + dai(p + fee(p)) + " DAI（含 1% 手续费），你到手 " + dai(p) + " DAI。") + warn;
      return r < p ? null : { c: c, p: p, r: r, term: term };
    }
    col.oninput = function () { typed("c", col); };
    pIn.oninput = function () { typed("p", pIn); };
    rIn.oninput = function () { typed("r", rIn); };
    var setTerm = function () {};
    (function () { /* 借款期限拖动条：拖、点 − ＋、点刻度，都落到同一个隐藏值 ln-term（秒）上，其余算法不变 */
      var rg = document.getElementById("ln-term-r"), lab = document.getElementById("ln-term-v"), hid = document.getElementById("ln-term");
      if (!rg || !hid) return;
      function setDay(d) {
        d = Number(d); if (!isFinite(d)) d = 30;
        d = Math.max(1, Math.min(90, Math.round(d)));
        rg.value = d; hid.value = d * 86400; if (lab) lab.textContent = d + " 天";
        rg.style.setProperty("--p", ((d - 1) / 89 * 100).toFixed(1) + "%");
        guide(); calc();
      }
      setTerm = setDay;
      rg.oninput = function () { setDay(rg.value); };
      document.querySelectorAll("#otc-form .lnr-b").forEach(function (b) { b.onclick = function () { setDay(Number(rg.value) + Number(b.getAttribute("data-step"))); }; });
      document.querySelectorAll("#otc-form .lnr-ticks button").forEach(function (b) { b.onclick = function () { setDay(b.getAttribute("data-day")); }; });
      rg.style.setProperty("--p", ((Number(rg.value) - 1) / 89 * 100).toFixed(1) + "%");
    })();
    if (k.durSlider) k.durSlider(document.getElementById("otc-durbox"), { value: k.DUR_DEFAULT, label: "挂单有效期", onChange: function (sec) { document.getElementById("otc-dur").value = sec ? String(sec) : ""; } });
    showPick();
    // 借款单新数据一到整页会重画：把重画前客户选的方向、期限、填的数、哪格是自己填的、光标在哪一格原样放回去（同一个市场才放）
    if (keep && keep.mk === MK) {
      setSide(keep.side); setTerm(keep.d);
      col.value = keep.c; pIn.value = keep.p; rIn.value = keep.r; man = keep.man; src = keep.src;
      var fe0 = { c: col, p: pIn, r: rIn }[keep.focus]; if (fe0) { fe0.focus(); try { fe0.setSelectionRange(fe0.value.length, fe0.value.length); } catch (e) {} }
      guide(); calc();
      // 客户几秒前刚点过「我要出借 / 我要借」：重画会把刚才滚到表单的那一下打断（正式站实测停在页顶），这里再滚一次
      if (Date.now() - formGoAt < 8000) { var f2 = document.getElementById("otc-form"); if (f2) f2.scrollIntoView({ block: "start" }); }
    }
    formKeep = function () {
      if (document.getElementById("ln-col") !== col) return null; // 已经换了页面 / 换了表单
      var ae = document.activeElement;
      return { mk: MK, side: side, d: document.getElementById("ln-term-r").value, c: col.value, p: pIn.value, r: rIn.value, man: { c: man.c, p: man.p, r: man.r }, src: src, focus: ae === col ? "c" : ae === pIn ? "p" : ae === rIn ? "r" : "" };
    };
    document.getElementById("otc-create").onclick = function () {
      var btn = this, v = calc(), dur = Number(document.getElementById("otc-dur").value);
      if (!v) { say("请把抵押数量、借款金额、到期还款填完整", true); return; }
      if (!dur) { say("挂单有效期要在 10 分钟到 30 天之间", true); return; }
      btn.disabled = true;
      var job = side === "lend"
        ? k.ready().then(function () { return k.balance(ANUBIS_DAI, k.account()); }).then(function (bal) {
            if (bal < v.p + fee(v.p)) throw new Error("DAI 不够：需要 " + dai(v.p + fee(v.p)) + "，钱包里只有 " + dai(bal));
            return ensureAllowance(ANUBIS_DAI, v.p + fee(v.p), say, dai(v.p + fee(v.p)) + " DAI");
          }).then(function () { return k.send(LOAN, SEL.offer + u256(v.c) + u256(v.p) + u256(v.r) + u256(v.term) + u256(dur), say, "发布出借单"); })
          .then(function () { say("✅ 出借单已发布！有人押币借走后开始计时，到期还款直接到你的钱包"); })
        : k.ready().then(function () { return ensureAllowance(M.token, v.c, say, tok(v.c) + " " + M.sym); })
          .then(function () { return k.send(LOAN, SEL.request + u256(v.c) + u256(v.p) + u256(v.r) + u256(v.term) + u256(dur), say, "发布借款单"); })
          .then(function () { say("✅ 借款单已发布！有人接单后本金直接到你的钱包。到期前记得自己来点「还款」，合约不会自动扣款"); });
      job.then(function () { col.value = ""; pIn.value = ""; rIn.value = ""; man = { c: false, p: false, r: false }; setTimeout(reload, 1500); }).catch(function (e) { say(niceError(e), true); btn.disabled = false; });
    };
    bindActions();
    function bindActions() {
    // 撤单 / 取回 / 还款 / 领取抵押品
    function act(sel, label, build, pre) {
      app.querySelectorAll(sel).forEach(function (b) {
        b.onclick = function () {
          var l = loans.filter(function (x) { return x.id === Number(b.getAttribute(sel.slice(1, -1))); })[0];
          if (!l) return;
          b.disabled = true;
          k.ready().then(function () { return pre ? pre(l) : null; }).then(function () { return k.send(LOAN, build(l), say, label); })
            .then(function () { say("✅ " + label + "成功"); reload(); }, function (e) { say(niceError(e), true); b.disabled = false; });
        };
      });
    }
    act("[data-cancel]", "撤单", function (l) { return SEL.cancel + u256(l.id); });
    act("[data-repay]", "还款", function (l) { return SEL.repay + u256(l.id); }, function (l) {
      return k.balance(ANUBIS_DAI, k.account()).then(function (bal) {
        if (bal < l.repayAmount) throw new Error("DAI 不够：应还 " + dai(l.repayAmount) + "，钱包里只有 " + dai(bal));
        return ensureAllowance(ANUBIS_DAI, l.repayAmount, say, dai(l.repayAmount) + " DAI");
      });
    });
    act("[data-claim]", "领取抵押品", function (l) { return SEL.claim + u256(l.id); });
    var modal = document.getElementById("otc-modal");
    function closeModal() { modal.hidden = true; modal.innerHTML = ""; }
    // 借入：借款人接出借单
    app.querySelectorAll("[data-take]").forEach(function (b) {
      b.onclick = function () {
        var l = loans.filter(function (x) { return x.id === Number(b.getAttribute("data-take")); })[0];
        if (!l) return;
        var it = interest(l), ra = ratio(l);
        modal.innerHTML = '<div class="modal-box"><div class="card-head"><h2>借入 · 出借单 #' + l.id + '</h2><button class="ghost" data-close style="padding:4px 12px">关闭</button></div>' +
          '<dl class="dl"><dt>出借人</dt><dd class="mono">' + A.short(l.lender) + "</dd><dt>你要抵押</dt><dd><b>" + tok(l.collateral) + " " + M.sym + "</b>" + (ra === null ? "" : "（现值约 " + A.fmt(tokN(l.collateral) * mkt, 2) + " DAI，抵押率 " + ra.toFixed(0) + "%）") + "</dd>" +
          "<dt>你到手</dt><dd><b>" + dai(l.principal) + " DAI</b>（手续费由出借人承担）</dd><dt>到期还</dt><dd><b>" + dai(l.repayAmount) + " DAI</b>（利息 " + A.fmt(it.i, 2) + "，年化约 " + it.apr.toFixed(0) + "%）</dd><dt>期限</dt><dd>" + days(l.term) + "，从现在起算</dd></dl>" +
          '<p class="note down">到期没还上，抵押币直接归出借人，没有宽限期。</p><button id="m-go" style="padding:12px 22px">确认借入</button><p class="note" id="m-st"></p></div>';
        modal.hidden = false;
        var ms = document.getElementById("m-st");
        function msay(t, bad) { ms.className = "note" + (bad ? " down" : ""); ms.innerHTML = t; if (bad) AIL.errTip(ms.textContent, ms); }
        modal.querySelector("[data-close]").onclick = closeModal;
        document.getElementById("m-go").onclick = function () {
          var btn = this; btn.disabled = true;
          k.ready().then(function () { return k.balance(M.token, k.account()); }).then(function (bal) {
            if (bal < l.collateral) throw new Error(M.sym + " 不够：要押 " + tok(l.collateral) + "，钱包里只有 " + tok(bal));
            return ensureAllowance(M.token, l.collateral, msay, tok(l.collateral) + " " + M.sym);
          }).then(function () { return k.send(LOAN, SEL.take + u256(l.id), msay, "借入 " + dai(l.principal) + " DAI"); })
            .then(function () { msay("✅ 已借入！本金已到你的钱包。<b>不会自动扣款</b>：请在 " + A.timeBJ((Date.now() / 1000 + l.term) * 1000) + "（北京时间）前到「我的借贷」自己点「还款」，可以提前还"); setTimeout(function () { closeModal(); reload(); }, 3500); })
            .catch(function (e) { msay(niceError(e), true); btn.disabled = false; });
        };
      };
    });
    // 出借：确认弹窗
    app.querySelectorAll("[data-fund]").forEach(function (b) {
      b.onclick = function () {
        var l = loans.filter(function (x) { return x.id === Number(b.getAttribute("data-fund")); })[0];
        if (!l) return;
        var total = l.principal + fee(l.principal), it = interest(l), ra = ratio(l);
        modal.innerHTML = '<div class="modal-box"><div class="card-head"><h2>出借 · 借款单 #' + l.id + '</h2><button class="ghost" data-close style="padding:4px 12px">关闭</button></div>' +
          '<dl class="dl"><dt>借款人</dt><dd class="mono">' + A.short(l.borrower) + "</dd><dt>抵押</dt><dd>" + tok(l.collateral) + " " + M.sym + (ra === null ? "" : "（现值约 " + A.fmt(tokN(l.collateral) * mkt, 2) + " DAI，抵押率 " + ra.toFixed(0) + "%）") + "</dd>" +
          "<dt>你借出</dt><dd>" + dai(l.principal) + " DAI</dd><dt>手续费 1%</dt><dd>" + dai(fee(l.principal)) + " DAI</dd><dt>实付</dt><dd><b>" + dai(total) + " DAI</b></dd>" +
          "<dt>到期收回</dt><dd><b>" + dai(l.repayAmount) + " DAI</b>（利息 " + A.fmt(it.i, 2) + "，年化约 " + it.apr.toFixed(0) + "%）</dd><dt>期限</dt><dd>" + days(l.term) + "，从你接单起算</dd></dl>" +
          '<p class="note down">到期借款人没还，你拿到的是上面的抵押币，不是 DAI。' + (ra === null ? "" : "按现价，" + M.sym + " 跌超过 " + Math.max(0, Math.round(100 - 10000 / ra)) + "% 时抵押品就不够还款，借款人大概率不还。") + '合约不会清算、不会提醒补仓，跌价风险全部由你承担。</p>' +
          '<button id="m-go" style="padding:12px 22px">确认出借</button><p class="note" id="m-st"></p></div>';
        modal.hidden = false;
        var ms = document.getElementById("m-st");
        function msay(t, bad) { ms.className = "note" + (bad ? " down" : ""); ms.innerHTML = t; if (bad) AIL.errTip(ms.textContent, ms); }
        modal.querySelector("[data-close]").onclick = closeModal;
        document.getElementById("m-go").onclick = function () {
          var btn = this; btn.disabled = true;
          k.ready().then(function () { return k.balance(ANUBIS_DAI, k.account()); }).then(function (bal) {
            if (bal < total) throw new Error("DAI 不够：需要 " + dai(total) + "，钱包里只有 " + dai(bal));
            return ensureAllowance(ANUBIS_DAI, total, msay, dai(total) + " DAI");
          }).then(function () { return k.send(LOAN, SEL.fund + u256(l.id) + u256(total), msay, "出借 " + dai(l.principal) + " DAI"); })
            .then(function () { msay("✅ 已出借！到期前借款人还款会直接到你的钱包；到期没还可在「我的借贷」领取抵押品"); setTimeout(function () { closeModal(); reload(); }, 3000); })
            .catch(function (e) { msay(niceError(e), true); btn.disabled = false; });
        };
      };
    });
    }
  }

  // ---------- 部署页：#/lend/deploy/<市场> ----------
  function renderDeploy(id) {
    var k = K(), app = A.app;
    app.innerHTML = '<h1>部署借款合约 · ' + M.sym + ' 抵押（Anubis 链）</h1><p class="sub">用你的钱包把点对点借款合约 AilgnsLoanEscrow 部署到 Anubis 链，Gas 用 DAI。构造参数是下面的抵押币、DAI 和手续费收款地址；手续费 1%、期限 1–90 天都写死在合约里，金额不限。</p>' + marketTabs("#/lend/deploy") +
      (LOAN ? '<section class="card"><p>这个市场已经部署：<a class="mono" target="_blank" rel="noopener" href="' + EXPLORER + "/address/" + LOAN + '">' + LOAN + " ↗</a>，不用再部署。</p></section>" : "") +
      '<section class="card"><dl class="dl"><dt>抵押币 ' + M.sym + '</dt><dd class="mono">' + M.token + '</dd><dt>DAI</dt><dd class="mono">' + ANUBIS_DAI + '</dd><dt>手续费收款地址</dt><dd class="mono">' + FEE_RECIPIENT + "</dd><dt>手续费</dt><dd>本金的 1%，出借人另付（合约里写死）</dd><dt>管理员</dt><dd>无，部署后任何人都改不了</dd></dl>" +
      '<button id="d-go" style="padding:12px 22px;margin-top:16px">连接钱包并部署</button><p class="note" id="d-st"></p></section>';
    var st = document.getElementById("d-st");
    function say(t, bad) { st.className = "note" + (bad ? " down" : ""); st.innerHTML = t; if (bad) AIL.errTip(st.textContent, st); }
    document.getElementById("d-go").onclick = function () {
      var btn = this, data, gas; btn.disabled = true;
      k.connect().then(function () { return W.get().request({ method: "eth_chainId" }); }).then(function (cid) {
        if (Number(cid) !== Number(W.CHAINS.anubis.params.chainId)) throw new Error("钱包现在不在 Anubis 链上：请在钱包里手动切换到 Anubis 再点部署");
        return A.getJSON("contracts/AilgnsLoanEscrow.json");
      }).then(function (art) {
        data = art.bytecode + u256(M.token) + u256(ANUBIS_DAI) + u256(FEE_RECIPIENT);
        say("正在估算部署手续费…");
        return Promise.all([W.rpcOn("anubis", "eth_estimateGas", [{ from: k.account(), data: data }]), W.rpcOn("anubis", "eth_gasPrice", []), W.rpcOn("anubis", "eth_getBalance", [k.account(), "latest"])]);
      }).then(function (r) {
        gas = BigInt(r[0]) * 13n / 10n;
        var cost = gas * BigInt(r[1]);
        if (BigInt(r[2]) < cost) throw new Error("钱包里的 DAI 不够付部署手续费：大约需要 " + dai(cost, 3) + " DAI");
        say("请在钱包里确认部署（手续费约 " + dai(cost, 3) + " DAI）…");
        return AIL.wallets.ask(W.get(), { method: "eth_sendTransaction", params: [{ from: k.account(), data: data, gas: "0x" + gas.toString(16) }] });
      }).then(function (hash) { say("已提交，等待链上确认…"); return W.waitOn("anubis", hash); })
        .then(function (r) { say('✅ 部署成功！合约地址：<b class="mono">' + r.contractAddress + '</b><br>把这个地址发给我，我把它填进网站就能开放。<a target="_blank" rel="noopener" href="' + EXPLORER + "/address/" + r.contractAddress + '">在浏览器查看 ↗</a>'); },
          function (e) { say(niceError(e), true); btn.disabled = false; });
    };
  }

  var listening = false;
  A.pages.lend = function (id) {
    // #/lend · #/lend/<市场> · #/lend/deploy/<市场>
    var parts = location.hash.split("/"), sub = parts[2] || "";
    useMarket(sub === "deploy" ? parts[3] : sub);
    if (!listening) { listening = true; A.wallets.onAccounts(function () { if (A.isCurrent(id)) render(id); }); }
    if (sub === "deploy") return renderDeploy(id);
    render(id);
  };
})();
