var PARTNER_BUILD = "2026-12-21"; // 2026-12-21 CNH 合规出金 1.7% 净收入独立核算 + 客户通道本金全链路隔离与待分配扣除
// 🤝 合伙人面板 #/partner：独立口令（PARTNER_KEY，站长口令也能进）。四屏：风险与建议 → 钱 → 今天的生意 → 客户 → 计划
// 数据来自 /api/partner（ops-watch 每 5 分钟算好）；只有站长口令能改分配比例和开发计划
(function () {
  var A = window.AIL, esc = A.esc || function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  function key() { try { return localStorage.getItem("ptnKey") || localStorage.getItem("fbKey") || ""; } catch (e) { return ""; } }
  function fm(v, d) { return Number(v || 0).toLocaleString("en-US", { maximumFractionDigits: d == null ? 2 : d }); }
  function tm(t) { var x = new Date(t + 8 * 3600e3); return (x.getUTCMonth() + 1) + "/" + x.getUTCDate() + " " + String(x.getUTCHours()).padStart(2, "0") + ":" + String(x.getUTCMinutes()).padStart(2, "0"); }
  function dayCn(d) { return d ? Number(d.slice(5, 7)) + "/" + Number(d.slice(8, 10)) : ""; }
  var LV = { red: ["🔴", "马上处理"], yellow: ["🟡", "今天处理"], green: ["🟢", "知道就好"] };

  // 📊 运营分配统计（2026-11-08）：比例、地址、谷歌社交账号钱包实际转过去多少
  // 📍 所有部署地址（lib/addresses.js 登记）：名称 · 链 · 地址 · Gas / DAI / AiLGNS / LGNS · 状态；异常的排前面
  // 站长 2026-11-11：余额从高到低排（点 Gas / DAI / AiLGNS / LGNS），「默认」= 异常在前的原顺序；刷新数据后保持选择
  var adSort = "";
  function sortAddr(k) {
    var tb = document.querySelector(".ptn-addr tbody"); if (!tb) return;
    adSort = k || "";
    var at = function (r, n) { return parseFloat(r.getAttribute("data-" + n)); }, rows = [].slice.call(tb.children);
    rows.sort(function (x, y) {
      if (adSort) { var p = at(x, adSort), q = at(y, adSort), dv = (isNaN(q) ? -1 : q) - (isNaN(p) ? -1 : p); if (dv) return dv; }
      return at(x, "i") - at(y, "i");
    });
    rows.forEach(function (r) { tb.appendChild(r); });
    [].forEach.call(document.querySelectorAll("#ptn-sort button"), function (b) { b.className = (b.getAttribute("data-k") || "") === adSort ? "on" : ""; });
  }
  function addrTable(j) {
    var L = j.addrs || []; if (!L.length) return "";
    var bad = L.filter(function (d) { return d.st !== "✅"; }), good = L.filter(function (d) { return d.st === "✅"; });
    var CN_MAP = { anubis: "Anubis", base: "Base", bsc: "BSC", ethereum: "以太坊", arbitrum: "Arbitrum", polygon: "Polygon" };
    var scan = function (d) {
      if (d.c === "base") return "https://basescan.org/address/" + d.a;
      if (d.c === "bsc") return "https://bscscan.com/address/" + d.a;
      if (d.c === "ethereum") return "https://etherscan.io/address/" + d.a;
      if (d.c === "arbitrum") return "https://arbiscan.io/address/" + d.a;
      if (d.c === "polygon") return "https://polygonscan.com/address/" + d.a;
      return "#/scan/" + d.a;
    };
    var f4 = function (v) { return v == null ? "—" : v >= 100 ? fm(v, 0) : String(Math.round(v * 1e4) / 1e4); };
    var dv = function (v) { return v == null ? "" : v; };
    var extraTok = function (t) {
      var arr = [];
      Object.keys(t || {}).forEach(function (k) {
        if (k === "DAI" || k === "AiLGNS" || k === "LGNS") return;
        if (t[k] > 0) arr.push(f4(t[k]) + " " + k);
      });
      return arr.length ? " · 其它币：" + arr.join(" / ") : "";
    };
    var row = function (d, i) {
      var ext = d.c !== "anubis";
      var canTx = !!(j.canWrite && d.c === "anubis" && d.k === "wallet");
      var defTok = /合伙人|中转/.test(d.n || "") ? "AiLGNS" : (/空投/.test(d.n || "") ? "LGNS" : "DAI");
      var txBtn = canTx ? ' <button type="button" class="ptn-qtx" data-ptn-tx="' + esc(d.a) + '" data-tx-n="' + esc(d.n) + '" data-tx-tok="' + defTok + '" data-tx-hint="' + esc(d.note || "") + '">⚡ 直转</button>' : "";
      return '<tr data-i="' + i + '" data-gas="' + dv(d.gas) + '" data-dai="' + dv(d.tok.DAI) + '" data-ailgns="' + dv(d.tok.AiLGNS) + '" data-lgns="' + dv(d.tok.LGNS) + '" class="' + (d.st === "✅" ? "" : "ptn-bad") + '"><td><b>' + esc(d.n) + "</b>" + txBtn + "<small>" + (d.k === "contract" ? "合约" : "钱包") + " · " + (CN_MAP[d.c] || d.c) + ' · <a href="' + scan(d) + '"' + (ext ? ' target="_blank" rel="noopener"' : "") + '><code>' + d.a.slice(0, 6) + "…" + d.a.slice(-4) + "</code></a>" + (d.note ? " · " + esc(d.note) : "") + esc(extraTok(d.tok)) + "</small></td>" +
        "<td data-l=Gas>" + f4(d.gas) + "</td><td data-l=DAI>" + f4(d.tok.DAI) + "</td><td data-l=AiLGNS>" + f4(d.tok.AiLGNS) + "</td><td data-l=LGNS>" + f4(d.tok.LGNS) + "</td><td data-l=状态>" + esc(d.st) + "</td></tr>";
    };
    // 站长 2026-11-09：表太长，默认折叠；有异常才默认展开
    return '<details class="ptn-addrs"' + (bad.length ? " open" : "") + '><summary><h3 class="ad-h">📍 所有部署地址（' + L.length + " 个" + (bad.length ? " · ⚠️ " + bad.length + " 个异常" : " · ✅ 全部正常") + '）<small class="muted">' + (bad.length ? "有异常，已展开" : "点开看每个地址的余额") + "</small></h3></summary>" +
      '<p class="muted">' + (j.canWrite ? "合约、机器人钱包、合伙人收款全在这，有异常会同时出现在上面的风险里。新部署的合约或钱包必须登记到这张表（lib/addresses.js），不然看不见。" : "合约、机器人钱包与官方资金池全在这（已隐藏个人分账地址以保护隐私），有异常会同时出现在上面的风险里。") + "</p>" +
      '<div class="ptn-sort" id="ptn-sort"><span>余额从高到低排：</span><button type="button" data-k="" class="on">默认</button><button type="button" data-k="gas">Gas</button><button type="button" data-k="dai">DAI</button><button type="button" data-k="ailgns">AiLGNS</button><button type="button" data-k="lgns">LGNS</button></div>' +
      '<div class="ad-tw"><table class="ad-t ptn-t ptn-addr"><thead><tr><th>地址</th><th>Gas</th><th>DAI</th><th>AiLGNS</th><th>LGNS</th><th>状态</th></tr></thead><tbody>' + bad.concat(good).map(row).join("") + "</tbody></table></div></details>";
  }
  function fourChainsHtml(j) {
    var ch = j && j.bal && j.bal.chains;
    if (!ch || !ch.list || !ch.list.length) return "";
    var f4 = function (v) { return v == null ? "—" : v >= 100 ? fm(v, 2) : String(Math.round(v * 1e4) / 1e4); };
    var cards = ch.list.map(function (c) {
      var ext = c.c !== "anubis";
      var items = [];
      if (c.gas != null) items.push("<span>" + esc(c.gasSym) + "（Gas）</span><b>" + f4(c.gas) + "</b>");
      Object.keys(c.tok || {}).forEach(function (sym) {
        var v = c.tok[sym];
        if (v > 0) items.push("<span>" + esc(sym) + "</span><b>" + f4(v) + "</b>");
      });
      return '<div class="ptn-ch">' +
        '<div class="ptn-ch-hd"><b>' + esc(c.name) + '</b><a href="' + esc(c.scan) + '"' + (ext ? ' target="_blank" rel="noopener"' : "") + ">链上账本 ›</a></div>" +
        '<div class="ptn-ch-usd">' + (c.ok && c.usd != null ? "≈ $" + fm(c.usd, 2) : '<span class="muted">读取中…</span>') + "</div>" +
        '<div class="ptn-ch-ls">' + (items.length ? items.map(function (x) { return "<div>" + x + "</div>"; }).join("") : '<small class="muted">暂无持仓</small>') + "</div></div>";
    }).join("");
    return '<h3 class="ad-h">🏦 收款钱包六链余额（<code>0xedb9…1e6</code> · 合计 ≈ $' + fm(ch.totalUsd || 0, 2) + '）</h3>' +
      '<div class="ptn-chs">' + cards + '</div>' +
      '<p class="muted ptn-dn">Anubis 链收 OTC / 域名 / 借贷 / 斗地主 / 美股与聚合闪兑（DAI / USDT / LZ-USDT）；Base / BSC / 以太坊 / Arbitrum / Polygon 实时收多链 5 路聚合闪兑 0.3% 原生直达分润（按实时币价折 USD，不含 LGNS）。</p>';
  }
  function allocHtml(j) {
    var lg = j.alloclog || [], tr = (j.split && j.split.transit) || {};
    // 合伙人只读视角（隐私保护模式）：只同步是否已分配及历史通知时间，绝不展示个人比例、金额或他人收款地址
    if (!j.canWrite) {
      var pWait = tr.ok === false ? null : !!tr.wait;
      var hasLog = !!(lg[0] && lg[0].t);
      var pCls = pWait === null ? "wait" : pWait ? "wait" : (hasLog ? "done" : "wait");
      var pBody = pWait === null
        ? "<b>⚠️ 暂未读到</b><span>分配状态暂时读取失败，请点顶部「🔄 实时刷新」重试</span>"
        : pWait
          ? "<b>⏳ 等待分配</b><span>本次分账正在处理中，完成后将发站内信通知</span>"
          : (hasLog
              ? "<b>✅ 已分配</b><span>最近一次运营分配已完成，请查看各自钱包账本</span>"
              : "<b>ℹ️ 暂无分配记录</b><span>完成分配后会第一时间发站内信通知</span>");
      var pSt = '<div class="ptn-ast ' + pCls + '">' + pBody +
        '<small class="muted" id="ptn-ast">' + (hasLog ? "上次通知 " + tm(lg[0].t) : "") + "</small></div>";
      var pHist = j.allocLogErr
        ? '<p class="nm-bad" style="margin:6px 0">⚠️ 历史分配记录暂时读取失败，请稍后刷新（并非没有历史记录）</p>'
        : (lg.length ? '<details class="ptn-ahist"><summary>📜 分配通知记录（' + lg.length + ' 次）</summary>' + lg.slice(0, 20).map(function (x) { return "<div><b>" + tm(x.t) + '</b> <small class="muted">· ✅ 已分配</small></div>'; }).join("") + "</details>" : "");
      return '<h3 class="ad-h">🤝 运营分配状态</h3>' + pSt + pHist +
        '<p class="muted ptn-dn">🔒 为保护各位成员隐私，此处及站内信仅同步是否已分配，不展示任何个人比例、收款金额或他人地址，请各自查看个人钱包。</p>';
    }
    var L = j.alloc || []; if (!L.length) return "";
    var tot = L.reduce(function (t, y) { return t + ((y.got && y.got.ail) || 0); }, 0);
    var wait = tr.ail > 0.0001;
    var srcAilSug = j && j.bal && j.bal.src && j.bal.src.ail > 0.0001 ? (Math.floor(j.bal.src.ail * 1e4) / 1e4) : "";
    var fmtLogHead = function (x) {
      if (!x) return "";
      if (x.privacy || x.count != null) {
        return "上次通知 " + tm(x.t) + " · 已通知 " + (x.count || 0) + " 个地址" + (x.ail != null ? "（合计 " + fm(x.ail, 4) + " AiLGNS · 隐私模式）" : "（隐私模式）");
      }
      return "上次通知 " + tm(x.t) + " · " + (x.ail != null ? fm(x.ail, 4) + " AiLGNS" : "≈ " + fm(x.total, 0) + " DAI");
    };
    var fmtLogRow = function (x) {
      if (!x) return "";
      if (x.privacy || !Array.isArray(x.parts) || !x.parts.length) {
        return "<div><b>" + tm(x.t) + "</b> 已通知 " + (x.count != null ? x.count + " 个收款地址" : "完成") +
          (x.ail != null ? ' <small class="muted">· 合计 ' + fm(x.ail, 4) + " AiLGNS（隐私模式：仅发「已分配」）</small>" : ' <small class="muted">· 隐私模式</small>') + "</div>";
      }
      return "<div><b>" + tm(x.t) + "</b> 合计 " + (x.ail != null ? fm(x.ail, 4) + " AiLGNS" : "≈ " + fm(x.total, 0) + " DAI") + '<small class="muted"> · ' + x.parts.map(function (y) { return esc(y.n) + " " + y.p + "% " + (y.ail != null ? fm(y.ail, 4) : fm(y.amt, 0)); }).join(" / ") + "</small></div>";
    };
    var st = '<div class="ptn-cp"><div class="ptn-cpt">⚠️ 每次分配，先把 AiLGNS 转到这个地址</div><div class="ptn-cp-dm" data-ptn-dm="' + esc(tr.a || "") + '"></div><div class="ptn-cpa mono" id="ptn-cpa">' + esc(tr.a || "") + '</div><div class="ptn-cp-acts"><button type="button" class="nm-go ptn-cpb ptn-txpri" data-ptn-tx="' + esc(tr.a || "") + '" data-tx-n="分账中转钱包" data-tx-tok="AiLGNS" data-tx-amt="' + esc(srcAilSug) + '" data-tx-hint="从谷歌主收款钱包转 AiLGNS 到分账中转地址，再分发给各合伙人钱包">⚡ 网页直转 AiLGNS 到中转地址</button><button type="button" class="ghost ptn-cpb-s" id="ptn-cpb">📋 复制地址</button></div></div>' +
      '<div class="ptn-tr"><span>🔁 中转地址余额</span><b>' + (tr.ail == null ? "读取失败" : fm(tr.ail, 4) + " AiLGNS") + "</b>" + (tr.value ? '<small class="muted">≈ ' + fm(tr.value, 0) + " DAI</small>" : "") + '<a class="mono" href="#/scan/' + tr.a + '">链上记录 →</a></div><p class="muted">流程：谷歌社交账号钱包 → 转到中转地址 → 从中转地址转给各收款钱包（只分 AiLGNS；支持新增成员，点击下方通知将仅向本次收款钱包发送不含比例与金额的「已分配」隐私消息）。</p>' +
      '<div class="ptn-ast ' + (tr.ail == null ? "wait" : wait ? "wait" : "done") + '">' + (tr.ail == null ? "<b>⚠️ 暂未读到</b><span>中转余额暂时读取失败，请点顶部「🔄 实时刷新」重试</span>" : wait ? "<b>⏳ 等待分配</b><span>中转地址里还有 " + fm(tr.ail, 4) + " AiLGNS 没分</span>" : "<b>✅ 已分配</b><span>中转地址已转空</span>") +
      '<button type="button" class="nm-go" id="ptn-adone">📣 我已分配，通知他们</button><small class="muted" id="ptn-ast">' + (lg[0] ? fmtLogHead(lg[0]) : "") + "</small></div>";
    var hist = j.allocLogErr ? '<p class="nm-bad" style="margin:6px 0">⚠️ 历史分配记录暂时读取失败，请稍后刷新（并非没有历史记录）</p>' : (lg.length ? '<details class="ptn-ahist"><summary>📜 分配记录（' + lg.length + ' 次）</summary>' + lg.slice(0, 20).map(fmtLogRow).join("") + "</details>" : "");
    var inner = st + hist + '<details class="ptn-ald"><summary>📊 运营分配统计（默认登记地址累计已转 ' + fm(tot, 4) + ' AiLGNS · 仅站长可见）</summary><div class="ptn-alloc">' + L.map(function (y) {
      var g = y.got || {}, real = tot ? Math.round(g.ail / tot * 1000) / 10 : 0;
      return '<div class="ptn-al"><div class="ptn-alh"><b>' + esc(y.n) + " " + y.p + '%</b><a class="mono" href="#/scan/' + y.a + '">' + y.a.slice(0, 6) + "…" + y.a.slice(-4) + " →</a></div>" +
        (g.err ? '<p class="muted">读取失败，稍后刷新</p>' : '<div class="ptn-alv"><span>已转 <b>' + fm(g.ail || 0, 4) + " AiLGNS</b></span><span>实际占比 <b" + (tot && Math.abs(real - y.p) > 5 ? ' class="warn"' : "") + ">" + real + "%</b></span><span>" + (g.n || 0) + " 笔</span></div>" +
        '<small class="muted">≈ ' + fm(g.value || 0, 0) + " DAI（按现价）" + (g.last ? " · 最近 " + tm(g.last) : "") + "</small>" + ((g.txs || []).length ? '<details class="ptn-atxd"><summary>查看最近 ' + g.txs.length + ' 笔转账明细</summary><div class="ptn-atx">' + g.txs.map(function (x) { return '<a href="#/scan/' + x.h + '"><span>' + tm(x.t) + "</span><b>" + fm(x.v, 4) + " AiLGNS</b><small>查看转账 →</small></a>"; }).join("") + "</div></details>" : "")) + "</div>";
    }).join("") + '<p class="muted">以上为默认登记地址的累计参考（仅站长口令可见；新增收款钱包同样会自动收到「已分配」隐私通知）。</p></div></details>';
    var badge = tr.ail == null
      ? '<span class="ptn-fdc bad">⚠️ 余额读取失败</span>'
      : wait
        ? '<span class="ptn-fdc bad">⏳ 待分 ' + fm(tr.ail, 4) + " AiLGNS</span>"
        : '<span class="ptn-fdc ok">✅ 中转已转空</span>';
    return '<details class="ptn-fold' + (wait ? " warn" : "") + '" id="ptn-alloc-fold"' + (wait ? " open" : "") + '>' +
      '<summary class="ptn-fold-sum">' +
        '<span class="ptn-fold-l"><b>🤝 合伙人分账中转</b>' + badge + '<small class="muted">隐私通知模式' + (lg[0] ? " · 上次通知 " + tm(lg[0].t) : "") + '</small></span>' +
        '<em class="ptn-fold-ic">▾</em>' +
      '</summary>' +
      '<div class="ptn-fold-body">' + inner + '</div>' +
    '</details>';
  }
  function login(rid, msg) {
    A.app.innerHTML = '<section class="card ptn-login"><h2>🤝 合伙人面板</h2><p class="muted">输入查看口令。合伙人仅看经营与分配状态（隐藏个人比例与收益），站长口令可进行分账通知与管理。</p>' +
      (msg ? '<p class="nm-bad">' + esc(msg) + "</p>" : "") +
      '<input id="ptn-k" type="password" placeholder="口令" autocomplete="current-password"><button type="button" class="nm-go" id="ptn-go">进入</button></section>';
    var go = document.getElementById("ptn-go"), inp = document.getElementById("ptn-k");
    go.onclick = function () { var v = inp.value.trim(); if (!v) return; try { localStorage.setItem("ptnKey", v); } catch (e) {} load(rid); };
    inp.onkeydown = function (e) { if (e.key === "Enter") go.click(); };
  }

  // 昨日对比：今天 vs 昨天 → 「昨天 236 ↑12%」（站长 2026-11-09）
  function vs(t, y, unit) { t = Number(t) || 0; y = Number(y) || 0; var d = y ? Math.round((t - y) / y * 100) : 0; return "昨天 " + fm(y, 0) + (unit || "") + (y ? (d > 0 ? ' <i class="up">↑' + d + "%</i>" : d < 0 ? ' <i class="down">↓' + (-d) + "%</i>" : " 持平") : ""); }
  function tile(label, val, sub, cls) { return '<div class="ad-tile' + (cls ? " " + cls : "") + '"><small>' + label + "</small><b>" + val + "</b>" + (sub ? "<span>" + sub + "</span>" : "") + "</div>"; }

  // 📈 产品使用排行（站长 2026-11-19：「每日哪款产品用的人最多，我好优化」）。放在合伙人面板：站长平时看的后台就是这一页（旧的工单后台「数据」页会自动跳到这里）：一台设备一天打开过某个产品算 1 人，只记数量不记是谁
  var PROD_N = { otc: "OTC · AiLGNS", cnh: "💴 合规出金（人民币）", otclgns: "OTC · LGNS", otcglgns: "OTC · gLGNS", otcplgns: "OTC · LGNS（Polygon）", otcnft: "OTC · AWAKE NFT", otcswap: "闪兑", lpmatch: "🤝 LP 拼车", lp2: "🚗 LP 拼车 V2", earn: "💧 流动性助手", stocks: "📈 美股 / 聚合闪兑", names: "域名", oracle: "每日预言家", lend: "借贷", member: "会员", rank: "荣耀榜",
    scan: "账本", inbox: "收件箱", usdt: "USDT 跨链桥", gale: "秒到跨链", fast: "极速预言家", aiswap: "aiswap", lp: "做市商", trade: "交易所盘口", farm: "开心农场", mj: "麻将", gd: "掼蛋", br: "大逃杀", play: "销毁乐园（游戏厅）", pixel: "像素画", square: "链上广场",
    genesis: "创世销毁", bonus: "创世分红签到", weekly: "手续费周榜", feedback: "问题反馈", updates: "更新日志", trades: "成交查询", wallet: "钱包快查", team: "团队查询", flows: "资金流向", growth: "团队新增业绩", tgrowth: "新生态涡轮业绩", tree: "团队树", upline: "查上级", custom: "私人定制", app: "下载 App", airdrop: "🎁 免费空投", videos: "🎬 视频教程", ddz: "🃏 不洗牌斗地主", turbine: "一键涡轮", g2048: "2048", snake: "贪吃蛇", tetris: "方块", flappy: "飞鸟", mines: "扫雷", brick: "打砖块", merge: "合成", pet: "宠物" };
  var REF_N = { yt_zh: "📺 YouTube 中文", yt_ko: "📺 YouTube 韩语", yt_en: "📺 YouTube 英语", yt_hant: "📺 YouTube 繁体", x_zh: "𝕏 X/推特 中文", x_ko: "𝕏 X/推特 韩语", x_en: "𝕏 X/推特 英语", tt_zh: "🎵 TikTok 中文", tt_ko: "🎵 TikTok 韩语", tt_en: "🎵 TikTok 英语", debox: "💬 DeBox 裂变", tg: "✈️ Telegram" };
  function prodHtml(rows) {
    var col = function (r, title) {
      var p = (r && r.prod) || {}, ks = Object.keys(p).filter(function (k) { return k.slice(0, 2) !== "zz"; }).sort(function (a, b) { return p[b] - p[a]; }), top = ks.length ? p[ks[0]] : 0;
      return '<div class="ad-pr-c"><h4>' + title + (r && r.day ? " <small>" + r.day.slice(5) + "</small>" : "") + "</h4>" + (ks.length ? "<ol>" + ks.slice(0, 15).map(function (k, i) {
        return '<li><span class="ad-pr-n">' + (i < 3 ? ["🥇", "🥈", "🥉"][i] : i + 1) + " " + esc(PROD_N[k] || k) + '</span><span class="ad-pr-b"><i style="width:' + Math.max(4, Math.round(p[k] / top * 100)) + '%"></i></span><b>' + p[k] + " 人</b></li>"; }).join("") + "</ol>" + (ks.length > 15 ? '<p class="muted">另有 ' + (ks.length - 15) + " 个产品人数更少，没列出</p>" : "")
        : '<p class="muted">还没有数据</p>') + "</div>";
    };
    return '<h3 class="ad-h">📈 每天哪个产品用的人最多</h3><div class="ad-pr">' + col(rows[0], "今天") + col(rows[1], "昨天") + '</div><p class="muted">一台设备一天打开过某个产品算 1 人（同一个人换手机、换浏览器会算成 2 人）；只记数量，不记是谁。2026-11-19 上线后才开始记，之前的日子没有数据。今天的数每 2 分钟更新。</p>';
  }
  function refHtml(rows) {
    var col = function (r, title) {
      var p = (r && r.ref) || {}, ks = Object.keys(p).sort(function (a, b) { return p[b] - p[a]; }), top = ks.length ? p[ks[0]] : 0;
      return '<div class="ad-pr-c"><h4>' + title + (r && r.day ? " <small>" + r.day.slice(5) + "</small>" : "") + "</h4>" + (ks.length ? "<ol>" + ks.slice(0, 12).map(function (k, i) {
        return '<li><span class="ad-pr-n">' + (i < 3 ? ["🥇", "🥈", "🥉"][i] : i + 1) + " " + esc(REF_N[k] || k) + '</span><span class="ad-pr-b"><i style="width:' + Math.max(4, Math.round(p[k] / top * 100)) + '%"></i></span><b>' + p[k] + " 人</b></li>"; }).join("") + "</ol>"
        : '<p class="muted">还没有带渠道参数的访客</p>') + "</div>";
    };
    return '<h3 class="ad-h">📣 每天哪个推广渠道邀请最多</h3><div class="ad-pr">' + col(rows[0], "今天") + col(rows[1], "昨天") + '</div><p class="muted">发 YouTube / X / TikTok / DeBox 时挂 <code>https://ailgns.dev/?from=yt_zh</code>（或 <code>x_zh</code> / <code>tt_zh</code> / <code>debox</code> / <code>yt_ko</code> / <code>yt_en</code>），进站即自动统计并隐藏网址后缀。</p>';
  }
  function render(rid, j) {
    var allRows = j.rows || [], d0 = allRows[0] || {}, d1 = allRows[1] || {}, d2 = allRows[2] || {}, w7 = allRows.slice(0, 7), w30 = allRows.slice(0, 30);
    var sumOf = function (arr, k) { return arr.reduce(function (s, r) { return s + (r[k] || 0); }, 0); };
    // 站长 2026-11-12：「不要毛收入，要统计谷歌账户留存的真实收入，我也不作假」；2026-12-05 升级：全站按功能展示付费人数、笔数与付了多少（含四链聚合/美股闪兑、游戏、房卡、秒到跨链、互助保障池）
    var TK = ["dai", "ail", "lgns", "glgns", "usdt"], MK = { dai: "mDai", ail: "mAil", lgns: "mLgns" };
    var GK = ["otc", "cnh", "lpm", "agg", "stocks", "loan", "ddz", "nm", "pool", "mem", "arc", "card", "gale", "pix", "oth", "all", "nmIn", "out", "own", "cnhPrin"];
    var Z = function () { return { dai: 0, ail: 0, lgns: 0, glgns: 0, usdt: 0 }; };
    var Z0 = function () {
      var o = { sub: {}, cnt: {}, usr: {}, aggTok: {}, aggBy: {}, aggCoins: {}, cardBy: {}, ddzN: 0, memN: 0, usd: 0, othN: 0, ownN: 0, cnhPrinN: 0, cnhVol: 0, cnhCnh: 0, payersN: 0, pinN: 0, pinU: 0, pinDai: 0, covN: 0, covU: 0, covDai: 0, covOps: 0, fastN: 0, fastU: 0, fastDai: 0, otcSwapN: 0, otcSwapU: 0, otcSwapDai: 0, lpmEntries: 0, lpmRecoup: 0, lpmRounds: [], txs: [], k: 0 };
      GK.forEach(function (g) { o[g] = Z(); });
      return o;
    };
    var MKO = ["ail", "lgns", "glgns", "nft", "lp", "flgns", "rm"], MKN = { ail: "AiLGNS 市场", lgns: "LGNS 市场", glgns: "gLGNS 市场", nft: "AWAKE 卡牌", lp: "LP 市场", flgns: "fLGNS 市场", rm: "RM 市场" };
    var LKO = ["ail", "lgns", "glgns"], LKN = { ail: "AiLGNS 借贷", lgns: "LGNS 借贷", glgns: "gLGNS 借贷" };
    var AGO = ["coins_anubis", "coins_base", "coins_bsc", "coins_ethereum", "coins_arbitrum", "coins_polygon"], AGN = { coins_anubis: "Anubis 全币种", coins_base: "Base 链", coins_bsc: "BSC 币安链", coins_ethereum: "以太坊主网", coins_arbitrum: "Arbitrum 链", coins_polygon: "Polygon 链" };
    var tk = function (o) {
      var a = [];
      if (Math.abs(o.dai || 0) >= 0.005) a.push('<b>' + fm(o.dai, Math.abs(o.dai) >= 100 ? 0 : 2) + "</b> DAI");
      if (Math.abs(o.usdt || 0) >= 0.005) a.push('<b>' + fm(o.usdt, Math.abs(o.usdt) >= 100 ? 0 : 2) + "</b> USDT");
      if (Math.abs(o.ail || 0) >= 0.00005) a.push('<b>' + fm(o.ail, 4) + "</b> AiLGNS");
      if (Math.abs(o.lgns || 0) >= 0.5) a.push('<b>' + fm(o.lgns, 0) + "</b> LGNS");
      if (Math.abs(o.glgns || 0) >= 0.0000005) a.push('<b>' + fm(o.glgns, 6) + "</b> gLGNS");
      return a.length ? a.join(" + ") : "<b>0</b>";
    };
    var tokMapStr = function (m) {
      var a = [];
      Object.keys(m || {}).forEach(function (sym) {
        var v = m[sym];
        if (v > 0.00005) a.push(fm(v, v >= 100 ? 2 : 4) + " " + sym);
      });
      return a.join(" + ");
    };
    var parts = function (r) {
      if (!r || (!r.fl && !r.rev)) return null;
      if (!r.fl || !r.src) return null;
      var f = r.fl || {}, x = r.src || {}, rv = r.rev || {}, g = function (k) { return f[k] || {}; };
      var P = Z0();
      P.ddzN = g("ddz").n || 0; P.memN = x.memN || 0; P.usd = x.mem || 0; P.ownN = x.oN || 0; P.cnhPrinN = x.cnhN || 0; P.k = 1;
      P.own.dai = x.oDai || 0; P.own.ail = x.oAil || 0; P.own.lgns = x.oLgns || 0;
      P.cnhPrin.dai = x.cnhDai || 0; P.cnhPrin.ail = x.cnhAil || 0; P.cnhPrin.lgns = x.cnhLgns || 0;
      P.payersN = rv.payersN || Math.max(r.takersN || 0, r.nmPayersN || 0, x.memU || 0);
      // 聚合闪兑（币种四链）与 美股闪兑（Anubis 15 只美股）拆开统计
      var ag = rv.agg, ab = (ag && ag.by) || {}, stBox = ab.stocks_anubis;
      var stUsd = (stBox && stBox.usd) || 0, stN = (stBox && stBox.n) || 0, stU = (stBox && stBox.u) || 0;
      var coinsUsd = 0, coinsN = 0, coinsU = 0;
      AGO.forEach(function (ck) {
        var bx = ab[ck];
        if (bx && (bx.n > 0 || bx.usd > 0)) {
          P.aggBy[ck] = { n: bx.n || 0, u: bx.u || 0, usd: bx.usd || 0, tok: bx.tok || {} };
          coinsUsd += bx.usd || 0; coinsN += bx.n || 0; coinsU += bx.u || 0;
          Object.keys(bx.tok || {}).forEach(function (s) { P.aggTok[s] = (P.aggTok[s] || 0) + (bx.tok[s] || 0); });
        }
      });
      if (rv.aggFallback && rv.aggFallback.usd > 0) {
        coinsUsd += rv.aggFallback.usd; coinsN += rv.aggFallback.n || 0;
        var fb = P.aggBy.coins_anubis || (P.aggBy.coins_anubis = { n: 0, u: 0, usd: 0, tok: {} });
        fb.n += rv.aggFallback.n || 0; fb.usd += rv.aggFallback.usd;
      }
      if (ag && Array.isArray(ag.txs)) P.txs = ag.txs.slice();
      if (ag && ag.byCoin) {
        Object.keys(ag.byCoin).forEach(function (ck) {
          var c = ag.byCoin[ck];
          if (c && c.n > 0) P.aggCoins[ck] = Object.assign({}, c);
        });
      }
      P.stocks.dai = stUsd; P.agg.dai = coinsUsd;
      // 乐园币 / 麻将掼蛋房卡 / 秒到跨链：优先取实时回执验真记录，兼容 srcOf 拆分（绝不重复算）
      var ar = rv.arc, ca = rv.card, ga = rv.gale;
      if (ar && ar.n >= (x.arcN || 0)) { P.arc.dai = ar.dai || 0; P.cnt.arc = ar.n || 0; P.usr.arc = ar.u || 0; }
      else if (x.arcN) { P.arc.dai = x.arcDai || 0; P.arc.ail = x.arcAil || 0; P.arc.lgns = x.arcLgns || 0; P.cnt.arc = x.arcN; P.usr.arc = x.arcU || 0; }
      if (ca && ca.n >= (x.cardN || 0)) {
        P.card.dai = ca.dai || 0; P.card.ail = ca.ail || 0; P.card.lgns = ca.lgns || 0; P.cnt.card = ca.n || 0; P.usr.card = ca.u || 0;
        P.cardBy = ca.by || {};
      } else if (x.cardN) {
        P.card.dai = x.cardDai || 0; P.card.ail = x.cardAil || 0; P.card.lgns = x.cardLgns || 0; P.cnt.card = x.cardN; P.usr.card = x.cardU || 0;
      }
      if (ga && ga.n >= (x.galeN || 0)) { P.gale.dai = ga.dai || 0; P.gale.usdt = ga.usdt || 0; P.cnt.gale = ga.n || 0; P.usr.gale = ga.u || 0; }
      else if (x.galeN) { P.gale.dai = x.galeDai || 0; P.cnt.gale = x.galeN; P.usr.gale = x.galeU || 0; }
      // 域名置顶 + 极速预言家 + 互助保障池 + LP 拼车（541 平台 10% 净收入）
      if (rv.pin) { P.pinN = rv.pin.n || 0; P.pinU = rv.pin.u || 0; P.pinDai = rv.pin.dai || 0; }
      if (rv.cover) { P.covN = rv.cover.n || 0; P.covU = rv.cover.u || 0; P.covDai = rv.cover.dai || 0; P.covOps = rv.cover.opsDai || 0; }
      if (rv.lpm && ((rv.lpm.ail || 0) > 0 || (rv.lpm.n || 0) > 0)) {
        P.lpm.ail = Number(rv.lpm.ail) || 0;
        P.cnt.lpm = Number(rv.lpm.n) || 0;
        P.usr.lpm = 0; // 按结息轮数与参与份数展示，不混入去重吃单人数
        P.lpmEntries = Number(rv.lpm.entries) || 0;
        P.lpmRecoup = Number(rv.lpm.recoupAil) || 0;
        P.lpmRounds = Array.isArray(rv.lpm.rounds) ? rv.lpm.rounds.slice() : [];
      }
      if (rv.cnh && ((rv.cnh.feeUsd || 0) > 0 || (rv.cnh.n || 0) > 0)) {
        P.cnh.dai = Number(rv.cnh.feeUsd) || 0;
        P.cnt.cnh = Number(rv.cnh.n) || 0;
        P.usr.cnh = Number(rv.cnh.u) || 0;
        P.cnhVol = Number(rv.cnh.volUsd) || 0;
        P.cnhCnh = Number(rv.cnh.cnhTotal) || 0;
      }
      P.fastN = r.fastN || 0; P.fastU = r.fastPayersN || 0; P.fastDai = r.fastDai || 0;
      if (f.otcSwap) { P.otcSwapN = f.otcSwap.n || 0; P.otcSwapU = f.otcSwap.un || 0; P.otcSwapDai = (f.otcSwap.dai || 0); }
      // 核心大类与笔数/人数
      P.cnt.otc = g("otc").n || r.fills || 0; P.usr.otc = g("otc").un || r.takersN || 0;
      P.cnt.agg = coinsN; P.usr.agg = coinsU;
      P.cnt.stocks = stN; P.usr.stocks = stU;
      P.cnt.loan = g("loan").n || 0; P.usr.loan = g("loan").un || 0;
      P.cnt.ddz = P.ddzN; P.usr.ddz = 0;
      P.cnt.nm = r.nmN || g("nm").n || 0; P.usr.nm = r.nmPayersN || 0;
      P.cnt.mem = x.memN || 0; P.usr.mem = x.memU || x.memN || 0;
      var pixG = f.pix || f.oth || {};
      P.cnt.pix = pixG.n || 0; P.usr.pix = 0;
      P.cnt.oth = x.n || 0; P.usr.oth = x.othU || 0;
      P.othN = (x.n || 0) + (pixG.n || 0);
      TK.forEach(function (t) {
        P.otc[t] = g("otc")[t] || 0; P.loan[t] = g("loan")[t] || 0; P.ddz[t] = g("ddz")[t] || 0; P.pool[t] = g("pool")[t] || 0; P.nmIn[t] = g("nm")[t] || 0; P.nm[t] = P.nmIn[t] - P.pool[t];
        P.mem[t] = (MK[t] && x[MK[t]]) || 0; P.out[t] = x[t] || 0; P.pix[t] = pixG[t] || 0; P.oth[t] = P.out[t];
        P.all[t] = P.otc[t] + P.cnh[t] + P.lpm[t] + P.agg[t] + P.stocks[t] + P.loan[t] + P.ddz[t] + P.nm[t] + P.mem[t] + P.arc[t] + P.card[t] + P.gale[t] + P.pix[t] + P.oth[t];
      });
      Object.keys(f).forEach(function (k) {
        if (k.indexOf(":") > 0) {
          var c = P.sub[k] = Z();
          TK.forEach(function (t) { c[t] = (f[k] && f[k][t]) || 0; });
          c.n = (f[k] && f[k].n) || 0;
          c.un = (f[k] && f[k].un) || 0;
        }
      });
      return P;
    };
    var aggPeriod = function (rowsSlice, psSlice) {
      return psSlice.reduce(function (S, P) {
        if (!P) return S;
        GK.forEach(function (g) { TK.forEach(function (t) { S[g][t] += P[g][t]; }); });
        Object.keys(P.cnt).forEach(function (k) { S.cnt[k] = (S.cnt[k] || 0) + (P.cnt[k] || 0); });
        Object.keys(P.usr).forEach(function (k) { S.usr[k] = (S.usr[k] || 0) + (P.usr[k] || 0); });
        Object.keys(P.aggTok).forEach(function (s) { S.aggTok[s] = (S.aggTok[s] || 0) + (P.aggTok[s] || 0); });
        Object.keys(P.aggBy).forEach(function (k) {
          var a = S.aggBy[k] || (S.aggBy[k] = { n: 0, u: 0, usd: 0, tok: {} });
          a.n += P.aggBy[k].n || 0; a.u += P.aggBy[k].u || 0; a.usd += P.aggBy[k].usd || 0;
          Object.keys(P.aggBy[k].tok || {}).forEach(function (s) { a.tok[s] = (a.tok[s] || 0) + (P.aggBy[k].tok[s] || 0); });
        });
        Object.keys(P.aggCoins || {}).forEach(function (ck) {
          var c = P.aggCoins[ck], t = S.aggCoins[ck] || (S.aggCoins[ck] = { chain: c.chain, kind: c.kind, sym: c.sym, cn: c.cn || "", cat: c.cat || "", n: 0, buyN: 0, sellN: 0, volUsd: 0, feeUsd: 0, u: 0 });
          t.n += c.n || 0; t.buyN += c.buyN || 0; t.sellN += c.sellN || 0; t.volUsd += c.volUsd || 0; t.feeUsd += c.feeUsd || 0; t.u += c.u || 0;
        });
        Object.keys(P.cardBy).forEach(function (k) {
          var a = S.cardBy[k] || (S.cardBy[k] = { n: 0, cards: 0, u: 0 });
          a.n += P.cardBy[k].n || 0; a.cards += P.cardBy[k].cards || 0; a.u += P.cardBy[k].u || 0;
        });
        Object.keys(P.sub).forEach(function (k) {
          var c = S.sub[k] || (S.sub[k] = Object.assign(Z(), { n: 0, un: 0 }));
          TK.forEach(function (t) { c[t] += P.sub[k][t]; });
          c.n += P.sub[k].n || 0; c.un += P.sub[k].un || 0;
        });
        S.ddzN += P.ddzN; S.memN += P.memN; S.usd += P.usd; S.othN += P.othN; S.ownN += P.ownN; S.cnhPrinN += P.cnhPrinN || 0; S.cnhVol += P.cnhVol || 0; S.cnhCnh += P.cnhCnh || 0;
        S.payersN += P.payersN; S.pinN += P.pinN; S.pinU += P.pinU; S.pinDai += P.pinDai;
        S.covN += P.covN; S.covU += P.covU; S.covDai += P.covDai; S.covOps += P.covOps;
        S.fastN += P.fastN; S.fastU += P.fastU; S.fastDai += P.fastDai;
        S.otcSwapN += P.otcSwapN; S.otcSwapU += P.otcSwapU; S.otcSwapDai += P.otcSwapDai;
        S.lpmEntries += P.lpmEntries || 0;
        S.lpmRecoup = Math.round((S.lpmRecoup + (P.lpmRecoup || 0)) * 1e6) / 1e6;
        if (P.lpmRounds && P.lpmRounds.length) {
          var seenLr = {};
          S.lpmRounds.forEach(function (x) { seenLr[x.tx || x.id] = 1; });
          P.lpmRounds.forEach(function (x) { var rk = x.tx || x.id; if (!seenLr[rk]) { seenLr[rk] = 1; S.lpmRounds.push(x); } });
          S.lpmRounds.sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
          if (S.lpmRounds.length > 20) S.lpmRounds = S.lpmRounds.slice(0, 20);
        }
        if (P.txs && P.txs.length) S.txs = S.txs.concat(P.txs).slice(0, 20);
        S.k++;
        return S;
      }, Z0());
    };
    var PXN = j.pxNow || { ail: j.price || 0, lgns: 0, glgns: 0 };
    var conv = function (o, px) { return (o.dai || 0) + (o.usdt || 0) + (o.ail || 0) * px.ail + (o.lgns || 0) * px.lgns + (o.glgns || 0) * (px.glgns || 0); };
    var CK = ["otc", "cnh", "lpm", "agg", "stocks", "nm", "loan", "mem", "ddz", "arc", "card", "gale", "pix", "oth"];
    var CN = { otc: "OTC 手续费", cnh: "💴 合规出金（1.7%净费）", lpm: "🤝 LP 拼车（541）", agg: "🚀 聚合闪兑", stocks: "📈 美股闪兑", nm: "🌐 域名", loan: "🏦 借贷", mem: "👑 会员", ddz: "🃏 斗地主", arc: "🎮 乐园币", card: "🀄 麻将/掼蛋房卡", gale: "⚡ 秒到跨链", pix: "🎨 像素墙", oth: "其它直转" };
    var SHORT_CN = { otc: "OTC", cnh: "合规出金", lpm: "LP拼车", agg: "聚合闪兑", stocks: "美股闪兑", nm: "域名", loan: "借贷", mem: "会员", ddz: "斗地主", arc: "乐园币", card: "房卡", gale: "秒到跨链", pix: "像素墙", oth: "其它" };
    var XK = ["pool", "nmIn", "out"];
    var SC = { otc: "#7c5cff", cnh: "#ea580c", lpm: "#0d9488", agg: "#6366f1", stocks: "#059669", nm: "#2fa37a", loan: "#3a8fd9", mem: "#e0a23a", ddz: "#16a34a", arc: "#ec4899", card: "#d97706", gale: "#0284c7", pix: "#8b5cf6", oth: "#9aa3b5" };
    var scs = function (k) { return SC[k] ? "background:" + SC[k] + ";" : ""; };
    var PS30 = w30.map(parts), PS7 = PS30.slice(0, 7);
    var dvOf = function (r, P) {
      if (!P) return null;
      var p = (r && r.px) || {}, px = { ail: p.ail || PXN.ail || 0, lgns: p.lgns || PXN.lgns || 0, glgns: p.glgns || PXN.glgns || 0 };
      var o = { all: conv(P.all, px), px: px, est: !r.px || !!p.e, ge: !r.px || !!p.ge, miss: px.lgns ? 0 : P.all.lgns, missG: px.glgns ? 0 : P.all.glgns };
      CK.concat(XK).forEach(function (k) { o[k] = conv(P[k], px); });
      o.sub = {}; Object.keys(P.sub).forEach(function (k) { o.sub[k] = conv(P.sub[k], px); });
      return o;
    };
    var DV30 = w30.map(function (r, i) { return dvOf(r, PS30[i]); }), DV = DV30.slice(0, 7);
    var sumDV = function (arr) {
      var init = { all: 0, sub: {}, miss: 0, missG: 0, k: 0, est: 0 };
      CK.concat(XK).forEach(function (k) { init[k] = 0; });
      return arr.reduce(function (S, o) {
        if (!o) return S;
        S.all += o.all; S.miss += o.miss; S.missG += o.missG; S.k++; if (o.est) S.est = 1;
        CK.concat(XK).forEach(function (k) { S[k] += o[k] || 0; });
        Object.keys(o.sub).forEach(function (k) { S.sub[k] = (S.sub[k] || 0) + o.sub[k]; });
        return S;
      }, init);
    };
    var SUM = aggPeriod(w7, PS7), SUM30 = aggPeriod(w30, PS30);
    var W = sumDV(DV), W30 = sumDV(DV30);
    var flWait = j.flLag > 3000 ? Math.ceil(j.flLag / 29400) * 5 : 0;
    var flT = j.flT ? j.flT * 1000 : 0, todayD = j.today || (w7[0] && w7[0].day) || "";
    var dayEnd = function (d) { return Date.parse(d + "T00:00:00+08:00") + 864e5; };
    var partOf = function (r) { return !!flT && !!r && !!r.day && r.day < todayD && flT < dayEnd(r.day); };
    var upTo = flT ? '<small class="muted">（链上数到 ' + tm(flT) + "）</small>" : "";
    var ap = function (v) { return "≈ " + fm(v, 0) + " DAI"; }, estTag = '<em class="ptn-est">估</em>';
    var arrow = function (t, y) { if (!(y > 0)) return ""; var d = Math.round((t - y) / y * 100); return d === 0 ? "，和前天差不多" : '，比前天 <i class="' + (d > 0 ? "up" : "down") + '">' + (d > 0 ? "↑" : "↓") + Math.abs(d) + "%</i>"; };
    var payCntTxt = function (P, isMulti) {
      if (!P) return "";
      var totN = CK.reduce(function (s, k) { return s + (P.cnt[k] || 0); }, 0);
      var uTxt = P.payersN > 0 ? (isMulti ? "累计 " + fm(P.payersN, 0) + " 人次" : fm(P.payersN, 0) + " 人付费") : "";
      return (uTxt ? uTxt + " · " : "") + fm(totN, 0) + " 笔";
    };
    // 按单日/单周期项目收入从高到低生成动态排名表与榜首摘要
    var rankedKeysOf = function (v, P) {
      if (!v) return [];
      return CK.filter(function (k) { return (v[k] || 0) > 0.005; })
        .sort(function (a, b) { return (v[b] || 0) - (v[a] || 0) || ((P && P.cnt && P.cnt[b]) || 0) - ((P && P.cnt && P.cnt[a]) || 0); });
    };
    var rankMapOf = function (v, P) {
      var m = {};
      rankedKeysOf(v, P).forEach(function (k, i) { m[k] = i + 1; });
      return m;
    };
    var topBannerOf = function (v, P, lbl) {
      var ks = rankedKeysOf(v, P);
      if (!ks.length) return "";
      var tot = ks.reduce(function (s, k) { return s + Math.max(0, v[k] || 0); }, 0);
      var k1 = ks[0], p1 = tot > 0 ? Math.round((v[k1] || 0) / tot * 100) : 0;
      var txt = "🏆 " + lbl + "创收榜首：<b>" + CN[k1] + "</b>（" + ap(v[k1]) + "，占 " + p1 + "%）";
      if (ks[1]) {
        var k2 = ks[1], p2 = tot > 0 ? Math.round((v[k2] || 0) / tot * 100) : 0;
        txt += " · 第 2 名：<b>" + CN[k2] + "</b>（" + ap(v[k2]) + "，" + p2 + "%）";
      }
      return '<p class="ptn-hero-top">' + txt + "</p>";
    };
    var heroTop = topBannerOf(DV[0], PS7[0], "今日") || (DV[1] ? topBannerOf(DV[1], PS7[1], "昨日") : "");
    var hero = '<div class="ptn-hero"><small>今天到现在的净营收（含 LP 拼车 541 平台 10%，已扣转进奖池，各种币折成 DAI）</small><b class="big">' + (DV[0] ? ap(DV[0].all) : "—") + "</b>" + (DV[0] ? upTo : "") +
      heroTop +
      (PS7[0] ? '<p class="ptn-hp">👥 今日付费：<b>' + payCntTxt(PS7[0], false) + "</b>" + (PS7[0].lpmEntries > 0 ? " · 🤝 拼车结息 " + PS7[0].cnt.lpm + " 轮（" + PS7[0].lpmEntries + " 份）" : "") + "</p>" : "") +
      "<p>昨天全天 <b>" + (DV[1] ? ap(DV[1].all) : "—") + "</b>" + (PS7[1] ? "（" + payCntTxt(PS7[1], false) + "）" : "") + (DV[1] && partOf(w7[1]) ? '<small class="muted">（还没数完，数到 ' + tm(flT) + "）</small>" : DV[1] && DV[2] ? arrow(DV[1].all, DV[2].all) : "") + "</p>" +
      "<p>近 " + (W.k || 7) + " 天 <b>" + (W.k ? ap(W.all) : "—") + "</b>" + (W30.k > W.k ? " · 近 " + W30.k + " 天 <b>" + ap(W30.all) + "</b>" : "") + "</p>" +
      (W.miss > 0.5 ? '<p class="muted">另有 ' + fm(W.miss, 0) + " LGNS 还没有成交价，没折进去</p>" : "") +
      (W.missG > 0.0000005 ? '<p class="muted">另有 ' + fm(W.missG, 6) + " gLGNS 还没有成交价，没折进去</p>" : "") + "</div>";
    var bars = function (k) {
      var a = w7.map(function (r) { return r[k] || 0; }), mx = Math.max.apply(null, a.concat([1]));
      return '<div class="ptn-bars">' + a.map(function (v, i) { return "<i" + (i === 0 ? ' class="now"' : "") + ' style="height:' + Math.max(4, Math.round(v / mx * 100)) + '%" title="' + dayCn(w7[i].day) + " " + fm(v, 0) + '"></i>'; }).reverse().join("") + "</div>";
    };
    // 钱从哪来：优先按「今日当日收入」实时动态排名；今日刚过零点暂 0 时自动回退昨日 / 近 7 天并标明周期
    var shSrc = (DV[0] && rankedKeysOf(DV[0], PS7[0]).length) ? { v: DV[0], p: PS7[0], lbl: "今日实时排名" }
      : (DV[1] && rankedKeysOf(DV[1], PS7[1]).length) ? { v: DV[1], p: PS7[1], lbl: "昨日排名（今日暂 0）" }
      : { v: W, p: SUM, lbl: "近 " + (W.k || 7) + " 天收入" };
    var shareKs = rankedKeysOf(shSrc.v, shSrc.p);
    var shareTot = shareKs.reduce(function (t, k) { return t + Math.max(0, shSrc.v[k] || 0); }, 0);
    var share = shareTot > 0 ? '<div class="ptn-share">' + shareKs.map(function (k) { var p = Math.max(0, shSrc.v[k]) / shareTot * 100; return p >= 0.5 ? '<i class="s-' + k + '" style="' + scs(k) + "width:" + p.toFixed(1) + '%"></i>' : ""; }).join("") + '</div><div class="ptn-lg">' +
      shareKs.slice(0, 6).map(function (k, idx) { var pc = Math.max(0, shSrc.v[k]) / shareTot * 100; return '<span><i class="s-' + k + '"' + (SC[k] ? ' style="' + scs(k) + '"' : "") + "></i>" + (idx < 3 ? ["🥇", "🥈", "🥉"][idx] + " " : "") + SHORT_CN[k] + " <b>" + (pc > 0 && pc < 1 ? "&lt;1" : Math.round(pc)) + "%</b></span>"; }).join("") + "</div>" : '<p class="muted">正在从链上补</p>';
    var cards = '<div class="ptn-c3"><div class="ptn-c"><small>钱从哪来（' + shSrc.lbl + "）</small>" + share + "</div>" +
      '<div class="ptn-c"><small>生意大不大 · OTC 成交额</small><b>' + fm(d0.fillDai, 0) + " <span>DAI 今天</span></b>" + bars("fillDai") + "<small>昨天 " + fm(d1.fillDai, 0) + "</small></div>" +
      '<div class="ptn-c"><small>人多不多 · 来访人数（每个浏览器每天算一次）</small><b>' + fm(d0.v1, 0) + " <span>人 今天</span></b>" + bars("v1") + "<small>昨天 " + fm(d1.v1, 0) + " 人</small></div></div>";
    var row = function (lab, val) { return "<p><span>" + lab + "</span><span>" + val + "</span></p>"; };
    var anyTk = function (o) { return TK.some(function (t) { return Math.abs(o[t] || 0) > 0; }); };
    var pure = function (c) { return !(Math.abs(c.ail || 0) >= 0.00005 || Math.abs(c.lgns || 0) >= 0.5 || Math.abs(c.glgns || 0) >= 0.0000005 || Math.abs(c.usdt || 0) >= 0.005); };
    var nn = function (x) { return fm(x, Math.abs(x) >= 100 ? 0 : 2); };
    var amt = function (c, val, neg) { return pure(c) ? (neg ? "− " : "") + "<b>" + nn(c.dai || 0) + "</b> DAI" : "≈ " + (neg ? "− " : "") + "<b>" + nn(val || 0) + "</b> DAI"; };
    var real = function (c) { return pure(c) ? "" : "<small>真实收到 " + tk(c).replace(/<\/?b>/g, "") + "</small>"; };
    var sb = function (lab, c, val, neg, meta) { return '<p class="ptn-sb"><span>' + lab + (meta ? ' <em class="ptn-sm">' + meta + "</em>" : "") + "</span><span>" + amt(c, val, neg) + real(c) + "</span></p>"; };
    var big = function (rest, all) { return Math.abs(rest) > Math.max(0.05, Math.abs(all || 0) * 0.005); };
    var subRows = function (P, v, grp, order, names) {
      var list = [], got = 0;
      order.forEach(function (m) {
        var k = grp + ":" + m, c = P.sub[k];
        if (c && anyTk(c)) {
          var val = v.sub[k] || 0;
          var meta = (c.un ? c.un + " 人 · " : "") + (c.n ? c.n + " 笔" : "");
          list.push({ val: val, n: c.n || 0, html: sb(names[m], c, val, 0, meta) });
          got += val;
        }
      });
      list.sort(function (a, b) { return b.val - a.val || b.n - a.n; });
      var h = list.map(function (x) { return x.html; }).join("");
      if (grp === "otc" && P.otcSwapN > 0) {
        h += '<p class="ptn-sb"><span>↳ 其中经「⚡ OTC 闪兑 / 一键扫单」</span><span>' + (P.otcSwapU ? P.otcSwapU + " 人 · " : "") + P.otcSwapN + " 笔</span></p>";
      }
      if (h && big((v[grp] || 0) - got, v[grp])) h += '<p class="ptn-sb"><span>细分还在补的</span><span>≈ <b>' + nn((v[grp] || 0) - got) + "</b> DAI</span></p>";
      return h;
    };
    var aggSubRows = function (P) {
      var list = [];
      AGO.forEach(function (ck) {
        var b = P.aggBy[ck];
        if (b && (b.n > 0 || b.usd > 0)) {
          var tStr = tokMapStr(b.tok);
          list.push({ usd: b.usd || 0, n: b.n || 0, html: '<p class="ptn-sb"><span>' + AGN[ck] + ' <em class="ptn-sm">' + (b.u ? b.u + " 人 · " : "") + b.n + " 笔</em></span><span>≈ <b>" + nn(b.usd) + "</b> DAI" + (tStr ? "<small>" + esc(tStr) + "</small>" : "") + "</span></p>" });
        }
      });
      list.sort(function (a, b) { return b.usd - a.usd || b.n - a.n; });
      return list.map(function (x) { return x.html; }).join("");
    };
    var whoMeta = function (u, n, unit, multi) {
      var a = [];
      if (u > 0) a.push(fm(u, 0) + (multi ? " 人次" : " 人"));
      if (n > 0) a.push(fm(n, 0) + " " + (unit || "笔"));
      return a.join(" · ");
    };
    var lpmSubRows = function (P, v) {
      var list = P.lpmRounds || [];
      if (!list.length) return "";
      var ailPx = (v && v.px && v.px.ail) || PXN.ail || 0;
      var poolNm = function (rd) {
        var ps = (rd.pools && rd.pools.length) ? rd.pools : (rd.poolId ? [rd.poolId] : []);
        if (!ps.length) return "LP 拼车";
        return ps.map(function (x) { return x === "lgns" ? "LGNS 池" : x === "glgns" ? "gLGNS 池" : x === "all" ? "双池" : x; }).join(" + ");
      };
      return list.slice(0, 8).map(function (rd) {
        var daiEq = ailPx > 0 ? rd.ail * ailPx : 0;
        var txOk = rd.tx && /^0x[0-9a-fA-F]{64}$/.test(rd.tx);
        var meta = poolNm(rd) + (rd.entries ? " · " + rd.entries + " 份分红" : "") + (rd.resynced ? " · 已校准" : "");
        return '<p class="ptn-sb"><span>↳ ' + esc(rd.id) + ' <em class="ptn-sm">' + esc(meta) + "</em>" + (txOk ? ' <a href="#/scan/' + esc(rd.tx) + '">查链 ›</a>' : "") + "</span><span>≈ <b>" + nn(daiEq) + "</b> DAI<small>净留存 " + fm(rd.ail, 4) + " AiLGNS" + (rd.recoupAil > 0.00005 ? " · 另回收涡轮 " + fm(rd.recoupAil, 4) : "") + "</small></span></p>";
      }).join("");
    };
    // 🏆 核心模块：项目收入排行榜（按所选日期/周期的当日净收入动态排名，对比前一日名次升降与环比变化，默认直接展开）
    var featureBoard = function (P, v, isMulti, prevP, prevV, prevLbl) {
      if (!P || !v) return '<p class="muted">该周期链上数据正在补扫，请稍后刷新查看。</p>';
      var tot = CK.reduce(function (t, k) { return t + Math.max(0, v[k] || 0); }, 0);
      var prevRanks = (!isMulti && prevV) ? rankMapOf(prevV, prevP) : null;
      var rowsF = [];
      var rkTag = function (i, val) { return val > 0 ? (i < 3 ? ["🥇", "🥈", "🥉"][i] : "#" + (i + 1)) + " " : ""; };
      var rkMoveTag = function (k, curRank, val) {
        if (!prevRanks || !(val > 0.005)) return "";
        var pr = prevRanks[k];
        if (!pr) return ' <em class="ptn-rk-mv new">🆕 新上榜</em>';
        if (curRank < pr) return ' <em class="ptn-rk-mv up">🔺 升' + (pr - curRank) + "</em>";
        if (curRank > pr) return ' <em class="ptn-rk-mv dn">🔻 降' + (curRank - pr) + "</em>";
        return ' <em class="ptn-rk-mv same">— 持平</em>';
      };
      var valDiffTxt = function (k, val) {
        if (isMulti || !prevV) return "";
        var pv = prevV[k] || 0;
        var lb = prevLbl || "昨";
        if (!(pv > 0.005)) return val > 0.005 ? "较" + lb + "新增" : "";
        var d = Math.round((val - pv) / pv * 100);
        if (d === 0) return "较" + lb + "持平";
        return "较" + lb + ' <i class="' + (d > 0 ? "up" : "down") + '">' + (d > 0 ? "↑" : "↓") + Math.abs(d) + "%</i>";
      };
      var pushF = function (k, lab, u, n, unit, subTxt, extraHtml, uCustom) {
        var c = P[k], val = v[k] || 0, has = anyTk(c) || n > 0;
        if (!has) return;
        var p = tot > 0 && val > 0 ? val / tot * 100 : 0;
        var realTxt = k === "agg" ? (tokMapStr(P.aggTok) ? "收到 " + esc(tokMapStr(P.aggTok)) : "") : real(c).replace(/<\/?small>/g, "");
        rowsF.push({
          k: k, val: val, n: n || 0,
          render: function (idx) {
            var mv = rkMoveTag(k, idx + 1, val);
            var vd = valDiffTxt(k, val);
            var subLeft = [subTxt, vd].filter(Boolean).join(" · ");
            var uCell = uCustom ? uCustom : (u > 0 ? "<b>" + fm(u, 0) + "</b> " + (isMulti ? "人次" : "人") : '<span class="muted">—</span>');
            return '<div class="ptn-fr' + (idx === 0 && val > 0 ? " is-top1" : "") + '">' +
              '<div class="ptn-fr-top">' +
                '<span class="ptn-fr-n"><i class="s-' + k + '" style="' + scs(k) + '"></i><b>' + rkTag(idx, val) + lab + '</b>' + (p ? ' <em class="ptn-pc">' + (p < 1 ? "&lt;1" : Math.round(p)) + "%</em>" : "") + mv + "</span>" +
                '<span class="ptn-fr-u">' + uCell + "</span>" +
                '<span class="ptn-fr-c">' + (n > 0 ? fm(n, 0) + " " + (unit || "笔") : "—") + "</span>" +
                '<span class="ptn-fr-v">' + (k === "agg" ? "≈ <b>" + nn(val) + "</b> DAI" : amt(c, val)) + "</span>" +
              "</div>" +
              (p ? '<div class="ptn-br"><i class="s-' + k + '" style="' + scs(k) + "width:" + Math.max(1, p).toFixed(1) + '%"></i></div>' : "") +
              (subLeft || realTxt ? '<div class="ptn-fr-sub">' + (subLeft ? "<span>" + subLeft + "</span>" : "") + (realTxt ? "<span>" + realTxt + "</span>" : "") + "</div>" : "") +
              (extraHtml || "") +
            "</div>";
          }
        });
      };
      var aggCoinLine = function (wantKind) {
        var arr = Object.keys(P.aggCoins || {}).map(function (k) { return P.aggCoins[k]; })
          .filter(function (c) { return wantKind === "stocks" ? c.kind === "stocks" : c.kind !== "stocks"; })
          .sort(function (a, b) { return (b.volUsd || 0) - (a.volUsd || 0) || b.n - a.n; });
        if (!arr.length) return "";
        return '<p class="ptn-sb"><span>↳ 闪兑币种：' + arr.slice(0, 6).map(function (c) {
          return '<b>' + esc(c.sym) + "</b>(" + c.n + "笔" + (c.volUsd > 0 ? " $" + fm(c.volUsd, 0) : "") + ")";
        }).join(" · ") + (arr.length > 6 ? " 等 " + arr.length + " 种" : "") + '</span><span><a href="#/partner/swap">看全部 ›</a></span></p>';
      };
      pushF("otc", "OTC 交易手续费（含 OTC 闪兑）", P.usr.otc, P.cnt.otc, "笔", P.otcSwapN ? "含 OTC 闪兑/扫单 " + P.otcSwapN + " 笔" : "全站盘口 + 闪兑", subRows(P, v, "otc", MKO, MKN));
      var cnhSubTxt = P.cnhVol > 0
        ? ("已结汇客户本金 $" + fm(P.cnhVol, 0) + (P.cnhCnh > 0 ? "（实付 ¥" + fm(P.cnhCnh, 0) + "）" : "") + "，本金不计营收，仅计 1.7% 平台净服务费")
        : "仅计已完结单 1.7% 平台净服务费（客户本金不计入营收）";
      pushF("cnh", "💴 合规出金（1.7%净费）", P.usr.cnh, P.cnt.cnh, "笔", cnhSubTxt, "");
      var lpmSubTxt = "541 分账平台 10% 净留存" + (P.lpmRecoup > 0.00005 ? "（另回收涡轮成本 " + fm(P.lpmRecoup, 4) + " AiLGNS，未计入净营收）" : "");
      pushF("lpm", "🤝 LP 拼车（541 平台 10%）", 0, P.cnt.lpm, "轮", lpmSubTxt, lpmSubRows(P, v), P.lpmEntries > 0 ? "<b>" + fm(P.lpmEntries, 0) + "</b> 份" : '<span class="muted">—</span>');
      pushF("agg", "🚀 多链聚合闪兑（0.3%）", P.usr.agg, P.cnt.agg, "笔", "Anubis · Base · BSC · 以太坊 · Arbitrum · Polygon", aggSubRows(P) + aggCoinLine("coins"));
      pushF("stocks", "📈 美股闪兑（Anubis 0.3%）", P.usr.stocks, P.cnt.stocks, "笔", "15 只 Ondo 链上美股", aggCoinLine("stocks"));
      var nmNote = [];
      if (P.fastN > 0 || P.fastDai > 0) nmNote.push("含极速预言家 " + (P.fastU ? P.fastU + " 人 " : "") + P.fastN + " 笔 " + nn(P.fastDai) + " DAI");
      if (P.pinN > 0) nmNote.push("含域名置顶 " + P.pinU + " 人 " + P.pinN + " 笔 " + nn(P.pinDai) + " DAI");
      if (anyTk(P.pool)) nmNote.push("已扣转奖池 ≈ " + nn(v.pool) + " DAI");
      pushF("nm", "🌐 域名（注册 / 续费 / 预言家 / 市场）", P.usr.nm, P.cnt.nm, "个", nmNote.join(" · "), "");
      pushF("loan", "🏦 借贷手续费", P.usr.loan, P.cnt.loan, "笔", "AiLGNS / LGNS / gLGNS 借贷", subRows(P, v, "loan", LKO, LKN));
      pushF("mem", "👑 VIP 会员费", P.usr.mem, P.cnt.mem, "笔", P.usd > 0 ? "锁定美元合计 $" + fm(P.usd, 0) : "", "");
      pushF("ddz", "🃏 斗地主抽水（净赢 2%）", P.usr.ddz, P.cnt.ddz, "局", "Anubis 真币托管牌局", "");
      pushF("arc", "🎮 乐园币充值（AI 小游戏）", P.usr.arc, P.cnt.arc, "笔", "小游戏道具/复活充值", "");
      var cardSub = [];
      if (P.cardBy.mj) cardSub.push("麻将 " + P.cardBy.mj.cards + " 张（" + P.cardBy.mj.u + " 人）");
      if (P.cardBy.gd) cardSub.push("掼蛋 " + P.cardBy.gd.cards + " 张（" + P.cardBy.gd.u + " 人）");
      pushF("card", "🀄 麻将 / 🂡 掼蛋房卡", P.usr.card, P.cnt.card, "笔", cardSub.join(" · ") || "1 DAI / 张", "");
      pushF("gale", "⚡ 秒到跨链服务费（0.3%）", P.usr.gale, P.cnt.gale, "笔", "GaleBridge 秒到出链", "");
      pushF("pix", "🎨 LGNS 像素墙", P.usr.pix, P.cnt.pix, "笔", "像素墙合约收入", "");
      pushF("oth", "其它外部直转", P.usr.oth, P.cnt.oth, "笔", "其余未归类外部钱包直接转入", "");
      rowsF.sort(function (a, b) { return b.val - a.val || b.n - a.n; });
      var activeKs = {}; rowsF.forEach(function (x) { activeKs[x.k] = 1; });
      var zeroNames = CK.filter(function (k) { return !activeKs[k]; }).map(function (k) { return CN[k]; });
      var lpmCumBar = j.lpmTotal && j.lpmTotal.earnedAil > 0
        ? '<div class="ptn-fnote lpm">🤝 <b>LP 拼车累计平台净留存</b>：<b>' + fm(j.lpmTotal.earnedAil, 4) + " AiLGNS</b>" + (PXN.ail > 0 ? "（按现价 ≈ <b>" + fm(j.lpmTotal.earnedAil * PXN.ail, 0) + " DAI</b>）" : "") + " · 共 " + j.lpmTotal.settlesN + " 轮结息" + (j.lpmTotal.recoupedAil > 0 ? " · 另累计回收涡轮成本 " + fm(j.lpmTotal.recoupedAil, 4) + " AiLGNS" : "") + "（存放在官方撮合专户 <code>0x5b49…8389</code>，划回主钱包不重复计算）</div>"
        : "";
      var cnhLiveBar = j.cnhLive && j.cnhLive.inFlightN > 0
        ? '<div class="ptn-fnote">💴 <b>合规出金在途未完结</b>：<b>' + j.cnhLive.inFlightN + " 笔</b> · 客户过账本金 <b>$" + fm(j.cnhLive.inFlightVolUsd || j.cnhLive.inFlightDai, 2) + "</b>（本金已从营收剔除；银行打款完成后将计入 1.7% 净费 ≈ <b>" + fm(j.cnhLive.inFlightFeeUsd, 2) + " DAI</b>）</div>"
        : "";
      var covBar = P.covN > 0 ? '<div class="ptn-fnote cov">🛡 <b>互助保障池（独立资金池，未混入上方主钱包净营收）</b>：' + P.covU + " 人投保 · " + P.covN + " 笔 · 共收保费 <b>" + nn(P.covDai) + " DAI</b>（其中 10% 运营费 ≈ <b>" + nn(P.covOps) + " DAI</b>）</div>" : "";
      var recentTx = P.txs && P.txs.length ? '<details class="ptn-ahist"><summary>⚡ 查看最近 ' + P.txs.length + ' 笔聚合/美股闪兑实单（链上核验）</summary>' + P.txs.slice(0, 15).map(function (t) {
        var exp = t.chain === "base" ? "https://basescan.org/tx/" + t.tx : t.chain === "bsc" ? "https://bscscan.com/tx/" + t.tx : t.chain === "arbitrum" ? "https://arbiscan.io/tx/" + t.tx : t.chain === "polygon" ? "https://polygonscan.com/tx/" + t.tx : t.chain === "ethereum" ? "https://etherscan.io/tx/" + t.tx : "#/scan/" + t.tx;
        var ext = t.chain !== "anubis";
        var sideTag = t.side === "buy" ? '<i class="sr-b buy">买</i> ' : t.side === "sell" ? '<i class="sr-b sell">卖</i> ' : "";
        var pairStr = (t.inSym && t.outSym) ? (fm(t.inAmt, t.inAmt >= 100 ? 1 : 4) + " " + esc(t.inSym) + " → " + fm(t.outAmt, t.outAmt >= 100 ? 1 : 4) + " " + esc(t.outSym)) : (t.assetSym ? esc(t.assetSym) : "");
        return '<div><b>' + tm(t.t) + "</b> · " + esc((t.chain || "").toUpperCase()) + " · " + sideTag + (pairStr ? "<b>" + pairStr + "</b>" : (t.kind === "stocks" ? "美股" : "聚合")) +
          (t.volUsd > 0 ? " · 额 $" + fm(t.volUsd, 2) : "") + " · <code>" + esc((t.payer || "").slice(0, 6) + "…" + (t.payer || "").slice(-4)) + "</code> · 费 <b>" + fm(t.amt, 4) + " " + esc(t.sym) + "</b>（≈$" + fm(t.usd, 2) + '）<a href="' + exp + '"' + (ext ? ' target="_blank" rel="noopener"' : "") + ">查链 ›</a></div>";
      }).join("") + "</details>" : "";
      var swapDeepCta = '<div class="sr-cta-bar"><div><b>⚡ 闪兑币种明细报表（聚合 · 美股 · OTC 闪兑全通道）</b><small>查看客户具体闪兑了哪些币种、买卖方向、成交额、各链/路由占比、活跃大户与逐笔实单</small></div><a class="nm-go" href="#/partner/swap">进入闪兑报表 ›</a></div>';
      return '<div class="ptn-fsum"><span>合计净营收 <b>' + ap(v.all) + '</b></span><span>' + payCntTxt(P, isMulti) + " · 有收入项目 <b>" + rowsF.length + "</b> / " + CK.length + " 个</span></div>" +
        '<div class="ptn-fh"><span>项目排名（按当日/周期净营收动态排序）</span><span>人数/份数</span><span>笔/轮</span><span>净营收</span></div>' +
        (rowsF.length ? rowsF.map(function (x, i) { return x.render(i); }).join("") : '<p class="muted" style="padding:10px">该时段暂无付费进账</p>') +
        (zeroNames.length ? '<p class="ptn-fnote">该时段 0 进账（可重点优化）：' + zeroNames.join("、") + "</p>" : "") +
        lpmCumBar + cnhLiveBar + covBar + recentTx + swapDeepCta;
    };
    var detail = function (P, o, fills, nmN, extra, allLab, v, isMulti) {
      if (!P || !v) return '<div class="ptn-dd">' + row("收入", "正在从链上补") + extra + "</div>";
      var tot = CK.reduce(function (t, k) { return t + Math.max(0, v[k] || 0); }, 0), zero = [], items = [];
      var rkTag = function (i, val) { return val > 0 ? (i < 3 ? ["🥇", "🥈", "🥉"][i] : "#" + (i + 1)) + " " : ""; };
      var G = function (k, lab, note, subs, keep) {
        var c = P[k], val = v[k] || 0, cnt = P.cnt[k] || 0;
        if (!keep && !anyTk(c) && !(cnt > 0)) { zero.push(lab); return; }
        var p = tot > 0 && val > 0 ? val / tot * 100 : 0;
        var wm = k === "lpm"
          ? [(P.lpmEntries ? fm(P.lpmEntries, 0) + " 份分红" : ""), (cnt ? fm(cnt, 0) + " 轮结息" : "")].filter(Boolean).join(" · ")
          : whoMeta(P.usr[k] || 0, cnt, k === "ddz" ? "局" : k === "nm" ? "个" : "笔", isMulti);
        var fullNote = [wm, note].filter(Boolean).join(" · ");
        items.push({
          k: k, val: val, cnt: cnt,
          render: function (idx) {
            return '<p class="ptn-g"><span>' + rkTag(idx, val) + lab + (p ? ' <i class="ptn-pc">' + (p < 1 ? "&lt;1" : Math.round(p)) + "%</i>" : "") + "</span><span>" + amt(c, val) + real(c) + (fullNote ? "<small>" + fullNote + "</small>" : "") + "</span></p>" +
              (p ? '<div class="ptn-br"><i class="s-' + k + '" style="' + scs(k) + "width:" + Math.max(1, p).toFixed(1) + '%"></i></div>' : "") + (subs || "");
          }
        });
      };
      var nmSub = "";
      if (anyTk(P.pool) || P.fastN > 0 || P.pinN > 0) {
        var pd = P.sub["pool:daily"], pf = P.sub["pool:fast"], got = 0;
        nmSub = sb("收进来的（注册 + 续费 + 域名市场 + 置顶）", P.nmIn, v.nmIn);
        if (P.fastN > 0 || P.fastDai > 0) nmSub += '<p class="ptn-sb"><span>↳ 其中极速预言家购票</span><span>' + (P.fastU ? P.fastU + " 人 · " : "") + P.fastN + " 笔 · " + nn(P.fastDai) + " DAI</span></p>";
        if (P.pinN > 0) nmSub += '<p class="ptn-sb"><span>↳ 其中域名付费置顶</span><span>' + P.pinU + " 人 · " + P.pinN + " 笔 · " + nn(P.pinDai) + " DAI</span></p>";
        if (pd && anyTk(pd)) { nmSub += sb("转给每日预言家奖池", pd, v.sub["pool:daily"], 1); got += v.sub["pool:daily"] || 0; }
        if (pf && anyTk(pf)) { nmSub += sb("转给极速资金池", pf, v.sub["pool:fast"], 1); got += v.sub["pool:fast"] || 0; }
        if (anyTk(P.pool) && !got) nmSub += sb("转给奖池（每日 + 极速）", P.pool, v.pool, 1);
        else if (anyTk(P.pool) && big((v.pool || 0) - got, v.pool)) nmSub += '<p class="ptn-sb"><span>转给奖池（哪个池还在补）</span><span>≈ − <b>' + nn((v.pool || 0) - got) + "</b> DAI</span></p>";
      }
      G("otc", "OTC 手续费", "", subRows(P, v, "otc", MKO, MKN));
      G("cnh", "💴 合规出金（1.7%净费）", P.cnhVol > 0 ? ("已结汇本金 $" + fm(P.cnhVol, 0) + " 不计营收") : "仅计平台净服务费");
      G("lpm", "🤝 LP 拼车（541 平台 10%）", P.lpmRecoup > 0.00005 ? "另回收涡轮 " + fm(P.lpmRecoup, 4) + " AiLGNS" : "", lpmSubRows(P, v));
      G("agg", "🚀 聚合闪兑", tokMapStr(P.aggTok), aggSubRows(P));
      G("stocks", "📈 美股闪兑", "Anubis 15 只美股");
      G("loan", "🏦 借贷手续费", "", subRows(P, v, "loan", LKO, LKN));
      G("ddz", "🃏 斗地主抽水", "净赢 2%");
      G("nm", "🌐 域名", anyTk(P.pool) ? "已减转奖池" : "", nmSub);
      G("mem", "👑 会员费", P.usd ? "合 $" + fm(P.usd, 0) : "");
      G("arc", "🎮 乐园币充值", "AI 小游戏");
      G("card", "🀄 麻将 / 掼蛋房卡", "");
      G("gale", "⚡ 秒到跨链费", "0.3%");
      G("pix", "🎨 像素墙", "");
      G("oth", "其它直转", "未归类外部转入");
      items.sort(function (a, b) { return b.val - a.val || b.cnt - a.cnt; });
      var h = items.map(function (x, i) { return x.render(i); }).join("");
      return '<div class="ptn-dd">' + (items.length ? '<div class="ptn-dd-rk">🏆 按当日净营收从高到低排名（共 ' + items.length + " 个项目创收）</div>" : "") + h +
        (P.covN > 0 ? '<p class="ptn-z">🛡 独立互助保障池：' + P.covU + " 人投保 · " + P.covN + " 笔 · 保费 " + nn(P.covDai) + " DAI（其中 10% 运营费 " + nn(P.covOps) + " DAI，未混入主钱包净营收）</p>" : "") +
        (zero.length ? '<p class="ptn-z">没进账的：' + zero.join("、") + "</p>" : "") +
        (anyTk(P.own) ? '<p class="ptn-z">不算收入：站长自己转进来的本金 ' + tk(P.own).replace(/<\/?b>/g, "") + "（" + P.ownN + " 笔）</p>" : "") +
        (anyTk(P.cnhPrin) ? '<p class="ptn-z">不算收入：CNH 合规出金客户通道本金 ' + tk(P.cnhPrin).replace(/<\/?b>/g, "") + "（" + P.cnhPrinN + " 笔，已自动剔除，仅将完结单 1.7% 服务费计入上方净营收）</p>" : "") +
        '<p class="ptn-g ptn-tt"><span>' + (allLab || "当天净营收合计") + '</span><span>' + amt(P.all, v.all) + real(P.all) + "<small>" + payCntTxt(P, isMulti) + " · 已扣转进奖池，不是钱包余额</small></span></p>" +
        (o ? row("折算用的价", "1 AiLGNS ≈ " + fm(o.px.ail, 0) + " DAI" + (o.px.lgns ? " · 1 LGNS ≈ " + fm(o.px.lgns, 4) + " DAI" : " · LGNS 暂无成交价") + (anyTk({ glgns: P.all.glgns }) ? (o.px.glgns ? " · 1 gLGNS ≈ " + fm(o.px.glgns, 0) + " DAI" + (o.ge ? "（按后来的价估）" : "") : " · gLGNS 暂无成交价") : "") + "<small>" + (o.est ? "没存到当天的价，按后来的价估算" : "当天 OTC 最后一笔成交价") + "</small>") : "") +
        extra + "</div>";
    };
    var pkOf = function (r, i) { return r.pk || (i === 0 && j.traffic ? j.traffic.peak : 0) || 0; };
    var topBadgeOf = function (o, P) {
      var ks = rankedKeysOf(o, P);
      if (!ks.length || !(o.all > 0)) return "";
      var k1 = ks[0], tot = ks.reduce(function (s, k) { return s + Math.max(0, o[k] || 0); }, 0);
      var pc = tot > 0 ? Math.round((o[k1] || 0) / tot * 100) : 0;
      return '<small class="ptn-day-top">🥇 ' + SHORT_CN[k1] + (pc > 0 ? " " + pc + "%" : "") + "</small>";
    };
    var renderDayList = function (daysArr, psArr, dvArr, sumP, sumV, sumLabel) {
      return '<div class="ptn-l"><div class="ptn-lh ptn-lh5"><span>日期 · 榜首</span><span>净营收 ≈DAI</span><span>付费人数</span><span>OTC 成交</span><span>来访</span></div>' +
        daysArr.map(function (r, i) {
          var o = dvArr[i], P = psArr[i], wk = r.day ? "周" + "日一二三四五六".charAt(new Date(r.day + "T00:00:00Z").getUTCDay()) : "", pk = pkOf(r, i);
          var isToday = r.day === todayD, pt = partOf(r);
          var part = o && flT && (isToday || pt) ? row("链上数到", tm(flT) + "<small>" + (isToday ? "之后的还没算进来，面板约 5 分钟重算一次" : "这天还没数完，过一会儿会补齐") + "</small>") : "";
          var pNum = P && P.payersN ? P.payersN + " 人" : (r.takersN ? r.takersN + " 人" : "—");
          return '<details class="ptn-day' + (i === 0 ? " now" : "") + '"><summary class="ptn-lh5"><span class="ptn-day-d">' + (i === 0 ? "今天 " : i === 1 ? "昨天 " : "") + dayCn(r.day) + (i > 1 ? " <small>" + wk + "</small>" : "") + topBadgeOf(o, P) + '</span><span class="m">' + (o ? fm(o.all, 0) + (o.est ? estTag : "") + (pt ? "…" : "") : "—") + "</span><span>" + pNum + "</span><span>" + fm(r.fillDai, 0) + "</span><span>" + fm(r.v1, 0) + "</span></summary>" +
            detail(P, o, r.fills, r.nmN, part + row("来访", fm(r.v, 0) + " 次打开 · App 装机 " + (r.an || 0) + " 台" + (pk ? " · 在线峰值 " + pk + " 人" : "")), "", o, false) + "</details>";
        }).join("") +
        '<details class="ptn-day sum"><summary class="ptn-lh5"><span class="ptn-day-d">' + sumLabel + (sumP.k && sumP.k < daysArr.length ? " <small>有数 " + sumP.k + " 天</small>" : "") + topBadgeOf(sumV, sumP) + '</span><span class="m">' + (sumV.k ? fm(sumV.all, 0) + (sumV.est ? estTag : "") : "—") + "</span><span>" + (sumP.payersN ? fm(sumP.payersN, 0) + " 人次" : "—") + "</span><span>" + fm(sumOf(daysArr, "fillDai"), 0) + "</span><span>" + fm(sumOf(daysArr, "v1"), 0) + "</span></summary>" +
        detail(sumP.k ? sumP : null, null, sumOf(daysArr, "fills"), sumOf(daysArr, "nmN"), row("来访", fm(sumOf(daysArr, "v"), 0) + " 次打开 · App 装机 " + sumOf(daysArr, "an") + " 台 · 在线最高 " + daysArr.reduce(function (m, r, i) { return Math.max(m, pkOf(r, i)); }, 0) + " 人"), sumLabel + "净营收合计", sumV, true) + "</details></div>";
    };
    var revSumHtml = function (P, v, isMulti, lbl) {
      var ks = rankedKeysOf(v, P);
      var topS = ks.length ? " · 🥇 " + SHORT_CN[ks[0]] : "";
      return esc(lbl) + " <b>" + (v ? ap(v.all) : "—") + "</b>" + topS + (P ? " · " + payCntTxt(P, isMulti) : "");
    };
    var revTabs = '<details class="ptn-fbox ptn-fdet" id="ptn-fdet" open>' +
      '<summary class="ptn-fdet-sum">' +
        '<span class="ptn-fdet-l"><b class="ptn-fdet-t">🏆 项目收入排行榜（按当日营收动态排名）</b><span class="ptn-fdet-meta" id="ptn-fdet-meta">' + revSumHtml(PS7[0], DV[0], false, "今天") + "</span></span>" +
        '<span class="ptn-fdet-btn"><span class="ptn-fdet-o">展开排行</span><span class="ptn-fdet-c">收起排行</span><i class="ptn-fdet-chv" aria-hidden="true">▾</i></span>' +
      "</summary>" +
      '<div class="ptn-fdet-bd">' +
        '<div class="ptn-fhd" style="margin:6px 0 8px"><span class="muted" style="font-size:12px">按所选日期的净收入自动重排，对比前一日名次升降</span>' +
        '<div class="ptn-tabs" id="ptn-rtabs">' +
        '<button type="button" data-p="d0" class="on">今天</button>' +
        '<button type="button" data-p="d1">昨天</button>' +
        (allRows.length > 2 ? '<button type="button" data-p="d2">前天</button>' : "") +
        '<button type="button" data-p="w7">近 7 天</button>' +
        (w30.length > 7 ? '<button type="button" data-p="w30">近 ' + w30.length + " 天</button>" : "") +
        "</div></div>" +
        '<div id="ptn-fbody">' + featureBoard(PS7[0], DV[0], false, PS7[1], DV[1], "昨") + "</div>" +
      "</div></details>";
    var daySwitch = '<div class="ptn-fhd" style="margin:14px 0 6px"><h3 class="ad-h" style="margin:0">📅 每日营收明细（每行直显当日榜首，点开看当天完整排行）</h3>' +
      '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">' +
      '<button type="button" class="ghost" id="ptn-rev-ref" style="padding:4px 10px;min-height:32px;font-size:12px">🔄 实时刷新</button>' +
      (w30.length > 7 ? '<div class="ptn-tabs" id="ptn-dtabs"><button type="button" data-d="7" class="on">近 7 天</button><button type="button" data-d="30">近 ' + w30.length + " 天</button></div>" : "") +
      '</div></div><div id="ptn-dlist">' + renderDayList(w7, PS7, DV, SUM, W, "近 7 天") + "</div>";
    var biz = '<h3 class="ad-h">📊 每日营收总览</h3>' + hero + cards + revTabs + daySwitch + prodHtml(allRows) + refHtml(allRows) +
      '<p class="muted ptn-dn">👆 上方「🏆 项目收入排行榜」默认按今日实时收入动态重排，可一键切今天 / 昨天 / 前天 / 近 7 天 / 近 30 天并看名次升降；下方每日列表每行直显当日榜首项目，点开看当天完整排行与真实到账币种。' + (W.est ? "带「估」的日子按后续成交价折算。" : "") + "</p>" +
      (flWait ? '<p class="muted ptn-dn">⏳ 链上历史明细正在自动补扫，大约 ' + flWait + " 分钟补齐，补齐前先显示已有口径数据。</p>" : "") +
      '<details class="ptn-how"><summary>这些数怎么算的（完整口径说明）</summary><p class="muted ptn-dn">净营收 = 链上真实转进收款钱包（<code>0xedb9…1e6</code>，含 Anubis / Base / BSC / 以太坊 / Arbitrum / Polygon 六链）的各功能手续费与付费 + <b>LP 拼车（541 分账）平台 10% 链上结息净留存</b>，减去转给每日预言家奖池 / 极速资金池的客户奖金。它是当天的真实业务收入，不是钱包余额。</p>' +
      '<p class="muted ptn-dn">各功能口径：① <b>OTC 手续费</b>：Anubis 链 7 个市场（AiLGNS / LGNS / gLGNS / 卡牌 / LP / fLGNS / RM）盘口吃单与 ⚡ OTC 闪兑/一键扫单 1% 吃单费，并按真实吃单钱包去重算付费人数；② <b>💴 合规出金（1.7% 净费）</b>：以 D1 权威账本为准，仅在人民币打款完结（done）时计入平台净服务费（DAI 默认 1.70%，不含 BAXS 0.30% 换汇费），客户转入主钱包的 100% 过账本金已全链路剔除不计入收入；③ <b>🤝 LP 拼车（541 平台 10%）</b>：以链上涡轮解锁结息实证账本 <code>lpmatch:accts / lpmatch:settles</code> 为权威口径，按结算日计入已扣补贴后的平台 10% 净留存 AiLGNS（3.5% 涡轮成本回收仅在明细备注不计入净营收；官方撮合专户 <code>0x5b49…8389</code> 已纳入自家地址名单，后续划回主钱包绝不重复计算）；④ <b>🚀 聚合闪兑 / 📈 美股闪兑</b>：Anubis / Base / BSC / 以太坊 / Arbitrum / Polygon 六链 0.3% 原生路由费，每笔成交经链上回执验真入账（Anubis 同时配链上 UniversalRouter 兜底扫描防漏）；⑤ <b>🌐 域名</b>：注册 / 续费 / 域名市场 3% / 付费置顶（含每日与极速预言家购票），扣减转入奖池部分为净留存；⑥ <b>🏦 借贷 / 👑 会员 / 🃏 斗地主 2% / 🎮 乐园币 / 🀄 麻将掼蛋房卡 / ⚡ 秒到跨链 0.3% / 🎨 像素墙</b>：全部单独拆分统计人数、笔数与金额，不混在「其它」里；⑦ <b>🛡 互助保障池</b>：客户保费进独立保障池 <code>0xab90…4f1</code>（其中 10% 为运营费），单独展示不混入主钱包净营收。</p>' +
      '<p class="muted ptn-dn">不算收入的：CNH 合规出金客户转入的过账本金、归集合约退回本金、钱包自己挂单成交货款、自己换币买卖、自己付给自己的手续费、放贷收回本金、撤单退回、站长自己转入本金、LP 拼车涡轮成本回收与专户内部划转。面板约每 5 分钟重算一次。</p></details>';
    var b = j.bal.src;
    /* 💼 待分配总览 / 分配比例（合伙人只读视角彻底隐藏个人比例与收益明细，仅站长口令可见分配参考与快捷直转） */
    var trAddr = (j.split && j.split.transit && j.split.transit.a) || "";
    var ratioPartsHtml = j.canWrite
      ? (j.split.parts || []).map(function (y) {
          var unk = y.ail == null || y.amt == null;
          var sugAil = !unk && y.ail > 0.0001 ? (Math.floor(y.ail * 1e4) / 1e4) : "";
          return '<div class="ptn-rr"><span><b>' + esc(y.n) + " " + y.p + '%</b> <span class="ptn-dm-pill" data-ptn-dm="' + esc(y.a) + '"></span><small><a class="mono" href="#/scan/' + y.a + '">' + y.a.slice(0, 6) + "…" + y.a.slice(-4) + '</a></small></span><span class="ptn-rr-r"><span class="m">' + (unk ? "暂未读全<small>请稍后刷新</small>" : ("≈ " + fm(y.amt, 0) + " DAI<small>" + fm(y.ail || 0, 4) + " AiLGNS</small>")) + "</span>" +
            '<button type="button" class="ptn-qtx" data-ptn-tx="' + esc(y.a) + '" data-tx-n="' + esc("合伙人 · " + y.n + " " + y.p + "%") + '" data-tx-tok="AiLGNS" data-tx-amt="' + esc(sugAil) + '" data-tx-pref="' + esc(trAddr) + '" data-tx-hint="发放 AiLGNS（建议从中转钱包 0x7018…af81 转出）">⚡ 转 AiLGNS</button>' +
            "</span></div>";
        }).join("")
      : "";
    var cnhResRow = j.split && (j.split.cnhPendingDai > 0 || j.split.cnhPendingAil > 0)
      ? '<div class="ptn-rr"><span><b>⚠️ 已扣除待归集 CNH 客户本金</b><small>客户刚转入的合规出金本金（' + (j.split.cnhPendingN || 0) + ' 笔），归集机器人即将自动跨链，请勿转往冷钱包</small></span><span class="m">− ' + (j.split.cnhPendingDai > 0 ? fm(j.split.cnhPendingDai, 2) + ' DAI' : '') + (j.split.cnhPendingDai > 0 && j.split.cnhPendingAil > 0 ? ' + ' : '') + (j.split.cnhPendingAil > 0 ? fm(j.split.cnhPendingAil, 4) + ' AiLGNS' : '') + '<small>原钱包余额约 ' + fm(j.split.rawTotal || j.split.total, 0) + ' DAI</small></span></div>'
      : "";
    var cnhWarnRow = j.split && j.split.cnhPendingOk === false
      ? '<div class="ptn-rr"><span><b>⚠️ 待归集 CNH 客户本金核验波动</b><small>D1 或链上节点暂未核全在途归集状态，请稍后刷新后再决定是否转冷钱包</small></span><span class="m">暂勿动用 DAI</span></div>'
      : "";
    var ratio = '<div class="ptn-fhd" style="margin:14px 0 6px"><h3 class="ad-h" style="margin:0">' + (j.canWrite ? "💼 分配比例（仅站长可见）" : "💼 待分配总览") + '</h3>' +
      (j.canWrite ? '<a class="ptn-qtx pri" href="#/partner/settle">💸 打开独立结算与高频互转台 →</a>' : "") +
      '</div><div class="ptn-l">' +
      '<div class="ptn-rr top"><span><b>现在待分配</b><small>谷歌社交账号钱包里的 AiLGNS + DAI' + (j.split && j.split.cnhPendingDai > 0 ? "（已自动扣除待归集 CNH 客户本金）" : "") + '</small></span><span class="m">' + (j.split.totalOk === false ? "余额读取波动<small>请点上方实时刷新</small>" : ("≈ " + fm(j.split.total, 0) + " DAI<small>折 " + (j.price ? fm(j.split.total / j.price, 4) : "—") + " AiLGNS</small>")) + "</span></div>" +
      cnhResRow + cnhWarnRow +
      ratioPartsHtml +
      '</div><p class="muted ptn-dn">待分配里有 AiLGNS ' + fm(b.ail, 4) + " + DAI " + fm(b.dai + b.pdai, 0) + "（Anubis " + fm(b.dai, 0) + " + Polygon " + fm(b.pdai, 0) + "），按现价 " + fm(j.price, 0) + " 折算，LGNS 不算在内。" +
      (j.canWrite
        ? ((j.split.basis === "transit" ? "中转地址里有币，上面默认参考项按中转地址余额算。" : (j.split.basis === "unknown" ? "⚠️ 链上余额本次未读全，暂不生成参考金额，请点上方「🔄 实时刷新」重试。" : "")) + "分的时候只分 AiLGNS；新增成员可用「⚡ 查域名 / 自由转账」从中转钱包转出，点「📣 我已分配，通知他们」同样会自动发送不含比例的隐私通知。")
        : "为保护各方隐私，此处不展示具体个人分配比例与金额。") + "</p>" +
      fourChainsHtml(j);
    // 绑定周期切换回调（渲染完 DOM 后执行）
    var bindRevTabs = function () {
      var rt = document.getElementById("ptn-rtabs"), fb = document.getElementById("ptn-fbody"), fmEl = document.getElementById("ptn-fdet-meta");
      if (rt && fb) {
        rt.onclick = function (e) {
          var bt = e.target && e.target.closest ? e.target.closest("button[data-p]") : null;
          if (!bt) return;
          var p = bt.getAttribute("data-p");
          [].forEach.call(rt.querySelectorAll("button"), function (x) { x.className = x === bt ? "on" : ""; });
          if (p === "d0") { fb.innerHTML = featureBoard(PS7[0], DV[0], false, PS7[1], DV[1], "昨"); if (fmEl) fmEl.innerHTML = revSumHtml(PS7[0], DV[0], false, "今天"); }
          else if (p === "d1") { fb.innerHTML = featureBoard(PS7[1], DV[1], false, PS7[2], DV[2], "前日"); if (fmEl) fmEl.innerHTML = revSumHtml(PS7[1], DV[1], false, "昨天"); }
          else if (p === "d2") { fb.innerHTML = featureBoard(PS7[2], DV[2], false, PS30[3], DV30[3], "前1日"); if (fmEl) fmEl.innerHTML = revSumHtml(PS7[2], DV[2], false, "前天"); }
          else if (p === "w7") { fb.innerHTML = featureBoard(SUM, W, true); if (fmEl) fmEl.innerHTML = revSumHtml(SUM, W, true, "近 7 天"); }
          else { fb.innerHTML = featureBoard(SUM30, W30, true); if (fmEl) fmEl.innerHTML = revSumHtml(SUM30, W30, true, "近 " + w30.length + " 天"); }
        };
      }
      var dt = document.getElementById("ptn-dtabs"), dl = document.getElementById("ptn-dlist");
      if (dt && dl) {
        dt.onclick = function (e) {
          var bt = e.target && e.target.closest ? e.target.closest("button[data-d]") : null;
          if (!bt) return;
          var d = bt.getAttribute("data-d");
          [].forEach.call(dt.querySelectorAll("button"), function (x) { x.className = x === bt ? "on" : ""; });
          if (d === "30") dl.innerHTML = renderDayList(w30, PS30, DV30, SUM30, W30, "近 " + w30.length + " 天");
          else dl.innerHTML = renderDayList(w7, PS7, DV, SUM, W, "近 7 天");
        };
      }
    };
    // 💸 站长转账与资金总览（2026-12-11 精简重构）：
    //   ① 置顶「⚡ 需要你转的钱」行动清单（只列现在真的要补钱 / 待分账的项，一目了然，一键网页直转）
    //   ② 紧接「✅ 当前不用转 · 其它资金池」（对称 3 列紧凑卡，长文字收进「明细 ▾」，随时也能点直转）
    //   ③ 合伙人分账、自动补 Gas、每日奖池规则对账：全部正常时折叠为 1 行绿条，有异常/待处理自动展开
    var fundsH = "";
    var nd = j.need, needH = "";
    var gasH = "";
    if (j.canWrite) {
      var allFunds = Array.isArray(j.funds) ? j.funds : [];
      var trObj = (j.split && j.split.transit) || {};
      var trAil = Number(trObj.ail) || 0;
      var srcAilAvail = (j.bal && j.bal.src && Number(j.bal.src.ail)) || 0;
      var srcAilSugTop = srcAilAvail > 0.05 ? (Math.floor(srcAilAvail * 1e4) / 1e4) : 0;

      // 拆分：需要你转的池子 vs 当前不用转的池子
      var todoFunds = [];
      var okFunds = [];
      allFunds.forEach(function (f) {
        var isNeed = (Number(f.need) > 0) || (f.k === "gen" && Number(f.left) > 0) || /⚠️/.test(f.st || "");
        if (isNeed) todoFunds.push(f);
        else okFunds.push(f);
      });
      // 必须补（need > 0）排在最前，创世满 500 选补排其后
      todoFunds.sort(function (a, b) {
        var pa = Number(a.need) > 0 ? 0 : 1;
        var pb = Number(b.need) > 0 ? 0 : 1;
        return pa - pb || (Number(b.need || b.left || 0) - Number(a.need || a.left || 0));
      });

      var actionRows = [];
      todoFunds.forEach(function (f) {
        var must = Number(f.need) > 0;
        var sugDai = must ? Math.ceil(Number(f.need)) : (f.k === "gen" && Number(f.left) > 0 ? Math.ceil(Number(f.left)) : "");
        var badge = must
          ? '<span class="ptn-fdc bad">要补 ' + fm(f.need, 0) + " DAI</span>"
          : (f.k === "gen" ? '<span class="ptn-fdc soft">离 500 发放差 ' + fm(f.left, 0) + " DAI（选补）</span>" : '<span class="ptn-fdc bad">⚠️ 需核查</span>');
        var big = f.bal == null ? "读不到" : fm(f.bal, 2);
        var detTxt = [f.led || "", f.tip || ""].filter(Boolean);
        var detHtml = detTxt.length
          ? '<details class="ptn-mini-det"><summary>查看明细与说明 ▾</summary>' + detTxt.map(function (t) { return '<p>' + esc(t) + "</p>"; }).join("") + "</details>"
          : "";
        actionRows.push(
          '<div class="ptn-pay-row' + (must ? " urgent" : " opt") + '">' +
            '<div class="ptn-pay-main">' +
              '<div class="ptn-pay-top"><b>' + esc(f.n) + "</b>" + badge + "</div>" +
              '<div class="ptn-pay-num">当前余额 <b>' + big + " " + esc(f.unit || "DAI") + '</b>' + (f.st ? '<span> · ' + esc(f.st) + "</span>" : "") + "</div>" +
              '<div class="ptn-pay-meta">' +
                '<span class="ptn-pay-dm" data-ptn-dm="' + esc(f.a) + '"></span>' +
                '<a class="mono" href="#/scan/' + f.a + '">' + f.a.slice(0, 8) + "…" + f.a.slice(-6) + ' ›</a>' +
                '<button type="button" class="ghost ptn-cp-xs" data-fdcp="' + f.a + '">📋 复制</button>' +
              "</div>" +
              detHtml +
            "</div>" +
            '<div class="ptn-pay-act">' +
              '<button type="button" class="ptn-qtx pri ptn-pay-go" data-ptn-tx="' + esc(f.a) + '" data-tx-n="' + esc(f.n) + '" data-tx-tok="DAI" data-tx-amt="' + esc(sugDai) + '" data-tx-hint="' + esc(f.st || f.tip || "向该资金池补充 DAI（Anubis 链）") + '">⚡ ' + (sugDai ? ("直转 " + sugDai + " DAI") : "网页直转") + "</button>" +
            "</div>" +
          "</div>"
        );
      });

      // 若中转地址还有待分配 AiLGNS，或主收款钱包有可转分账的 AiLGNS，自动加入顶部行动清单
      if (j.alloc && j.alloc.length && (trAil > 0.0001 || srcAilSugTop >= 0.05)) {
        var isTransitWait = trAil > 0.0001;
        actionRows.push(
          '<div class="ptn-pay-row' + (isTransitWait ? " urgent" : " opt") + '">' +
            '<div class="ptn-pay-main">' +
              '<div class="ptn-pay-top"><b>🤝 合伙人分账中转（AiLGNS）</b>' +
                (isTransitWait ? '<span class="ptn-fdc bad">⏳ 中转待分 ' + fm(trAil, 4) + " AiLGNS</span>" : '<span class="ptn-fdc soft">谷歌钱包可转 ' + fm(srcAilSugTop, 4) + " AiLGNS</span>") +
              "</div>" +
              '<div class="ptn-pay-num">中转余额 <b>' + fm(trAil, 4) + " AiLGNS</b>" + (srcAilSugTop > 0 ? "<span> · 谷歌主钱包有 " + fm(srcAilSugTop, 4) + " AiLGNS</span>" : "") + "</div>" +
              '<div class="ptn-pay-meta">' +
                '<span class="ptn-pay-dm" data-ptn-dm="' + esc(trObj.a || "") + '"></span>' +
                '<a class="mono" href="#/scan/' + esc(trObj.a || "") + '">' + esc((trObj.a || "").slice(0, 8) + "…" + (trObj.a || "").slice(-6)) + ' ›</a>' +
                '<button type="button" class="ghost ptn-cp-xs" data-fdcp="' + esc(trObj.a || "") + '">📋 复制</button>' +
              "</div>" +
            "</div>" +
            '<div class="ptn-pay-act">' +
              '<button type="button" class="ptn-qtx pri ptn-pay-go" data-ptn-tx="' + esc(trObj.a || "") + '" data-tx-n="分账中转钱包" data-tx-tok="AiLGNS" data-tx-amt="' + esc(srcAilSugTop || "") + '" data-tx-hint="从谷歌主收款钱包转 AiLGNS 到分账中转地址，再分发给各合伙人钱包">⚡ 转 AiLGNS 到中转</button>' +
            "</div>" +
          "</div>"
        );
      }

      var okCardsHtml = okFunds.length
        ? '<div class="ptn-sub-hd"><span>✅ 当前不用转 · 其它资金池监控</span><small class="muted">每 5 分钟更新 · 随时也可手动网页直转</small></div>' +
          '<div class="ptn-ok-grid">' + okFunds.map(function (f) {
            var big = f.bal == null ? "读不到" : fm(f.bal, 2);
            var chip = f.need === 0 ? '<span class="ptn-fdc ok">✅ 不用补</span>'
              : (f.k === "gen" ? '<span class="ptn-fdc ok">✅ 满了可发</span>'
              : (f.k === "mm" ? '<span class="ptn-fdc neut">🤖 做市盘</span>' : '<span class="ptn-fdc neut">🏆 周榜</span>'));
            var day = f.k === "mm" && f.delta != null ? '<div class="ptn-fdd">今天 <b class="' + (f.delta >= 0 ? "up" : "down") + '">' + (f.delta >= 0 ? "+" : "") + fm(f.delta, 2) + " DAI</b>" + (f.pc != null ? " · 昨收 " + fm(f.pc, 2) : "") + "</div>" : "";
            var extraTxt = [f.led || "", f.tip || ""].filter(Boolean);
            var extraDet = extraTxt.length
              ? '<details class="ptn-mini-det"><summary>规则与说明 ▾</summary>' + extraTxt.map(function (t) { return "<p>" + esc(t) + "</p>"; }).join("") + "</details>"
              : "";
            return '<div class="ptn-ok-card">' +
              '<div class="ptn-fdh"><b>' + esc(f.n) + "</b>" + chip + "</div>" +
              '<div class="ptn-fdb"><b>' + big + "</b><small>" + esc(f.unit || "DAI") + "</small></div>" +
              day +
              '<p class="ptn-ok-st">' + esc(f.st || "") + "</p>" +
              extraDet +
              '<div class="ptn-ok-foot">' +
                '<div class="ptn-fd-dm" data-ptn-dm="' + esc(f.a) + '"></div>' +
                '<div class="ptn-fda-top"><a class="mono" href="#/scan/' + f.a + '">' + f.a.slice(0, 6) + "…" + f.a.slice(-4) + ' ›</a><button type="button" class="ghost ptn-cp-xs" data-fdcp="' + f.a + '">📋 复制</button><button type="button" class="ptn-qtx" data-ptn-tx="' + esc(f.a) + '" data-tx-n="' + esc(f.n) + '" data-tx-tok="DAI" data-tx-amt="" data-tx-hint="' + esc(f.st || f.tip || "向该资金池补充 DAI（Anubis 链）") + '">⚡ 直转</button></div>' +
              "</div>" +
            "</div>";
          }).join("") + "</div>"
        : "";

      var todoCount = actionRows.length;
      fundsH =
        '<div class="ptn-pay-box">' +
          '<div class="ptn-pay-hd">' +
            '<div class="ptn-pay-hdl">' +
              '<h3 class="ad-h" style="margin:0">💸 需要你转的钱</h3>' +
              '<span class="ptn-fdc ' + (todoCount ? "bad" : "ok") + '" id="ptn-pay-cnt">' + (todoCount ? (todoCount + " 项待处理") : "✅ 当前全部结清") + "</span>" +
            "</div>" +
            '<button type="button" class="ptn-qtx pri" id="ptn-free-tx">⚡ 查域名 / 自由转账</button>' +
          "</div>" +
          '<div class="ptn-pay-list" id="ptn-pay-list">' +
            (todoCount ? actionRows.join("") : '<div class="ptn-pay-empty">✅ 所有必需资金池、分账中转当前都不用转钱。需要临时打款点右上角「⚡ 查域名 / 自由转账」。</div>') +
            '<div id="ptn-pay-gas-slot"></div>' +
          "</div>" +
        "</div>" +
        okCardsHtml;

      // ⛽ 自动补 Gas：正常时折叠为 1 行绿条，异常或额度不足时自动展开并插入上方待办提醒
      gasH =
        '<details class="ptn-fold" id="ptn-gas-fold">' +
          '<summary class="ptn-fold-sum" id="ptn-gas-card">' +
            '<span class="ptn-fold-l"><b>⛽ 机器人自动补 Gas 授权</b><span id="ptn-gas-sum" class="ptn-fdc neut">读取链上状态…</span></span>' +
            '<em class="ptn-fold-ic">▾</em>' +
          '</summary>' +
          '<div class="ptn-fold-body"><div class="ptn-gas" id="ptn-gas-box" style="margin:0;border:0;padding:0;background:transparent"><p class="muted" style="margin:0">正在从 Anubis 链读取自动补气合约状态…</p></div></div>' +
        '</details>';

      // 🏆 每日预言家奖池规则对账：不用转时折叠为 1 行绿条（避免和上方「每日预言家奖池」卡片重复占位）
      if (nd) {
        var ailEq = nd.price ? nd.left / nd.price : 0;
        var ndNeed = Boolean(nd.bot && nd.left > 0);
        var ndChip = !nd.bot ? '<span class="ptn-fdc neut">账本读取中</span>'
          : ndNeed ? '<span class="ptn-fdc bad">⚠️ 还需转 ' + fm(nd.left, 0) + " DAI</span>"
          : '<span class="ptn-fdc ok">✅ 现在不用转</span>';
        var ndMeta = nd.bot && !ndNeed && nd.over > 0 ? ("已多转 " + fm(nd.over, 0) + " DAI") : (ndNeed ? ("约 " + fm(ailEq, 4) + " AiLGNS") : "域名费 70% 对账");
        needH =
          '<details class="ptn-fold' + (ndNeed ? " warn" : "") + '"' + (ndNeed ? " open" : "") + '>' +
            '<summary class="ptn-fold-sum">' +
              '<span class="ptn-fold-l"><b>🏆 每日预言家奖池对账</b>' + ndChip + '<small class="muted">' + esc(ndMeta) + '</small></span>' +
              '<em class="ptn-fold-ic">▾</em>' +
            '</summary>' +
            '<div class="ptn-fold-body"><div class="ptn-need" style="margin:0;border:0;padding:0;background:transparent">' +
              (nd.bot ? '<div class="ptn-ndv">' + (nd.left > 0 ? "还需转 <b>" + fm(nd.left, 2) + "</b> DAI" : "✅ 现在不用转") + "</div>" +
                (nd.left > 0 ? '<p class="muted ptn-dn">转 DAI 或 AiLGNS 都行；全用 AiLGNS 的话约 ' + fm(ailEq, 4) + " 枚（现价 " + fm(nd.price, 0) + "）。</p>" : (nd.over > 0 ? '<p class="muted ptn-dn">已经比规则多转了 ' + fm(nd.over, 2) + " DAI。</p>" : "")) +
                '<div class="ptn-rr"><span><b>按规则应进奖池</b><small>11-15 02:35 机器人停止自动转之后累计：DAI、AiLGNS 付的域名费 × 70%</small></span><span class="m">' + fm(nd.dueDai, 2) + " DAI<small>+ " + fm(nd.dueAil, 4) + " AiLGNS</small></span></div>" +
                '<div class="ptn-rr"><span><b>这之后已转进奖池</b><small>只算从谷歌社交账号钱包转过去的</small></span><span class="m">' + fm(nd.inDai, 2) + " DAI<small>+ " + fm(nd.inAil, 4) + " AiLGNS</small></span></div>"
                + (nd.othDai > 0 || nd.othAil > 0 ? '<div class="ptn-rr"><span><b>其它自家钱包转进奖池的</b><small>比如极速资金池转来的；没有抵扣上面的数，要不要抵你自己定</small></span><span class="m">' + fm(nd.othDai, 2) + " DAI<small>+ " + fm(nd.othAil, 4) + " AiLGNS</small></span></div>" : "")
                + (nd.ins && nd.ins.length ? '<details class="ptn-ndd"><summary>最近转进奖池的几笔</summary>' + nd.ins.map(function (x) { return '<div class="ptn-rr"><span><b>' + esc(x.n || "") + "</b><small>" + (x.mine ? "已抵扣" : "没抵扣") + ' · <a href="#/scan/' + x.tx + '">看这笔 ›</a></small></span><span class="m">' + fm(x.v, x.tok === "dai" ? 2 : 4) + " " + (x.tok === "dai" ? "DAI" : "AiLGNS") + "</span></div>"; }).join("") + "</details>" : "")
                : '<p class="nm-bad">机器人账本这会儿读不到，「还需转」先不显示，过 5 分钟再看。</p>') +
              (nd.lag > 6000 ? '<p class="muted ptn-dn">⏳ 已转进奖池的记录还在补扫（差 ' + fm(nd.lag, 0) + " 个区块），数字可能偏大，等几分钟。</p>" : "") +
              '<div class="ptn-cp ptn-ndc"><div class="ptn-cpt">奖池钱包地址（Anubis 链）</div><div class="ptn-cp-dm" data-ptn-dm="' + esc(nd.a) + '"></div><div class="ptn-cpa mono" id="ptn-nda">' + esc(nd.a) + '</div><div class="ptn-cp-acts"><button type="button" class="nm-go ptn-cpb ptn-txpri" data-ptn-tx="' + esc(nd.a) + '" data-tx-n="每日预言家奖池" data-tx-tok="DAI" data-tx-amt="' + esc(nd.left > 0 ? Math.ceil(nd.left) : "") + '" data-tx-hint="补每日预言家奖池（转 DAI 或 AiLGNS 均可）">⚡ 网页直转到每日奖池</button><button type="button" class="ghost ptn-cpb-s" id="ptn-ndb">📋 复制地址</button></div></div>' +
              '<p class="muted ptn-dn">只算每日预言家奖池，极速资金池不在这里。LGNS 付的域名费不计入。转完约 5 分钟后这里自动扣掉。</p></div></div>' +
          '</details>';
      }
    }
    var ageMin = j.at ? Math.max(0, Math.round((Date.now() - j.at) / 60e3)) : 0;
    var ageTxt = ageMin <= 1 ? "刚刚更新" : (ageMin + " 分钟前更新");
    var h = '<section class="card ptn-top"><div class="card-head" style="gap:8px;flex-wrap:wrap"><h2>🤝 合伙人面板</h2><div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><span class="muted"' + (ageMin >= 6 ? ' style="color:#d97706;font-weight:700"' : "") + '>' + tm(j.at) + " · " + ageTxt + '</span><button type="button" class="ghost" id="ptn-live-ref" style="padding:5px 11px;min-height:34px;font-size:12.5px">🔄 实时刷新</button></div></div>' +
      (j.refreshErr ? '<p class="nm-bad" style="margin:6px 0">⚠️ 刚刚实时重算遇到波动，当前暂显上次缓存（点「🔄 实时刷新」重试）：' + esc(j.refreshErr) + "</p>" : "") +
      (!j.refreshErr && j.refreshTimedOut ? '<p class="muted" style="margin:6px 0;color:#d97706">⏱️ 本次实时刷新接近超时上限，核心数据已更新，次要链上明细沿用上次缓存（可稍后再刷）。</p>' : "") +
      (j.refreshBusy ? '<p class="muted" style="margin:6px 0;color:#d97706">⏳ 后台正在重算最新链上数据，请 5 秒后再点一次「🔄 实时刷新」查看最新结果。</p>' : "") +
      /* 工单 #674（2026-12-07 站长亲审）：把后台顶部导航栏从最底部挪到最上面，和工单后台保持一致，切页不用滑到底 */
      (j.canWrite ? A.adNav("partner") : "") +
      // 风险与建议移到「网站优化」页（#/ops），这里不再重复
      /* 站长 2026-11-13：股东面板放最上面，其次分配比例；其余按「待转账行动清单 → 资金监控 → 折叠明细 → 客户 → 计划 → 地址」往下排 */
      biz +
      ratio +
      (j.canWrite ? (fundsH + '<div class="ptn-folds">' + allocHtml(j) + gasH + needH + "</div>") : allocHtml(j)) +
      '<h3 class="ad-h">💰 其它余额（现在钱包里有的，不是收入）</h3><div class="ad-tiles">' +
      tile("奖池（客户的奖金，是负债）", "≈ " + fm(j.pool.value, 0) + " DAI", fm(j.pool.ail, 2) + " AiLGNS + " + fm(j.pool.dai, 0) + " DAI") +
      (j.bal.fast ? tile("⚡ 极速资金池（暂停进账，留给极速预言家）", "≈ " + fm(j.bal.fast.dai + j.bal.fast.ail * j.price, 0) + " DAI", fm(j.bal.fast.ail, 2) + " AiLGNS + " + fm(j.bal.fast.dai, 0) + " DAI") : "") +
      tile("钱包里的 LGNS（没算进待分配）", fm(b.lgns, 0) + " + " + fm(b.plgns, 0), "Anubis + Polygon") +
      tile("触发钱包 Gas", fm(j.bal.keeper.dai, 1) + " DAI", j.bal.keeper.dai < 8 ? "⚠️ 低于 8 机器人会停" : "够用", j.bal.keeper.dai < 8 ? "warn" : "") +
      "</div>" +
      '<h3 class="ad-h">👥 客户</h3><div class="ad-tiles">' +
      tile("同时在线（5 分钟内打开）", (j.traffic ? j.traffic.now : 0) + " 人", "今天峰值 " + (j.traffic ? j.traffic.peak + "（" + j.traffic.peakAt + "）" : "—") + (j.traffic && j.traffic.peakY != null ? " · 昨天 " + j.traffic.peakY + "（" + j.traffic.peakYAt + "）" : "") + (j.traffic && j.traffic.peakY2 ? " · 前天 " + j.traffic.peakY2 + "（" + j.traffic.peakY2At + "）" : "") + " · 容量约 " + (j.cap ? j.cap.conc : "—"), j.traffic && j.cap && j.traffic.now >= j.cap.conc * 0.5 ? "warn" : "") +
      tile("今日访客", fm(d0.v, 0) + " 次", vs(d0.v, d1.v, " 次") + " · 前天 " + fm(d2.v, 0) + " 次 · 来访 " + (d0.v1 || 0) + " 人（昨天 " + (d1.v1 || 0) + " · 前天 " + (d2.v1 || 0) + "）") +
      tile("App 装机", "今天 " + (d0.an || 0) + " 台", vs(d0.an, d1.an, " 台") + " · 前天 " + (d2.an || 0) + " 台 · 累计 " + j.installs + " 台") +
      tile("工单", "今天 " + j.tk.today + " 张", (j.tk.yest != null ? vs(j.tk.today, j.tk.yest, " 张") + (j.tk.yest2 != null ? " · 前天 " + j.tk.yest2 + " 张" : "") + " · " : "") + (j.tk.open ? "⚠️ " + j.tk.open + " 张没回，最久等了 " + j.tk.oldestH + " 小时" : "全部回完") + (j.tk.avgH ? " · 平均 " + j.tk.avgH + " 小时回复" : ""), j.tk.open && j.tk.oldestH >= 2 ? "warn" : "") +
      "</div>" +
      (j.tk.latest.length ? '<div class="ptn-tk">' + j.tk.latest.map(function (t) { return '<div><span class="muted">' + tm(t.t) + "</span> " + (t.done ? "✅" : "⏳") + " " + esc(t.txt) + "</div>"; }).join("") + '<p class="muted">详细回复在 <a href="#/feedback/admin">工单后台</a>（需要站长口令）</p></div>' : "") +
      // 5. 计划
      '<h3 class="ad-h">🗺️ 开发计划</h3><div class="ptn-plan" id="ptn-plan">' + (j.plan.length ? j.plan.map(function (p, i) { return "<label" + (p.done ? ' class="done"' : "") + '><input type="checkbox" data-i="' + i + '"' + (p.done ? " checked" : "") + (j.canWrite ? "" : " disabled") + "> " + esc(p.t) + "</label>"; }).join("") : '<p class="muted">还没写计划' + (j.canWrite ? "，站长在下面加" : "") + "</p>") + "</div>" +
      (j.canWrite ? '<p class="ptn-cfg"><input id="ptn-plan-new" placeholder="加一条计划，回车保存" style="width:100%"></p>' : "") +
      '<div id="ptn-upd" class="ptn-upd"></div>' +
      (j.canWrite ? '<details class="ptn-addr-d" id="ptn-bcn-box" style="margin-top:12px"><summary>🛡️ 链上防失联公告牌（App 全域被封兜底 · 仅站长钱包可改）</summary><div style="padding:10px 4px 4px"><p class="muted" style="margin:0 0 8px;font-size:12.5px">合约 <a href="#/scan/0x88258ef74f372a65b64b0552046d2331623b105c" class="mono">0x8825…105c</a>（Anubis 链，零资金只读公告牌）。一旦所有自有域名被封，已装 App 的客户会自动从公链读这里的新域名。</p><p class="muted" id="ptn-bcn-cur" style="margin:0 0 8px;font-size:12.5px">⏳ 正在读取链上当前域名…</p><label style="display:block;font-size:12.5px;margin-bottom:6px">最新域名列表（英文逗号分隔，第 1 个为主站）：<input id="ptn-bcn-dom" style="width:100%;margin-top:4px" placeholder="ailgns.dev,ailgnsotc.cc,newdomain.com"></label><label style="display:block;font-size:12.5px;margin-bottom:8px">可选紧急公告（留空不显示）：<input id="ptn-bcn-ntc" style="width:100%;margin-top:4px" placeholder="例如：主域维护中，请点下方新网址"></label><button type="button" id="ptn-bcn-go">🛡️ 用站长钱包更新链上公告牌</button><p class="muted" id="ptn-bcn-st" style="margin:6px 0 0;font-size:12.5px"></p></div></details>' : "") +
      addrTable(j) +
      '<p class="muted ptn-note">' + esc(j.note) + "</p></section>";
    A.app.innerHTML = h;
    bindRevTabs();
    ["ptn-live-ref", "ptn-rev-ref"].forEach(function (bid) {
      var bt = document.getElementById(bid);
      if (!bt) return;
      bt.onclick = function () {
        if (bt.disabled) return;
        bt.disabled = true;
        bt.textContent = "⏳ 实时拉取中…";
        load(rid, true, true, function () {
          var b2 = document.getElementById(bid);
          if (b2) { b2.disabled = false; b2.textContent = "🔄 实时刷新"; }
        });
      };
    });
    fetch("/api/updates", { headers: { "x-key": (function () { try { return localStorage.getItem("fbKey") || ""; } catch (e) { return ""; } })() } }).then(function (r) { return r.json(); }).then(function (u) {
      var el = document.getElementById("ptn-upd"); if (!el || !A.isCurrent(rid) || !u || !u.list) return; // 不是站长口令就不显示这一块
      el.innerHTML = '<h3 class="ad-h">🆕 最近上线</h3>' + (u.list || []).slice(0, 7).map(function (x) { return '<div><span class="muted">' + esc(x.d.slice(5)) + "</span> " + esc(x.t.slice(0, 70)) + (x.t.length > 70 ? "…" : "") + "</div>"; }).join("");
    }).catch(function () {});
    if (!j.canWrite) return;
    initGasRefill(rid);
    initBeacon(rid);
    initPartnerTransfer(rid, j);
    if (String(location.hash || "").indexOf("/gas") >= 0) {
      var gf = document.getElementById("ptn-gas-fold");
      if (gf) gf.open = true;
      var gc = document.getElementById("ptn-gas-card");
      if (gc && gc.scrollIntoView) setTimeout(function () { gc.scrollIntoView({ behavior: "smooth", block: "start" }); }, 120);
    }
    function post(body, st) {
      body.key = key();
      return fetch("/api/partner", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then(function (r) { return r.json(); }).then(function (r) { if (r.error) throw new Error(r.error); if (st) st.textContent = " ✅ 已保存"; load(rid); }, function (e) { if (st) st.textContent = " ❌ " + (e.message || e); });
    }
    document.querySelectorAll("[data-fdcp]").forEach(function (b) {
      b.onclick = function () {
        var v = b.getAttribute("data-fdcp"), ok = function () { b.textContent = "✅ 已复制"; setTimeout(function () { b.textContent = "📋 复制"; }, 2500); };
        try { navigator.clipboard.writeText(v).then(ok, function () { prompt("长按复制：", v); }); } catch (e) { prompt("长按复制：", v); }
      };
    });
    var ndb = document.getElementById("ptn-ndb");
    if (ndb) ndb.onclick = function () {
      var v = document.getElementById("ptn-nda").textContent, ok = function () { ndb.textContent = "✅ 已复制"; setTimeout(function () { ndb.textContent = "📋 复制地址"; }, 2500); };
      try { navigator.clipboard.writeText(v).then(ok, function () { prompt("长按复制：", v); }); } catch (e) { prompt("长按复制：", v); }
    };
    var cpb = document.getElementById("ptn-cpb");
    if (cpb) cpb.onclick = function () {
      var v = document.getElementById("ptn-cpa").textContent, ok = function () { cpb.textContent = "✅ 已复制"; setTimeout(function () { cpb.textContent = "📋 复制地址"; }, 2500); };
      try { navigator.clipboard.writeText(v).then(ok, function () { prompt("长按复制：", v); }); } catch (e) { prompt("长按复制：", v); }
    };
    var so = document.getElementById("ptn-sort");
    if (so) { so.onclick = function (e) { var b = e.target && e.target.closest ? e.target.closest("button") : null; if (b) sortAddr(b.getAttribute("data-k")); }; if (adSort) sortAddr(adSort); }
    var ad = document.getElementById("ptn-adone");
    if (ad) ad.onclick = function () {
      if (!confirm("确定已完成本次分账转账？\n\n确定后将向本次从中转地址收到 AiLGNS 的各收款钱包，分别发送一条简洁的「已分配」站内信通知（不显示任何具体比例、总金额或他人收益，保护隐私）。")) return;
      var ast = document.getElementById("ptn-ast");
      ad.disabled = true;
      if (ast) ast.textContent = " ⏳ 正在扫描中转地址新转出并发送隐私通知…";
      fetch("/api/partner", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ key: key(), action: "allocDone" })
      }).then(function (res) {
        return res.json().catch(function () { return { error: "服务响应异常（HTTP " + res.status + "）" }; }).then(function (data) {
          if (!res.ok || !data || data.ok !== true || data.error) {
            throw new Error((data && data.error) || ("发送失败（HTTP " + res.status + "）"));
          }
          return data;
        });
      }).then(function (r) {
        if (!A.isCurrent(rid)) return;
        if (ast) ast.textContent = " ✅ 已向 " + (r.notifiedCount || 0) + " 个收款地址发送「已分配」通知" + (r.skippedContracts ? "（跳过 " + r.skippedContracts + " 个合约）" : "") + (r.failedCount ? "（另有 " + r.failedCount + " 个失败，可重按补发）" : "（隐私模式）");
        if (r.failedCount) alert("已通知 " + (r.notifiedCount || 0) + " 个地址，但有 " + r.failedCount + " 个地址发送失败，已自动加入待补发队列，稍后再点一次即可补发（已发过的不会重复发）。");
        ad.disabled = false;
        load(rid);
      }).catch(function (e) {
        if (!A.isCurrent(rid)) return;
        ad.disabled = false;
        if (ast) ast.textContent = " ❌ " + ((e && e.message) || e);
      });
    };
    var cs = document.getElementById("ptn-cfg-save");
    if (cs) cs.onclick = function () { post({ cfg: { tech: Number(document.getElementById("ptn-tech").value) } }, document.getElementById("ptn-cfg-st")); };
    var plan = j.plan.slice();
    document.querySelectorAll("#ptn-plan input[data-i]").forEach(function (c) { c.onchange = function () { plan[+c.getAttribute("data-i")].done = c.checked; post({ plan: plan }); }; });
    var pn = document.getElementById("ptn-plan-new");
    if (pn) pn.onkeydown = function (e) { if (e.key === "Enter" && pn.value.trim()) { plan.push({ t: pn.value.trim(), done: false }); post({ plan: plan }); } };
  }

  // ⛽ 机器人自动补 Gas 授权面板（2026-12-06：无管理员合约 AilgnsGasRefill，只允许给写死的 3 个官方 Gas 钱包补气）
  var BEACON_ADDR = "0x88258ef74f372a65b64b0552046d2331623b105c";
  function decAbiStr(hex) {
    if (!hex || typeof hex !== "string" || hex.indexOf("0x") !== 0 || hex.length < 130) return "";
    try {
      var off = parseInt(hex.slice(2, 66), 16) * 2, len = parseInt(hex.slice(2 + off, 2 + off + 64), 16);
      if (!len || len > 2048 || 2 + off + 64 + len * 2 > hex.length) return "";
      var body = hex.slice(2 + off + 64, 2 + off + 64 + len * 2), b = new Uint8Array(len);
      for (var i = 0; i < len; i++) b[i] = parseInt(body.slice(i * 2, i * 2 + 2), 16);
      return new TextDecoder("utf-8").decode(b);
    } catch (e) { return ""; }
  }
  function encAbiTwoStr(sel, s1, s2) {
    var te = new TextEncoder(), b1 = te.encode(s1), b2 = te.encode(s2);
    var padB = function (u8) {
      var n = Math.ceil(u8.length / 32) * 32, h = "";
      for (var i = 0; i < n; i++) h += (i < u8.length ? u8[i] : 0).toString(16).padStart(2, "0");
      return h;
    };
    var p1 = padB(b1), p2 = padB(b2), off1 = 64, off2 = 64 + 32 + p1.length / 2;
    return sel + pad64(off1.toString(16)) + pad64(off2.toString(16)) + pad64(b1.length.toString(16)) + p1 + pad64(b2.length.toString(16)) + p2;
  }
  function initBeacon(rid) {
    var box = document.getElementById("ptn-bcn-box"), cur = document.getElementById("ptn-bcn-cur"), dIn = document.getElementById("ptn-bcn-dom"), nIn = document.getElementById("ptn-bcn-ntc"), go = document.getElementById("ptn-bcn-go"), st = document.getElementById("ptn-bcn-st");
    if (!box || !go) return;
    function loadBcn() {
      Promise.all([
        A.rpc("eth_call", [{ to: BEACON_ADDR, data: "0x440df4f4" }, "latest"]),
        A.rpc("eth_call", [{ to: BEACON_ADDR, data: "0x9c94e6c6" }, "latest"]).catch(function () { return ""; })
      ]).then(function (r) {
        if (!A.isCurrent(rid)) return;
        var ds = decAbiStr(r[0]), ns = decAbiStr(r[1]);
        cur.textContent = "✅ 链上当前域名：" + (ds || "（空）") + (ns ? " · 公告：" + ns : "");
        if (!dIn.value) dIn.value = ds;
        if (!nIn.value) nIn.value = ns;
      }, function () { if (cur) cur.textContent = "读取链上公告牌失败，稍后重试"; });
    }
    loadBcn();
    go.onclick = function () {
      var ds = String(dIn.value || "").trim().replace(/\s+/g, ""), ns = String(nIn.value || "").trim();
      if (!ds) { st.textContent = "❌ 域名列表不能为空"; return; }
      go.disabled = true; st.textContent = "正在连接谷歌收款钱包并切到 Anubis 链…";
      var eth;
      A.wallets.choose().then(function (p) { eth = p; return A.wallets.ask(eth, { method: "eth_requestAccounts" }); })
        .then(function (accts) {
          var acct = String((accts && accts[0]) || "").toLowerCase();
          if (acct !== GAS_SRC) throw new Error("请切到站长钱包 " + GAS_SRC.slice(0, 6) + "…" + GAS_SRC.slice(-4));
          return A.wallet.switchTo(eth, "anubis").then(function () { return acct; });
        }).then(function (acct) {
          st.textContent = "请在钱包里确认更新链上公告牌…";
          var data = encAbiTwoStr("0xe33ec8b3", ds, ns);
          return A.wallets.ask(eth, { method: "eth_sendTransaction", params: [{ from: acct, to: BEACON_ADDR, data: data }] });
        }).then(function (tx) {
          st.textContent = "✅ 已广播更新交易：" + String(tx).slice(0, 14) + "… 约 2 秒后生效";
          setTimeout(loadBcn, 3500);
        }, function (e) {
          st.textContent = "❌ " + ((e && e.message) || e);
        }).then(function () { go.disabled = false; });
    };
  }

  var GAS_REFILL = "0xdee883146124ab29cd36939c6daf46576e6f681b";
  var GAS_DAI = "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14";
  var GAS_SRC = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6";
  var GAS_KEEPERS = [
    { n: "🤖 做市拆单执行钱包", a: "0x728f7ecb50760d4655b71753b58dd478c09646c2", min: 10, tgt: 30, desc: "官方做市机器人分批卖出" },
    { n: "⚡ 撮合触发钱包", a: "0x89dd06754bb239b6c4c92bc47c8fa72889084e27", min: 10, tgt: 30, desc: "OTC 撮合 / 退款 / 发奖" },
    { n: "🌐 代注册机器人钱包", a: "0x21425f852a1e0fb798fb9ebeb288def27bc0f2d1", min: 5, tgt: 20, desc: "域名代注册 / 批量代烧" }
  ];
  function pad64(h) { return String(h || "").replace(/^0x/i, "").toLowerCase().padStart(64, "0"); }
  function wordBi(hex, idx) {
    var s = String(hex || "").replace(/^0x/i, "");
    var chunk = s.slice(idx * 64, (idx + 1) * 64);
    return chunk.length === 64 ? BigInt("0x" + chunk) : 0n;
  }
  function weiNum(bi) { return Number(bi) / 1e18; }
  function daiToWei(str) {
    var s = String(str == null ? "" : str).trim();
    if (!/^\d+(?:\.\d{1,6})?$/.test(s)) throw new Error("请输入合法的 DAI 数量（如 500 或 0）");
    var p = s.split("."), whole = BigInt(p[0] || "0"), frac = BigInt((p[1] || "").padEnd(18, "0").slice(0, 18));
    var v = whole * 1000000000000000000n + frac;
    if (v > 50000n * 1000000000000000000n) throw new Error("单次有限授权上限 50,000 DAI（严禁无限授权）");
    return v;
  }
  function initGasRefill(rid) {
    var box = document.getElementById("ptn-gas-box");
    if (!box) return;
    function setMsg(txt, cls) {
      var m = document.getElementById("ptn-gas-msg");
      if (!m) return;
      m.className = "ptn-gas-msg" + (cls ? " " + cls : "");
      m.textContent = txt || "";
    }
    function setBusy(on) {
      box.querySelectorAll("button").forEach(function (b) { b.disabled = !!on; });
    }
    function connectAnubis(requireSrc) {
      var eth;
      return A.wallets.choose().then(function (p) {
        eth = p;
        return A.wallets.ask(eth, { method: "eth_requestAccounts" });
      }).then(function (accts) {
        var acct = String((accts && accts[0]) || "").toLowerCase();
        if (!acct) throw new Error("未获取到钱包地址，请先连接钱包");
        if (requireSrc && acct !== GAS_SRC) {
          throw new Error("请切换到谷歌收款钱包 " + GAS_SRC.slice(0, 6) + "…" + GAS_SRC.slice(-4) + " 再授权（当前连接的是 " + acct.slice(0, 6) + "…" + acct.slice(-4) + "）");
        }
        return A.wallet.switchTo(eth, "anubis").then(function () { return { eth: eth, acct: acct }; });
      });
    }
    function doApprove(valStr) {
      var wei;
      try { wei = daiToWei(valStr); } catch (e) { setMsg("❌ " + (e.message || e), "bad"); return; }
      var isRevoke = wei === 0n;
      var label = isRevoke ? "撤销自动补 Gas 授权（额度归 0）" : "授权 " + fm(Number(valStr), 2) + " DAI 给自动补 Gas 合约";
      setBusy(true);
      setMsg("正在连接谷歌收款钱包并切到 Anubis 链…");
      connectAnubis(true).then(function (w) {
        setMsg("请在钱包里确认：" + label + "…");
        var data = "0x095ea7b3" + pad64(GAS_REFILL) + pad64(wei.toString(16));
        return A.wallets.ask(w.eth, { method: "eth_sendTransaction", params: [{ from: w.acct, to: GAS_DAI, data: data }] });
      }).then(function (hash) {
        setMsg("已提交链上，正在等待确认（" + String(hash).slice(0, 12) + "…）");
        return A.wallet.waitOn("anubis", hash).then(function () { return hash; });
      }).then(function () {
        setBusy(false);
        loadGas(isRevoke ? "✅ 已撤销授权（额度已归 0），机器人无法再自动扣款。" : "✅ " + label + " 成功！拆单机器人将在 60 秒内自动给低于阈值的钱包补气，你也可以直接点下方「⚡ 立即补气」。");
      }, function (e) {
        setBusy(false);
        setMsg("❌ " + (A.wallet && A.wallet.error ? A.wallet.error(e) : (e && e.message) || String(e)), "bad");
      });
    }
    function doRefill(target, name) {
      var allowed = {}; allowed[GAS_SRC] = 1; GAS_KEEPERS.forEach(function (k) { allowed[k.a] = 1; });
      setBusy(true);
      setMsg("正在连接钱包触发「" + name + "」补气…");
      connectAnubis(false).then(function (w) {
        if (!allowed[w.acct]) throw new Error("请用谷歌收款钱包 " + GAS_SRC.slice(0, 6) + "…" + GAS_SRC.slice(-4) + " 触发手动补气（机器人后台也会在 60 秒内自动触发）");
        setMsg("请在钱包里确认给「" + name + "」补气…");
        var data = "0x833f43c2" + pad64(target);
        return A.wallets.ask(w.eth, { method: "eth_sendTransaction", params: [{ from: w.acct, to: GAS_REFILL, data: data }] });
      }).then(function (hash) {
        setMsg("补气交易已提交，等待链上确认（" + String(hash).slice(0, 12) + "…）");
        return A.wallet.waitOn("anubis", hash);
      }).then(function () {
        setBusy(false);
        loadGas("✅ 已成功为「" + name + "」补充 Gas！");
      }, function (e) {
        setBusy(false);
        setMsg("❌ " + (A.wallet && A.wallet.error ? A.wallet.error(e) : (e && e.message) || String(e)), "bad");
      });
    }
    function loadGas(bannerMsg) {
      A.call(GAS_REFILL, "0x4e69d560").then(function (hex) {
        if (!A.isCurrent(rid)) return;
        var srcBal = weiNum(wordBi(hex, 0));
        var allowBi = wordBi(hex, 1);
        var srcAllow = allowBi > 1000000000n * 1000000000000000000n ? Infinity : weiNum(allowBi);
        var todayUsed = weiNum(wordBi(hex, 2));
        var dailyCap = weiNum(wordBi(hex, 3)) || 150;
        var bals = [weiNum(wordBi(hex, 4)), weiNum(wordBi(hex, 5)), weiNum(wordBi(hex, 6))];
        var totalAll = weiNum(wordBi(hex, 7));

        var enabled = srcAllow >= 30;
        var lowKeepers = GAS_KEEPERS.filter(function (k, idx) { return bals[idx] < k.min; });
        var gasWarn = !enabled || lowKeepers.length > 0;
        var statusChip = srcAllow <= 0 ? '<span class="ptn-fdc bad">⏸ 未授权（待开启）</span>'
          : srcAllow < 30 ? '<span class="ptn-fdc bad">⚠️ 剩余额度偏低</span>'
          : '<span class="ptn-fdc ok">✅ 自动补气已启用</span>';
        var allowTxt = srcAllow === Infinity ? "无限（建议改为有限额度）" : fm(srcAllow, 2) + " DAI";
        var availSrc = Math.max(0, srcBal - 10);
        var capLeft = Math.max(0, dailyCap - todayUsed);

        // 更新折叠条摘要；异常时自动展开并插入顶部待办提醒
        var sumEl = document.getElementById("ptn-gas-sum");
        var foldEl = document.getElementById("ptn-gas-fold");
        var slotEl = document.getElementById("ptn-pay-gas-slot");
        if (sumEl) {
          sumEl.className = "ptn-fdc " + (gasWarn ? "bad" : "ok");
          sumEl.textContent = gasWarn
            ? (!enabled ? "⚠️ 授权额度偏低（" + allowTxt + "）" : ("⚠️ " + lowKeepers.length + " 个钱包待补气"))
            : ("✅ 已启用 · 剩余额度 " + allowTxt + " · 3 钱包充足");
        }
        if (foldEl) {
          if (gasWarn) { foldEl.classList.add("warn"); foldEl.open = true; }
          else foldEl.classList.remove("warn");
        }
        if (slotEl) {
          if (gasWarn) {
            slotEl.innerHTML =
              '<div class="ptn-pay-row urgent">' +
                '<div class="ptn-pay-main">' +
                  '<div class="ptn-pay-top"><b>⛽ 机器人自动补 Gas 授权</b><span class="ptn-fdc bad">' + (!enabled ? "额度不足" : (lowKeepers.length + " 个钱包低气")) + "</span></div>" +
                  '<div class="ptn-pay-num">当前授权额度 <b>' + esc(allowTxt) + "</b><span> · 谷歌钱包余额 " + fm(srcBal, 2) + " DAI</span></div>" +
                "</div>" +
                '<div class="ptn-pay-act"><button type="button" class="ptn-qtx pri ptn-pay-go" id="ptn-go-gas">⛽ 去授权 / 补气</button></div>' +
              "</div>";
            var gg = document.getElementById("ptn-go-gas");
            if (gg) gg.onclick = function () {
              if (foldEl) { foldEl.open = true; foldEl.scrollIntoView({ behavior: "smooth", block: "start" }); }
            };
          } else {
            slotEl.innerHTML = "";
          }
        }

        var kCards = GAS_KEEPERS.map(function (k, idx) {
          var b = bals[idx], low = b < k.min;
          var estAdd = low ? Math.min(k.tgt - b, availSrc, srcAllow === Infinity ? 1e9 : srcAllow, capLeft) : 0;
          var canNow = low && estAdd >= 1;
          var chip = low ? '<span class="ptn-fdc bad">⚡ 待补</span>' : '<span class="ptn-fdc ok">✅ 充足</span>';
          return '<div class="ptn-gas-k' + (low ? " low" : "") + '">' +
            '<div class="ptn-gas-kh"><b>' + esc(k.n) + "</b>" + chip + "</div>" +
            '<div class="ptn-gas-kv">' + fm(b, 4) + "<small>DAI</small></div>" +
            '<div class="ptn-gas-kr"><span>低于 ' + k.min + " → 自动补到 " + k.tgt + ' DAI</span><a class="mono" href="#/scan/' + k.a + '">' + k.a.slice(0, 6) + "…" + k.a.slice(-4) + " ›</a></div>" +
            '<div class="ptn-gas-kr"><span>' + esc(k.desc) + "</span>" +
            (canNow ? '<button type="button" class="nm-go" style="padding:4px 10px;min-height:32px;font-size:12px" data-grf="' + idx + '">⚡ 立即补 +' + fm(estAdd, 1) + " DAI</button>" : (low && srcAllow < 1 ? '<span style="color:#b45309;font-weight:600">授权后自动补</span>' : "")) +
            "</div></div>";
        }).join("");

        box.innerHTML =
          '<div class="ptn-gas-top">' +
            '<div class="ptn-gas-top-l">' + statusChip + '<a class="mono" href="#/scan/' + GAS_REFILL + '">合约 ' + GAS_REFILL.slice(0, 6) + "…" + GAS_REFILL.slice(-4) + " ›</a></div>" +
            '<div class="ptn-gas-top-r"><button type="button" class="ghost" id="ptn-gas-ref" style="padding:5px 10px;min-height:34px;font-size:12.5px">🔄 刷新链上状态</button></div>' +
          "</div>" +
          '<p class="ptn-gas-sec">🔒 <b>无管理员 · 不可升级 · 零私钥上服务器</b>：仅允许从谷歌收款钱包（<code>0xedb9…1e6</code>）按下方有限授权额度给这 3 个官方 Gas 钱包补气；全站每日硬顶 <b>150 DAI</b>，谷歌钱包永远保留至少 <b>10 DAI</b> 付 Gas；随时可点「撤销授权」一键归零。</p>' +
          '<div class="ptn-gas-stats">' +
            '<div class="ptn-gas-st"><small>谷歌收款钱包 DAI</small><b>' + fm(srcBal, 2) + " DAI</b></div>" +
            '<div class="ptn-gas-st ' + (enabled ? "on" : "off") + '"><small>当前已授权有限额度</small><b>' + allowTxt + "</b></div>" +
            '<div class="ptn-gas-st"><small>今日已补 / 硬顶</small><b>' + fm(todayUsed, 2) + " / " + fm(dailyCap, 0) + " DAI</b></div>" +
            '<div class="ptn-gas-st"><small>历史累计自动补气</small><b>' + fm(totalAll, 2) + " DAI</b></div>" +
          "</div>" +
          '<div class="ptn-gas-ks">' + kCards + "</div>" +
          '<div class="ptn-gas-btns">' +
            '<button type="button" class="nm-go" data-gap="500">✅ 授权 500 DAI（推荐）</button>' +
            '<button type="button" class="ghost" data-gap="1000">授权 1,000 DAI</button>' +
            '<button type="button" class="ghost" data-gap="2000">授权 2,000 DAI</button>' +
            (srcAllow > 0 ? '<button type="button" class="ghost" data-gap="0" style="color:#c0392b;border-color:#fca5a5">🛑 撤销授权（设为 0）</button>' : "") +
          "</div>" +
          '<div class="ptn-gas-cust">' +
            '<input id="ptn-gas-amt" type="number" inputmode="decimal" min="0" max="50000" step="1" placeholder="自定义有限额度（如 300 DAI）">' +
            '<button type="button" class="ghost" id="ptn-gas-go">按自定义额度授权</button>' +
          "</div>" +
          '<p class="ptn-gas-msg' + (bannerMsg ? " ok" : "") + '" id="ptn-gas-msg">' + esc(bannerMsg || "") + "</p>";

        var refBtn = document.getElementById("ptn-gas-ref");
        if (refBtn) refBtn.onclick = function () { refBtn.disabled = true; loadGas(""); };
        box.querySelectorAll("[data-gap]").forEach(function (b) {
          b.onclick = function () { doApprove(b.getAttribute("data-gap")); };
        });
        var goBtn = document.getElementById("ptn-gas-go"), amtInp = document.getElementById("ptn-gas-amt");
        if (goBtn && amtInp) goBtn.onclick = function () { doApprove(amtInp.value); };
        box.querySelectorAll("[data-grf]").forEach(function (b) {
          b.onclick = function () {
            var k = GAS_KEEPERS[+b.getAttribute("data-grf")];
            if (k) doRefill(k.a, k.n);
          };
        });
      }, function (e) {
        if (!A.isCurrent(rid)) return;
        box.innerHTML = '<p class="nm-bad" style="margin:0">读取自动补 Gas 合约失败：' + esc((e && e.message) || e) + ' <button type="button" class="ghost" id="ptn-gas-retry" style="margin-left:8px;padding:4px 10px">重试</button></p>';
        var rb = document.getElementById("ptn-gas-retry");
        if (rb) rb.onclick = function () { loadGas(""); };
      });
    }
    loadGas("");
  }

  // ⚡ 闪兑后台深度报表（#/partner/swap）：聚合 + 美股 + OTC 闪兑全通道币种排行、六链/路由分布、活跃大户与逐笔实单
  function renderSwapReport(rid, j, refreshFn) {
    var allTxs = Array.isArray(j.txs) ? j.txs : [];
    var funnel = Array.isArray(j.dailyFunnel) ? j.dailyFunnel : [];
    var meta = j.meta || {};
    var todayD = j.today || new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
    var dayBack = function (n) { return new Date(Date.parse(todayD + "T00:00:00+08:00") - n * 86400e3 + 8 * 3600e3).toISOString().slice(0, 10); };
    var yestD = dayBack(1), d7 = dayBack(6), d30 = dayBack(29);

    var CHAINS_N = { anubis: "Anubis", base: "Base", bsc: "BSC", ethereum: "以太坊", arbitrum: "Arbitrum", polygon: "Polygon" };
    var CHAIN_ORD = ["anubis", "base", "bsc", "ethereum", "arbitrum", "polygon"];
    var CHAN_N = { all: "全部通道", agg: "🚀 多链聚合", stocks: "📈 美股闪兑", otc: "⚡ OTC 闪兑" };
    var VIA_N = { anubis: "RocketSwap / AiSwap", binance: "币安 Web3", okx: "OKX Web3", openocean: "OpenOcean", kyber: "KyberSwap", para: "ParaSwap", otc: "OTC 闪兑路由" };
    var CAT_N = { stock: "美股", major: "主流", eco: "生态", otc: "OTC", alt: "热门", stable: "稳定币", custom: "自选" };

    var st = {
      period: "w7",
      channel: "all",
      chain: "all",
      sort: "vol",
      side: "all",
      selCoin: "",
      selWallet: "",
      q: "",
      coinsAll: false,
      tradersOpen: false,
      txOpen: true,
      txLim: 20
    };

    // 如果近 7 天是空的但近 30 天有数据，自动切到近 30 天
    var inPeriod = function (t, p) {
      if (p === "d0") return t.day === todayD;
      if (p === "d1") return t.day === yestD;
      if (p === "w7") return t.day >= d7;
      return t.day >= d30;
    };
    if (!allTxs.some(function (t) { return inPeriod(t, "w7"); }) && allTxs.length) st.period = "w30";

    var txExp = function (t) {
      if (t.chain === "base") return ["https://basescan.org/tx/" + t.tx, true];
      if (t.chain === "bsc") return ["https://bscscan.com/tx/" + t.tx, true];
      if (t.chain === "arbitrum") return ["https://arbiscan.io/tx/" + t.tx, true];
      if (t.chain === "polygon") return ["https://polygonscan.com/tx/" + t.tx, true];
      if (t.chain === "ethereum") return ["https://etherscan.io/tx/" + t.tx, true];
      return ["#/scan/" + t.tx, false];
    };
    var addrExp = function (chain, addr) {
      if (chain === "base") return ["https://basescan.org/address/" + addr, true];
      if (chain === "bsc") return ["https://bscscan.com/address/" + addr, true];
      if (chain === "arbitrum") return ["https://arbiscan.io/address/" + addr, true];
      if (chain === "polygon") return ["https://polygonscan.com/address/" + addr, true];
      if (chain === "ethereum") return ["https://etherscan.io/address/" + addr, true];
      return ["#/scan/" + addr, false];
    };
    var fAmt = function (v) {
      var n = Number(v) || 0;
      if (n >= 1000) return fm(n, 1);
      if (n >= 1) return fm(n, 4);
      return Number(n.toFixed(6)).toString();
    };
    var fUsd = function (v) { return "$" + fm(v, Math.abs(v) >= 100 ? 0 : 2); };

    function paint() {
      var pTxs = allTxs.filter(function (t) { return inPeriod(t, st.period); });
      var chTxs = pTxs.filter(function (t) { return st.channel === "all" || t.channel === st.channel; });
      var baseTxs = chTxs.filter(function (t) { return st.chain === "all" || t.chain === st.chain; });

      // 周期计数与通道/链计数
      var cntP = { d0: 0, d1: 0, w7: 0, w30: 0 };
      allTxs.forEach(function (t) {
        if (t.day === todayD) cntP.d0++;
        if (t.day === yestD) cntP.d1++;
        if (t.day >= d7) cntP.w7++;
        if (t.day >= d30) cntP.w30++;
      });
      var cntCh = { all: pTxs.length, agg: 0, stocks: 0, otc: 0 };
      pTxs.forEach(function (t) { cntCh[t.channel] = (cntCh[t.channel] || 0) + 1; });
      var cntChain = { all: chTxs.length };
      chTxs.forEach(function (t) { cntChain[t.chain] = (cntChain[t.chain] || 0) + 1; });

      // 汇总统计：KPI、币种排行、链分布、路由分布、大户钱包
      var totVol = 0, buyVol = 0, sellVol = 0, totFee = 0, feeAgg = 0, feeOtc = 0;
      var buyN = 0, sellN = 0, swapN = 0;
      var walletMap = {}, coinMap = {}, chainMap = {}, viaMap = {};

      baseTxs.forEach(function (t) {
        var v = Number(t.volUsd) || 0, fe = Number(t.feeUsd) || 0;
        totVol += v; totFee += fe;
        if (t.channel === "otc") feeOtc += fe; else feeAgg += fe;
        if (t.side === "buy") { buyN++; buyVol += v; }
        else if (t.side === "sell") { sellN++; sellVol += v; }
        else swapN++;

        // 币种聚合（按 chain + assetSym + channel 区分清晰；同名跨链保留链标签）
        var ck = t.chain + "|" + (t.assetSym || t.feeSym || "?") + "|" + (t.channel === "otc" ? "otc" : "dex");
        var C = coinMap[ck] || (coinMap[ck] = {
          key: ck, sym: t.assetSym || t.feeSym || "?", cn: t.assetCn || "", chain: t.chain, channel: t.channel,
          cat: t.assetCat || (t.channel === "stocks" ? "stock" : t.channel === "otc" ? "otc" : "custom"),
          addr: t.assetAddr || "", n: 0, buyN: 0, sellN: 0, swapN: 0,
          vol: 0, buyVol: 0, sellVol: 0, fee: 0, buyQty: 0, sellQty: 0, users: {}
        });
        C.n++; C.vol += v; C.fee += fe;
        if (t.payer) C.users[t.payer] = 1;
        if (t.side === "buy") { C.buyN++; C.buyVol += v; C.buyQty += Number(t.outAmt) || 0; }
        else if (t.side === "sell") { C.sellN++; C.sellVol += v; C.sellQty += Number(t.inAmt) || 0; }
        else { C.swapN++; C.buyQty += Number(t.outAmt) || 0; }

        // 链分布
        var CH = chainMap[t.chain] || (chainMap[t.chain] = { chain: t.chain, n: 0, vol: 0, fee: 0, users: {} });
        CH.n++; CH.vol += v; CH.fee += fe; if (t.payer) CH.users[t.payer] = 1;

        // 路由分布
        var vk = t.via || (t.channel === "otc" ? "otc" : "anubis");
        var VR = viaMap[vk] || (viaMap[vk] = { via: vk, n: 0, vol: 0, fee: 0, users: {} });
        VR.n++; VR.vol += v; VR.fee += fe; if (t.payer) VR.users[t.payer] = 1;

        // 交易钱包
        if (t.payer) {
          var W = walletMap[t.payer] || (walletMap[t.payer] = { addr: t.payer, n: 0, vol: 0, fee: 0, coins: {}, chains: {}, last: 0 });
          W.n++; W.vol += v; W.fee += fe;
          if (t.assetSym) W.coins[t.assetSym] = (W.coins[t.assetSym] || 0) + 1;
          W.chains[t.chain] = 1;
          if (t.t > W.last) W.last = t.t;
        }
      });

      var traders = Object.keys(walletMap).map(function (k) { return walletMap[k]; }).sort(function (a, b) { return b.vol - a.vol || b.n - a.n; });
      var repeatU = traders.filter(function (w) { return w.n >= 2; }).length;
      var avgTicket = baseTxs.length ? totVol / baseTxs.length : 0;

      var coins = Object.keys(coinMap).map(function (k) {
        var c = coinMap[k]; c.u = Object.keys(c.users).length; return c;
      }).sort(function (a, b) {
        if (st.sort === "n") return b.n - a.n || b.vol - a.vol;
        if (st.sort === "u") return b.u - a.u || b.vol - a.vol;
        if (st.sort === "fee") return b.fee - a.fee || b.vol - a.vol;
        return b.vol - a.vol || b.n - a.n;
      });
      var topCoin = coins[0] || null;
      var chainsList = Object.keys(chainMap).map(function (k) { var c = chainMap[k]; c.u = Object.keys(c.users).length; return c; }).sort(function (a, b) { return b.vol - a.vol || b.n - a.n; });
      var viasList = Object.keys(viaMap).map(function (k) { var v = viaMap[k]; v.u = Object.keys(v.users).length; return v; }).sort(function (a, b) { return b.vol - a.vol || b.n - a.n; });

      // 漏斗统计（匹配周期）
      var fnSlice = funnel.filter(function (f) {
        if (st.period === "d0") return f.day === todayD;
        if (st.period === "d1") return f.day === yestD;
        if (st.period === "w7") return f.day >= d7;
        return true;
      });
      var pvStk = fnSlice.reduce(function (s, x) { return s + (x.pvStocks || 0); }, 0);
      var pvOtc = fnSlice.reduce(function (s, x) { return s + (x.pvOtcSwap || 0); }, 0);
      var swpOpen = fnSlice.reduce(function (s, x) { return s + (x.swpOpen || 0); }, 0);

      // 明细表筛选
      var qLow = st.q.trim().toLowerCase();
      var detailTxs = baseTxs.filter(function (t) {
        if (st.selCoin) {
          var ck = t.chain + "|" + (t.assetSym || t.feeSym || "?") + "|" + (t.channel === "otc" ? "otc" : "dex");
          if (ck !== st.selCoin) return false;
        }
        if (st.selWallet && t.payer !== st.selWallet) return false;
        if (st.side !== "all" && t.side !== st.side) return false;
        if (qLow) {
          var hay = ((t.assetSym || "") + " " + (t.assetCn || "") + " " + (t.inSym || "") + " " + (t.outSym || "") + " " + (t.payer || "") + " " + (t.tx || "") + " " + (t.via || "")).toLowerCase();
          if (hay.indexOf(qLow) < 0) return false;
        }
        return true;
      });

      var backHrs = meta.anubisBackfillLeft > 0 ? Math.ceil(meta.anubisBackfillLeft / 3500) : 0;
      var syncBar = (backHrs > 0 || meta.pendingCount > 0)
        ? '<div class="sr-sync"><span>⏳ 链上历史索引继续中：' + (meta.pendingCount > 0 ? "待解码 " + meta.pendingCount + " 笔" : "") + (backHrs > 0 ? (meta.pendingCount > 0 ? " · " : "") + "剩余约 " + backHrs + " 小时历史区块" : "") + '</span><button type="button" class="ghost" id="sr-backfill">继续补扫一批 ›</button></div>'
        : "";

      // 顶部栏 + 筛选栏
      var h = '<section class="card ptn-top sr-page">' +
        '<div class="sr-hd"><div><h2>⚡ 闪兑后台深度报表</h2><p class="muted" style="margin:3px 0 0;font-size:12.5px">链上回执实测还原：客户具体闪兑了哪些币种、买卖方向、成交额与实收手续费 · 同步于 ' + tm(meta.syncedAt || j.at) + '</p></div>' +
        '<div class="sr-hd-acts"><a class="ghost" href="#/partner">← 数据面板</a><button type="button" class="ghost" id="sr-ref">🔄 刷新同步</button></div></div>' +
        A.adNav("swap") +
        syncBar +
        '<div class="sr-filters">' +
          '<div class="ptn-tabs" id="sr-ptabs">' +
            [["d0", "今天"], ["d1", "昨天"], ["w7", "近 7 天"], ["w30", "近 30 天"]].map(function (p) {
              return '<button type="button" data-p="' + p[0] + '"' + (st.period === p[0] ? ' class="on"' : "") + ">" + p[1] + (cntP[p[0]] ? " <em>" + cntP[p[0]] + "</em>" : "") + "</button>";
            }).join("") +
          "</div>" +
          '<div class="ptn-tabs" id="sr-chtabs">' +
            ["all", "agg", "stocks", "otc"].map(function (k) {
              return '<button type="button" data-ch="' + k + '"' + (st.channel === k ? ' class="on"' : "") + ">" + CHAN_N[k] + (cntCh[k] ? " <em>" + cntCh[k] + "</em>" : "") + "</button>";
            }).join("") +
          "</div>" +
          '<div class="sr-chains" id="sr-chains">' +
            '<button type="button" data-c="all"' + (st.chain === "all" ? ' class="on"' : "") + '>全 6 链' + (cntChain.all ? " (" + cntChain.all + ")" : "") + "</button>" +
            CHAIN_ORD.map(function (c) {
              return '<button type="button" data-c="' + c + '"' + (st.chain === c ? ' class="on"' : "") + ">" + CHAINS_N[c] + (cntChain[c] ? " (" + cntChain[c] + ")" : "") + "</button>";
            }).join("") +
          "</div>" +
        "</div>";

      // 5 张核心 KPI 卡
      h += '<div class="sr-kpis">' +
        '<div class="sr-kpi hero"><small>闪兑总成交额（链上实测）</small><b>' + fUsd(totVol) + '</b><span>买 ' + fUsd(buyVol) + " · 卖 " + fUsd(sellVol) + "</span></div>" +
        '<div class="sr-kpi fee"><small>平台实收手续费</small><b>' + fUsd(totFee) + '</b><span>聚合/美股 ' + fUsd(feeAgg) + " · OTC " + fUsd(feeOtc) + "</span></div>" +
        '<div class="sr-kpi"><small>闪兑总笔数</small><b>' + fm(baseTxs.length, 0) + ' 笔</b><span>买 ' + buyN + " · 卖 " + sellN + (swapN ? " · 互换 " + swapN : "") + "</span></div>" +
        '<div class="sr-kpi"><small>去重交易客户</small><b>' + fm(traders.length, 0) + ' 人</b><span>客单价 ' + fUsd(avgTicket) + " · 复购 " + repeatU + " 人</span></div>" +
        '<div class="sr-kpi hot"><small>最热闪兑币种 Top 1</small><b>' + (topCoin ? esc(topCoin.sym) : "暂无") + '</b><span>' + (topCoin ? fUsd(topCoin.vol) + " · " + topCoin.n + " 笔 · " + topCoin.u + " 人" : "所选时段暂无成交") + "</span></div>" +
      "</div>";

      // 🔥 核心看板：客户闪兑币种明细排行
      var showCoins = st.coinsAll ? coins : coins.slice(0, 15);
      h += '<div class="sr-sec"><div class="sr-sec-hd"><h3 class="ad-h" style="margin:0">🔥 客户闪兑币种明细排行（共 ' + coins.length + ' 种币）</h3>' +
        '<div class="ptn-tabs" id="sr-sort">' +
          [["vol", "按成交额"], ["n", "按笔数"], ["u", "按人数"], ["fee", "按手续费"]].map(function (s) {
            return '<button type="button" data-s="' + s[0] + '"' + (st.sort === s[0] ? ' class="on"' : "") + ">" + s[1] + "</button>";
          }).join("") +
        "</div></div>" +
        '<p class="muted" style="margin:2px 0 8px;font-size:12px">点击任意币种行，自动筛选下方逐笔链上实单明细；绿色代表客户买入该币、红色代表客户卖出该币。</p>';

      if (!coins.length) {
        h += '<p class="muted" style="padding:18px 8px;text-align:center">当前筛选条件下暂无链上闪兑成交记录（可切换「近 7 天 / 近 30 天」或点「继续补扫历史」）。</p>';
      } else {
        h += '<div class="tbl-wrap"><table class="cards sr-ctbl"><thead><tr>' +
          '<th class="l">币种 / 公链</th><th>客户数</th><th>笔数（买/卖）</th><th>总成交额</th><th class="l">买卖净流向</th><th>累计交易量</th><th>实收手续费</th></tr></thead><tbody>' +
          showCoins.map(function (c, idx) {
            var net = c.buyVol - c.sellVol;
            var bp = c.vol > 0 ? Math.round(c.buyVol / c.vol * 100) : 50;
            var isSel = st.selCoin === c.key;
            var rank = idx < 3 ? ["🥇", "🥈", "🥉"][idx] : (idx + 1) + ".";
            var qtyTxt = [];
            if (c.buyQty > 0) qtyTxt.push('<span class="up">买 ' + fAmt(c.buyQty) + "</span>");
            if (c.sellQty > 0) qtyTxt.push('<span class="down">卖 ' + fAmt(c.sellQty) + "</span>");
            return '<tr class="sr-crow' + (isSel ? " on" : "") + '" data-ck="' + esc(c.key) + '">' +
              '<td data-l="币种" class="l"><div class="sr-cname"><span class="sr-rk">' + rank + '</span><div><b>' + esc(c.sym) + '</b>' + (c.cn && c.cn !== c.sym ? ' <small class="muted">' + esc(c.cn) + "</small>" : "") +
                '<div class="sr-tags"><i class="sr-ch">' + esc(CHAINS_N[c.chain] || c.chain) + '</i><i class="sr-cat ' + esc(c.cat) + '">' + esc(CAT_N[c.cat] || c.cat) + "</i></div></div></div></td>" +
              '<td data-l="客户数"><b>' + c.u + '</b> 人</td>' +
              '<td data-l="笔数"><b>' + c.n + '</b><small class="sr-bs"><i class="up">买' + c.buyN + '</i> / <i class="down">卖' + c.sellN + "</i></small></td>" +
              '<td data-l="总成交额"><b>' + fUsd(c.vol) + '</b><small class="muted">买' + fUsd(c.buyVol) + " · 卖" + fUsd(c.sellVol) + "</small></td>" +
              '<td data-l="买卖净流向" class="l"><div class="sr-flow"><div class="sr-fbar"><i style="width:' + bp + '%"></i></div><small class="' + (net >= 0 ? "up" : "down") + '">' + (net >= 0 ? "净买 +" : "净卖 −") + fUsd(Math.abs(net)) + "</small></div></td>" +
              '<td data-l="累计交易量">' + (qtyTxt.length ? qtyTxt.join("<br>") + ' <small class="muted">' + esc(c.sym) + "</small>" : "—") + "</td>" +
              '<td data-l="实收手续费"><b class="up">+' + fUsd(c.fee) + "</b></td></tr>";
          }).join("") + "</tbody></table></div>" +
          (coins.length > 15 ? '<div class="tg-more-bar"><button type="button" class="ghost" id="sr-coins-all">' + (st.coinsAll ? "收起币种列表 ▴" : "展开全部 " + coins.length + " 种币 ▾") + "</button></div>" : "");
      }
      h += "</div>";

      // 双栏：六链分布 + 路由通道分布
      var barRows = function (arr, nameFn, tot) {
        if (!arr.length) return '<p class="muted" style="margin:6px 0">暂无成交</p>';
        return arr.map(function (x) {
          var pc = tot > 0 ? Math.round(x.vol / tot * 100) : 0;
          return '<div class="sr-dist-r"><div class="sr-dist-t"><b>' + esc(nameFn(x)) + '</b><span>' + x.u + " 人 · " + x.n + " 笔 · <b>" + fUsd(x.vol) + '</b> <small class="up">(费 ' + fUsd(x.fee) + ")</small></span></div>" +
            '<div class="sr-dist-b"><i style="width:' + Math.max(2, pc) + '%"></i></div></div>';
        }).join("");
      };
      h += '<div class="sr-grid2">' +
        '<div class="sr-box"><h3 class="ad-h" style="margin:0 0 8px">⛓️ 六链闪兑分布</h3>' + barRows(chainsList, function (x) { return CHAINS_N[x.chain] || x.chain; }, totVol) + "</div>" +
        '<div class="sr-box"><h3 class="ad-h" style="margin:0 0 8px">🧭 路由与通道占比</h3>' + barRows(viasList, function (x) { return VIA_N[x.via] || x.via; }, totVol) + "</div>" +
      "</div>";
      if (pvStk || pvOtc || swpOpen) {
        h += '<div class="sr-funnel">📊 同期访问漏斗（近 14 天内统计）：美股 / 聚合闪兑访问 <b>' + fm(pvStk, 0) + "</b> 人次 · OTC 闪兑访问 <b>" + fm(pvOtc, 0) + "</b> 人次" + (swpOpen ? " · 触发打开 <b>" + fm(swpOpen, 0) + "</b> 次" : "") + "</div>";
      }

      // 👥 活跃闪兑客户榜（默认折叠防刷屏）
      if (traders.length) {
        h += '<section class="tg-fold" style="margin-top:14px"><div class="tg-fold-hd">' +
          '<div class="tg-fold-title"><h3 class="ad-h" style="margin:0">👥 闪兑活跃客户榜</h3><span class="tg-cnt">共 ' + traders.length + " 个钱包 · 复购 " + repeatU + " 人</span></div>" +
          '<button type="button" class="ghost tg-btn-fold" id="sr-trd-tog">' + (st.tradersOpen ? "收起客户榜 ▴" : "展开客户榜（" + traders.length + "）▾") + "</button></div>" +
          (st.tradersOpen
            ? '<div class="tbl-wrap" style="margin-top:10px"><table class="cards"><thead><tr><th class="l">客户钱包</th><th class="l">闪兑过的币种</th><th>笔数</th><th>总成交额</th><th>贡献手续费</th><th>操作</th></tr></thead><tbody>' +
              traders.slice(0, 30).map(function (w) {
                var mainCh = Object.keys(w.chains)[0] || "anubis";
                var ax = addrExp(mainCh, w.addr);
                var coinTags = Object.keys(w.coins).sort(function (a, b) { return w.coins[b] - w.coins[a]; }).map(function (s) {
                  return '<i class="sr-ctag">' + esc(s) + "×" + w.coins[s] + "</i>";
                }).join(" ");
                return '<tr><td data-l="客户钱包" class="l"><a class="mono" href="' + ax[0] + '"' + (ax[1] ? ' target="_blank" rel="noopener"' : "") + ">" + esc(w.addr.slice(0, 8) + "…" + w.addr.slice(-6)) + '</a></td>' +
                  '<td data-l="闪兑币种" class="l"><div class="sr-ctags">' + coinTags + '</div></td>' +
                  '<td data-l="笔数">' + w.n + ' 笔</td>' +
                  '<td data-l="总成交额"><b>' + fUsd(w.vol) + '</b></td>' +
                  '<td data-l="贡献手续费"><b class="up">+' + fUsd(w.fee) + '</b></td>' +
                  '<td data-l="操作"><button type="button" class="ghost" style="padding:4px 10px;font-size:12px" data-fw="' + esc(w.addr) + '">筛 TA 的单</button></td></tr>';
              }).join("") + "</tbody></table></div>"
            : '<div class="tg-fold-hint" id="sr-trd-hint">已默认折叠，点「展开客户榜」查看哪些钱包闪兑最多及各自换了哪些币种。</div>') + "</section>";
      }

      // 📜 逐笔链上实单明细
      var activeChips = [];
      if (st.selCoin) {
        var sp = st.selCoin.split("|");
        activeChips.push('<span class="sr-chip">币种：' + esc(sp[1]) + "（" + esc(CHAINS_N[sp[0]] || sp[0]) + '）<button type="button" id="sr-clr-c">✕</button></span>');
      }
      if (st.selWallet) {
        activeChips.push('<span class="sr-chip">钱包：' + esc(st.selWallet.slice(0, 8) + "…" + st.selWallet.slice(-4)) + ' <button type="button" id="sr-clr-w">✕</button></span>');
      }
      var showTxs = detailTxs.slice(0, st.txLim);
      h += '<section class="tg-fold" style="margin-top:14px" id="sr-txsec"><div class="tg-fold-hd">' +
        '<div class="tg-fold-title"><h3 class="ad-h" style="margin:0">📜 逐笔链上实单明细</h3><span class="tg-cnt">共 ' + detailTxs.length + " 笔</span></div>" +
        '<div class="tg-fold-acts"><button type="button" class="ghost tg-btn-fold" id="sr-tx-tog">' + (st.txOpen ? "收起明细 ▴" : "展开明细 ▾") + '</button><button type="button" class="ghost" id="sr-csv" style="padding:6px 14px">📥 导出 CSV</button></div></div>';

      if (st.txOpen) {
        h += '<div class="sr-txtools">' +
          '<div class="ptn-tabs" id="sr-side">' +
            [["all", "全部方向"], ["buy", "买入"], ["sell", "卖出"]].map(function (x) {
              return '<button type="button" data-sd="' + x[0] + '"' + (st.side === x[0] ? ' class="on"' : "") + ">" + x[1] + "</button>";
            }).join("") +
          "</div>" +
          '<input class="tg-flt" id="sr-q" placeholder="筛选币种 / 钱包 / 哈希 / 路由…" value="' + esc(st.q) + '" autocomplete="off" spellcheck="false">' +
          (activeChips.length ? '<div class="sr-chips">' + activeChips.join("") + "</div>" : "") +
        "</div>";
        if (!detailTxs.length) {
          h += '<p class="muted" style="padding:14px 6px;text-align:center">没有匹配的闪兑实单。</p>';
        } else {
          h += '<div class="tbl-wrap" style="margin-top:8px"><table class="cards"><thead><tr>' +
            '<th class="l">时间</th><th class="l">公链 · 通道</th><th>方向</th><th class="l">完整交易对（付出 → 到手）</th><th>成交额</th><th>平台手续费</th><th class="l">路由</th><th class="l">客户钱包</th><th>链上</th></tr></thead><tbody>' +
            showTxs.map(function (t) {
              var ex = txExp(t), ax = addrExp(t.chain, t.payer);
              var sBadge = t.side === "buy" ? '<i class="sr-b buy">买入</i>' : t.side === "sell" ? '<i class="sr-b sell">卖出</i>' : '<i class="sr-b swap">互换</i>';
              var chTag = t.channel === "stocks" ? "美股" : t.channel === "otc" ? "OTC" : "聚合";
              var pairHtml = (t.inSym && t.outSym)
                ? '<span class="sr-pair">' + fAmt(t.inAmt) + " <b>" + esc(t.inSym) + "</b> → " + fAmt(t.outAmt) + " <b>" + esc(t.outSym) + "</b></span>"
                : '<b>' + esc(t.assetSym) + "</b>";
              return '<tr><td data-l="时间" class="l">' + tm(t.t) + '</td>' +
                '<td data-l="公链·通道" class="l"><i class="sr-ch">' + esc(CHAINS_N[t.chain] || t.chain) + '</i> <small class="muted">' + chTag + '</small></td>' +
                '<td data-l="方向">' + sBadge + '</td>' +
                '<td data-l="交易对" class="l">' + pairHtml + '</td>' +
                '<td data-l="成交额"><b>' + fUsd(t.volUsd) + '</b></td>' +
                '<td data-l="平台手续费"><b class="up">+' + fUsd(t.feeUsd) + '</b><small class="muted" style="display:block">' + fAmt(t.feeAmt) + " " + esc(t.feeSym) + "</small></td>" +
                '<td data-l="路由" class="l"><small>' + esc(VIA_N[t.via] || t.via) + '</small></td>' +
                '<td data-l="客户钱包" class="l"><a class="mono" href="' + ax[0] + '"' + (ax[1] ? ' target="_blank" rel="noopener"' : "") + ">" + esc((t.payer || "").slice(0, 6) + "…" + (t.payer || "").slice(-4)) + '</a></td>' +
                '<td data-l="链上"><a href="' + ex[0] + '"' + (ex[1] ? ' target="_blank" rel="noopener"' : "") + '>查链 ›</a></td></tr>';
            }).join("") + "</tbody></table></div>" +
            (detailTxs.length > st.txLim ? '<div class="tg-more-bar"><button type="button" class="ghost" id="sr-tx-more">显示更多（已显示 ' + st.txLim + " / " + detailTxs.length + " 笔）▾</button></div>" : "");
        }
      } else {
        h += '<div class="tg-fold-hint" id="sr-tx-hint">已折叠 ' + detailTxs.length + " 笔链上实单，点「展开明细」查看逐笔交易对与钱包。</div>";
      }
      h += "</section></section>";

      A.app.innerHTML = h;

      // 绑定全部交互事件（严格 CSP 兼容）
      var on = function (id, fn) { var el = document.getElementById(id); if (el) el.onclick = fn; };
      on("sr-ref", function () { refreshFn(true); });
      on("sr-backfill", function () { refreshFn(true); });
      on("sr-coins-all", function () { st.coinsAll = !st.coinsAll; paint(); });
      on("sr-trd-tog", function () { st.tradersOpen = !st.tradersOpen; paint(); });
      on("sr-trd-hint", function () { st.tradersOpen = true; paint(); });
      on("sr-tx-tog", function () { st.txOpen = !st.txOpen; paint(); });
      on("sr-tx-hint", function () { st.txOpen = true; paint(); });
      on("sr-tx-more", function () { st.txLim += 50; paint(); });
      on("sr-clr-c", function () { st.selCoin = ""; st.txLim = 20; paint(); });
      on("sr-clr-w", function () { st.selWallet = ""; st.txLim = 20; paint(); });

      var bindGroup = function (id, attr, prop) {
        var el = document.getElementById(id);
        if (!el) return;
        el.onclick = function (e) {
          var bt = e.target && e.target.closest ? e.target.closest("button[" + attr + "]") : null;
          if (!bt) return;
          st[prop] = bt.getAttribute(attr);
          if (prop === "period" || prop === "channel" || prop === "chain") { st.selCoin = ""; st.txLim = 20; }
          paint();
        };
      };
      bindGroup("sr-ptabs", "data-p", "period");
      bindGroup("sr-chtabs", "data-ch", "channel");
      bindGroup("sr-chains", "data-c", "chain");
      bindGroup("sr-sort", "data-s", "sort");
      bindGroup("sr-side", "data-sd", "side");

      [].forEach.call(A.app.querySelectorAll(".sr-crow[data-ck]"), function (tr) {
        tr.onclick = function () {
          var ck = tr.getAttribute("data-ck");
          st.selCoin = st.selCoin === ck ? "" : ck;
          st.txOpen = true; st.txLim = 20;
          paint();
          if (st.selCoin) {
            var sec = document.getElementById("sr-txsec");
            if (sec) sec.scrollIntoView({ behavior: "smooth", block: "nearest" });
          }
        };
      });
      [].forEach.call(A.app.querySelectorAll("button[data-fw]"), function (bt) {
        bt.onclick = function () {
          st.selWallet = bt.getAttribute("data-fw");
          st.txOpen = true; st.txLim = 20;
          paint();
          var sec = document.getElementById("sr-txsec");
          if (sec) sec.scrollIntoView({ behavior: "smooth", block: "nearest" });
        };
      });
      var qEl = document.getElementById("sr-q");
      if (qEl) {
        qEl.oninput = function () {
          st.q = qEl.value; st.txLim = 20;
          var pos = qEl.selectionStart;
          paint();
          var q2 = document.getElementById("sr-q");
          if (q2) { q2.focus(); try { q2.setSelectionRange(pos, pos); } catch (e) {} }
        };
      }
      on("sr-csv", function () {
        var rows = ["时间,公链,通道,方向,核心币种,付出数量,付出币种,到手数量,到手币种,成交额USD,平台手续费USD,手续费数量,手续费币种,路由,客户钱包,交易哈希"];
        detailTxs.forEach(function (t) {
          rows.push([tm(t.t), t.chain, t.channel, t.side, t.assetSym, t.inAmt, t.inSym, t.outAmt, t.outSym, t.volUsd, t.feeUsd, t.feeAmt, t.feeSym, t.via, t.payer, t.tx].join(","));
        });
        var a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob(["\ufeff" + rows.join("\n")], { type: "text/csv" }));
        a.download = "闪兑明细报表-" + st.period + "-" + todayD + ".csv";
        a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
      });
    }
    paint();
  }

  function loadSwapReport(rid, fresh) {
    var k = key();
    if (!k) {
      A.app.innerHTML = '<section class="card ptn-login"><h2>⚡ 闪兑后台深度报表</h2><p class="muted">输入站长 / 合伙人口令查看各链闪兑币种与实单明细。</p>' +
        '<input id="ptn-k" type="password" placeholder="口令" autocomplete="current-password"><button type="button" class="nm-go" id="ptn-go">进入</button></section>';
      var go = document.getElementById("ptn-go"), inp = document.getElementById("ptn-k");
      go.onclick = function () { var v = inp.value.trim(); if (!v) return; try { localStorage.setItem("ptnKey", v); } catch (e) {} loadSwapReport(rid, false); };
      inp.onkeydown = function (e) { if (e.key === "Enter") go.click(); };
      return;
    }
    A.app.innerHTML = '<section class="card"><p class="muted">正在从六链与链上回执同步闪兑币种明细…</p></section>';
    fetch("/api/swap-report?key=" + encodeURIComponent(k) + "&days=30" + (fresh ? "&fresh=1" : "")).then(function (r) { return r.json(); }).then(function (j) {
      if (!A.isCurrent(rid)) return;
      if (j.error) {
        if (/口令/.test(j.error)) { try { localStorage.removeItem("ptnKey"); } catch (e) {} return login(rid, j.error); }
        A.app.innerHTML = '<section class="card"><p class="nm-bad">' + esc(j.error) + "</p></section>";
        return;
      }
      renderSwapReport(rid, j, function (f) { loadSwapReport(rid, f); });
    }, function (e) {
      if (A.isCurrent(rid)) A.app.innerHTML = '<section class="card"><p class="nm-bad">闪兑报表读取失败：' + esc((e && e.message) || e) + "</p></section>";
    });
  }

  // 🛡️ 后台网页安全直转（站长 2026-12-10：免复制地址，自动双向核验 .ailgns 域名 + 官方登记地址 + 黑名单 + 防左手转右手）
  var PTN_TOKS = {
    DAI:    { sym: "DAI",    addr: "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14", dec: 18, ico: "icons/tokens/dai.png?v=1" },
    AiLGNS: { sym: "AiLGNS", addr: "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb", dec: 18, ico: "icons/tokens/ailgns.png?v=1" },
    LGNS:   { sym: "LGNS",   addr: "0x4d1d808a081fdac440703b3765fc61f8028c06b8", dec: 9,  ico: "icons/tokens/lgns.png?v=1" }
  };
  var PTN_REGS = {
    ailgns: "0xbc408e9d7350967e7247c917a086cb4ece0ed988",
    lgns:   "0x93af23fe74e5180f54f0996fa6bb6c157775f7f3"
  };

  function encAbiOneStr(str) {
    var u8 = new TextEncoder().encode(String(str || ""));
    var n = Math.ceil(u8.length / 32) * 32, hex = "";
    for (var i = 0; i < n; i++) hex += (i < u8.length ? u8[i] : 0).toString(16).padStart(2, "0");
    return pad64("20") + pad64(u8.length.toString(16)) + hex;
  }

  function raceTo(p, ms, fb) {
    return new Promise(function (res) {
      var done = false;
      var t = setTimeout(function () { if (!done) { done = true; res(fb); } }, ms);
      Promise.resolve(p).then(function (v) { if (!done) { done = true; clearTimeout(t); res(v); } }, function () { if (!done) { done = true; clearTimeout(t); res(fb); } });
    });
  }

  function forwardResolve(fullDom) {
    var m = String(fullDom || "").trim().toLowerCase().match(/^(.+)\.(ailgns|lgns)$/);
    if (!m || !PTN_REGS[m[2]]) return Promise.resolve("");
    var data = "0x461a4478" + encAbiOneStr(m[1]);
    return raceTo(A.call(PTN_REGS[m[2]], data).then(function (r) {
      var a = (r && r.length >= 66) ? ("0x" + r.slice(26, 66).toLowerCase()) : "";
      return /^0x0{40}$/.test(a) ? "" : a;
    }, function () { return ""; }), 6000, "");
  }

  var ptnDomCache = {};
  function reverseNameOf(addr) {
    var la = String(addr || "").trim().toLowerCase();
    if (!/^0x[0-9a-f]{40}$/.test(la)) return Promise.resolve("");
    if (Object.prototype.hasOwnProperty.call(ptnDomCache, la)) return Promise.resolve(ptnDomCache[la]);
    var callReg = function (reg, tld) {
      return raceTo(A.call(reg, "0xf5c57382" + pad64(la)).then(function (hex) {
        var lb = decAbiStr(hex).trim();
        return lb ? (lb + "." + tld) : "";
      }, function () { return ""; }), 5000, "");
    };
    return Promise.all([callReg(PTN_REGS.ailgns, "ailgns"), callReg(PTN_REGS.lgns, "lgns")]).then(function (rs) {
      var nm = rs[0] || rs[1] || "";
      ptnDomCache[la] = nm;
      return nm;
    });
  }

  function verifyDomainAndAddr(addr) {
    var la = String(addr || "").trim().toLowerCase();
    if (!/^0x[0-9a-f]{40}$/.test(la)) return Promise.resolve({ valid: false, addr: "", dom: "", fwd: "", bidirOk: false, mismatch: false, flagged: false });
    var flagged = !!((A.FLAG && A.FLAG[la]) || (A.STOLEN && A.STOLEN[la]));
    return reverseNameOf(la).then(function (dom) {
      dom = String(dom || "").trim();
      if (!dom) return { valid: true, addr: la, dom: "", fwd: "", bidirOk: false, mismatch: false, flagged: flagged };
      return forwardResolve(dom).then(function (fwd) {
        var bidirOk = !!fwd && fwd === la;
        var mismatch = !!fwd && fwd !== la;
        return { valid: true, addr: la, dom: dom, fwd: fwd, bidirOk: bidirOk, mismatch: mismatch, flagged: flagged };
      });
    });
  }

  function parseTokUnits(valStr, dec) {
    var s = String(valStr == null ? "" : valStr).trim().replace(/,/g, "");
    if (!/^\d+(?:\.\d+)?$/.test(s)) return 0n;
    var p = s.split("."), intP = p[0] || "0", fracP = (p[1] || "").slice(0, dec);
    while (fracP.length < dec) fracP += "0";
    return BigInt(intP) * (10n ** BigInt(dec)) + BigInt(fracP || "0");
  }

  function biToNum(bi, dec) {
    if (bi == null) return null;
    try {
      var b = BigInt(bi);
      if (dec === 9) return Number(b) / 1e9;
      return Number(b / (10n ** 12n)) / 1e6;
    } catch (e) { return null; }
  }

  function fmtAddrHi(a) {
    a = String(a || "");
    if (a.length !== 42) return esc(a);
    return '<b class="hi">' + esc(a.slice(0, 6)) + '</b><span class="mid">' + esc(a.slice(6, 36)) + '</span><b class="hi">' + esc(a.slice(36)) + "</b>";
  }

  var ptnAcctCb = null, ptnAcctBound = false;
  function bindPtnAcctHook(fn) {
    ptnAcctCb = fn;
    if (!ptnAcctBound && A.wallets && A.wallets.onAccounts) {
      ptnAcctBound = true;
      try { A.wallets.onAccounts(function (a) { if (ptnAcctCb) ptnAcctCb(a); }); } catch (e) {}
    }
  }

  function initPartnerTransfer(rid, j) {
    // 构建官方登记白名单索引（地址 → 官方名称），任何转账弹窗实时对照防仿冒
    var officialMap = {};
    (j.addrs || []).forEach(function (d) { if (d && d.a) officialMap[String(d.a).toLowerCase()] = d.n || ""; });
    (j.funds || []).forEach(function (f) { if (f && f.a && !officialMap[String(f.a).toLowerCase()]) officialMap[String(f.a).toLowerCase()] = f.n || ""; });
    ((j.split && j.split.parts) || []).forEach(function (y) { if (y && y.a) officialMap[String(y.a).toLowerCase()] = "合伙人 · " + y.n + " " + y.p + "%"; });
    if (j.split && j.split.transit && j.split.transit.a) officialMap[String(j.split.transit.a).toLowerCase()] = "分账中转钱包";
    if (j.need && j.need.a) officialMap[String(j.need.a).toLowerCase()] = "每日预言家奖池";

    // 页面卡片顺手补齐 .ailgns / .lgns 主域名标签，肉眼即可核对
    var byAddr = {};
    document.querySelectorAll("[data-ptn-dm]").forEach(function (el) {
      var a = String(el.getAttribute("data-ptn-dm") || "").toLowerCase();
      if (!/^0x[0-9a-f]{40}$/.test(a)) return;
      (byAddr[a] || (byAddr[a] = [])).push(el);
    });
    Object.keys(byAddr).forEach(function (a) {
      reverseNameOf(a).then(function (nm) {
        if (!nm || !A.isCurrent(rid)) return;
        byAddr[a].forEach(function (x) {
          x.innerHTML = '<span class="ptn-dm-ok">🌐 ' + esc(nm) + "</span>";
        });
      }, function () {});
    });

    var openModal = function (opts) {
      var old = document.getElementById("ptn-tx-mod");
      if (old) old.remove();

      var isFree = !!opts.free;
      var recTok = PTN_TOKS[opts.tok] ? opts.tok : "DAI";
      var st = {
        to: String(opts.to || "").toLowerCase(),
        label: opts.name || "",
        recTok: recTok,
        tok: recTok,
        amt: opts.amt != null ? String(opts.amt) : "",
        hint: opts.hint || "",
        preferSender: String(opts.preferSender || "").toLowerCase(),
        eth: null,
        acct: "",
        acctDom: "",
        bals: { DAI: null, AiLGNS: null, LGNS: null },
        ver: null,
        checking: false,
        busy: false,
        txHash: ""
      };

      var mod = document.createElement("div");
      mod.id = "ptn-tx-mod";
      mod.className = "modal";
      document.body.appendChild(mod);
      var closeMod = function () {
        bindPtnAcctHook(null);
        document.removeEventListener("keydown", onEsc);
        if (mod && mod.parentNode) mod.remove();
      };
      var onEsc = function (e) { if (e.key === "Escape" && !st.busy) closeMod(); };
      document.addEventListener("keydown", onEsc);
      mod.onclick = function (e) { if (e.target === mod && !st.busy) closeMod(); };

      bindPtnAcctHook(function (accts) {
        if (!document.getElementById("ptn-tx-mod")) { bindPtnAcctHook(null); return; }
        var a = String((accts && accts[0]) || "").toLowerCase();
        if (a === st.acct) return;
        st.acct = a;
        st.acctDom = "";
        st.bals = { DAI: null, AiLGNS: null, LGNS: null };
        if (a) readSenderBals();
        else paintModal();
      });

      function readSenderBals() {
        if (!st.acct) return Promise.resolve();
        var pD = reverseNameOf(st.acct).catch(function () { return ""; });
        var calls = ["DAI", "AiLGNS", "LGNS"].map(function (sym) {
          var t = PTN_TOKS[sym];
          return A.call(t.addr, "0x70a08231" + pad64(st.acct)).then(function (h) {
            st.bals[sym] = biToNum(wordBi(h, 0), t.dec);
          }, function () {});
        });
        return Promise.all([pD].concat(calls)).then(function (rs) {
          st.acctDom = rs[0] || "";
          paintModal();
        });
      }

      function verifyTarget(addrOrDom) {
        var raw = String(addrOrDom || "").trim();
        if (!raw) { st.to = ""; st.ver = null; paintModal(); return; }
        st.checking = true;
        paintModal();
        var pAddr;
        if (/^0x[0-9a-fA-F]{40}$/.test(raw)) {
          pAddr = Promise.resolve({ a: raw.toLowerCase(), fromDom: "" });
        } else if (/\.(ailgns|lgns)$/i.test(raw)) {
          pAddr = forwardResolve(raw).then(function (a) { return { a: a, fromDom: raw.toLowerCase() }; });
        } else {
          pAddr = Promise.resolve({ a: "", fromDom: "", badFmt: true });
        }
        pAddr.then(function (r) {
          if (!r.a) {
            st.checking = false;
            st.to = "";
            st.ver = { valid: false, err: r.badFmt ? "请输入完整的 0x 地址，或以 .ailgns 结尾的域名" : ("域名 " + raw + " 尚未注册或未绑定地址") };
            paintModal();
            return;
          }
          st.to = r.a;
          if (isFree) st.label = officialMap[r.a] || (r.fromDom ? ("域名收款 · " + r.fromDom) : "外部收款地址");
          return verifyDomainAndAddr(r.a).then(function (v) {
            st.checking = false;
            if (r.fromDom && !v.dom) v.inputDom = r.fromDom;
            st.ver = v;
            paintModal();
          });
        });
      }

      function connectWallet(silent) {
        if (silent) {
          if (!A.wallets || !A.wallets.silent) return Promise.resolve("");
          return A.wallets.silent().then(function (a) {
            if (!a) return "";
            st.acct = String(a).toLowerCase();
            st.eth = A.wallets.current ? A.wallets.current() : null;
            return readSenderBals().then(function () { return st.acct; });
          }, function () { return ""; });
        }
        var ethP = A.wallets && A.wallets.choose ? A.wallets.choose() : Promise.reject(new Error("未检测到钱包"));
        return ethP.then(function (p) {
          st.eth = p;
          return A.wallets.ask(p, { method: "eth_requestAccounts" });
        }).then(function (accts) {
          var a = String((accts && accts[0]) || "").toLowerCase();
          if (!a) throw new Error("未获取到钱包地址");
          st.acct = a;
          return A.wallet.switchTo(st.eth, "anubis").then(function () {
            return readSenderBals();
          }).then(function () { return a; });
        });
      }

      function paintModal() {
        var t = PTN_TOKS[st.tok];
        var offName = st.to ? (officialMap[st.to] || "") : "";
        var v = st.ver;
        var isSelf = !!(st.acct && st.to && st.acct === st.to);
        var isFlag = !!(v && v.flagged);
        var isMismatch = !!(v && v.mismatch);
        var tokMismatch = (!isFree && st.tok !== st.recTok);
        var bal = st.bals[st.tok];
        var pxMap = { DAI: 1, AiLGNS: Number((j.pxNow && j.pxNow.ail) || j.price || 0), LGNS: Number((j.pxNow && j.pxNow.lgns) || 0) };
        var amtNum = Number(st.amt || 0);
        var eqUsd = (amtNum > 0 && pxMap[st.tok] > 0) ? (amtNum * pxMap[st.tok]) : 0;

        var verHtml = "";
        if (st.checking) {
          verHtml = '<div class="ptn-tx-vb info">⏳ 正在链上双向核验 .ailgns 域名与官方地址…</div>';
        } else if (v && !v.valid) {
          verHtml = '<div class="ptn-tx-vb bad">❌ ' + esc(v.err || "地址无效") + "</div>";
        } else if (st.to && v) {
          var badge1 = offName
            ? '<span class="ptn-vchip ok">✅ 官方登记白名单：' + esc(offName) + "</span>"
            : '<span class="ptn-vchip warn">⚠️ 非本后台登记地址（请仔细核对）</span>';
          var badge2 = v.mismatch
            ? '<span class="ptn-vchip bad">🚨 域名正向解析不一致，已锁禁转！</span>'
            : v.bidirOk
              ? '<span class="ptn-vchip ok">🌐 域名双向核验通过：' + esc(v.dom) + "</span>"
              : (v.inputDom
                ? '<span class="ptn-vchip ok">🌐 正向解析命中：' + esc(v.inputDom) + "</span>"
                : '<span class="ptn-vchip muted">ℹ️ 该地址未设 .ailgns 主域名</span>');
          verHtml =
            '<div class="ptn-tx-vb ' + (isFlag || isMismatch ? "bad" : (offName ? "ok" : "warn")) + '">' +
              '<div class="ptn-vchips">' + badge1 + badge2 + "</div>" +
              '<div class="ptn-tx-addr mono">' + fmtAddrHi(st.to) + "</div>" +
              (isFlag ? '<div class="ptn-tx-err">🚨 该地址已被列入全站黑客/被盗黑名单，系统强制禁止向其转账！</div>' : "") +
              (isSelf ? '<div class="ptn-tx-err">⛔ 你当前连接的钱包就是收款地址本人！请先在钱包里切换成付款钱包，防止左手转右手白交 Gas。</div>' : "") +
            "</div>";
        }

        var prefWarn = "";
        if (st.acct && !isSelf && st.preferSender && st.acct !== st.preferSender) {
          prefWarn = '<div class="ptn-tx-tip">💡 提示：按分账流程通常由中转钱包 <code>' + st.preferSender.slice(0, 6) + "…" + st.preferSender.slice(-4) + "</code> 转出；若你想直接从当前钱包转也可继续。</div>";
        } else if (st.acct && !isSelf && st.acct === GAS_SRC) {
          prefWarn = '<div class="ptn-tx-tip ok">✅ 当前已连接谷歌主收款钱包（<code>0xedb9…1e6</code>）</div>';
        }

        var canGo = !st.busy && !st.checking && !!st.to && !!v && v.valid && !isFlag && !isMismatch && !isSelf;

        mod.innerHTML =
          '<div class="modal-box ptn-txm">' +
            '<div class="ptn-txm-hd">' +
              '<h3>🛡️ ' + esc(isFree ? "查域名 / 安全网页转账" : ("网页安全直转 → " + st.label)) + "</h3>" +
              '<button type="button" class="ptn-tx-x" id="ptn-tx-x" aria-label="关闭">✕</button>' +
            "</div>" +
            (st.hint ? ('<p class="muted ptn-tx-hint">' + esc(st.hint) + "</p>") : "") +

            (isFree
              ? ('<div class="ptn-tx-find"><input id="ptn-tx-q" type="text" value="' + esc(opts._q || st.to || "") + '" placeholder="输入 .ailgns 域名 或 0x 地址"><button type="button" class="ptn-qtx pri" id="ptn-tx-chk">🔍 核验</button></div>')
              : "") +

            verHtml +

            '<div class="ptn-tx-wal">' +
              '<div class="ptn-tx-wl"><span class="cnh-dot ' + (st.acct ? "on" : "") + '"></span><span>付款钱包：<b>' + (st.acct ? (st.acctDom ? esc(st.acctDom + " (" + st.acct.slice(0, 6) + "…" + st.acct.slice(-4) + ")") : esc(st.acct.slice(0, 6) + "…" + st.acct.slice(-4))) : "未连接（点右侧连接）") + "</b></span></div>" +
              '<span class="ptn-fda-b">' +
                '<button type="button" class="ptn-qtx ' + (st.acct ? "" : "pri") + '" id="ptn-tx-conn">' + (st.acct ? "🔄 刷新余额" : "🔗 连接钱包") + "</button>" +
                (st.acct && A.wallets && A.wallets.list && A.wallets.list().length > 1 ? '<button type="button" class="ptn-qtx" id="ptn-tx-sw">换钱包</button>' : "") +
              "</span>" +
            "</div>" +
            prefWarn +

            '<div class="ptn-tx-toks">' +
              ["DAI", "AiLGNS", "LGNS"].map(function (sym) {
                var tk = PTN_TOKS[sym];
                var b = st.bals[sym];
                var bStr = b != null ? fm(b, sym === "AiLGNS" ? 4 : 2) : "—";
                return '<button type="button" class="ptn-tx-tk' + (st.tok === sym ? " on" : "") + '" data-ptx-tk="' + sym + '">' +
                  '<span class="ptn-tx-tic"><img src="' + tk.ico + '" alt="' + sym + '"><img class="an" src="icons/tokens/chain-anubis.png?v=4" alt=""></span>' +
                  '<span><b>' + sym + (sym === st.recTok && !isFree ? ' <em class="rec">推荐</em>' : "") + '</b><small>余额 ' + bStr + "</small></span>" +
                "</button>";
              }).join("") +
            "</div>" +
            (tokMismatch ? ('<div class="ptn-tx-tip warn">⚠️ 该目标通常接收 <b>' + esc(st.recTok) + "</b>，请确认你确实要转 <b>" + esc(st.tok) + "</b>！</div>") : "") +

            '<div class="ptn-tx-amtb">' +
              '<div class="ptn-tx-amth"><span>转出数量（Anubis 链 ' + esc(st.tok) + '）</span><span>' + (eqUsd > 0 ? ("≈ $" + fm(eqUsd, 2) + " USD") : (bal != null ? ("可用 " + fm(bal, st.tok === "AiLGNS" ? 4 : 2) + " " + st.tok) : "")) + "</span></div>" +
              '<div class="ptn-tx-inw"><input id="ptn-tx-amt" type="number" inputmode="decimal" step="any" value="' + esc(st.amt) + '" placeholder="输入转出 ' + esc(st.tok) + ' 数量"><b>' + esc(st.tok) + "</b></div>" +
              '<div class="ptn-tx-qrow">' +
                (opts.amt && Number(opts.amt) > 0 && st.tok === st.recTok ? ('<button type="button" class="sug" data-ptx-a="' + esc(opts.amt) + '">建议 ' + esc(opts.amt) + "</button>") : "") +
                (bal > 0
                  ? '<button type="button" data-ptx-p="25">25%</button><button type="button" data-ptx-p="50">50%</button><button type="button" data-ptx-p="100">全部</button>'
                  : (st.tok === "DAI" ? '<button type="button" data-ptx-a="100">100</button><button type="button" data-ptx-a="500">500</button><button type="button" data-ptx-a="1000">1000</button>' : "")) +
              "</div>" +
            "</div>" +

            '<button type="button" class="nm-go ptn-tx-go" id="ptn-tx-go"' + (canGo ? "" : " disabled") + '>' +
              (st.busy ? "⏳ 正在处理链上转账…" : (isSelf ? "⛔ 请先切换付款钱包" : ("⚡ 确认并从钱包直转 " + (amtNum > 0 ? (st.amt + " ") : "") + st.tok))) +
            "</button>" +
            '<div class="ptn-tx-st" id="ptn-tx-st">' +
              (st.txHash ? ('✅ 转账已上链确认！<a href="#/scan/tx/' + esc(st.txHash) + '" id="ptn-tx-scan">📒 在中文账本查看 ›</a> · <button type="button" class="ptn-qtx" id="ptn-tx-ref">🔄 刷新面板</button>') : "") +
            "</div>" +
          "</div>";

        var xb = document.getElementById("ptn-tx-x");
        if (xb) xb.onclick = function () { if (!st.busy) closeMod(); };

        var chkBtn = document.getElementById("ptn-tx-chk"), qIn = document.getElementById("ptn-tx-q");
        if (chkBtn && qIn) {
          var doChk = function () { opts._q = qIn.value.trim(); verifyTarget(opts._q); };
          chkBtn.onclick = doChk;
          qIn.onkeydown = function (e) { if (e.key === "Enter") doChk(); };
        }

        var connBtn = document.getElementById("ptn-tx-conn");
        if (connBtn) {
          connBtn.onclick = function () {
            connBtn.disabled = true;
            var errMsg = "";
            connectWallet(false).catch(function (e) {
              errMsg = (A.wallet && A.wallet.error ? A.wallet.error(e) : (e && e.message) || String(e));
            }).then(function () {
              paintModal();
              if (errMsg) {
                var stEl = document.getElementById("ptn-tx-st");
                if (stEl) stEl.innerHTML = '<span class="bad">❌ ' + esc(errMsg) + "</span>";
              }
            });
          };
        }
        var swBtn = document.getElementById("ptn-tx-sw");
        if (swBtn) {
          swBtn.onclick = function () {
            if (A.wallets && A.wallets.forget) A.wallets.forget();
            var errMsg = "";
            connectWallet(false).catch(function (e) {
              errMsg = (A.wallet && A.wallet.error ? A.wallet.error(e) : (e && e.message) || String(e));
            }).then(function () {
              paintModal();
              if (errMsg) {
                var stEl = document.getElementById("ptn-tx-st");
                if (stEl) stEl.innerHTML = '<span class="bad">❌ ' + esc(errMsg) + "</span>";
              }
            });
          };
        }

        mod.querySelectorAll("[data-ptx-tk]").forEach(function (b) {
          b.onclick = function () {
            if (st.busy) return;
            st.tok = b.getAttribute("data-ptx-tk");
            paintModal();
          };
        });

        var amtIn = document.getElementById("ptn-tx-amt");
        if (amtIn) {
          amtIn.oninput = function () {
            st.amt = amtIn.value;
            var go = document.getElementById("ptn-tx-go");
            if (go && !st.busy && !isSelf) go.textContent = "⚡ 确认并从钱包直转 " + (Number(st.amt) > 0 ? (st.amt + " ") : "") + st.tok;
          };
        }
        mod.querySelectorAll("[data-ptx-a]").forEach(function (b) {
          b.onclick = function () { st.amt = b.getAttribute("data-ptx-a"); paintModal(); };
        });
        mod.querySelectorAll("[data-ptx-p]").forEach(function (b) {
          b.onclick = function () {
            var pct = Number(b.getAttribute("data-ptx-p")) / 100;
            var av = st.tok === "DAI" ? Math.max(0, (st.bals.DAI || 0) - 0.1) : (st.bals[st.tok] || 0);
            var d = st.tok === "AiLGNS" ? 4 : 2;
            st.amt = String(Math.floor(av * pct * Math.pow(10, d)) / Math.pow(10, d));
            paintModal();
          };
        });

        var refBtn = document.getElementById("ptn-tx-ref");
        if (refBtn) refBtn.onclick = function () { closeMod(); load(rid, true); };
        var scLk = document.getElementById("ptn-tx-scan");
        if (scLk) scLk.onclick = function () { closeMod(); };

        var goBtn = document.getElementById("ptn-tx-go");
        if (goBtn) {
          goBtn.onclick = function () {
            if (st.busy || !canGo) return;
            var rawVal = parseTokUnits(st.amt, t.dec);
            var stEl = document.getElementById("ptn-tx-st");
            var showErr = function (m) { if (stEl) stEl.innerHTML = '<span class="bad">❌ ' + esc(m) + "</span>"; };
            if (rawVal <= 0n) { showErr("请输入大于 0 的转出数量"); return; }

            st.busy = true;
            paintModal();
            var stEl2 = document.getElementById("ptn-tx-st");
            if (stEl2) stEl2.textContent = "🔗 正在连接钱包并切换到 Anubis 链…";

            connectWallet(false).then(function (acct) {
              if (!acct) throw new Error("请先连接钱包");
              if (acct === st.to) throw new Error("当前连接的钱包就是收款地址本人，请切换付款钱包再试！");
              return Promise.all([
                A.call(t.addr, "0x70a08231" + pad64(acct)),
                st.tok === "DAI" ? Promise.resolve(null) : A.call(PTN_TOKS.DAI.addr, "0x70a08231" + pad64(acct))
              ]).then(function (hs) {
                var tokBal = wordBi(hs[0], 0);
                var daiBal = st.tok === "DAI" ? tokBal : wordBi(hs[1], 0);
                var gasBuf = 5n * (10n ** 16n);
                if (st.tok === "DAI") {
                  if (tokBal < rawVal + gasBuf) throw new Error("DAI 余额不足（需 " + st.amt + " DAI，另留少量付 Gas）");
                } else {
                  if (tokBal < rawVal) throw new Error(st.tok + " 余额不足（当前 " + fm(biToNum(tokBal, t.dec), 4) + " " + st.tok + "）");
                  if (daiBal < gasBuf) throw new Error("Anubis 链 Gas（DAI）不足，请留至少 0.05 DAI");
                }
                var el3 = document.getElementById("ptn-tx-st");
                if (el3) el3.textContent = "✍️ 请在钱包确认向 " + (st.ver && st.ver.dom ? st.ver.dom : (st.label || st.to.slice(0, 8) + "…")) + " 转入 " + st.amt + " " + st.tok + "…";
                var data = "0xa9059cbb" + pad64(st.to) + pad64(rawVal.toString(16));
                return A.wallets.ask(st.eth, { method: "eth_sendTransaction", params: [{ from: acct, to: t.addr, data: data }] });
              });
            }).then(function (hash) {
              var el4 = document.getElementById("ptn-tx-st");
              if (el4) el4.textContent = "⏳ 交易已广播（" + String(hash).slice(0, 14) + "…），正在等待 Anubis 链确认…";
              return A.wallet.waitOn("anubis", hash).then(function () { return hash; });
            }).then(function (hash) {
              st.busy = false;
              st.txHash = String(hash);
              readSenderBals();
              paintModal();
            }, function (e) {
              st.busy = false;
              paintModal();
              var msg = (A.wallet && A.wallet.error ? A.wallet.error(e) : (e && e.message) || String(e));
              var el5 = document.getElementById("ptn-tx-st");
              if (el5) el5.innerHTML = '<span class="bad">❌ ' + esc(msg) + "</span>";
            });
          };
        }
      }

      paintModal();
      connectWallet(true).catch(function () {});
      if (st.to) verifyTarget(st.to);
    };

    document.querySelectorAll("[data-ptn-tx]").forEach(function (b) {
      b.onclick = function () {
        openModal({
          to: b.getAttribute("data-ptn-tx"),
          name: b.getAttribute("data-tx-n") || "",
          tok: b.getAttribute("data-tx-tok") || "DAI",
          amt: b.getAttribute("data-tx-amt") || "",
          hint: b.getAttribute("data-tx-hint") || "",
          preferSender: b.getAttribute("data-tx-pref") || ""
        });
      };
    });
    var freeBtn = document.getElementById("ptn-free-tx");
    if (freeBtn) freeBtn.onclick = function () { openModal({ free: true, tok: "DAI", hint: "输入 .ailgns 域名或 0x 地址，自动双向核验域名 + 官方白名单 + 黑名单后直转。" }); };
  }

  function load(rid, forceFresh, keepView, onFail) {
    var k = key(); if (!k) return login(rid);
    if (!keepView) A.app.innerHTML = '<section class="card"><p class="muted">' + (forceFresh ? "⏳ 正在实时重算全链与营收数据（约 3~6 秒）…" : "读取中…") + "</p></section>";
    var qs = "key=" + encodeURIComponent(k) + (forceFresh ? "&fresh=1" : "") + "&_t=" + Date.now();
    fetch("/api/partner?" + qs, { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (j) {
      if (!A.isCurrent(rid)) return;
      if (j.error) {
        if (onFail) onFail();
        if (/口令/.test(j.error)) { try { localStorage.removeItem("ptnKey"); } catch (e) {} return login(rid, j.error); }
        if (!keepView) A.app.innerHTML = '<section class="card"><p class="nm-bad">' + esc(j.error) + "</p></section>";
        else alert("刷新失败：" + j.error);
        return;
      }
      render(rid, j);
    }, function (e) {
      if (onFail) onFail();
      if (A.isCurrent(rid)) {
        if (!keepView) A.app.innerHTML = '<section class="card"><p class="nm-bad">读取失败：' + esc(e.message || e) + "</p></section>";
        else alert("刷新失败：" + (e.message || e));
      }
    });
  }
  A.pages.partner = function (rid, sub) {
    var p1 = String(sub || location.hash.replace(/^#\/?/, "").split("/")[1] || "").toLowerCase();
    if (p1 === "settle" && A.pages.settle) return A.pages.settle(rid);
    if (p1 === "growth" && A.renderGrowthHub) return A.renderGrowthHub(rid);
    if (p1 === "swap") return loadSwapReport(rid, false);
    load(rid);
  };
})();
