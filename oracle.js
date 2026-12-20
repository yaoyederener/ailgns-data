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
  function decNote() { return '<p class="or-chg">' + (RD === 4 ? "🎚️ 这一轮猜 <b>4 位小数</b>，例如 851.6979（猜的人多了，3 位太容易中，改 4 位奖池才能滚大）。" : "这一轮猜 <b>3 位小数</b>，例如 851.697。") + "</p>"; }
  function decText() {
    try {
      [].forEach.call(document.querySelectorAll(".or-decn"), function (el) { el.textContent = RD; });
      [].forEach.call(document.querySelectorAll(".or-decex"), function (el) { el.textContent = RD === 4 ? "830.9625" : "830.962"; });
      [].forEach.call(document.querySelectorAll(".or-decrng"), function (el) { el.textContent = RD === 4 ? "0000–9999 共 1 万种" : "000–999 共 1000 种"; });
    } catch (e) { /* 改不了说明文字不影响猜 */ }
  }

  function page(rid, a) {
    upA = /^0x[0-9a-f]{40}$/.test(String(a || "")) ? String(a) : ""; upGo = !!upA;
    var hm = /^#\/oracle\/([^\/?#]+)/i.exec(location.hash); upBad = !!hm && !upA && /^0x/i.test(hm[1]); upGo = !!upA || upBad; // 0x 开头却不是完整地址 = 链接被截断了
    clearInterval(pxTimer); clearInterval(cdTimer); curRid = rid; if (orLive) { orLive.stop(); orLive = null; }
    A.app.innerHTML =
      '<div id="or-top"></div>' +
      '<section class="card or-dm"><div class="or-dmsky" id="or-dmsky"><span class="or-dmtip">💬 弹幕加载中…</span></div><div class="or-dmin"><input id="or-dmt" maxlength="30" placeholder="说点什么吧（30 字内，不花钱）" autocomplete="off"><button type="button" class="nm-go" id="or-dmgo">发弹幕</button><button type="button" class="ghost or-dmcs" id="or-dmcs">💬 在线客服</button></div></section>' +
      '<section class="card or-hero"><div class="or-h"><h2>🔮 AiLGNS 每日预言家</h2><span class="muted">先设主名字 · 从本页注册 1 个域名 = 5 次预测 · 持有创世域名永久参加</span></div>' +
      '<div class="or-px2"><div class="or-pxl"><small>AiLGNS 现价（链上实时）</small><div><b id="or-px">读取中…</b><span>DAI</span></div><small class="or-pxs">每 8 秒更新 · 晚上 9–10 点随机一刻揭晓</small></div><div class="or-lead" id="or-lead"></div><div class="or-how"><a class="or-reg" href="#/names/~daily"><b>🌐 注册域名，参加每日预测</b><span>5 DAI 一个 · 注册费 95% 进每日奖池</span><span class="or-reg-s">每注册 1 个 = 5 次预测；再设一个主名字就能猜</span><i>去注册 →</i></a><b>🎯 怎么玩？怎么算中奖？</b><div class="or-hwq"><p>✍️ 猜<b>今晚揭晓那一刻</b>的价格，写到<b>小数点后 <span class="or-decn">4</span> 位</b>，例如 <b class="or-decex">830.9625</b>。下午 3 点前提交，晚上 9–10 点揭晓。</p><p>🔮 <b>仅神算子发奖（100% 奖池）</b>：价格<b>每一位都猜对</b>，平分<b>整个超级大奖池</b>。</p><p>🔥 <b>取消原每日 20 DAI 安慰奖</b>：<b>没人完全猜中，100% 奖金留在奖池持续滚大</b>，越滚越大等你来拿！</p><p>📢 为了发奖<b>公平、公正、有效</b>，规则会随时调整，以本页为准。</p></div><details class="or-hwd"><summary>👉 点开看详细规则和例子（神算子怎么算、怎么领奖）</summary><div class="or-hwg"><div><p class="or-hwt">① 猜什么</p><p>✍️ 猜<b>今晚揭晓那一刻</b> AiLGNS 的价格，写到<b>小数点后 <span class="or-decn">4</span> 位</b>，例如 <b class="or-decex">830.9625</b>。</p><p>⏰ 每天<b>下午 3 点</b>前提交，之后封卷不能再改；<b>晚上 9–10 点</b>之间随机一刻揭晓。</p><p>🎫 自己每注册 1 个普通域名可以预测 5 次，用完再注册；持有创世域名的永久参加。预测本身不另外收费。</p><p class="or-hwt">② 🔮 唯一大奖 · 神算子（100% 奖池）</p><p>价格<b>每一位都猜对</b>（小数点后 <span class="or-decn">4</span> 位一位不差，<b class="or-decrng">0000–9999 共 1 万种</b>可能）→ 平分<b>整个超级大奖池</b>。</p><p>没人完全猜中，大奖池 100% 继续滚大，留到下一晚。</p><p class="or-hwt">③ 谁能玩</p><p><b>先设一个 .ailgns 主名字。</b>再满足其一：从本页注册域名（每注册 1 个 = 5 次预测），或者钱包里<b>至少持有 1 枚创世域名</b>（永久参加）。一个钱包每轮最多猜 5 次。</p></div><div class="or-hw3"><p class="or-hwt">④ 🔥 仅完全猜中发奖 · 奖池滚存机制（新规）</p><p>2026-12-20 起<b>取消原每晚 20 DAI 的「每日前三」安慰奖</b>，不再每天消耗奖池，让超级大奖池持续累积做大！</p><div class="or-hwex"><b>举个例子</b>：今晚揭晓价是 <b>830.9625</b><span>王阿姨猜 830.9625 → 4 位全中　🔮 神算子，独享 100% 大奖池！</span><span>若两人同时猜中 830.9625 → 两人平分 100% 大奖池</span><span>若无人猜中 830.9625 → 本期不发奖，100% 奖金留在奖池滚入下一期</span></div><p>📊 揭晓后页面仍会展示<b>最接近的前 3 位</b>作为人气参考，但仅荣誉展示、不发奖。</p><p>💰 奖金全部按本站 OTC 24 小时内最高成交价折算为 <b>AiLGNS</b>，从公开奖池钱包直发获奖人。</p><p>🛡️ 此前（2026-12-19 及以前）已中「每日前三」且仍在 3 天领奖期内的用户，照常按原规则领奖不受影响。</p></div><div class="or-hwf"><p class="or-hwt">⑤ 中了怎么领</p><p>中奖后 <b>3 天内</b>做完以下硬条件，审核通过后机器人自动把奖发到你的钱包：<b>前提</b>：中奖钱包必须保持已设置<b>主域名（.ailgns 主名字）</b>；<b>第 1 步</b>用中奖钱包<b>新注册并销毁价值不低于奖金 30% 的 .ailgns 名字</b>（5 DAI/个，只认开奖后新注册的；历史旧期「每日前三」仍为烧 1 枚创世名）；<b>第 2 步</b>必须成功<b>邀请 3 位好友加入 DeBox「Ailgns OTC2群」</b>（可保存领奖卡里的二群海报或复制链接发给好友，提醒好友进群前改名「志愿者+名字」），在本页最上面领奖卡填写你和 <b>3 位好友的 DeBox 群昵称</b>并点「📨 提交资料」（不用签名，聊天/邀请截图 0～5 张选传）。<b>未设主域名或未邀请满 3 人进二群不发奖；核对通过后自动发奖，若退回会写明原因可修改重交。</b>注：3 天内没做完算放弃，钱留在奖池。</p><p class="or-hwt">⑥ 📢 规则会调整</p><p>为了让奖金发得<b>最公平、公正、有效</b>，规则会根据实际情况<b>随时调整</b>，不另行逐个通知，一律<b>以本页面当时显示的为准</b>。</p></div></div></details><small>看不懂的地方，点左下角「客服」直接问。</small></div></div>' +
      '<div id="or-chart" class="or-kc"></div>' +
      '<p class="or-src">数据来源：<a href="' + SCAN + 'address/' + PAIR + '" target="_blank" rel="noopener">AiLGNS/DAI 交易池 0x0a1C…caf0（Anubis 链）↗</a> · 真实成交 K 线，最近 7 天，每 5 秒刷新</p></section>' +
      '<div id="or-out"><section class="card"><p class="muted">读取中…</p></section></div>';
    livePx(rid); chart(rid); dmInit(rid);
    pxTimer = setInterval(function () { if (!A.isCurrent(rid)) return clearInterval(pxTimer); if (!document.hidden) livePx(rid); }, 8000); // 8 秒一次、后台标签不刷（扩容）
    // 📈 实时排行的名单以前只在打开页面时取一次：页面一直开着的人看不到后来别人交的预测（群里 2026-11-19 反馈「离得近的反而不在榜上」）。
    // 现在每 30 秒重取一次名单，只更新排行那一块，不重画整页（不打断正在填的价格）；后台标签不取
    clearInterval(plTimer);
    plTimer = setInterval(function () { if (!A.isCurrent(rid)) return clearInterval(plTimer); if (!document.hidden) pullPlayers(rid); }, 30000);
    // ⚡ 工单 #611（2026-12-02）：整份名单是服务器约 2 分钟一更新的快照，新交的预测上榜慢。另外每 10 秒读一张「最新预测」小表合并进来，新预测 10～15 秒就上榜
    clearInterval(rcTimer); rcList = [];
    rcTimer = setInterval(function () { if (!A.isCurrent(rid)) return clearInterval(rcTimer); if (!document.hidden) pullRecent(rid); }, 10000);
    var go = function () { load(rid); };
    if (!account && A.wallets && A.wallets.silent) A.wallets.silent().then(function (a) { if (a) account = String(a).toLowerCase(); go(); }, go); else go();
  }
  var plTimer = null, rcTimer = null, rcList = [];
  // 把「最新预测」小表并进名单（名字已有就补上没有的价格，没有就加一个人）；返回有没有变化
  function mergeRecent(players) {
    var by = {}, changed = false;
    players.forEach(function (g) { by[g.name] = g; });
    rcList.forEach(function (x) {
      if (!x || !x.name || !Array.isArray(x.ps)) return;
      var g = by[x.name];
      if (!g) { g = { name: x.name, ps: x.ps.slice(), tx: x.tx || "" }; players.push(g); by[x.name] = g; changed = true; return; }
      x.ps.forEach(function (p) { if ((g.ps || (g.ps = [])).indexOf(p) < 0) { g.ps.push(p); changed = true; } });
    });
    return changed;
  }
  function showPlayers(players) {
    var rows = [];
    players.forEach(function (g) { (g.ps || []).forEach(function (p) { rows.push({ name: g.name, p: p, m: Math.round(Number(p) * RS) }); }); });
    if (!rows.length || !document.getElementById("or-live")) return rows;
    data.players = players; liveRows = rows; liveKey = "";
    var cnt = document.getElementById("or-lcnt"); if (cnt) cnt.textContent = players.length + " 人 · " + rows.length + " 个预测";
    liveRank();
    return rows;
  }
  function pullRecent(rid) {
    if (!data || !Array.isArray(data.players) || !document.getElementById("or-live")) return;
    fetch("/api/oracle?recent=" + encodeURIComponent(data.round)).then(function (r) { if (!r.ok) throw new Error("bad"); return r.json(); }).then(function (j) {
      if (!A.isCurrent(rid) || !data || !j || j.day !== data.round || !Array.isArray(j.list)) return;
      rcList = j.list;
      if (mergeRecent(data.players)) showPlayers(data.players);
    }).catch(function () { /* 这次没取到，10 秒后再来 */ });
  }
  function pullPlayers(rid) {
    if (!data) return;
    fetch("/api/oracle", { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error("bad"); return r.json(); }).then(function (d) {
      if (!A.isCurrent(rid) || !data || !d || !Array.isArray(d.players)) return;
      if (d.round !== data.round) return load(rid); /* 换轮了：整页重取 */
      /* 公开名单是服务器 2 分钟一更新的快照（站长 2026-11-27 省 KV 读取）：我自己刚交的预测可能还没进去，先补上，免得名单里我一会有一会没有 */
      var me = data.me;
      if (me && me.pname && me.ps && me.ps.length && !d.players.some(function (g) { return g.name === me.pname; })) d.players = d.players.concat([{ name: me.pname, ps: me.ps, tx: "" }]);
      mergeRecent(d.players); // 快照里还没有的最新预测接着显示，不会一会有一会没有
      if (!document.getElementById("or-live")) { if (d.players.some(function (g) { return g.ps && g.ps.length; }) && !liveRows.length) load(rid); return; } /* 原来一个人都没有、现在有了：整页重取才有排行这一块 */
      showPlayers(d.players);
    }).catch(function () { /* 这次没取到，30 秒后再来 */ });
  }
  function livePx(rid) {
    // 现价走服务器缓存接口（边缘 5 秒一份），读不到再自己读链（扩容第一档，2026-11-08）
    fetch("/api/px").then(function (x) { if (!x.ok) throw new Error("bad"); return x.json(); }).then(function (j) { if (!j.r) throw new Error("bad"); return j.r; }).catch(function () { return W.rpcOn("anubis", "eth_call", [{ to: PAIR, data: "0x0902f1ac" }, "latest"]); }).then(function (r) {
      var el = document.getElementById("or-px"); if (el && A.isCurrent(rid)) el.textContent = pxOf(r).toFixed(RD);
      if (A.isCurrent(rid)) { livePxV = pxOf(r); liveRank(); simShow(); allResort(); }
    }, function () {});
  }
  // 1 小时 K 线（最近 24 根）：读池子的 Sync 事件（每次买卖后的储备），算出每小时开高低收；Anubis 约 1 秒一块
  var SYNC = "0x1c411e9a96e071241c2f21f7726b17ae89e3cab4c78be50e062b03a9fffbbad1";
  function pxData(d) { var w = d.slice(2); return Number(BigInt("0x" + w.slice(64, 128)) * 1000000n / BigInt("0x" + w.slice(0, 64))) / 1e6; }
  var orLive = null, orKMode = "live";
  function startOrLive() { var el = document.getElementById("or-chart"); if (!el || !A.liveK) return; if (orLive) orLive.stop(); orLive = A.liveK(el, { bucket: 5, span: 600, every: 3000 }); }
  function bindKTabs(rid) {
    document.querySelectorAll(".or-ktabs button").forEach(function (b) {
      b.onclick = function () {
        orKMode = b.getAttribute("data-k");
        document.querySelectorAll(".or-ktabs button").forEach(function (x) { x.classList.toggle("on", x === b); });
        var tip = document.getElementById("or-ktip");
        if (orKMode === "live") { tip.textContent = "本站 OTC 实时价（买一卖一中间价），每 3 秒刷新"; startOrLive(); }
        else { if (orLive) { orLive.stop(); orLive = null; } tip.textContent = "DEX 1 小时线，最近 24 小时"; chartHourly(rid); }
      };
    });
    if (orKMode === "live") startOrLive(); else chartHourly(rid);
  }
  var orK = null;
  function chart(rid) { var el = document.getElementById("or-chart"); if (!el || !A.kchart) return; if (orK) orK.stop(); orK = A.kchart(el, { i: "15m", alive: function () { return A.isCurrent(rid); } }); }
  // 1 小时 K 线：先画本地缓存（秒开），再读 /api/kline（服务器缓存，只补新区块）；接口失败再直接读链
  function chartHourly(rid) {
    var toC = function (a) { return a.map(function (x) { return { t: x[0], o: x[1], h: x[2], l: x[3], c: x[4] }; }); };
    var el0 = document.getElementById("or-chart"), cached = null;
    try { cached = JSON.parse(localStorage.getItem("or:k") || "null"); } catch (e) {}
    if (el0 && cached && cached.c) drawK(el0, toC(cached.c));
    fetch("/api/kline").then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (d) {
      var el = document.getElementById("or-chart"); if (!el || !A.isCurrent(rid)) return;
      if (!d.c) throw 0;
      try { localStorage.setItem("or:k", JSON.stringify(d)); } catch (e) {}
      drawK(el, toC(d.c));
    }).catch(function () { chartChain(rid); });
  }
  function chartChain(rid) {
    var N = 24, latest, tsL, h0, b0;
    A.rpc("eth_getBlockByNumber", ["latest", false]).then(function (b) {
      latest = parseInt(b.number, 16); tsL = parseInt(b.timestamp, 16);
      h0 = Math.floor(tsL / 3600) * 3600 - (N - 1) * 3600; b0 = latest - (tsL - h0);
      var calls = [A.rpc("eth_call", [{ to: PAIR, data: "0x0902f1ac" }, "0x" + (b0 - 1).toString(16)])];
      for (var f = b0; f <= latest; f += 5000) calls.push(A.rpc("eth_getLogs", [{ address: PAIR, topics: [SYNC], fromBlock: "0x" + f.toString(16), toBlock: "0x" + Math.min(latest, f + 4999).toString(16) }]));
      return Promise.all(calls);
    }).then(function (r) {
      var el = document.getElementById("or-chart"); if (!el || !A.isCurrent(rid)) return;
      var last = pxOf(r[0]), c = [];
      for (var i = 0; i < N; i++) c.push({ t: h0 + i * 3600, o: last, h: last, l: last, c: last, v: 0 });
      var cur = last, prevDai = null;
      [].concat.apply([], r.slice(1)).forEach(function (lg) {
        var b = parseInt(lg.blockNumber, 16), k = Math.floor((tsL - (latest - b) - h0) / 3600);
        var p = pxData(lg.data), dai = Number(BigInt("0x" + lg.data.slice(66, 130)) / 10n ** 16n) / 100;
        if (k >= 0 && k < N) {
          var x = c[k];
          if (!x.touched) { x.o = cur; x.h = Math.max(cur, p); x.l = Math.min(cur, p); x.touched = 1; } // 开盘 = 这一小时第一笔之前的价格
          x.h = Math.max(x.h, p); x.l = Math.min(x.l, p); x.c = p;
          if (prevDai !== null) x.v += Math.abs(dai - prevDai);
        }
        cur = p; prevDai = dai;
      });
      // 没成交的小时：一字线，沿用上一根收盘
      for (var j = 0; j < N; j++) if (!c[j].touched) { var pc = j ? c[j - 1].c : last; c[j].o = c[j].h = c[j].l = c[j].c = pc; }
      drawK(el, c);
    }, function () { var el = document.getElementById("or-chart"); if (el) el.innerHTML = '<text x="180" y="75" text-anchor="middle" class="or-ct">K 线读取失败</text>'; });
  }
  var lastK = null, rzT;
  window.addEventListener("resize", function () { clearTimeout(rzT); rzT = setTimeout(function () { var el = document.getElementById("or-chart"); if (el && lastK) drawK(el, lastK); }, 150); });
  function drawK(el, c) {
    lastK = c; var W0 = Math.max(240, el.clientWidth || 360), H0 = Math.max(120, el.clientHeight || 150), L = 6, R = W0 - 66, T = 10, B = H0 - 24, hi = -Infinity, lo = Infinity;
    c.forEach(function (x) { hi = Math.max(hi, x.h); lo = Math.min(lo, x.l); });
    var pad = (hi - lo) * 0.08 || 0.5; hi += pad; lo -= pad;
    var y = function (p) { return T + (hi - p) / (hi - lo) * (B - T); }, cw = (R - L) / c.length, svg = "";
    for (var g = 0; g <= 4; g++) { var gp = lo + (hi - lo) * g / 4, gy = y(gp); svg += '<line x1="' + L + '" x2="' + R + '" y1="' + gy.toFixed(1) + '" y2="' + gy.toFixed(1) + '" class="or-grid"/><text x="' + (R + 4) + '" y="' + (gy + 3.5).toFixed(1) + '" class="or-ct">' + gp.toFixed(3) + "</text>"; }
    c.forEach(function (x, i) {
      var cx = L + cw * i + cw / 2, up = x.c >= x.o, col = up ? "or-up" : "or-dn", top = y(Math.max(x.o, x.c)), bot = y(Math.min(x.o, x.c));
      var d = new Date((x.t + 8 * 3600) * 1000), hh = String(d.getUTCHours()).padStart(2, "0") + ":00";
      svg += "<g><title>" + (d.getUTCMonth() + 1) + "月" + d.getUTCDate() + "日 " + hh + "\n开 " + x.o.toFixed(3) + "　高 " + x.h.toFixed(3) + "\n低 " + x.l.toFixed(3) + "　收 " + x.c.toFixed(3) + "</title>" +
        '<line x1="' + cx.toFixed(1) + '" x2="' + cx.toFixed(1) + '" y1="' + y(x.h).toFixed(1) + '" y2="' + y(x.l).toFixed(1) + '" class="' + col + '"/>' +
        '<rect x="' + (cx - cw * 0.32).toFixed(1) + '" y="' + top.toFixed(1) + '" width="' + (cw * 0.64).toFixed(1) + '" height="' + Math.max(1, bot - top).toFixed(1) + '" class="' + col + '"/></g>';
      if (i % 6 === 0) svg += '<text x="' + Math.max(cx, 18).toFixed(1) + '" y="' + (H0 - 7) + '" text-anchor="middle" class="or-ct">' + hh + "</text>";
    });
    var lastC = c[c.length - 1];
    svg += '<line x1="' + L + '" x2="' + R + '" y1="' + y(lastC.c).toFixed(1) + '" y2="' + y(lastC.c).toFixed(1) + '" class="or-lastl"/><rect x="' + (R + 1) + '" y="' + (y(lastC.c) - 9).toFixed(1) + '" width="62" height="18" rx="4" class="or-lastb"/><text x="' + (R + 4) + '" y="' + (y(lastC.c) + 3.5).toFixed(1) + '" class="or-lastt">' + lastC.c.toFixed(3) + "</text>";
    el.setAttribute("viewBox", "0 0 " + W0 + " " + H0); el.innerHTML = svg;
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
    var d = data, o = document.getElementById("or-out"); if (!o) return;
    var dr = d.drawing, res = dr.res, now = Date.now(), inWin = !dr.skip && now >= dr.from && now < dr.to + 5 * 60e3 && !res; // 第一期之前（11 月 5 日）不揭晓
    var html = "", top = "";
    // 超级大奖池 + 本轮奖金（放在页面最上面）
    // 奖池按 AiLGNS 计（奖金全部发 AiLGNS）：DAI 部分按 OTC 预言机价折成 AiLGNS；旁边再标折合多少 DAI
    var oc = (d.funds && d.funds.otc) || { px: d.funds ? d.funds.px : 0, n: 0, src: "dex" }, opx = oc.px || (d.funds ? d.funds.px : 0) || 1;
    var potA = d.funds ? d.funds.ail + d.funds.dai / opx : 0;
    var kres = d.kings && d.kings.budget && d.kings.budget.mode === "wallet" ? (d.kings.top || []).reduce(function (t, x) { return t + (x.amt || 0); }, 0) : 0; /* 今晚先发给贡献王的那部分，不算进大奖 */
    if (kres > 0) potA = Math.max(0, potA - kres / opx);
    var potV = Math.floor(potA * opx * 100) / 100; // 奖池 AiLGNS 数量 / 折合 DAI
    var a2 = function (v) { return Math.round(v * 100); }, dai0 = function (v) { return Math.floor(v).toLocaleString("en-US", { useGrouping: false }); };
    var ocT = oc.at ? new Date(oc.at + 8 * 3600e3) : null, ocWhen = ocT ? (ocT.getUTCMonth() + 1) + "/" + ocT.getUTCDate() + " " + String(ocT.getUTCHours()).padStart(2, "0") + ":" + String(ocT.getUTCMinutes()).padStart(2, "0") : "";
    var ocRule = "（只算单笔 ≥ 10 DAI 的真实成交，且不超过 DEX 现价 +50%，防小单刷价）";
    var ocNote = oc.src === "otc24" ? "按本站 OTC 市场 <b>24 小时内真实成交最高价 " + opx.toFixed(3) + " DAI/枚</b>" + (oc.capped ? "（实际成交 " + oc.raw.toFixed(3) + "，已按 DEX +50% 封顶）" : "（" + ocWhen + " 成交）") + "折算，24 小时共 " + oc.n + " 笔 / " + (oc.vol || 0) + " DAI" + ocRule
      : oc.src === "otclast" ? "按本站 OTC 市场 <b>最近一笔真实成交价 " + opx.toFixed(3) + " DAI/枚</b>（" + ocWhen + "）折算，24 小时内暂无新成交" + ocRule
      : "OTC 市场暂无成交记录，暂按 DEX 现价 " + opx.toFixed(3) + " DAI/枚 折算" + ocRule;
    var dly = d.daily, jpOnly = !!((dly && dly.jackpotOnly) || String(d.round || "") >= "2026-12-20");
    var tile = function (r) { return '<b><i class="or-cnt" data-dec="2" data-to="' + a2(potA * r) + '">0</i><em>AiLGNS</em></b><s class="or-pzd">≈ ' + dai0(potV * r) + " DAI</s>"; };
    var n0 = function (v) { return Math.floor(v).toLocaleString("en-US", { useGrouping: false }); }, rd = dayCn(new Date(Date.parse(d.round + "T12:00:00+08:00") - 864e5 + 288e5).toISOString().slice(0, 10));
    top += '<section class="card or-pool"><div class="or-pc">' +
      '<div class="or-pcl"><span>🎯 本期奖池累计</span></div>' +
      '<div class="or-pbig"><em><i class="or-cnt" data-dec="2" data-to="' + a2(potA) + '">0</i><span>AiLGNS</span></em><u>≈</u><em class="or-pdai"><i class="or-cnt" data-to="' + Math.floor(potV) + '">0</i><span>DAI</span></em></div>' +
      (d.funds && d.funds.owed > 0 ? '<div class="or-powed">钱包里另有 <b>' + Number(d.funds.owed).toFixed(4) + " AiLGNS</b> 是已经中奖、等领奖的，不算进本期奖池</div>" : "") +
      (d.funds && d.funds.wallet ? '<a class="or-pwal" href="#/scan/' + d.funds.wallet + '">🏦 查看奖池钱包 ›</a>' : "") +
      (d.last ? "" : '<div class="or-pdate">🎁 第一期 11 月 6 日晚 9–10 点揭晓</div>') +
      (jpOnly ? '<div class="or-prz or-prz1">' +
        '<div class="or-pz p3"><small><u class="or-rk">唯一大奖 · 100% 奖池</u>🔮 神算子大奖</small>' + tile(1) + "</div>" +
      '</div><p class="or-chg">🔥 <b>已取消每天 20 DAI 安慰奖，仅完全猜中 4 位小数「神算子」才发奖</b>，无人猜中 100% 留在奖池持续滚大！</p>'
      : dly && dly.on ? '<div class="or-prz or-prz2">' +
        '<div class="or-pz p3"><small><u class="or-rk">大奖 · 发完每日前三剩下的</u>🔮 神算子</small>' + tile(potV > 0 ? Math.max(0, potV - dly.each * dly.top) / potV : 0) + "</div>" +
        '<div class="or-pz p1"><small><u class="or-rk">每晚 · 前 3 名</u>🎯 每日前三</small><b><i>' + dly.each + '</i><em>DAI / 人</em></b><s class="or-pzd">发 AiLGNS · 从奖池里出</s></div>' +
      "</div>" : '<div class="or-prz' + (d.kings ? "" : " or-prz3") + '">' +
        (d.kings ? '<div class="or-pz p3"><small><u class="or-rk">一等奖 · 55%</u>🔮 神算子</small>' + tile(0.55) + "</div>" +
        '<div class="or-pz p4"><small><u class="or-rk">周榜 · 30%</u>💰 贡献王</small>' + tile(0.3) + "</div>" : '<div class="or-pz p3"><small><u class="or-rk">一等奖 · 85%</u>🔮 神算子</small>' + tile(0.85) + "</div>") +
        '<div class="or-pz p1"><small><u class="or-rk">三等奖 · 10%</u>👁 天眼通</small>' + tile(0.1) + "</div>" +
        '<div class="or-pz p2"><small><u class="or-rk">四等奖 · 5%</u>🌿 地灵通</small>' + tile(0.05) + "</div>" +
      "</div>") +
      "</div></section>";
    // 正在揭晓 / 刚开完
    if (inWin || (res && now - res.at < 20 * 3600e3)) html += drawCard(d);
    // 提交预测
    html += '<section class="card or-form"><div class="card-head"><h2>✍️ 预测 ' + dayCn(d.round) + ' 晚上揭晓价</h2><span class="muted" id="or-cd"></span></div>' + meBox(d) + "</section>" + dailyCard(d) + kingsCard(d, potV) + playersCard(d);
    setTimeout(liveRank, 0);
    setTimeout(function () { if (A.fillNames) A.fillNames(A.app); if (A.credFill) A.credFill(A.app); }, 0); // 🏅 贡献榜名字高亮创世域名 + 挂「认证商家」等信誉标志（站长 2026-11-07）
    setTimeout(countUp, 0);
    // 🔗 中奖查询直达（站长 2026-11-09）：客服给的链接 ailgns.dev/#/oracle/result 打开后直接滚到「揭晓结果」卡
    if (/^#\/oracle\/(result|win)/i.test(location.hash)) setTimeout(function () { var el = document.querySelector(".or-res"); if (el) el.scrollIntoView({ block: "start", behavior: "smooth" }); }, 80);
    // 最近一次结果（不在上面显示时）
    if (d.last && !(res && res.day === d.last.day && now - res.at < 20 * 3600e3)) html += resultCard(d.last, "📜 上一期结果");
    // 预言家榜
    if (d.board && d.board.length) html += '<section class="card"><div class="card-head"><h2>🏆 预言家榜</h2><span class="muted">大奖次数 · 最接近次数</span></div><ol class="or-board">' +
      d.board.map(function (x) { return "<li><b>" + esc(x.name) + "</b><span>🎯 " + x.j + " 次 · 🥇 " + x.c + " 次</span></li>"; }).join("") + "</ol></section>";
    html += rules();
    // 🔔 最下面：关注 DeBox 机器人，揭晓结果、获奖私信、每天揭晓提醒
    html += '<section class="card or-dbx"><div class="card-head"><h2>🔔 揭晓通知 · DeBox</h2><span class="muted">免费 · 不错过每一期</span></div>' +
      '<p>扫码关注 DeBox 机器人，<b>揭晓结果</b>和<b>获奖通知</b>第一时间推送给你。</p><div id="dbx-slot"></div></section>';
    o.innerHTML = html; fixHint();
    if (upGo) { var upT = o.querySelector(".or-up-note, .or-say"); if (upT) { upGo = false; setTimeout(function () { upT.scrollIntoView({ block: "start" }); }, 80); } } // 🔗 上传链接打开的：领奖卡在 5000 多像素下面，直接滚过去（不用平滑滚动：有的钱包浏览器滚不到位）
    if (A.otcKit && A.otcKit.deboxCard) A.otcKit.deboxCard(rid, { title: "关注机器人，揭晓结果 + 获奖通知 + 每日提醒", on: "揭晓结果、获奖私信、每天揭晓提醒都会推送到你的 DeBox" });
    top += cdCard(d); // 倒计时放在奖池下面、弹幕上面
    var tp = document.getElementById("or-top"); if (tp) tp.innerHTML = top;
    bind(rid);
    tick();
    clearInterval(cdTimer); cdTimer = setInterval(function () { if (!A.isCurrent(rid)) return clearInterval(cdTimer); tick(); }, 1000);
  }
  // 倒计时卡：预言截止 → 揭晓窗口（21:00–22:00 随机一刻）→ 结果公布
  function cdCard(d) {
    return '<section class="card or-cdc"><div class="or-cdh"><b id="or-cdph">✍️ 预言进行中</b><span id="or-cdsub"></span></div>' +
      '<div class="or-cdbig" id="or-cdbig"><span><i>00</i><small>天</small></span><span><i>00</i><small>时</small></span><span><i>00</i><small>分</small></span><span><i>00</i><small>秒</small></span></div>' +
      '<div class="or-cdbar"><i id="or-cdfill"></i></div>' +
      '<ol class="or-cdst"><li id="or-cs1"><b>✍️ 预言</b><small id="or-cs1t"></small></li><li id="or-cs2"><b>🔒 封卷</b><small id="or-cs2t"></small></li><li id="or-cs3"><b>🔮 揭晓</b><small>21:00–22:00 随机一刻</small></li><li id="or-cs4"><b>🏅 放榜</b><small>22:00 后几分钟</small></li></ol>' + lastLine(d) + '</section>';
  }
  // 倒计时下面一行：上期揭晓价 + 最接近的前 3 名（没人猜中的日子也让大家看到谁最准）
  function lastLine(d) {
    var dr = d.drawing, res = dr && dr.res, list = (dr && dr.list) || [];
    if (!dr || dr.skip || (!res && !list.length)) return "";
    if (!res) return '<div class="or-cdlast"><b>上期 ' + dayCn(dr.day) + '</b> 已封卷，' + list.length + ' 人参加，今晚 21–22 点揭晓</div>';
    var rows = [];
    list.forEach(function (g) { g.ps.forEach(function (p) { rows.push({ name: g.name, p: p, d: Math.abs(Math.round(Number(p) * scOf(res)) - res.px) }); }); });
    rows.sort(function (x, y) { return x.d - y.d; });
    var top = rows.slice(0, 3).map(function (r, i) { return '<span class="or-cdl' + (r.d === 0 ? " hit" : "") + '"><em>' + ["🥇", "🥈", "🥉"][i] + '</em><u>' + esc(r.name.replace(/\.ailgns$/, "")) + "</u><b>" + r.p + "</b><small>" + (r.d === 0 ? "猜中" : "差 " + fq(r.d, res)) + "</small></span>"; }).join("");
    var topT = "最接近的 3 位";
    if (res.daily && res.daily.length) { /* 新规则：这里直接列当晚拿「每日前三」的人，和发奖记录对得上 */
      topT = "🎯 每日前三 · 每人 " + res.daily[0].amt + " DAI";
      top = res.daily.map(function (w, i) { return '<span class="or-cdl"><em>' + ["🥇", "🥈", "🥉"][i] + '</em><u>' + esc(w.name.replace(/\.ailgns$/, "")) + "</u><b>" + fq(w.p, res) + "</b><small>差 " + fq(w.diff, res) + "</small></span>"; }).join("");
    }
    var no = Math.round((Date.UTC(+dr.day.slice(0, 4), +dr.day.slice(5, 7) - 1, +dr.day.slice(8, 10)) - Date.UTC(2026, 10, 6)) / 864e5) + 1; // 第几期：2026-11-06 是第 1 期
    return '<div class="or-cdlast"><div class="or-cdlh">🏁 上期结果 · 第 ' + no + ' 期（' + dayCn(dr.day) + '）</div><div class="or-cdlp"><small>揭晓价</small><b class="or-cdpx">' + fq(res.px, res) + '</b><span>DAI</span></div><div class="or-cdlm">' + (res.jackpot && res.jackpot.winners.length ? '<i class="ok">🎯 ' + res.jackpot.winners.map(function (w) { return esc(w.name); }).join("、") + ' 猜中！</i>' : '<i>没人猜中 · 奖金全部留在奖池，下一期继续</i>') + '</div>' + (top ? '<div class="or-cdlr"><div class="or-cdlt">' + topT + '</div>' + top + "</div>" : "") + payList(dr.day) + "</div>";
  }
  function cdTick() {
    var big = document.getElementById("or-cdbig"); if (!big || !data) return;
    var now = Date.now(), cut = data.cutoff, end = cut + 3600e3, open = cut - 24 * 3600e3, ph, target, sub, step;
    // 北京时间今晚的揭晓窗口（预言轮已经切到明天时，今晚可能正在揭晓）
    var bj = new Date(now + 8 * 3600e3), t21 = Date.UTC(bj.getUTCFullYear(), bj.getUTCMonth(), bj.getUTCDate(), 13), t22 = t21 + 3600e3;
    var canDraw = !(data.drawing && data.drawing.skip); // 第一期之前的晚上不揭晓，倒计时只显示距下一期封卷
    if (canDraw && now >= t21 && now < t22 && cut > t22) { ph = "🔮 今晚揭晓中"; target = t22; sub = "21:00–22:00 之间随机一刻的价格就是揭晓价 · 明晚的预言已经开始"; step = 3; }
    else if (canDraw && now >= t22 && now < t22 + 15 * 60e3 && cut > t22) { ph = "🏅 正在放榜"; target = t22 + 15 * 60e3; sub = "几分钟内放榜，DeBox 会推送"; step = 4; }
    else if (canDraw && data.drawing && data.drawing.cutoff && now >= data.drawing.cutoff && now < t21 && cut > t22) { ph = "🔒 已封卷"; target = t21; sub = dayCn(data.drawing.day) + " 已封卷，21:00–22:00 随机一刻揭晓 · 现在提交的算 " + dayCn(data.round); step = 2; } // 封卷到晚 9 点：锁定期（11-12 起下午 3 点封卷、锁 6 小时）
    else { var ch = new Date(cut + 8 * 3600e3).getUTCHours(); ph = "✍️ 预言进行中"; target = cut; sub = dayCn(data.round) + (ch < 12 ? " 早上 " : ch < 18 ? " 下午 " : " 晚上 ") + (ch % 12 || 12) + " 点封卷，当晚 9–10 点随机一刻揭晓"; step = 1; } // 封卷钟点按接口给的实际时间显示（11-10 前晚 9 点、11-10/11 早 9 点、11-12 起下午 3 点）
    var ms = Math.max(0, target - now), dd = Math.floor(ms / 864e5), hh = Math.floor(ms % 864e5 / 36e5), mm = Math.floor(ms % 36e5 / 6e4), ss = Math.floor(ms % 6e4 / 1e3);
    var is = big.querySelectorAll("i"), v = [dd, hh, mm, ss];
    for (var k = 0; k < 4; k++) { var t = String(v[k]).padStart(2, "0"); if (is[k].textContent !== t) { is[k].textContent = t; is[k].classList.remove("tk"); void is[k].offsetWidth; is[k].classList.add("tk"); } }
    big.firstChild.style.display = dd ? "" : "none";
    big.classList.toggle("hot", step === 1 && ms < 3600e3);
    document.getElementById("or-cdph").textContent = ph + ({ 1: " · 距封卷", 2: " · 距揭晓", 3: " · 距放榜" }[step] || "");
    document.getElementById("or-cdsub").textContent = sub;
    var a = step === 1 ? open : step === 2 ? data.drawing.cutoff : t21, b = step === 1 ? cut : target;
    document.getElementById("or-cdfill").style.width = Math.min(100, Math.max(2, (now - a) / (b - a) * 100)) + "%";
    var hm = function (x) { var z = new Date(x + 8 * 3600e3); return (z.getUTCMonth() + 1) + "/" + z.getUTCDate() + " " + String(z.getUTCHours()).padStart(2, "0") + ":" + String(z.getUTCMinutes()).padStart(2, "0"); };
    document.getElementById("or-cs1t").textContent = "现在 · 免费参与";
    document.getElementById("or-cs2t").textContent = hm(step === 2 ? data.drawing.cutoff : cut);
    for (var j = 1; j <= 4; j++) { var li = document.getElementById("or-cs" + j); li.className = j < step ? "done" : j === step ? "on" : ""; }
  }
  function tick() {
    cdTick();
    var el = document.getElementById("or-cd"); if (!el || !data) return;
    var ms = data.cutoff - Date.now();
    if (ms <= 0) { clearInterval(cdTimer); if (A.isCurrent(curRid)) setTimeout(function () { load(curRid); }, 3000); return; }
    el.textContent = "距离本轮锁定还有 " + left(ms);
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
    var me = d.me;
    if (account === SRC) return ownerBox();
    return upNote(me) + sayBox(me) + meBox0(d) + histBox(d);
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
    /* 🎫 站长 2026-11-30：「以后参与的人需要注册一个普通域名，每个普通域名可以预测 5 次…创世域名永久参与，之前注册 5 个也永久参与」
       服务器在 d.quota.on 那一轮起按新规则算（lib/oracle.js QUOTA_FROM），me.q = { perm, regs, total, used, left, old }；之前的轮次没有 me.q，页面照旧 */
    var QN = d.quota && d.quota.on ? d.quota : null, PER = (d.quota && d.quota.per) || 5, REG = '#/names/~daily';
    if (!account && QN) return '<p>参加资格：<b>先设一个 .ailgns 主名字</b>，再满足其一：① <b>从本页注册域名</b>——每注册 1 个可以预测 ' + PER + ' 次，用完再注册（批量注册、买来的、别人转来的不算） ② <b>持有 1 枚 🌟 创世域名</b>，永久参加。</p><button type="button" class="nm-go" id="or-conn">🔗 连接钱包参加</button>';
    if (!account) return '<p>参加资格：<b>先设一个 .ailgns 主名字</b>，再满足其一：① <b>至少持有 1 枚 🌟 创世域名</b> ② <b>OTC 累计成交满 5 万 DAI</b> ③ <b>至少持有 5 枚自己注册的普通域名</b>。免费预测。</p><button type="button" class="nm-go" id="or-conn">🔗 连接钱包参加</button>';
    if (!me || me.err) return '<p class="muted">' + esc((me && me.err) || "读取中…") + "</p>";
    if (me.cool && QN) return '<p>🎉 恭喜 <b>' + esc(me.name || A.short(account)) + '</b> 中过奖！每个名字、每个钱包<b>只能中一次奖</b>，把机会留给更多人。</p><p class="muted">想继续玩：用一个<b>新钱包</b>，设好主名字，<a href="#/names/otc">持有 1 枚没中过奖的 🌟 创世域名</a>，或者<a href="' + REG + '">从这里注册 1 个域名（每个 ' + PER + ' 次预测）</a>，就能再参加。</p>';
    if (!me.ok && me.q) return (me.name ? "" : '<div id="or-fix" hidden></div>') + '<p>钱包 <span class="mono">' + A.short(account) + '</span> 还没有参加资格。</p>' +
      '<p class="or-step"><b>第 1 步（必须）</b>：设一个 .ailgns 主名字</p><ul class="or-req"><li class="or-hl-n">' + (me.name ? "✅ 主名字已设：<b>" + esc(me.name) + "</b>" : '❌ <mark>还没有设主名字</mark>。<a href="#/names">去域名页，点进你的名字 →「设为我的主名字」（不花钱，只付一点 Gas）→</a>') + '</li></ul>' +
      '<p class="or-step"><b>第 2 步（满足其一）</b></p><ul class="or-req">' +
      '<li class="or-hl-p">' + (Number(me.q.regs) > 0 ? "✅" : "❌") + ' <mark>从本页注册域名：每注册 1 个 = ' + PER + ' 次预测</mark>：这个钱包算次数的域名有 <b>' + Number(me.q.regs || 0) + "</b> 个" + (Number(me.q.regs) > 0 ? "，共 " + Number(me.q.total) + " 次，已用 " + Number(me.q.used) + " 次，还剩 " + Number(me.q.left) + " 次" : "") + (qNote(me.q) ? "（" + qNote(me.q) + "）" : "") + (me.pb ? "（手里另有 " + Number(me.pb) + " 枚是买来或别人转来的，不算）" : "") + '。<a href="' + REG + '">从这里注册（5 DAI 一个，注册费的 95% 进每日奖池）→</a></li>' +
      '<li class="or-hl-g">' + (Number(me.gh) > 0 ? "✅" : "❌") + ' <mark>持有 1 枚创世域名：永久参加</mark>：这个钱包现在有 <b>' + Number(me.gh || 0) + "</b> 枚" + (me.ghWait ? "（另有 " + Number(me.ghWait) + " 枚是这一轮才转进来的，下一轮才算）" : "") + '。<a href="#/names/otc">去域名市场买创世域名 →</a></li></ul>' +
      '<p class="muted">只认从本页（每日预言家入口）自己注册的域名，注册完等 2 分钟就算；批量注册（极速票）、域名页注册的、买来的、别人转来的都不算。改规则前注册的照旧算。次数用完，再从本页注册 1 个就又有 ' + PER + ' 次。创世域名买来的也算，下一轮起算。</p>';
    if (me.cool) return '<p>🎉 恭喜 <b>' + esc(me.name || A.short(account)) + '</b> 中过奖！每个名字、每个钱包<b>只能中一次奖</b>，把机会留给更多人。</p><p class="muted">想继续玩：用一个<b>新钱包</b>，设好主名字，<a href="#/names/otc">持有 1 枚没中过奖的 🌟 创世域名</a>，或者<a href="#/names">持有 5 枚自己注册的普通域名</a>，就能再参加。</p>';
    if (!me.ok) return (me.name ? "" : '<div id="or-fix" hidden></div>') + '<p>钱包 <span class="mono">' + A.short(account) + '</span> 还没有参加资格。</p>' +
      // 站长 2026-11-21：「所有都要设置主域名才能玩」→ 分两步写：第 1 步必须有主名字；第 2 步三条里满足一条。已经满足的打 ✅
      '<p class="or-step"><b>第 1 步（必须）</b>：设一个 .ailgns 主名字</p><ul class="or-req"><li class="or-hl-n">' + (me.name ? "✅ 主名字已设：<b>" + esc(me.name) + "</b>" : '❌ <mark>还没有设主名字</mark>。<a href="#/names">去域名页，点进你的名字 →「设为我的主名字」（不花钱，只付一点 Gas）→</a>') + '</li></ul>' +
      '<p class="or-step"><b>第 2 步（满足其一）</b></p><ul class="or-req">' +
      // 资格按「钱包里持有」算，两条要求高亮：至少持有 1 枚创世域名 / 至少持有 5 枚普通域名
      '<li class="or-hl-g">' + (Number(me.gh) > 0 ? "✅" : "❌") + ' <mark>至少持有 1 枚创世域名</mark>：这个钱包现在有 <b>' + Number(me.gh || 0) + "</b> 枚" + (me.ghWait ? "（另有 " + Number(me.ghWait) + " 枚是这一轮才转进来的，下一轮才算）" : "") + '。<a href="#/names/otc">去域名市场买创世域名 →</a></li>' +
      '<li>' + (Number(me.vol) >= Number(me.need) ? "✅" : "❌") + ' OTC 累计成交 <b>' + Number(me.vol || 0).toLocaleString("en-US", { useGrouping: false }) + "</b> / " + Number(me.need).toLocaleString("en-US", { useGrouping: false }) + ' DAI：<a href="#/otc">去 OTC 交易 →</a></li>' +
      '<li class="or-hl-p">' + (Number(me.ph) >= Number(me.phNeed || 5) ? "✅" : "❌") + ' <mark>至少持有 5 枚自己注册的普通域名</mark>：这个钱包现在有 <b>' + Number(me.ph || 0) + "</b> / " + Number(me.phNeed || 5) + " 枚" + (me.phWait ? "（另有 " + Number(me.phWait) + " 枚是这一轮才转进来的，下一轮才算）" : "") + (me.pb ? "（另有 " + Number(me.pb) + " 枚是买来或别人转来的，不算）" : "") + '。<a href="#/names/~daily">从这里注册普通域名（5 DAI 一个，注册费的 95% 进每日奖池）→</a></li></ul>' +
      '<p class="muted">名字要在这个钱包里才算，挂在市场里卖的不算。普通域名只认自己注册的（注册完等 2 分钟就算），买来的、别人转来的不算。创世域名买来的也算，下一轮起算。</p>';
    if (me.taken) return '<p class="nm-bad">' + esc(me.name) + " 这一轮已经由别的钱包预测过了，一个名字每轮只能用一次。</p>";
    if (me.lock) return '<p class="nm-bad">这个钱包本轮已经用 <b>' + esc(me.lock) + "</b> 预测过了。一个钱包每轮只认一个名字，换主名字不会多出次数。</p>";
    if (me.hold) return '<p class="nm-bad">' + esc(me.name) + " 是本轮开放后才转进这个钱包的，要等<b>下一轮</b>才能用它预测（刚注册的名字不受此限）。</p>";
    var rest = me.n - me.used;
    var q = me.q, qOut = !!(q && !q.perm && q.left <= 0);
    var qLine = !q ? "" : q.perm === "gen" ? '<p class="or-q">🌟 你持有创世域名：<b>永久参加</b>，不消耗次数。</p>'
      : q.perm === "old5" ? '<p class="or-q">🏅 你是老玩家（规则调整前已经自己注册并持有满 5 枚普通域名）：<b>永久参加</b>，不消耗次数。</p>'
      : q.perm ? "" : '<p class="or-q">🎫 预测次数：你有 <b>' + Number(q.regs) + '</b> 个域名算次数，共 ' + Number(q.total) + ' 次，已用 ' + Number(q.used) + ' 次，<b>还剩 ' + Number(q.left) + ' 次</b>。<a href="' + REG + '">从这里再注册 1 个 = 多 ' + PER + ' 次 →</a>' + (qNote(q) ? '<br><small>' + qNote(q) + '。</small>' : "") + '</p>';
    return '<p>你好，<b>' + esc(me.name || A.short(account)) + "</b>" + (me.gno ? ' <i class="or-gb">🌟 创世 #' + me.gno + "</i>" : me.vol >= me.need ? ' <i class="or-gb">💎 OTC 成交 ' + Number(me.vol).toLocaleString("en-US", { useGrouping: false }) + " DAI</i>" : "") + "！本轮你有 <b>" + me.n + "</b> 次预测机会（" + esc(me.tier) + (me.name ? "域名 " : " ") + me.base + " 次" + (me.bonus ? " + 今天 OTC 成交满 50 DAI 加 1 次" : "") + "），已用 <b>" + me.used + "</b> 次。</p>" + qLine +
      (me.ps.length ? '<p class="or-mine">我的预测：' + me.ps.map(function (p) { return "<b>" + p + "</b>"; }).join("、") + "</p>" + (me.chain ? '<p class="or-chain on">🔗 ' + A.timeBJ(me.chain.at) + ' 已写进链上存证 · <a href="#/scan/' + me.chain.tx + '">在账本里看 ›</a></p>' : '<p class="or-chain"><button type="button" class="nm-sw" id="or-chain">🔗 把这些预测补写到链上（约 0.001 DAI）</button></p>') : "") +
      decNote() + (rest > 0 ? '<div class="or-in"><input id="or-p" inputmode="decimal" placeholder="填 1 个价格，例如 ' + (RD === 4 ? "831.4625" : "831.462") + '" autocomplete="off"><button type="button" class="nm-go" id="or-go">🔗 上链预测</button></div>' +
        '<p class="muted">还能预测 ' + rest + ' 次，多个价格用空格或逗号隔开。预测写进链上（0 元转账，Gas 约 0.001 DAI），<b>本站不收费</b>。<a href="#" id="or-sig">钱包没 DAI 付 Gas？用签名方式</a></p>' :
        (qOut ? '<p class="nm-bad">预测次数用完了。<a href="' + REG + '">从这里再注册 1 个域名（5 DAI）= 再得 ' + PER + ' 次 →</a><br><small>批量注册（极速票）的域名不给预测次数。</small></p>' : '<p class="muted">本轮次数已用完' + (me.bonus ? "" : "；今天在 OTC 成交一笔满 50 DAI，可以再加 1 次") + "。</p>")) +
      (me.ps.length ? '<button type="button" class="nm-sw" id="or-poster">📸 生成晒单海报</button>' : "") +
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
  // 📈 本轮实时排行：域名 + 预测价，按离当前链上价远近排，每 5 秒跟着价格刷新；人多时自动滚动
  var livePxV = 0, liveRows = [], liveKey = "", liveAll = false;
  // 现价旁边：如果按当前价揭晓，最能获奖的前 3 名（同时显示，价格每 5 秒变一次就跟着重排，名次变了闪一下）
  var leadRows = [], leadKey = "";
  function leadShow() {
    var el = document.getElementById("or-lead");
    if (!el || !leadRows.length) return;
    var top = leadRows.slice(0, 3), key = top.map(function (r) { return r.name + r.p; }).join("|"), moved = leadKey && key !== leadKey;
    leadKey = key;
    el.innerHTML = '<div class="or-lh"><b>🏆 如果现在揭晓</b><span>最接近的 3 位</span></div>' + top.map(function (r, i) {
      return '<div class="or-ldr r' + (i + 1) + (moved ? " moved" : "") + '"><i>' + (i + 1) + '</i><div class="or-ln"><b>' + esc(r.name) + '</b><small>预测 ' + r.p + '</small></div><em>差 ' + r.d + "</em></div>";
    }).join("");
  }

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
  function playersCard(d) {
    liveRows = []; liveKey = "";
    (d.players || []).forEach(function (g) { (g.ps || []).forEach(function (p) { liveRows.push({ name: g.name, p: p, m: Math.round(Number(p) * RS) }); }); });
    if (!liveRows.length) return "";
    return '<section class="card or-live"><div class="card-head"><h2>📈 ' + dayCn(d.round) + ' 实时排行</h2><span class="muted" id="or-lcnt">' + (d.players || []).length + " 人 · " + liveRows.length + ' 个预测</span></div>' +
      '<p class="muted">按离<b>当前链上价</b>最近排序；最终以当晚 9–10 点随机一刻的价格揭晓。</p><div id="or-live"></div></section>';
  }
  // 奖池数字滚动增加：从上次看到的数（第一次从 0）滚到现在的数
  var cntSeen = {};
  function countUp() {
    document.querySelectorAll(".or-cnt").forEach(function (el, k) {
      var to = Number(el.getAttribute("data-to")) || 0, from = cntSeen[k] != null ? cntSeen[k] : 0, t0 = performance.now(), dur = from ? 900 : 1800;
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
  function liveRank() {
    var box = document.getElementById("or-live");
    if (!box || !liveRows.length || !livePxV) return;
    var m = Math.round(livePxV * RS);
    var rows = liveRows.slice().sort(function (a, b) { return Math.abs(a.m - m) - Math.abs(b.m - m); });
    var key = m + ":" + rows.map(function (r) { return r.name + r.p; }).join("|");
    leadRows = rows.slice(0, 5).map(function (r) { return { name: r.name, p: r.p, d: fq(Math.abs(r.m - m), RS) }; });
    leadShow();
    if (key === liveKey) return;
    liveKey = key;
    var li = function (r, i) { return '<li' + (i < 3 ? ' class="top"' : "") + '><span class="or-lr">' + (i + 1) + '</span><b>' + esc(r.name) + '</b><span class="or-lp"><small>预测价格</small>' + r.p + '</span><span class="or-lc"><small>差</small>' + fq(Math.abs(r.m - m), RS) + "</span></li>"; };
    // 不滚动：上面高亮当前价，下面列最接近的 10 个，点「看全部」展开
    box.innerHTML = '<div class="or-lnow"><small>当前价格</small><b>' + livePxV.toFixed(RD) + '</b><span>DAI</span></div>' +
      '<div class="or-lwin"><ol>' + rows.slice(0, liveAll ? rows.length : 10).map(li).join("") + "</ol></div>" +
      (rows.length > 10 ? '<button type="button" class="nm-more" id="or-lall">' + (liveAll ? "收起 ▲" : "看全部 " + rows.length + " 个 ▼") + "</button>" : "");
    var la = document.getElementById("or-lall");
    if (la) la.onclick = function () { liveAll = !liveAll; liveKey = ""; liveRank(); };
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
    el.style.top = (6 + (dmLane++ % 4) * 24) + "px";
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
