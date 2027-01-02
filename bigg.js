// 🟣 抢大 G（站长 2027-01-01：「深度研究polygon链销毁lgns抢glgns，沿用现在方案上线自动抢」「就是用一个成功率最高的、效果最好的一个方案」）
// 每天北京 08:00，官方在 Polygon 上开一次：销毁 LGNS 换 gLGNS（大 G），一天 84,000 枚，几秒钟抢完。客户提前签一次名，到点由我们的机器人替他抢
// 换多少枚客户自己填，500～84,000（站长 2027-01-01：「不止500枚lgns吧？」「不限量啊，不要用500」）。两头都是官方的规矩：一次最少 500，一天一共就放 84,000。大家加起来不封顶，先约的先抢
// 先不公开（站长 2027-01-01：「前端弄出网页，我要给内部人使用」）：没有入口，只有内部名单里的钱包能约，名单站长在这一页最下面自己加（lib/pgauto.js）。规矩都在那个文件里，这里只显示、只请钱包签名，从不让客户自己发交易
(function () {
  "use strict";
  var A = window.AIL; if (!A) return;
  var LGNS = "0xeb51d9a39ad5eef215dc0bf39a8821ff804a0f01", FEE = 25, LEAST = 500, TOP = 84000;   // 字条上写的数 = 客户填的 + 最多 25 枚矿工费。在这里算，不听后台的
  var D = null, off = 0, pid = 0, timer = 0, bad = "", F, TM = null, typed = "", tip = "", busy = false, amt = "500";   // amt = 客户填的要换几枚，TM = 内部名单，typed = 站长正在填的，tip = 改名单以后说的话
  function K() { return A.otcKit; }
  function acct() { return String((K() && K().account()) || "").toLowerCase(); }
  function wait(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }
  function num(x, d) { return (Number(x) || 0).toLocaleString("en-US", { maximumFractionDigits: d }); }
  function hm(ms) { var t = new Date(ms + 28800000); return ("0" + t.getUTCHours()).slice(-2) + ":" + ("0" + t.getUTCMinutes()).slice(-2); }
  function proof() { return !!(D && D.info && D.info.proof); }   // 已经有一份真的收到过大 G 了：不再是头一场，替大家一起抢
  function want() { var x = K().toWei(amt, 9), n = x === null ? 0 : Number(x) / 1e9; return n % 1 === 0 && n >= LEAST && n <= TOP ? n : 0; }   // 要换几枚。填得不对是 0
  function day(ms) { var t = new Date(ms + 28800000); return (t.getUTCMonth() + 1) + " 月 " + t.getUTCDate() + " 日"; }   // 北京时间

  // ---------- 后台 ----------
  function api(b) {
    return Promise.race([fetch("/api/pg-auto" + (b ? "" : "?a=" + acct()), b ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) } : { cache: "no-store" }).then(function (r) { return r.json(); }), wait(25000)]).catch(function () {}).then(function (j) { return j || { e: "net" }; });
  }
  function load() {
    var a = acct();
    return api().then(function (j) {
      if (a !== acct()) return load();   // 等的时候换了钱包：上一个钱包的不显示
      if (j.e) { bad = D ? "没连上网，下面还是 " + hm(D.now) + " 的情况，现在可能已经变了。会自己再试。" : "没读到，可能是网络卡了，会自己再试。"; } else { bad = ""; D = j; D.a = a; off = j.now - Date.now(); }
      if (A.isCurrent(pid)) paint();
    });
  }
  // 后台说不行的时候，给客户看的话
  var ASK = "请填 500 到 84,000 之间的整数。";
  function why(r, off) {   // off = 取消的时候：币动没动要看链上，不能顺口说「没动」
    var say = {
      close: "还在内部测试，没有对外开放。", gate: "这个功能只给创世域名用：创世域名要在这个钱包里，而且设成主名字。", mine: "这个钱包已经约上了，不用再约。", full: "名额满了，等有人抢到了再来。",
      lgns: "这个钱包在 Polygon 链上的 LGNS 不够 " + num(r.need, 0) + " 枚" + (r.bal ? "（现在有 " + num(r.bal / 1e9, 2) + " 枚）" : "") + "。先去买够，再回来约。",
      amt: ASK, soon: "机器人正在换新版，换好以前一次先只能约 500 枚。过一会儿再来，就能填多的了。",
      pool: "官方池子不够付，或者算下来不划算，先不收新的预约，免得你白等。好了再来约。",
      off: "机器人这会儿没在线，先不收新的预约。过一会儿再来。", busy: "今天新来的人太多了，明天再来。", box: "箱子还没建好，过半分钟再点一次。", old: "签得太久，时间对不上了，请再点一次。",
      sign: "钱包给的签名对不上。换一个钱包 App 再试。", twin: "你的创世域名在别的钱包里约着，这一场还没完，08:05 以后再换。", fight: "机器人正在抢今天这一场，08:05 以后再来约。",
      shut: "08:00 这一场的名单已经定了，现在取消来不及，08:05 以后再点。", wait: "今天这一场的结果还在链上核对，出来以前不能取消。过几分钟再点。", gone: "这一单已经不在了。"
    }[r.e];
    return { say: (say || "网络卡了，没办成，请再点一次。") + (off ? "" : "这次操作没花钱，币没动。"), kind: say ? "" : "bad" };
  }

  // ---------- 约 ----------
  function box(me, n) {   // 第一步：后台核对。第一次来的，机器人先在链上给他建一个箱子，我们付钱
    return api({ act: "start", a: me.a, amt: me.n }).then(function (r) {
      F.same(me);
      if (r.ok) return r;
      if (!r.wait && !(n && r.e === "net")) throw why(r);
      if (n > 30) throw { say: "箱子还没建好。过几分钟再点一次，没花钱，币没动。" };
      F.say(me, "正在链上给你建一个专属的箱子，大约半分钟，不用你付钱。请停在这一页。");
      return wait(4000).then(function () { return box(me, (n || 0) + 1); });
    });
  }
  function note(a, q, n) {   // 字条的内容，钱包会一条条显示：谁的币、给哪个箱子用、最多多少、到什么时候
    var f = function (s) { return s.split(",").map(function (x) { x = x.split(" "); return { name: x[1], type: x[0] }; }); };
    return JSON.stringify({
      types: { EIP712Domain: f("string name,string version,uint256 chainId,address verifyingContract"), Permit: f("address owner,address spender,uint256 value,uint256 nonce,uint256 deadline") }, primaryType: "Permit",
      domain: { name: "Longinus", version: "1", chainId: 137, verifyingContract: LGNS }, message: { owner: a, spender: q.box, value: raw(n), nonce: q.n, deadline: String(q.dl) }
    });
  }
  function raw(n) { return n + FEE + "000000000"; }   // LGNS 是 9 位小数
  function keep(b, n) {   // 存到后台。断线了再送两次：上一次其实存上了的，这一次会说「已经约上了」。三次都没回音，就是不知道存上没有，照实说
    return api(b).then(function (r) { if (r.ok || (n && r.e === "mine")) return; if (r.e === "net" && n < 2) return wait(1500).then(function () { return keep(b, n + 1); }); throw n || r.e === "net" ? { say: "网络断了，不知道约上没有。先别再签，等网好了看这一页：写着「已经约上了」就是约上了，没写再点一次。", kind: "bad" } : why(r); });
  }
  function held(me) { return D && D.a === me.a && D.mine && D.mine.st === "held" ? D.mine : null; }
  function code() { var s = "0x"; crypto.getRandomValues(new Uint8Array(32)).forEach(function (x) { s += (x + 256).toString(16).slice(1); }); return s; }   // 这一次预约的单号：断线重送用同一个，只会存成一单
  function book(me) {
    var q, w;
    if (!(me.n = want())) throw { say: ASK };   // 点下去那一刻定死，后面再改框里的数也不算
    F.say(me, "正在核对…");
    return box(me).then(function (r) { q = r; w = A.wallet.get(); F.say(me, "请在钱包里同意切到 Polygon 链。"); return A.wallet.switchTo(w, "polygon"); }).then(function () {
      F.same(me); me.ask = true; F.say(me, "请在钱包里点「确认」，签名不花钱。钱包里写的是：给你的专属箱子 " + A.short(q.box) + "，最多 " + num(me.n + FEE, 0) + " 枚 LGNS（显示成 " + raw(me.n) + "，后面 9 位是小数），到 " + day(q.dl * 1000) + "早上 8 点 10 分作废。");
      return A.wallets.ask(w, { method: "eth_signTypedData_v4", params: [me.a, note(me.a, q, me.n)] });
    }).then(function (s) { me.k = code(); F.say(me, "签好了，正在存…"); return keep({ act: "put", a: me.a, dl: q.dl, amt: me.n, sig: String(s), k: me.k }, 0).catch(function (e) { return load().then(function () { if (held(me)) return; throw e; }); }); })
      .then(load).then(function () {
        var m = held(me); if (!m) return "约上了。不用再约，可以关掉页面。";   // 存上了，只是这会儿没读回来
        if (m.h !== me.k) throw { say: "这个钱包之前已经约了 " + num(m.amt, 0) + " 枚，刚才签的这张没有存，不算数。想改数量，先取消再重新约。" };   // 两个页面、两台手机同时约：只算先存上的那一单
        return "签好了，已经存上了。";   // 别的上面都写着，不再说一遍
      });
  }
  function drop(me) {
    var h = D.mine.h, end = day(D.mine.dl * 1000), t = Math.round(Date.now() + off), s = "取消抢大 G 的预约\n\n单号 " + h + "\n时间 " + t, x = "0x";   // 和 lib/pgauto.js 的 cancelText 一个字不能差
    new TextEncoder().encode(s).forEach(function (y) { x += (y < 16 ? "0" : "") + y.toString(16); });
    me.ask = true; F.say(me, "请在钱包里点「确认」，证明是你本人。不是转账，不花钱。");
    return A.wallets.ask(A.wallet.get(), { method: "personal_sign", params: [x, me.a] }).then(function (g) { return api({ act: "cancel", a: me.a, h: h, t: t, sig: String(g) }); }).then(function (r) { if (!r.ok) throw why(r, 1); return load().then(function () { return "取消了，不会再替你抢，币没动。" + (r.left ? "你给箱子的 LGNS 授权" + (r.left > 1 ? "可能" : "") + "还留在链上，不会自己消失；过了 " + end + "早上 8 点 10 分，箱子就动不了它。想现在就清掉，到 ☰ 更多 →「授权安全检测」里撤销。" : ""); }); });
  }

  // ---------- 画 ----------
  function go(name, t, sub, no) { var on = F.run && F.run.on; return '<button type="button" class="bgg-go' + (sub ? " sub" : "") + '" data-bgg="' + name + '"' + (on || no ? " disabled" : "") + ">" + (on && F.run.job === name ? '<i class="bgg-spin"></i>' + (F.run.ask ? "等你在钱包里点确认…" : t) : t) + "</button>"; }
  function row(k, v) { return '<div class="bgg-row"><span>' + k + "</span><b>" + v + "</b></div>"; }
  var BELL = "抢到了会通知你，点页面顶上的小铃铛看。";
  var FIRST = "现在是头一场试抢：先只替 1 个人抢，看官方认不认账。先用平台自己的钱包，平台没约、或者币不够，就是最早约的那个人。认了，第二天起替大家一起抢；万一不认，他烧掉的 LGNS 就全没了，填得越多亏得越多。没轮到的，预约还在，币不动。";
  function poor(c, end) {   // 为什么要提醒：池子不够付（机器人的线是 70 天），或者池子够、可是大 G 跌得快不划算
    var i = D.info || {}, w = !(i.cover > 0) ? "现在不够付给所有人" : i.cover < 70 ? "只够付 " + Math.floor(i.cover) + " 天" : "";
    return D.poor ? '<p class="bgg-was"><b>' + (end ? "先看清楚。" : "先看清楚再约。") + "</b>" + (w ? "官方池子里的大 G " + w + "：抢到了也可能领得慢、领不全，最坏一分都领不到，" + (c ? "这" + c + " 就全亏了" : "花掉的 LGNS 就全亏了") + "。" : "大 G 最近跌得快，照这样算，抢到了也不划算，可能亏本。") + (end || "亏得起再约。") + "</p>" : "";
  }
  function worth(n) { return D.info && D.info.cost ? "约 " + num(D.info.cost * (n + FEE) / 525, 0) + " DAI" : ""; }   // cost = 机器人报来的：525 枚值多少
  function line(n) { return n && n + (D.ahead || 0) > TOP ? '<p class="bgg-was">排在你前面的一共约了 ' + num(D.ahead, 0) + " 枚，先约的先抢。轮到你时剩多少抢多少；一枚都不剩，币不动，第二天接着。</p>" : ""; }   // 加起来超过官方一天放的了，照实说
  function need(n) {   // 填了数，当场算给他看：要备多少币、值多少钱、最坏亏多少
    var c = worth(n);
    if (!n) return '<p class="bgg-was">' + ASK + "</p>";
    return '<div class="bgg-rows">' + row("要换", num(n, 0) + " 枚") + row("矿工费", "最多 25 枚") + row("Polygon 链上要备足", num(n + FEE, 0) + " 枚 LGNS" + (c ? "<br>" + c : "")) + "</div>" + line(n) + poor(c);
  }
  function pick() { return '<label class="bgg-lab">换多少枚 LGNS（500 到 84,000）<input id="bgg-amt" class="bgg-in" type="text" inputmode="numeric" maxlength="9" autocomplete="off" value="' + A.esc(amt) + '"' + (F.run && F.run.on ? " disabled" : "") + '></label><p class="bgg-dim">官方一天一共放 84,000 枚，全网一起抢。剩得不够你填的，就剩多少抢多少，也算抢到，不再接着抢。</p>'; }
  function mine() {   // 这个钱包到哪一步了
    var m = D && D.a === acct() && D.mine, say = (bad ? '<p class="bgg-was">' + bad + "</p>" : "") + '<div id="bgg-note">' + F.note("book") + F.note("drop") + "</div>", free = D ? D.max - D.n : 0, h = "", no = "", me = acct() ? '<p class="bgg-dim">钱包 ' + A.short(acct()) + "</p>" : "", kept = "你的 LGNS 一枚没动。", btn = "约上，到点替我抢";
    if (!D) return '<p class="bgg-dim">' + (bad || "正在读…") + "</p>";
    if (acct() && !D.open && !(m && (m.st === "held" || m.st === "done"))) return '<h2>这个钱包还不在名单里</h2><p>现在是内部试用。把下面这个地址发给带你来的人，加上就能约。</p><p class="bgg-addr">' + acct() + '</p><button type="button" class="bgg-go sub" data-bgx="copy">复制我的地址</button>';
    if (m && m.st === "held") return me + '<h2 class="bgg-ok">已经约上了' + (m.wait ? "" : "，还没抢到") + '</h2><p>不用再约，可以关掉页面。' + (D.pub || proof() ? "" : "你约的是 <b>" + num(m.amt, 0) + " 枚</b>，") + (m.from > D.now ? "从 " + day(m.from) + " 早上 8 点那一场开始，" : "") + (D.pub || proof() ? "每天早上 8 点替你抢 <b>" + num(m.amt, 0) + " 枚</b>，抢到一次就停，" : "") + "最晚到 " + day(m.dl * 1000) + "。" + BELL + "</p>" + (m.wait ? '<p class="bgg-was">今天这一场的结果正在链上核对，一般几分钟，出来了会通知你。</p>' : "") +
      (D.hold ? '<p class="bgg-was">官方池子不够付，或者算下来不划算，这几天先不替你抢，免得你白等。好了自动接着抢。</p>' : "") + (!D.pub && !proof() ? "<p>" + FIRST + "</p>" : "") + line(m.amt) + poor(worth(m.amt), "不想冒这个险，点下面的「取消预约」。") + (m.tries && !m.wait ? "<p>已经抢过 " + m.tries + " 场，还没抢到，" + kept + "</p>" : "") + "<p><b>请留够 " + num(m.amt + FEE, 0) + " 枚 LGNS（Polygon 链上）。</b>抢到时扣 " + num(m.amt, 0) + " 枚 + 当场的矿工费，不够扣，预约就失效。" + "想改数量，先取消再重新约。不想抢了请点「取消预约」，别光把币转走。</p>" + say + go("drop", "取消预约", 1);
    if (m && m.st === "done") h = me + '<h2 class="bgg-ok">' + (m.size < m.amt ? "只抢到一部分" : "抢到了") + '</h2><p>' + (proof() || D.box && D.box.got ? "不用再操作。大 G 分 600 天自动到账（Anubis 链），直接进你的钱包。" : "不用再操作。你是头一个，正在等官方给你的箱子记上大 G，记上了就每天自动到账。") + (D.box && D.box.got ? "目前一共到账 " + num(D.box.got, 6) + " 枚。" : "") + "</p><p>" + (m.day ? day(m.day * 86400000) + "早上 8 点那一场，" : "") + (m.size < m.amt ? "你填的是 " + num(m.amt, 0) + " 枚，官方名额只剩 " + num(m.size, 2) + " 枚，就" : "") + "销毁了 " + num(m.size, 2) + " LGNS" + (m.size < m.amt ? "，剩下的没扣，也不会再替你抢" : "") + "。矿工费 " + num(m.fee, 2) + ' LGNS。<a href="https://polygonscan.com/tx/' + A.esc(m.tx) + '" target="_blank" rel="noopener">看链上记录</a></p>';
    else if (m && m.st === "late") h = me + "<h2>上次的预约到期了</h2><p>" + (m.tries ? "抢了 " + m.tries + " 场，没抢到，" : "这几天没轮到你：前面约的人太多，或者官方池子不够付、算下来不划算、官方有变动。") + kept + "</p>";
    else if (m) { h = me + "<h2>上次的预约失效了</h2><p>" + A.esc(m.why) + "。" + kept + "</p>"; if (/不够/.test(m.why)) btn = "补够了，重新预约"; }
    var trial = !D.pub && !proof();
    no = !D.on ? "机器人这会儿没在线，先不收新的预约。" : D.hold ? "官方池子不够付，或者算下来不划算，先不收新的预约，免得你白等。" : free < 1 ? "名额满了，等有人抢到了再来。" : "";
    if (acct() && !D.open) return h;   // 已经不在名单里了：只给他看抢到的那一份
    return h + (h ? "" : "<h2>约一次，机器人替你抢</h2><p>" + (no ? "" : "现在就能约，") + "不用守着。" + BELL + "</p>") + (trial ? '<p class="bgg-was">' + FIRST + "</p>" : "") + (m && m.st === "done" ? "<p>再约是新的一份，抢到会另外扣币。</p>" : "<p>签一次名，不花钱，" + (trial ? "管到 " + day(D.next + 6 * 86400000) + "。" : day(D.next) + "到 " + day(D.next + 6 * 86400000) + "每天早上 8 点替你抢，抢到一次就停，最多 7 场。") + "没抢到，币一枚不动。<b>抢到了，LGNS 就销毁了，不能退，最坏可能一分都拿不回来。</b></p>") + pick() + '<div id="bgg-need">' + need(want()) + "</div>" + (no ? '<p class="bgg-was">' + no + "</p>" : "") + say +
      go("book", m && m.st === "done" ? "再约一份" : acct() ? btn : "连接钱包，约上", m && m.st === "done" ? 1 : 0, no) + '<p class="bgg-dim">' + (no ? "" : "还能约 " + free + " 个人。") + 'LGNS 不够？在钱包里拿 Polygon 链的 DAI 兑换，或者<a href="#/otc/plgns">去本站挂买单</a>。</p>';
  }
  function sums() {   // 值不值：每天由机器人从链上算
    var i = D && D.info, m = D && D.a === acct() && D.mine, n = (m && m.st === "held" ? m.amt : want()) || LEAST; if (!i) return "";   // 机器人报来的：cost = 525 枚值多少，back = 换 500 枚大约拿回多少
    return "<h3>" + (m && m.st === "done" ? "再" : "") + "约 " + num(n, 0) + " 枚，算一算</h3>" + row("官方池子里的大 G", i.cover > 0 ? "够付 " + Math.floor(i.cover) + " 天" : '<span class="bgg-low">现在不够付</span>') + row("花出去", num(n, 0) + " LGNS + 最多 25 枚矿工费" + (i.cost ? "<br>约 " + num(i.cost * (n + FEE) / 525, 0) + " DAI" : "")) + (i.back ? row("要是能领满 600 天，大约值", num(i.back * n / 500, 0) + " DAI") : "") +
      '<p class="bgg-risk"><b>不保证回本。</b>领到的是大 G，可能领不全，也可能一枚都领不到。' + (i.fall > 0 ? "大 G 最近每天跌约 " + num(i.fall * 100, 2) + "%，已经算进去了。跌得更快，拿回的就更少。" : "大 G 的价格会变，跌了拿回的就少。") + "池子空了，要等官方补上才能继续领。</p>";
  }
  function runs() {
    var L = (D && D.runs) || []; if (!L.length) return "";
    return '<section class="card"><h3>最近几场</h3>' + L.map(function (r) { return row(day(r.day * 86400000), r.why ? "没开抢：" + A.esc(r.why) : r.n ? "替 " + r.n + " 个人抢，" + r.won + " 个人抢到" + (r.sum ? "，换了 " + num(r.sum, 0) + " 枚" : "") : "没有人约"); }).join("") + "</section>";
  }

  // ---------- 内部名单：只有站长看得到 ----------
  function key(v) { try { if (v) localStorage.setItem("fbKey", v); return localStorage.getItem("fbKey") || ""; } catch (e) { return ""; } }   // 和工单后台同一个口令
  function team(b) {
    return Promise.race([fetch("/api/pg-auto", { method: "POST", headers: { "content-type": "application/json", "x-key": key() }, body: JSON.stringify(Object.assign({ act: "team" }, b)) }).then(function (r) { return r.json(); }), wait(20000)]).catch(function () {}).then(function (j) {
      if (j && j.ok) TM = j.team; else if (j && j.e === "key") TM = "key";
      tip = j && j.ok ? "" : j && j.e === "key" ? "口令不对，再输一次。" : j && j.e === "many" ? "最多 50 个人。" : j && j.e === "shut" ? "今天的名单已经定了，08:05 以后再去掉。" : j && j.e === "wait" ? "今天这一场的结果还在核对，过几分钟再去掉。" : "没连上，请再点一次。";
      return !!(j && j.ok);
    });
  }
  function roster() {
    if (!D || !(key() || D.boss)) return "";
    var h = '<section class="card bgg-team"><h3>内部名单</h3><p class="bgg-dim">这一块只有你看得到。加进来的钱包就能约，不用创世域名。去掉一个钱包，他约着的那一单也会取消。</p>' + (tip ? '<p class="bgg-was">' + tip + "</p>" : "");
    if (!key() || TM === "key") return h + '<input id="bgg-key" class="bgg-in" type="password" placeholder="工单后台的口令" autocomplete="current-password"><button type="button" class="bgg-go" data-bgx="key">打开名单</button></section>';
    if (!TM) return h + (tip ? '<button type="button" class="bgg-go sub" data-bgx="again">再试一次</button>' : '<p class="bgg-dim">正在读…</p>') + "</section>";
    return h + '<textarea id="bgg-add" class="bgg-in" rows="3" placeholder="粘贴钱包地址，一次可以贴好几个">' + A.esc(typed) + '</textarea><button type="button" class="bgg-go" data-bgx="add"' + (busy ? " disabled" : "") + ">加进名单</button>" +
      (TM.length ? "<p><b>名单里有 " + TM.length + " 个钱包</b></p>" + TM.map(function (r) { return '<div class="bgg-row" data-addrguard-skip="1"><span class="bgg-full">' + r.a + "<br><em>" + ({ held: "约上了 ", done: "抢到了 " }[r.st] ? { held: "约上了 ", done: "抢到了 " }[r.st] + num(r.amt, 0) + " 枚" : "还没约") + '</em></span><button type="button" class="bgg-x" data-bgx="del" data-a="' + r.a + '"' + (busy ? " disabled" : "") + ">去掉</button></div>"; }).join("") : '<p class="bgg-dim">名单还是空的。</p>') + "</section>";
  }
  function touch(b) {   // 名单这一块的按钮，和「复制我的地址」
    var k = b.getAttribute("data-bgx"), q, v, rest;
    if (k === "copy") return A.copyText(acct(), b);
    if (k === "key") { v = (document.getElementById("bgg-key") || {}).value; if (!v || !v.trim()) return; if (/[^ -~]/.test(v.trim())) { tip = "口令里不会有中文和全角符号，再输一次。"; return paint(); } key(v.trim()); k = "again"; }
    if (k === "again") { TM = null; tip = ""; paint(); return team().then(paint); }
    if (k === "del") q = { del: [b.getAttribute("data-a")] };
    else { v = String((document.getElementById("bgg-add") || {}).value || "").toLowerCase().match(/0x[0-9a-f]{40}(?![0-9a-f])/g); if (!v) { tip = "没看到钱包地址。地址是 0x 开头、一共 42 位。"; return paint(); } q = { add: v }; }
    busy = true; paint();   // 一个一个来：两下同时到，后台会拿旧名单盖掉新的
    return team(q).then(function (y) {
      busy = false;
      if (y && q.add) {   // 没认出来的留在框里，不能悄悄丢掉
        v.forEach(function (x) { typed = typed.replace(new RegExp(x, "ig"), " "); }); rest = typed.match(/[0-9a-z]{6,}/ig); typed = rest ? rest.join("\n") : "";
        tip = rest ? "还有 " + rest.length + " 个没加成功，留在框里了，改好再点一次。地址是 0x 开头、一共 42 位。别的都加好了。" : "加好了。把这一页的网址发给他们就能约。";
      }
      paint();
    });
  }

  function paint() {
    if (!A.isCurrent(pid)) return;
    A.app.innerHTML = '<div class="bgg" id="bgg" data-nolang="1"><section class="card bgg-top"><h1>抢大 G</h1><p>每天北京时间早上 8 点，官方放出 84,000 枚 LGNS 的名额，销毁 LGNS 换大 G（gLGNS），一两秒就抢完。</p>' + A.countdown("eight") + "</section>" + (D && D.pub ? F.pass() : "") + '<section class="card bgg-do">' + mine() + "</section>" + roster() + (D && D.info ? '<section class="card" id="bgg-sums">' + sums() + "</section>" : "") + runs() +
      '<section class="card"><h3>约之前先看</h3><ul class="bgg-ul"><li>币一直在你自己的钱包里，抢到那一刻才划走。</li><li>你签的是授权字条：只给你的专属箱子（只归你的小合约），最多动你约的枚数 + 25 枚矿工费，只能拿去换大 G，换到的只进你自己的钱包。最后一场抢完 10 分钟就作废，作废以后箱子再也动不了你的币。</li><li><b>LGNS 销毁了就拿不回来。</b>大 G 分 600 天慢慢放，每天自动到账，在 Anubis 链上。</li><li>官方剩的名额不够你约的数，就剩多少换多少，没换的币不动。</li><li>名额少、抢的人多，不保证抢到。规则和池子都是官方的，官方随时能改。</li><li>只认 Polygon 链上的 LGNS，Anubis 链上的不行。</li></ul></section></div>';
    A.countdown.run();
  }

  F = A.flow("bgg", paint);
  A.pages.bigg = function (id) {
    pid = id; D = null; bad = ""; clearInterval(timer); F.init(id);
    K().silentAccount().catch(function () {}).then(function () { if (A.isCurrent(id)) return load(); });
    TM = null; tip = ""; if (key()) team().then(function () { if (A.isCurrent(id)) paint(); });
    timer = setInterval(function () { if (!A.isCurrent(id)) return clearInterval(timer); if (!document.hidden && !(F.run && F.run.on) && !/^bgg-/.test((document.activeElement || {}).id || "")) load(); }, 20000);   // 站长正在填名单的时候不重画
  };
  document.addEventListener("input", function (e) { var t = e.target || {}, q = document.getElementById("bgg-need"), s = document.getElementById("bgg-sums");
    if (t.id === "bgg-add") typed = t.value;
    if (t.id === "bgg-amt") { amt = t.value; if (q) q.innerHTML = need(want()); if (s) s.innerHTML = sums(); if (F.run && !F.run.on) { F.run = null; document.getElementById("bgg-note").innerHTML = ""; } }   // 边填边算，不重画输入框；上一次的提示（「请填整数」）收起来
  });
  document.addEventListener("click", function (e) { var x = e.target.closest && e.target.closest("[data-bgx]"); if (x && !x.disabled) touch(x); });
  document.addEventListener("click", function (e) { var b = e.target.closest && e.target.closest("[data-bgg]"); if (b && !b.disabled) F.start(b.getAttribute("data-bgg"), b.getAttribute("data-bgg") === "drop" ? drop : book); });
  A.wallets.onAccounts(function () { if (A.isCurrent(pid)) setTimeout(function () { F.tidy(); load(); }, 0); });
})();
