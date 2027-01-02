// 左侧抽屉菜单（仿 awakehelix.io 官方菜单）：顶部只留「AiLGNS OTC」「会员」，其它栏目收进这里
// 分组可折叠，当前页面所在的分组默认展开；搜索框按名字过滤
(function () {
  "use strict";

  var A = window.AIL;
  var ICON = {
    otc: '<path d="M4 8h13l-3-3"/><path d="M20 16H7l3 3"/>',
    chain: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.4 3.5 5.3 3.5 8.5s-1.1 6.1-3.5 8.5c-2.4-2.4-3.5-5.3-3.5-8.5s1.1-6.1 3.5-8.5z"/>',
    member: '<path d="M4 17h16l-1.6-8.5-4.4 3.3L12 6l-2 5.8-4.4-3.3z"/><path d="M5 20h14"/>',
    wallet: '<rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M3 10h18"/><circle cx="16.5" cy="14.5" r="1.3"/>',
    team: '<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><circle cx="17" cy="9" r="2.4"/><path d="M15.8 14.2c2.4.2 4 1.8 4.6 4.8"/>',
    growth: '<path d="M4 19h16"/><path d="M5 15l4.5-4.5 3.5 3 6-6.5"/><path d="M14.5 7H19v4.5"/>',
    tree: '<rect x="9" y="3" width="6" height="4.5" rx="1.2"/><rect x="3" y="16" width="6" height="4.5" rx="1.2"/><rect x="15" y="16" width="6" height="4.5" rx="1.2"/><path d="M12 7.5V12M6 16v-2.5h12V16"/>',
    upline: '<path d="M12 21V8"/><path d="M7 12.5L12 7.5l5 5"/><circle cx="12" cy="4" r="1.6"/>',
    fire: '<path d="M12 21c4 0 6.5-2.6 6.5-6.3 0-3.6-2.6-5.6-3.6-8.7-1.6 1.6-2 3.3-2 4.6C11.5 8.7 10 6 10.4 3 6.8 5.4 5.5 9.6 5.5 14.7 5.5 18.4 8 21 12 21z"/>',
    grid: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
    flow: '<path d="M4 19h16"/><rect x="6" y="11" width="3" height="6" rx="1"/><rect x="11" y="7" width="3" height="10" rx="1"/><rect x="16" y="4" width="3" height="13" rx="1"/>',
    promo: '<path d="M4 10v4a1 1 0 0 0 1 1h2l6 4V5L7 9H5a1 1 0 0 0-1 1z"/><path d="M17 9a4 4 0 0 1 0 6"/>',
    custom: '<path d="M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.9z"/>',
    app: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
    chat: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H11l-4.2 3.4c-.5.4-1.3 0-1.3-.6V16A2.5 2.5 0 0 1 4 13.5z"/>',
    bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
    /* 「交易」组每项一个专属线条图标（站长 2026-11-19：名字前面的彩色表情丑，去掉，统一成线条） */
    bridge: '<path d="M3 17h18"/><path d="M6 17V7M18 17V7"/><path d="M6 8c2.6 4.6 9.4 4.6 12 0"/><path d="M9.5 11.2V17M12 11.9V17M14.5 11.2V17"/>',
    bolt: '<path d="M13 3L5.5 13.5H11L10 21l8.5-11H13z"/>',
    swap: '<path d="M4.5 10a7.8 7.8 0 0 1 14-3.2"/><path d="M19 3v4h-4"/><path d="M19.5 14a7.8 7.8 0 0 1-14 3.2"/><path d="M5 21v-4h4"/>',
    drop: '<path d="M12 3.5c3.3 3.9 5.5 6.8 5.5 10a5.5 5.5 0 0 1-11 0c0-3.2 2.2-6.1 5.5-10z"/><path d="M9.5 14a2.5 2.5 0 0 0 2.5 2.5"/>',
    cash: '<path d="M7 9m0 2a2 2 0 0 1 2 -2h10a2 2 0 0 1 2 2v6a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2z"/><path d="M14 14m-2 0a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/><path d="M17 9v-2a2 2 0 0 0 -2 -2h-10a2 2 0 0 0 -2 2v6a2 2 0 0 0 2 2h2"/>',
    candle: '<path d="M7.5 4v3M7.5 15v5"/><rect x="5.5" y="7" width="4" height="8" rx="1"/><path d="M16.5 4v5M16.5 15v5"/><rect x="14.5" y="9" width="4" height="6" rx="1"/>'
  };
  // [分组名, 英文, [[链接, 名字, 图标, 是否外链]]]
  // 站长定（2026-11-05）：顶部导航已有的（OTC、域名、预言家、借贷、跨链桥、涡轮助手；2026-11-26 起会员、荣耀榜挪进菜单）不在菜单里重复；以后的新功能都先加在这里
  // 分组按「币圈玩法在前、服务在中、游戏在后」排；以后上百个功能都往对应分组里加，分组标题下只列前几个
  // 站长 2026-11-25「按照使用人数多少来排序，把最常用的放前面」：分组和组里的顺序都按最近 7 天「产品使用排行」的人次排（链上身份 5,310 › 交易 2,861 › 游戏 2,261 › 服务 1,277）。
  //   是排好写死的，不会每天自己变（位置天天变客户反而找不到）；过一阵数据变了再照着重排。今天才上线的看盘、备用节点还没有数据，先按估计放
  // 站长 2026-11-25「把重复的去掉，合并」：「链上留言」和「账本」是同一个页面，格子去掉（留言还在账本里）；「营销广告」并进「商户合作」（两个加起来 7 天才 35 人次），介绍页 #/promo 还在，从商户合作页底下进
  // 站长 2026-12-11 拍板：专门抽出「发奖活动」分组（免费空投 → 签到分红 → 周榜奖金 → 每日预言家），
  //   精简删掉零使用或重复格子（互助保障、宣传海报、交流群、下载 App、收件箱、问题反馈、AI 资讯、链上广场、aiswap、一键发币、美股闪兑、极速预言；原链接及页内切页仍保留），
  //   5 组全部单排展开零折叠（官方助手 5 / 发奖活动 4 / 交易 5 / 销毁乐园 5 / 会员与服务 5），极简一屏直达
  // 站长 2026-12-27：LP 拼车、合规出金、涡轮助手首页顶部已经有了，菜单里拿掉（页面和顶部入口都还在）；账本加「查询」角标
  var GROUPS = [
    ["官方助手", "OFFICIAL", [["#/earn", "💧 流动性助手（单币合成LP · 高年化）", "drop"], ["#/cnh", "💴 合规出金（人民币直付 · 不冻卡）", "cash"], ["#/revoke", "🛡️ 授权安全检测（多链一键撤销）", "shield"], ["#/rescue-check", "🛡️ 资产抢回（抢不到不收费）", "shield"], ["#/scan", "📒 AiLGNS 账本", "wallet"]]],
    ["发奖活动", "REWARDS", [["#/checkin", "📅 每日签到（领农场金币 · 7天连签）", "promo"], ["#/lucky", "🎲 幸运随机空投（统一奖池 · 抽锦鲤）", "promo"], ["#/oracle", "🔮 预测（猜价赢大奖池）", "promo"], ["#/topics", "🔥 热点盘口（三币轻预测）", "fire"]]],
    ["交易", "TRADE", [["#/perp", "⚡ 永续合约（试运行）", "bolt"], ["#/stocks/coins", "🚀 全网聚合闪兑（试运行）", "swap"], ["#/trade", "📊 交易所模式（专业版）", "candle"], ["#/lend", "🏦 抵押借贷", "otc"], ["#/chart", "看盘", "candle"]]],
    // 2027-01-03 站长拍板：销毁乐园设「更多」展开板块，首页一行 5 格（域名竞技场、开心农场、斗地主、掼蛋 + 更多），点击「更多」展开血流成河麻将与新上线的贵州捉鸡麻将
    ["销毁乐园（游戏）", "PLAY", [["/arena-lab/", "⚔️ 域名战斗竞技场（真人联机）", "fire"], ["#/farm", "🏡 开心农场", "fire"], ["https://ddz.ailgnsotc.cc/", "🃏 斗地主（联机）", "grid"], ["#/gd", "🃏 掼蛋（单机 · 联机）", "grid"], ["#/mj", "🀄 血流成河麻将（试玩）", "grid"], ["#/gzmj", "🐔 贵州捉鸡麻将（满堂金鸡）", "grid"]]],
    ["会员与服务", "SUPPORT", [["#/member", "👑 会员中心", "member"], ["https://autoask.dev", "✦ 聚合 AI（Auto 自动选模）", "promo", 1], ["#/rank", "🏆 荣耀榜", "promo"], ["#/videos", "🎬 视频教程", "promo"], ["#/rpc", "🛰 备用节点", "promo"]]],
  ];
  // 🎮 游戏：首排固定 4 款热门 + 第 5 格「更多」展开其余玩法（5 列满排零折行）
  var GAME_GROUP = GROUPS.filter(function (g) { return g[1] === "PLAY"; })[0], gameHot = {}, PIN = { "/arena-lab/": 6, "#/farm": 5, "https://ddz.ailgnsotc.cc/": 3, "#/gd": 2 }, moreOpen = false;
  function sortGames(counts) {
    if (!GAME_GROUP || !counts) return;
    gameHot = counts;
    var any = GAME_GROUP[2].some(function (it) { return counts[it[0].slice(2)] > 0; });
    if (!any) return; // 还没有数据就保持默认顺序
    GAME_GROUP[2].sort(function (a, b) { return (PIN[b[0]] || 0) - (PIN[a[0]] || 0) || (counts[b[0].slice(2)] || 0) - (counts[a[0].slice(2)] || 0); }); // 置顶的几个（站长调研的游戏，按 PIN 从大到小）在前，其余多的在前，相同的保持原顺序
  }
  try { fetch("/api/games-top").then(function (r) { return r.json(); }).then(function (j) { if (j && j.counts) sortGames(j.counts); }).catch(function () {}); } catch (e) {}
  function svg(k) { return '<svg viewBox="0 0 24 24" aria-hidden="true">' + ICON[k] + "</svg>"; }
  // 站长 2026-11-19：菜单里的线条图标和名字前面的彩色表情都嫌丑，整个菜单改成纯文字。想换回带图标的，把 PLAIN 改成 false 就行（图标和表情都还在上面的清单里）
  var PLAIN = true;
  function ico(k) { return PLAIN ? "" : svg(k); }
  function txt(s) { return PLAIN ? String(s).replace(/^[^0-9A-Za-z\u4e00-\u9fff（(]+\s*/, "") : s; } // 去掉名字最前面的表情，名字中间的（比如 ✅ 认证称号）不动
  var CHEV = '<svg class="dw-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';

  // 当前页面对应哪一项：完整路由先匹配（#/otc/lgns），再按第一段匹配（#/member/0x… → 会员中心）
  function current() {
    var parts = location.hash.replace(/^#\/?/, "").split("/"), full = "#/" + parts.slice(0, 2).join("/"), first = "#/" + (parts[0] || "otc");
    if (first === "#/gale") first = "#/usdt";
    var all = [];
    GROUPS.forEach(function (g) { g[2].forEach(function (it) { all.push(it[0]); }); });
    return all.indexOf(full) >= 0 ? full : first;
  }

  var dw = document.createElement("div");
  dw.className = "dw";
  dw.hidden = true;
  dw.innerHTML = '<div class="dw-mask" data-close></div><aside class="dw-panel" role="dialog" aria-modal="true" aria-label="菜单">' +
    '<div class="dw-head"><div class="dw-top"><img class="hx-logo" src="icons/helix-logo.svg?v=1" alt="HELIX Protocol" width="119" height="40"><button type="button" class="dw-x" data-close aria-label="关闭菜单"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>' +
    '<button type="button" class="dw-wallet" id="dw-wallet"><span class="dw-wi">' + svg("wallet") + '</span><b id="dw-wt">连接钱包</b>' + CHEV + "</button>" +
    '</div>' + // 站长 2026-11-08：头部到这里结束（以前没关上，列表被包进头部撑出屏幕，菜单滑不动）
    '<div class="dw-body" id="dw-body" data-nobrand data-noname></div>' +
    '<p class="dw-foot">AWAKE HELIX 官方认证 AiLGNS OTC 服务站</p></aside>';
  document.body.appendChild(dw);
  try { /* 🌐 右上角的小按钮（站长 2026-11-20：夜间模式和语言切换放在「更多」里太占地方，挪到上面做成一个小按钮）。
     点开是一个小浮层：夜间模式开关 + 简体 / 繁體 / English。出错不能连累菜单 */
    var sb = document.getElementById("tset-btn"), tin = document.querySelector(".top-in");
    if (sb && tin) {
      var hasN = !!(window.AIL_NIGHT_OK && window.AIL_NIGHT_SET), hasL = !!window.AIL_LANG_SET, lcur = window.AIL_LANG || "zh";
      if (!hasN && !hasL) sb.hidden = true;
      var pop = document.createElement("div"); pop.className = "tset-pop"; pop.id = "tset-pop"; pop.hidden = true;
      pop.innerHTML = (hasN ? '<button type="button" class="tset-night" id="tset-night"><b data-night-lb>🌙 夜间模式</b></button>' : "") +
        (hasL ? '<div class="tset-lang" data-nolang role="group" aria-label="Language"><button type="button" data-lang="zh">简体</button><button type="button" data-lang="hant">繁體</button><button type="button" data-lang="en">English</button><button type="button" data-lang="ko">한국어</button><button type="button" data-lang="hi">हिन्दी</button></div>' : "");
      tin.appendChild(pop);
      sb.onclick = function (e) { e.stopPropagation(); pop.hidden = !pop.hidden; sb.setAttribute("aria-expanded", pop.hidden ? "false" : "true"); };
      document.addEventListener("click", function (e) { if (!pop.hidden && !pop.contains(e.target) && !sb.contains(e.target)) { pop.hidden = true; sb.setAttribute("aria-expanded", "false"); } });
      window.addEventListener("hashchange", function () { pop.hidden = true; });
      var nb2 = document.getElementById("tset-night");
      if (nb2) { nb2.onclick = function () { try { window.AIL_NIGHT_SET(!window.AIL_NIGHT_ON()); } catch (e2) { /* 切不了就算了 */ } }; if (window.AIL_NIGHT_PAINT) window.AIL_NIGHT_PAINT(); }
      Array.prototype.forEach.call(pop.querySelectorAll("[data-lang]"), function (b) {
        if (b.getAttribute("data-lang") === lcur) { b.className = "on"; b.setAttribute("aria-pressed", "true"); }
        // 点了马上有反应：按钮先变成「…」，再去切（切换要重新打开页面，英文词典比较大，手机上要等一两秒）
        b.onclick = function () { if (b.className === "on") { pop.hidden = true; return; } b.textContent = "…"; try { window.AIL_LANG_SET(b.getAttribute("data-lang")); } catch (e3) { /* 切不了就算了 */ } };
      });
    }
  } catch (e1) { /* 没有这个按钮不影响别的 */ }
  var body = document.getElementById("dw-body"), open = {};

  // ===== 宫格菜单（站长 2026-11-19：照支付宝那种功能宫格做——灰底白块、四列、一格一个彩色图标 + 短名字、不折叠全摊开）=====
  // 想换回折叠列表，把 GRID 改成 false。图标是 Tabler Icons 的线条图标（MIT 许可，只取了路径数据），画在彩色圆角方块上。
  var GRID = true;
  var GICON = {
    "crown": '<path d="M4 17h16l-1.6-8.5-4.4 3.3L12 6l-2 5.8-4.4-3.3z"/><path d="M5 20h14"/>',
    "trophy": '<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4"/><path d="M12 13v4M8.5 20h7M10 17h4"/>',
    "apps": '<path d="M4 4m0 1a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1z"/><path d="M4 14m0 1a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1z"/><path d="M14 14m0 1a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1z"/><path d="M14 7l6 0"/><path d="M17 4l0 6"/>',
    "arrows-exchange": '<path d="M7 10h14l-4 -4"/><path d="M17 14h-14l4 4"/>',
    "video": '<path d="M15 10l4.553 -2.276a1 1 0 0 1 1.447 .894v6.764a1 1 0 0 1 -1.447 .894l-4.553 -2.276v-4z"/><path d="M3 6m0 2a2 2 0 0 1 2 -2h8a2 2 0 0 1 2 2v8a2 2 0 0 1 -2 2h-8a2 2 0 0 1 -2 -2z"/>',
    "bell": '<path d="M10 5a2 2 0 1 1 4 0a7 7 0 0 1 4 6v3a4 4 0 0 0 2 3h-16a4 4 0 0 0 2 -3v-3a7 7 0 0 1 4 -6"/><path d="M9 17v1a3 3 0 0 0 6 0v-1"/>',
    "bolt": '<path d="M13 3l0 7l6 0l-8 11l0 -7l-6 0l8 -11"/>',
    "shield": '<path d="M12 3a12 12 0 0 0 8.5 3a12 12 0 0 1 -8.5 15a12 12 0 0 1 -8.5 -15a12 12 0 0 0 8.5 -3"/><path d="M9 12l2 2l4 -4"/>',
    "rocket": '<path d="M4 13a8 8 0 0 1 7 7a6 6 0 0 0 3 -5a9 9 0 0 0 6 -8a3 3 0 0 0 -3 -3a9 9 0 0 0 -8 6a6 6 0 0 0 -5 3"/><path d="M7 14a6 6 0 0 0 -3 6a6 6 0 0 0 6 -3"/><path d="M15 9m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0"/>',
    "bomb": '<path d="M15.349 5.349l3.301 3.301a1.2 1.2 0 0 1 0 1.698l-.972 .972a7.5 7.5 0 1 1 -5 -5l.972 -.972a1.2 1.2 0 0 1 1.698 0z"/><path d="M17 7l1.293 -1.293a2.414 2.414 0 0 0 .707 -1.707a1 1 0 0 1 1 -1h1"/><path d="M7 13a3 3 0 0 1 3 -3"/>',
    "book-2": '<path d="M19 4v16h-12a2 2 0 0 1 -2 -2v-12a2 2 0 0 1 2 -2h12z"/><path d="M19 16h-12a2 2 0 0 0 -2 2"/><path d="M9 8h6"/>',
    "briefcase": '<path d="M3 7m0 2a2 2 0 0 1 2 -2h14a2 2 0 0 1 2 2v9a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2z"/><path d="M8 7v-2a2 2 0 0 1 2 -2h4a2 2 0 0 1 2 2v2"/><path d="M12 12l0 .01"/><path d="M3 13a20 20 0 0 0 18 0"/>',
    "building-bridge": '<path d="M6 5l0 14"/><path d="M18 5l0 14"/><path d="M2 15l20 0"/><path d="M3 8a7.5 7.5 0 0 0 3 -2a6.5 6.5 0 0 0 12 0a7.5 7.5 0 0 0 3 2"/><path d="M12 10l0 5"/>',
    "building-community": '<path d="M8 9l5 5v7h-5v-4m0 4h-5v-7l5 -5m1 1v-6a1 1 0 0 1 1 -1h10a1 1 0 0 1 1 1v17h-8"/><path d="M13 7l0 .01"/><path d="M17 7l0 .01"/><path d="M17 11l0 .01"/><path d="M17 15l0 .01"/>',
    "cat": '<path d="M20 3v10a8 8 0 1 1 -16 0v-10l3.432 3.432a7.963 7.963 0 0 1 4.568 -1.432c1.769 0 3.403 .574 4.728 1.546l3.272 -3.546z"/><path d="M2 16h5l-4 4"/><path d="M22 16h-5l4 4"/><path d="M12 16m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0"/><path d="M9 11v.01"/><path d="M15 11v.01"/>',
    "chart-candle": '<path d="M4 6m0 1a1 1 0 0 1 1 -1h2a1 1 0 0 1 1 1v3a1 1 0 0 1 -1 1h-2a1 1 0 0 1 -1 -1z"/><path d="M6 4l0 2"/><path d="M6 11l0 9"/><path d="M10 14m0 1a1 1 0 0 1 1 -1h2a1 1 0 0 1 1 1v3a1 1 0 0 1 -1 1h-2a1 1 0 0 1 -1 -1z"/><path d="M12 4l0 10"/><path d="M12 19l0 1"/><path d="M16 5m0 1a1 1 0 0 1 1 -1h2a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-2a1 1 0 0 1 -1 -1z"/><path d="M18 4l0 1"/><path d="M18 11l0 9"/>',
    "device-gamepad-2": '<path d="M12 5h3.5a5 5 0 0 1 0 10h-5.5l-4.015 4.227a2.3 2.3 0 0 1 -3.923 -2.035l1.634 -8.173a5 5 0 0 1 4.904 -4.019h3.4z"/><path d="M14 15l4.07 4.284a2.3 2.3 0 0 0 3.925 -2.023l-1.6 -8.232"/><path d="M8 9v2"/><path d="M7 10h2"/><path d="M14 10h2"/>',
    "device-mobile": '<path d="M6 5a2 2 0 0 1 2 -2h8a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-8a2 2 0 0 1 -2 -2v-14z"/><path d="M11 4h2"/><path d="M12 17v.01"/>',
    "dice-5": '<path d="M3 3m0 2a2 2 0 0 1 2 -2h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2z"/>',
    "dna-2": '<path d="M17 3v1c-.01 3.352 -1.68 6.023 -5.008 8.014c-3.328 1.99 3.336 -2 .008 -.014c-3.328 1.99 -5 4.662 -5.008 8.014v1"/><path d="M17 21.014v-1c-.01 -3.352 -1.68 -6.023 -5.008 -8.014c-3.328 -1.99 3.336 2 .008 .014c-3.328 -1.991 -5 -4.662 -5.008 -8.014v-1"/><path d="M7 4h10"/><path d="M7 20h10"/><path d="M8 8h8"/><path d="M8 16h8"/>',
    "dots": '<path d="M5 12m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0"/><path d="M12 12m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0"/><path d="M19 12m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0"/>',
    "droplet": '<path d="M7.502 19.423c2.602 2.105 6.395 2.105 8.996 0c2.602 -2.105 3.262 -5.708 1.566 -8.546l-4.89 -7.26c-.42 -.625 -1.287 -.803 -1.936 -.397a1.376 1.376 0 0 0 -.41 .397l-4.893 7.26c-1.695 2.838 -1.035 6.441 1.567 8.546z"/>',
    "feather": '<path d="M4 20l10 -10m0 -5v5h5m-9 -1v5h5m-9 -1v5h5m-5 -5l4 -4l4 -4"/><path d="M19 10c.638 -.636 1 -1.515 1 -2.486a3.515 3.515 0 0 0 -3.517 -3.514c-.97 0 -1.847 .367 -2.483 1m-3 13l4 -4l4 -4"/>',
    "flame": '<path d="M12 12c2 -2.96 0 -7 -1 -8c0 3.038 -1.773 4.741 -3 6c-1.226 1.26 -2 3.24 -2 5a6 6 0 1 0 12 0c0 -1.532 -1.056 -3.94 -2 -5c-1.786 3 -2.791 3 -4 2z"/>',
    "gift": '<path d="M3 8m0 1a1 1 0 0 1 1 -1h16a1 1 0 0 1 1 1v2a1 1 0 0 1 -1 1h-16a1 1 0 0 1 -1 -1z"/><path d="M12 8l0 13"/><path d="M19 12v7a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2v-7"/><path d="M7.5 8a2.5 2.5 0 0 1 0 -5a4.8 8 0 0 1 4.5 5a4.8 8 0 0 1 4.5 -5a2.5 2.5 0 0 1 0 5"/>',
    "grid-dots": '<path d="M5 5m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0"/><path d="M12 5m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0"/><path d="M19 5m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0"/><path d="M5 12m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0"/><path d="M12 12m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0"/><path d="M19 12m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0"/><path d="M5 19m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0"/><path d="M12 19m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0"/><path d="M19 19m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0"/>',
    "message-2": '<path d="M8 9h8"/><path d="M8 13h6"/><path d="M9 18h-3a3 3 0 0 1 -3 -3v-8a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v8a3 3 0 0 1 -3 3h-3l-3 3l-3 -3z"/>',
    "message-report": '<path d="M18 4a3 3 0 0 1 3 3v8a3 3 0 0 1 -3 3h-5l-5 3v-3h-2a3 3 0 0 1 -3 -3v-8a3 3 0 0 1 3 -3h12z"/><path d="M12 8v3"/><path d="M12 14v.01"/>',
    "news": '<path d="M16 6h3a1 1 0 0 1 1 1v11a2 2 0 0 1 -4 0v-13a1 1 0 0 0 -1 -1h-10a1 1 0 0 0 -1 1v12a3 3 0 0 0 3 3h11"/><path d="M8 8l4 0"/><path d="M8 12l4 0"/><path d="M8 16l4 0"/>',
    "numbers": '<path d="M8 10v-7l-2 2"/><path d="M6 16a2 2 0 1 1 4 0c0 .591 -.601 1.46 -1 2l-3 3h4"/><path d="M15 14a2 2 0 1 0 2 -2a2 2 0 1 0 -2 -2"/><path d="M6.5 10h3"/>',
    "paw": '<path d="M14.7 13.5c-1.1 -2 -1.441 -2.5 -2.7 -2.5c-1.259 0 -1.736 .755 -2.836 2.747c-.942 1.703 -2.846 1.845 -3.321 3.291c-.097 .265 -.145 .677 -.143 .962c0 1.176 .787 2 1.8 2c1.259 0 3 -1 4.5 -1s3.241 1 4.5 1c1.013 0 1.8 -.823 1.8 -2c0 -.285 -.049 -.697 -.146 -.962c-.475 -1.451 -2.512 -1.835 -3.454 -3.538z"/><path d="M20.188 8.082a1.039 1.039 0 0 0 -.406 -.082h-.015c-.735 .012 -1.56 .75 -1.993 1.866c-.519 1.335 -.28 2.7 .538 3.052c.129 .055 .267 .082 .406 .082c.739 0 1.575 -.742 2.011 -1.866c.516 -1.335 .273 -2.7 -.54 -3.052z"/><path d="M9.474 9c.055 0 .109 0 .163 -.011c.944 -.128 1.533 -1.346 1.32 -2.722c-.203 -1.297 -1.047 -2.267 -1.932 -2.267c-.055 0 -.109 0 -.163 .011c-.944 .128 -1.533 1.346 -1.32 2.722c.204 1.293 1.048 2.267 1.933 2.267z"/><path d="M16.456 6.733c.214 -1.376 -.375 -2.594 -1.32 -2.722a1.164 1.164 0 0 0 -.162 -.011c-.885 0 -1.728 .97 -1.93 2.267c-.214 1.376 .375 2.594 1.32 2.722c.054 .007 .108 .011 .162 .011c.885 0 1.73 -.974 1.93 -2.267z"/><path d="M5.69 12.918c.816 -.352 1.054 -1.719 .536 -3.052c-.436 -1.124 -1.271 -1.866 -2.009 -1.866c-.14 0 -.277 .027 -.407 .082c-.816 .352 -1.054 1.719 -.536 3.052c.436 1.124 1.271 1.866 2.009 1.866c.14 0 .277 -.027 .407 -.082z"/>',
    "plant-2": '<path d="M2 9a10 10 0 1 0 20 0"/><path d="M12 19a10 10 0 0 1 10 -10"/><path d="M2 9a10 10 0 0 1 10 10"/><path d="M12 4a9.7 9.7 0 0 1 2.99 7.5"/><path d="M9.01 11.5a9.7 9.7 0 0 1 2.99 -7.5"/>',
    "play-card": '<path d="M19 5v14a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2h10a2 2 0 0 1 2 2z"/><path d="M8 6h.01"/><path d="M16 18h.01"/><path d="M12 16l-3 -4l3 -4l3 4z"/>',
    "puzzle": '<path d="M4 7h3a1 1 0 0 0 1 -1v-1a2 2 0 0 1 4 0v1a1 1 0 0 0 1 1h3a1 1 0 0 1 1 1v3a1 1 0 0 0 1 1h1a2 2 0 0 1 0 4h-1a1 1 0 0 0 -1 1v3a1 1 0 0 1 -1 1h-3a1 1 0 0 1 -1 -1v-1a2 2 0 0 0 -4 0v1a1 1 0 0 1 -1 1h-3a1 1 0 0 1 -1 -1v-3a1 1 0 0 1 1 -1h1a2 2 0 0 0 0 -4h-1a1 1 0 0 1 -1 -1v-3a1 1 0 0 1 1 -1"/>',
    "route": '<path d="M3 19a2 2 0 1 0 4 0a2 2 0 0 0 -4 0"/><path d="M19 7a2 2 0 1 0 0 -4a2 2 0 0 0 0 4z"/><path d="M11 19h5.5a3.5 3.5 0 0 0 0 -7h-8a3.5 3.5 0 0 1 0 -7h4.5"/>',
    "speakerphone": '<path d="M18 8a3 3 0 0 1 0 6"/><path d="M10 8v11a1 1 0 0 1 -1 1h-1a1 1 0 0 1 -1 -1v-5"/><path d="M12 8h0l4.524 -3.77a.9 .9 0 0 1 1.476 .692v12.156a.9 .9 0 0 1 -1.476 .692l-4.524 -3.77h-8a1 1 0 0 1 -1 -1v-4a1 1 0 0 1 1 -1h8"/>',
    "layout-grid": '<path d="M4 4m0 1a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1z"/><path d="M14 4m0 1a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1z"/><path d="M4 14m0 1a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1z"/><path d="M14 14m0 1a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1z"/>',
    "chart-area-line": '<path d="M4 19l4 -6l4 2l4 -5l4 4l0 5l-16 0"/><path d="M4 12l3 -4l4 2l5 -6l4 4"/>',
    "users": '<path d="M9 7m-4 0a4 4 0 1 0 8 0a4 4 0 1 0 -8 0"/><path d="M3 21v-2a4 4 0 0 1 4 -4h4a4 4 0 0 1 4 4v2"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/><path d="M21 21v-2a4 4 0 0 0 -3 -3.85"/>',
    "refresh": '<path d="M20 11a8.1 8.1 0 0 0 -15.5 -2m-.5 -4v4h4"/><path d="M4 13a8.1 8.1 0 0 0 15.5 2m.5 4v-4h-4"/>',
    "wall": '<path d="M4 4m0 2a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2z"/><path d="M4 8h16"/><path d="M20 12h-16"/><path d="M4 16h16"/><path d="M9 4v4"/><path d="M14 8v4"/><path d="M8 12v4"/><path d="M16 12v4"/><path d="M11 16v4"/>',
    "photo": '<rect x="3" y="5" width="18" height="14" rx="3"/><circle cx="9" cy="10" r="1.5"/><path d="M4 16l5-4.5 3.5 3 3-2.5 4.5 4"/>',
    "sparkles": '<path d="M16 18a2 2 0 0 1 2 2a2 2 0 0 1 2 -2a2 2 0 0 1 -2 -2a2 2 0 0 1 -2 2zm0 -12a2 2 0 0 1 2 2a2 2 0 0 1 2 -2a2 2 0 0 1 -2 -2a2 2 0 0 1 -2 2zm-7 12a6 6 0 0 1 6 -6a6 6 0 0 1 -6 -6a6 6 0 0 1 -6 6a6 6 0 0 1 6 6z"/>',
    "calendar-check": '<path d="M11.5 21h-5.5a2 2 0 0 1 -2 -2v-12a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v6"/><path d="M16 3v4"/><path d="M8 3v4"/><path d="M4 11h16"/><path d="M15 19l2 2l4 -4"/>',
    "award": '<path d="M12 9m-6 0a6 6 0 1 0 12 0a6 6 0 1 0 -12 0"/><path d="M12 15l3.4 5.89l1.598 -3.233l3.598 .232l-3.4 -5.889"/><path d="M6.802 12l-3.4 5.89l3.598 -.233l1.598 3.232l3.4 -5.889"/>',
    "crystal-ball": '<circle cx="12" cy="10" r="6.5"/><path d="M8 20h8M9.5 16.5l-1 3.5M14.5 16.5l1 3.5"/><path d="M10 8.5a2.5 2.5 0 0 1 2.5-2"/>',
    "swords": '<path d="M21 3v5l-11 9l-4 4l-3 -3l4 -4l9 -11z"/><path d="M5 13l6 6"/><path d="M14.32 17.32l3.68 3.68l3 -3l-3.365 -3.365"/><path d="M10 5.5l-2 -2.5h-5v5l3 2.5"/>',
    "cash": '<path d="M7 9m0 2a2 2 0 0 1 2 -2h10a2 2 0 0 1 2 2v6a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2z"/><path d="M14 14m-2 0a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/><path d="M17 9v-2a2 2 0 0 0 -2 -2h-10a2 2 0 0 0 -2 2v6a2 2 0 0 0 2 2h2"/>'
  };
  // 菜单里的完整名字 → [格子里的短名, 图标, 图标色, 精选短角标（可选，2~3 字）, 角标色（可选：g 翠绿 / p 紫 / o 金橙，默认红）]
  var GMETA = {
    "USDT 跨链桥（试运行）": ["跨链桥", "building-bridge", "b", "0手续费"],
    "🌉 跨链桥（0手续费 · 官方桥/秒到）": ["跨链桥", "building-bridge", "p", "0手续费", "o"],
    "👑 会员中心": ["会员", "crown", "p", "VIP", "o"], "✦ 聚合 AI（Auto 自动选模）": ["聚合 AI", "sparkles", "c", "免费", "g"], "🏆 荣耀榜": ["荣耀榜", "trophy", "y"],
    "极速预言家（试运行）": ["极速预言", "bolt", "o"],
    "aiswap 兑换池（试运行）": ["aiswap", "arrows-exchange", "c"],
    "一键发币（试运行）": ["一键发币", "rocket", "p"],
    "互助保障（试运行）": ["互助保障", "shield", "g"],
    "做市商（✅ 认证称号）": ["做市商", "droplet", "g"],
    "📊 交易所模式（专业版）": ["交易所模式", "chart-area-line", "p", "好用", "o"],
    "🏦 抵押借贷": ["借贷", "arrows-exchange", "b"],
    "📅 每日签到（领农场金币 · 7天连签）": ["每日签到", "calendar-check", "o", "领金币", "g"],
    "🎲 幸运随机空投（统一奖池 · 抽锦鲤）": ["随机空投", "gift", "p", "抽奖", "o"],
    "🎁 局长 OTC 免费空投": ["免费空投", "gift", "r", "领币"],
    "🔥 热点盘口（三币轻预测）": ["热点盘口", "flame", "o", "新", "g"],
    "🤝 LP 拼车（单币拼车 · 541 分账）": ["LP 拼车", "users", "p", "单币", "g"],
    "💧 流动性助手（单币合成LP · 高年化）": ["流动性助手", "droplet", "c", "高息", "g"],
    "🌀 涡轮助手": ["涡轮助手", "refresh", "p", "一键", "p"],
    "💴 合规出金（人民币直付 · 不冻卡）": ["合规出金", "cash", "o", "维护中"],
    "⚡ 永续合约（试运行）": ["永续合约", "bolt", "p", "新", "p"],
    "🚀 全网聚合闪兑（试运行）": ["聚合闪兑", "rocket", "b"],
    "📈 美股闪兑（试运行）": ["美股闪兑", "chart-area-line", "g"],
    "🎁 创世域名分红 · 每日签到": ["签到分红", "calendar-check", "o"],
    "🔮 预测（猜价赢大奖池）": ["预测", "crystal-ball", "p", "猜", "o"],
    "🔥 创世域名销毁进行中": ["创世销毁", "flame", "o"],
    "🔔 收件箱": ["收件箱", "bell", "y"],
    "🛡️ 授权安全检测（多链一键撤销）": ["授权检测", "shield", "r", "急查"],
    "🛡️ 资产抢回（抢不到不收费）": ["资产抢回", "shield", "o", "免费查", "g"],
    "📒 AiLGNS 账本": ["账本", "book-2", "b", "查询", "p"],
    "💬 链上留言（在账本里）": ["链上留言", "message-2", "g"],
    "🏛️ 链上广场（盖楼 · 时间胶囊 · 挂单帖）": ["链上广场", "building-community", "p"],
    "⚡ 抢算力（0点 · 12点加速）": ["抢算力", "bolt", "o", "加速", "o"],
    "🏡 开心农场": ["开心农场", "plant-2", "g"],
    "⚔️ 域名战斗竞技场（4大3A模式）": ["域名竞技场", "swords", "p", "新", "o"],
    "🎮 爆款游戏（小游戏厅）": ["爆款游戏", "device-gamepad-2", "p", "热"],
    "🃏 斗地主（联机）": ["斗地主", "play-card", "b"],
    "🀄 血流成河麻将（试玩）": ["麻将", "layout-grid", "r"],
    "🐔 贵州捉鸡麻将（满堂金鸡）": ["贵州捉鸡", "layout-grid", "g", "新", "o"],
    "🐺 大逃杀（试运行）": ["大逃杀", "paw", "p"],
    "🃏 掼蛋（单机 · 联机）": ["掼蛋", "play-card", "o"],
    "销毁乐园": ["销毁乐园", "device-gamepad-2", "o"],
    "LGNS 像素墙": ["像素墙", "grid-dots", "c"],
    "2048": ["2048", "numbers", "y"],
    "贪吃蛇": ["贪吃蛇", "route", "g"],
    "俄罗斯方块": ["方块", "puzzle", "b"],
    "飞翔小鸟": ["飞翔小鸟", "feather", "c"],
    "扫雷": ["扫雷", "bomb", "r"],
    "打砖块": ["打砖块", "wall", "o"],
    "DNA 合成": ["DNA 合成", "dna-2", "p"],
    "HELIX 宠物": ["宠物", "cat", "k"],
    "📮 问题反馈": ["问题反馈", "message-report", "o"],
    "🎬 视频教程": ["视频教程", "video", "r"],
    "🖼 宣传海报": ["宣传海报", "photo", "k"],
    "🏆 周榜奖金": ["周榜奖金", "award", "g"],
    "🆕 更新日志": ["更新日志", "news", "g"],
    "看盘": ["看盘", "chart-candle", "c", "行情", "g"],
    "🌀 涡轮助手（试运行）": ["涡轮助手", "refresh", "p", "小白也会"],
    "🤖 AI 资讯": ["AI 资讯", "news", "c"],
    "🛰 备用节点": ["备用节点", "route", "g"],
    "📲 下载 App": ["下载 App", "device-mobile", "b"],
    "💬 加 OTC 交流群（二维码）": ["交流群", "users", "c"],
    "私人定制 · 商户合作": ["商户合作", "briefcase", "y"],
    "营销广告": ["营销广告", "speakerphone", "r"]
  };
  function gsvg(k) { return '<svg viewBox="0 0 24 24" aria-hidden="true">' + (GICON[k] || GICON.apps) + "</svg>"; }
  function tile(it, cur) {
    var m = GMETA[it[1]] || [String(it[1]).replace(/^[^0-9A-Za-z\u4e00-\u9fff（(]+\s*/, "").replace(/（.*?）/g, "").slice(0, 6), "apps", "b"];
    var tag = m[3] ? '<em class="hot' + (m[4] ? " " + m[4] : "") + '">' + m[3] + "</em>" : "";
    return '<a class="dg-i' + (it[0] === cur ? " on" : "") + '" href="' + (it[0] === "#group" ? "#" : it[0]) + '"' + (it[0] === "#group" ? " data-group" : "") + (it[3] ? ' target="_blank" rel="noopener noreferrer"' : "") + ' title="' + String(it[1]).replace(/"/g, "&quot;") + '"><span class="dg-t dgc-' + m[2] + '">' + gsvg(m[1]) + tag + "</span><b>" + m[0] + "</b></a>";
  }
  // 2026-12-11 精简后 5 组全部直观展示、无需折叠（不再需要「更多/收起」按钮）
  var tradeOpen = false, supportOpen = false;
  function drawGrid(cur) {
    return GROUPS.map(function (g) {
      var items = g[2], cells;
      if (g !== GAME_GROUP) cells = items.map(function (it) { return tile(it, cur); }).join("");
      else {
        var top = items.filter(function (it) { return PIN[it[0]]; }), rest = items.filter(function (it) { return !PIN[it[0]]; });
        cells = top.map(function (it) { return tile(it, cur); }).join("") + (moreOpen ? rest.map(function (it) { return tile(it, cur); }).join("") : "") +
          (rest.length ? '<button type="button" class="dg-i dg-more" data-more><span class="dg-t dgc-n">' + gsvg("dots") + "</span><b>" + (moreOpen ? "收起" : "更多 " + rest.length) + "</b></button>" : "");
      }
      return '<section class="dg"><h3>' + g[0] + '</h3><div class="dg-g">' + cells + "</div></section>";
    }).join("");
  }
  var gridBuilt = false, gridSig = "";
  function updateGridActive(cur) {
    var links = body.querySelectorAll("a.dg-i");
    for (var i = 0; i < links.length; i++) {
      var hf = links[i].getAttribute("href") || "";
      links[i].classList.toggle("on", hf === cur);
    }
  }
  function draw(force) {
    var cur = current(), kw = "";
    if (GRID) {
      var sig = (moreOpen ? "1" : "0") + "|" + (GAME_GROUP ? GAME_GROUP[2].map(function (it) { return it[0]; }).join(",") : "");
      if (gridBuilt && !force && sig === gridSig && body.firstElementChild) {
        updateGridActive(cur);
        return;
      }
      try { body.innerHTML = drawGrid(cur); gridBuilt = true; gridSig = sig; return; } catch (e) { gridBuilt = false; /* 宫格画不出来就退回折叠列表，菜单不能空着 */ }
    }
    body.innerHTML = GROUPS.map(function (g, gi) {
      var items = g[2].filter(function (it) { return !kw || it[1].toLowerCase().indexOf(kw) >= 0; });
      if (!items.length) return "";
      var isOpen = kw || open[gi];
      return '<section class="dw-group' + (isOpen ? " open" : "") + '"><button type="button" class="dw-gh" data-g="' + gi + '"><b>' + g[0] + "</b><small>" + g[1] + '</small><em class="dw-sum">' + g[2].slice(0, 4).map(function (it) { return txt(it[1]).replace(/（.*?）/g, ""); }).join(" · ") + (g[2].length > 4 ? " 等 " + g[2].length + " 项" : "") + '</em><svg class="dw-up" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg></button>' +
        '<div class="dw-items">' + (function () {
          function row(it) { return '<a href="' + (it[0] === "#group" ? "#" : it[0]) + '"' + (it[0] === "#group" ? " data-group" : "") + (it[3] ? ' target="_blank" rel="noopener noreferrer"' : "") + (it[0] === cur ? ' class="on"' : "") + ">" + ico(it[2]) + "<span>" + txt(it[1]) + "</span>" + CHEV + "</a>"; }
          if (g !== GAME_GROUP || kw) return items.map(row).join("");
          var top = items.filter(function (it) { return PIN[it[0]]; }), rest = items.filter(function (it) { return !PIN[it[0]]; });
          return top.map(row).join("") + (rest.length ? '<button type="button" class="dw-more' + (moreOpen ? " open" : "") + '" data-more>' + ico("grid") + "<span>其它小游戏（" + rest.length + ' 个）</span><svg class="dw-up" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg></button>' + (moreOpen ? rest.map(row).join("") : "") : "");
        })() + "</div></section>";
    }).join("") || '<p class="dw-none">没有找到相关功能</p>';
  }
  var navSeq = 0, navTimer = 0;
  function isLiteMode() { return document.documentElement.classList.contains("ap-lite"); }
  function resetDrawerInline() {
    try {
      var panel = dw.querySelector(".dw-panel");
      if (panel && panel.__apResetSwipe) { panel.__apResetSwipe(); return; }
      if (panel) { panel.style.transition = ""; panel.style.transform = ""; }
      var mask = dw.querySelector(".dw-mask");
      if (mask) { mask.style.transition = ""; mask.style.opacity = ""; }
    } catch (e) {}
  }
  function navHash(to) {
    var oldUrl = location.href;
    // 工单 #1247 / #1366（荣耀 GT MagicOS + OKX 6.175.0 切菜单与返回卡死）：
    // 禁止在同一同步事件里连续调 location.replace(to) + history.replaceState(null,"")，
    // 并在抽屉卸载让出一帧后再以单次原子 history.replaceState(null, "", to) + 派发 hashchange 切页
    try {
      if (history.replaceState) {
        history.replaceState(null, "", to);
        try {
          window.dispatchEvent(new HashChangeEvent("hashchange", { oldURL: oldUrl, newURL: location.href }));
        } catch (e1) {
          window.dispatchEvent(new Event("hashchange"));
        }
        return;
      }
    } catch (e2) {}
    location.hash = to;
  }
  body.onclick = function (e) {
    var mb = e.target.closest("[data-more]");
    if (mb) { var mk = mb.getAttribute("data-more"); if (mk === "trade") tradeOpen = !tradeOpen; else if (mk === "support") supportOpen = !supportOpen; else moreOpen = !moreOpen; draw(true); return; }
    var h = e.target.closest(".dw-gh");
    if (h) { var gi = h.getAttribute("data-g"); open[gi] = !open[gi]; draw(true); return; }
    var a = e.target.closest("a"); if (!a) return;
    var to = a.getAttribute("href") || "";
    // 点菜单里的站内页面：先立即无动画收起抽屉，下一帧再原子 replaceState 顶掉菜单占位历史并切页（避免同帧卸载抽屉+重建整页抢主线程/合成器）
    if (/^#\/./.test(to)) {
      if (to === location.hash || (to === "#/otc" && !location.hash)) { e.preventDefault(); close(false, isLiteMode()); return; }
      if (dwOnTop()) {
        e.preventDefault();
        var capTok = dwTok;
        close(true, true);
        var my = ++navSeq;
        clearTimeout(navTimer);
        var runNav = function () {
          navTimer = 0;
          if (my !== navSeq) return;
          try { if (!history.state || history.state.ailDw !== capTok) return; } catch (e0) {}
          navHash(to);
        };
        if (typeof requestAnimationFrame === "function" && !document.hidden) {
          requestAnimationFrame(function () {
            if (my !== navSeq) return;
            navTimer = setTimeout(runNav, 0);
          });
        } else {
          navTimer = setTimeout(runNav, 0);
        }
        return;
      }
      close(true, true);
      return;
    }
    // 非 hash 链接（如 /play/ 或外链）：严禁同步调用 history.back() 与页面跳转正面冲突（工单 #1366）
    close(true, true);
  };

  var openRaf = 0, closeTimer = 0;
  function show() {
    // 打开时分组全部收起（站长要求）：每个分组标题下面用小字列出里面有什么，一屏看到全部功能，点标题再展开
    moreOpen = false; tradeOpen = false; supportOpen = false; open = {}; // 分组默认收起（站长 2026-11-05 定），标题下有小字列出里面有什么，点标题展开
    navSeq++;
    if (navTimer) { clearTimeout(navTimer); navTimer = 0; }
    if (openRaf) { cancelAnimationFrame(openRaf); openRaf = 0; }
    if (closeTimer) { clearTimeout(closeTimer); closeTimer = 0; }
    resetDrawerInline();
    draw();
    dw.hidden = false;
    wallet();
    document.documentElement.classList.add("dw-lock");
    openRaf = requestAnimationFrame(function () { openRaf = 0; dw.classList.add("in"); });
    pushDw();
  }
  // ⚠️ 2026-11-30（工单 #537、#267，荣耀 + Bitget「点开菜单就闪退」）：菜单以前不占浏览历史，开着时按安卓返回键 / 侧滑返回，
  //   钱包浏览器就后退网页历史；刚进网站没有上一页，钱包会把整个网页关掉，看起来就是闪退。
  //   现在打开菜单时占一格历史（网址不变），返回键只关菜单；点 ✕ / 灰色 / Esc 关菜单时把这一格退掉；
  //   点菜单里的站内页面时先隐藏抽屉再分帧单次原子 history.replaceState 顶掉这一格（杜绝安卓钱包 WebView 导航死锁，工单 #1247 / #1366）
  var dwHist = false, dwTok = 0;
  function dwOnTop() { try { return dwHist && !!(history.state && history.state.ailDw === dwTok); } catch (e) { return false; } }
  function pushDw() { try { if (!dwHist && history.pushState) { dwTok = Date.now() + Math.random(); history.pushState({ ailDw: dwTok }, ""); dwHist = true; } } catch (e) { dwHist = false; } }
  function close(keep, instant) { // keep：占的那一格已经被返回键用掉了 / 马上要被目标页顶掉，不用再退；instant：切页或移动轻量端立即隐藏不抢合成层
    if (openRaf) { cancelAnimationFrame(openRaf); openRaf = 0; }
    if (closeTimer) { clearTimeout(closeTimer); closeTimer = 0; }
    resetDrawerInline();
    dw.classList.remove("in");
    document.documentElement.classList.remove("dw-lock");
    if (instant || isLiteMode()) {
      dw.hidden = true;
    } else {
      closeTimer = setTimeout(function () { closeTimer = 0; if (!dw.classList.contains("in")) dw.hidden = true; }, 220);
    }
    var mine = dwOnTop(); dwHist = false;
    if (keep !== true && mine) { try { history.back(); } catch (e) { /* 退不了就留着这一格，多按一次返回而已 */ } }
  }
  window.addEventListener("popstate", function () {
    navSeq++;
    if (navTimer) { clearTimeout(navTimer); navTimer = 0; }
    if (dwHist && !dwOnTop()) { dwHist = false; if (!dw.hidden) close(true, true); }
  });
  window.addEventListener("pageshow", function (e) {
    if (!e || !e.persisted) return;
    navSeq++;
    if (navTimer) { clearTimeout(navTimer); navTimer = 0; }
    if (!dw.hidden || document.documentElement.classList.contains("dw-lock")) close(true, true);
    else if (dwHist && !dwOnTop()) dwHist = false;
  });
  dw.querySelectorAll("[data-close]").forEach(function (b) { b.onclick = function () { close(); }; });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !dw.hidden) close(); });
  window.addEventListener("hashchange", function () {
    navSeq++;
    if (navTimer) { clearTimeout(navTimer); navTimer = 0; }
    if (!dw.hidden) close(true, true);
  });
  var btn = document.getElementById("menu-btn");
  if (btn) btn.onclick = function () { seen(); show(); };
  // 首次进站空闲期预构建菜单宫格 DOM：避免首次点击「☰ 更多」瞬间大量 innerHTML 解析与全局 Observer 并发抢主线程（工单 #1366）
  setTimeout(function () {
    try {
      if (!gridBuilt && dw.hidden) draw();
    } catch (e) {}
  }, 1200);
  // ☰ 引导：以后新功能都先放菜单里。☰ 下面常驻「更多」两个字；没打开过菜单的客户，再弹一个气泡提示 + 呼吸光圈
  function seen() {
    try { localStorage.setItem("mnSeen", "1"); } catch (e) {}
    if (btn) btn.classList.remove("nudge");
    var t = document.getElementById("mn-tip"); if (t) t.remove();
  }
  if (btn) {
    btn.insertAdjacentHTML("beforeend", '<span class="mn-lb">更多</span>');
    var was = null; try { was = localStorage.getItem("mnSeen"); } catch (e) {}
    if (was !== "1") {
      btn.classList.add("nudge");
      setTimeout(function () { btn.classList.remove("nudge"); }, 8000); // 只闪 8 秒提醒一下，不弹气泡（站长嫌每次都要点「知道了」）
    }
  }

  // 钱包：已连接就显示地址，点一下去会员中心；没连接就连接（按钮被 CSS 隐藏时跳过无用的 silent() 钱包桥 IPC，防安卓钱包打开菜单时阻塞，工单 #1366）
  var addr = null;
  function wallet() {
    var wb = document.getElementById("dw-wallet"), t = document.getElementById("dw-wt");
    if (!wb || !t || wb.offsetParent === null) return;
    if (addr) { t.textContent = "已连接 " + A.short(addr); return; }
    t.textContent = "连接钱包";
    if (A.wallets) A.wallets.silent().then(function (a) { if (a) { addr = String(a).toLowerCase(); t.textContent = "已连接 " + A.short(addr); } }).catch(function () {});
  }
  document.getElementById("dw-wallet").onclick = function () {
    if (addr) {
      if (location.hash === "#/member") { close(); return; } // 已经在会员中心：只关菜单（顶成同一个网址会多出一格没用的历史）
      var onTop = dwOnTop(); close(true, true); if (onTop) navHash("#/member"); else location.hash = "#/member"; return;
    }
    var t = document.getElementById("dw-wt");
    A.wallets.choose().then(function (eth) { return AIL.wallets.ask(eth, { method: "eth_requestAccounts" }); }).then(function (a) {
      addr = String(a[0]).toLowerCase();
      t.textContent = "已连接 " + A.short(addr);
    }, function () { t.textContent = "连接钱包"; });
  };
})();
