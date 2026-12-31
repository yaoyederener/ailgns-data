// 🚗 LP 拼车 V2（站长 2026-12-31：「v1不用改，直接升级v2，保留v1入口」）
// #/lp2 客户：上车、我的车票、感谢榜；#/lp2/team 团队长；#/lp2/admin 站长照着点。规则和算钱都在 lib/lp2.js，这里只显示、只叫钱包，不算账
(function () {
  "use strict";
  var A = window.AIL; if (!A) return;
  var VAULT = "0x021692be80279bc2efa9cdbf7f8d4b3c6eed06d6";                                                                                                 // 专户地址写死在页面里：和接口报的不一样（或者还没填）就不让转。站长建好钱包以后填
  var AIL = "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb", LGN = "0x4d1d808a081fdac440703b3765fc61f8028c06b8", UA = 1e9, UB = 1e6;
  var D = null, me = null, tab = "in", side = "a", amt = "", busy = "", note = null, bal = null, off = 0, pid = 0, crew = null, open = 0, timer = 0, again = 0, more = false;
  function K() { return A.otcKit; }
  function T(s, v) { var t = s; try { t = window.AIL_LANG_T ? window.AIL_LANG_T(s) : s; } catch (e) {} return v ? t.replace(/\{(\w+)\}/g, function (m, k) { return k in v ? v[k] : m; }) : t; }
  function acct() { return String((K() && K().account()) || "").toLowerCase(); }
  function esc(s) { return A.esc(String(s === undefined || s === null ? "" : s)); }
  function now() { return Math.floor(Date.now() / 1000) + off; }
  function wait(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }
  function pad(x) { return String(x).replace(/^0x/, "").padStart(64, "0"); }
  function bj(t, day) { var s = new Date((t + 28800) * 1000).toISOString(); return day === 1 ? s.slice(5, 10) : s.slice(5, 16).replace("T", " "); }
  function num(x, d) { return (x || 0).toLocaleString("en-US", { maximumFractionDigits: d }); }
  // 客户填的数 → 链上最小单位。「1,5」是 1.5、「1,500」是 1500：和 OTC 那边同一套认法。认不出来的当没填
  function put(s) { var z = K(); return (z && amt && z.toWei(String(amt), s === "a" ? 18 : 9)) || 0n; }
  function most(s) { var x = D.room[s], k = s === "b" ? 1e4 : x >= 100 * UA ? 1e7 : x >= UA ? 1e5 : 1e3; return Math.ceil(x / k) * k; } // 还收多少：往上取到页面显示的最后一位，照着转不会差一点点
  function coin(s, n) { var x = n / (s === "a" ? UA : UB); return num(x, s === "b" ? 2 : x >= 100 ? 2 : x >= 1 ? 4 : 6) + (s === "a" ? " AiLGNS" : " LGNS"); }
  function dai(n) { var x = n / UA * ((D && D.pool.px) || 0); return x ? "≈ " + num(x, x < 10 ? 2 : 0) + " DAI" : ""; }        // n 是 AiLGNS 的记账单位
  function pct(x) { return num(x * 100, x < .1 ? 2 : 1) + "%"; }
  function eq(s, n) { return s === "a" ? n : n * D.pool.ra / D.pool.rb; }                                          // 折成多少 AiLGNS

  // ---------- 接口 ----------
  function api(body, key) {
    var a = acct(), h = { "content-type": "application/json" }; if (key) h["x-key"] = key;
    return fetch("/api/lp2" + (body || !a ? "" : "?a=" + a), body ? { method: "POST", headers: h, body: JSON.stringify(body) } : { cache: "no-store" }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw Object.assign(new Error(j.error || T("服务器忙，请再点一次")), { code: r.status }); if (j.now) off = j.now - Math.floor(Date.now() / 1000); return j; });
    });
  }
  function take(j) { if (j.ok === 0) { D = { off: 1 }; me = null; return; } if (j.pool) D = j; if (j.me) mine(j.me); else if ("me" in j || !acct()) me = null; }
  function mine(x) { if (x.a === acct()) me = x; }                                                              // 等的时候换了钱包：上一个钱包的账不显示出来
  function fresh() { return api().then(take); }
  // 客户和站长改账都要签一段看得懂的字；这段字和服务器（functions/api/lp2.js 的 text）必须一个字不差
  var WORD = { mode: function (q) { return q.v ? "收益自动复投" : "收益每天发到我钱包"; }, back: function () { return "把排队的币退给我"; }, out: function (q) { return ["不下车了，继续坐", "我要下车：等人接我的座位，一分不扣", "我要马上下车：不等人接，按官方规则扣，大约拿回九成"][q.v]; }, team: function () { return "申请开社区拼车"; }, mine: function () { return "看我的团队长奖励"; } };
  function words(q) { return "AiLGNS 拼车 V2\n操作：" + (WORD[q.act] || function () { return "站长 " + q.act + " " + JSON.stringify(q.d); })(q) + (q.id ? "\n编号：第 " + q.id + " 号" : "") + "\n钱包：" + q.a + "\n时间：" + new Date((q.t + 28800) * 1000).toISOString().slice(0, 19).replace("T", " ") + "（北京）\n验证码：" + q.r; }
  function sign(act, x) {
    var b = new Uint8Array(8), q = Object.assign({ act: act, a: acct(), t: now() }, x); crypto.getRandomValues(b); q.r = Array.prototype.map.call(b, function (y) { return y.toString(16).padStart(2, "0"); }).join("");
    var h = "0x" + Array.prototype.map.call(new TextEncoder().encode(words(q)), function (y) { return y.toString(16).padStart(2, "0"); }).join("");
    return A.wallets.ask(A.wallet.get(), { method: "personal_sign", params: [h, q.a] }).then(function (s) { q.sig = s; return q; });
  }
  function login() { if (K().M().chain !== "anubis") K().useMarket("ailgns"); return acct() ? Promise.resolve() : K().connect("pick").then(function () { if (!acct()) throw new Error(T("还没连上钱包")); }); }
  function nice(e) { if (e && (e.code === 4001 || /reject|denied|cancel|取消/i.test(String(e.message)))) return T("你在钱包里点了取消，没有动任何东西。"); try { return e && e.code >= 400 ? e.message : K().niceError(e); } catch (x) { return String((e && e.message) || e); } }
  function say(t, cls) { note = t ? { t: t, c: cls || "" } : null; var e = document.getElementById("lp2-say"); if (e) { e.className = "lp2-say " + (cls || ""); e.hidden = !t; e.textContent = t || ""; } }
  // 一次只做一件事：做完或出错之前，别的按钮点了没反应
  function run(name, f) {
    if (busy) return; busy = name; say(""); paint(); var id = pid, a = acct(), end = function (m, k) { busy = ""; if (id !== pid) return; paint(); say(m, k); if (!/admin/.test(location.hash)) return a && acct() !== a ? reload().catch(function () {}) : 0; if (!again && B && B.st && (B.st.slow || /^(wait|sync|who)$/.test(B.st.k))) bossLater(1000); }; // 半路换了钱包：完了读新钱包的。后台停在「正在核对」「正在对账」「等上链」的：自己接着查
    Promise.resolve().then(f).then(function (m) { end(m || "", "ok"); }, function (e) { end(nice(e), "bad"); });
  }
  function go(name, t, cls, x) { return '<button type="button" class="lp2-go ' + (cls || "") + '" data-do="' + name + '"' + (busy || x === false ? " disabled" : "") + ">" + (busy === name ? '<i class="lp2-spin"></i>' : "") + t + "</button>"; }

  // ---------- 收益 ----------
  function rate(s) { var t = 0; D.days.forEach(function (d) { t += d[s]; }); return D.days.length ? t / D.days.length : 0; }
  // 复投不套公式，一天一天数：今天产的，后天到手；到手的攒着，满 0.001 才跟着下一班车上去，再下一天才开始生利
  function grow(s, days, P) { var r = rate(s), ra = rate("a"), step = Math.max(1, Math.round(D.step / 86400)), on = 0, hand = 0, way = [0, 0], i; for (i = 1; i <= days; i++) { hand += way.shift(); way.push(r + on * ra); if (i % step === 0 && hand * P >= 1e6) { on += hand; hand = 0; } } return on + hand + way[0] + way[1]; }
  function yields() {
    var w = put(side), n = w > 0n ? Number(w / (side === "a" ? 1000000000n : 1000n)) : side === "a" ? UA : 1e4 * UB, P = eq(side, n), r = rate(side); if (!r) return "";
    var dp = Math.max(2, Math.min(8, 3 - Math.floor(Math.log(P * r * 30 / UA) / Math.LN10))), cell = function (x, c) { return "<td" + c + "><b>" + (P * x / UA).toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp }) + "</b><em>+" + pct(x) + "</em></td>"; }; // 小数位按最小的那个数定，八个数一样长
    return '<section class="card lp2-yield"><h3>' + T("放 {n}，大约能赚", { n: "<b>" + coin(side, n) + "</b>" }) + '</h3><p class="lp2-est">' + T("只算收益，不含本金。按最近 {n} 天官方真发的数算，会变，不保证。", { n: D.days.length }) + '</p><div class="lp2-day"><span>' + T("每天") + "</span><b>" + coin("a", P * r) + "</b><em>" + dai(P * r) + "</em></div>" +
      '<table class="lp2-tb lp2-earn"><tr><th>' + T("放多久") + "</th><th>" + T("每天领走") + '</th><th class="re">' + T("自动复投") + "</th></tr>" +
      [[30, "30 天"], [90, "90 天"], [180, "半年"], [365, "一年"]].map(function (z) { return "<tr><td>" + T(z[1]) + "</td>" + cell(r * z[0], "") + cell(grow(side, z[0], P), ' class="re"') + "</tr>"; }).join("") +
      '</table><p class="lp2-fine">' + T("单位 AiLGNS，已经扣掉涡轮成本和平台服务费。放的人越多，每个人分到的越少。复投的是 AiLGNS，要有新的 LGNS 来配才上得了车，没配上的先排队、不生利。") + "</p></section>";
  }

  // ---------- 客户：我要上车 ----------
  function pageIn() {
    var room = D.room[side], full = room < (side === "a" ? 1e6 : 1e7), s = side;
    var opt = function (k, nm) { var f = D.room[k] < (k === "a" ? 1e6 : 1e7); return '<button type="button" class="' + (side === k ? "on" : "") + '" data-side="' + k + '"><b>' + nm + "</b><span>" + (f ? T("这一期已满") : T("每天约 {n}", { n: pct(rate(k)) })) + "</span></button>"; };
    return '<section class="card lp2-in"><h3>' + T("你有哪种币？") + '</h3><div class="lp2-side">' + opt("a", "AiLGNS") + opt("b", "LGNS") + "</div>" +
      '<label for="lp2-amt">' + T("放多少") + (bal ? '<span class="lp2-has">' + T("钱包里有 {n}", { n: esc(num(bal[s], s === "a" ? 4 : 2)) }) + ' <button type="button" class="lp2-all" data-do="all">' + T("全放") + "</button></span>" : "") + '</label><div class="lp2-amt"><input id="lp2-amt" inputmode="decimal" autocomplete="off" placeholder="0" value="' + esc(amt) + '"><span>' + (s === "a" ? "AiLGNS" : "LGNS") + "</span></div>" +
      (full ? '<p class="lp2-warn">' + (s === "b" ? T("这一期 LGNS 已满：排队的 AiLGNS 不够配。等有人带 AiLGNS 来，会再开放。") : T("总额到上限了，先不收新的。")) + "</p>" : '<p class="lp2-fine">' + T("现在还收 {n}", { n: coin(s, most(s)) }) + (s === "b" ? T("（要和 AiLGNS 配对，收太多会排很久）") : "") + "</p>") +
      '<ul class="lp2-3"><li>' + T("发车前能全额退，上车以后锁 30 天") + "</li><li>" + T("只能从你自己的钱包转，别从交易所直接转") + "</li></ul>" +
      (me && me.hold ? '<p class="lp2-warn">' + T("这个钱包暂时冻结了，请联系客服。") + "</p>" : D.on && !D.stop ? go("in", acct() ? T("上车") : T("连接钱包"), "", !full || !acct()) : '<p class="lp2-warn">' + T("现在暂停收新的，已经在车上的照常发收益。") + "</p>") + note0() + "</section>" + yields() + rules();
  }
  function note0() { return '<p id="lp2-say" class="lp2-say ' + (note ? note.c : "") + '"' + (note ? "" : " hidden") + ">" + (note ? esc(note.t) : "") + "</p>"; }
  function rules() {
    return '<details class="card lp2-rule"' + (open === "r" ? " open" : "") + "><summary>" + T("上车前先看清楚") + "</summary><h4>" + T("币放在哪") + "</h4><p>" + T("转进平台的拼车专户，由平台操作，再放进官方的池子里质押。专户是平台管的钱包，不是自动执行的合约，请自己衡量。") + ' <a href="#/scan/' + D.v + '">' + T("看专户的每一笔") + "</a></p>" +
      "<h4>" + T("收益怎么来") + "</h4><p>" + T("官方每天给池子发 AiLGNS。扣掉 8% 开涡轮的成本以后，AiLGNS 这边分 50%，LGNS 这边分 40%，平台服务费 10%。团队长的奖励由平台出，不多收你的。") + "</p>" +
      "<h4>" + T("怎么下车") + "</h4><p>" + T("锁满 30 天以后，有两种走法：") + "</p><p>" + T("① 等人接：有新客户带同一种币来，座位让给他，一分不扣。等的时候照样有收益。") + "</p><p>" + T("② 不等了：下一班就走。要按官方规则拆开，自己这边扣 5%，还要补给一起被拆下来的搭档 5%，大约拿回九成。") + "</p><p>" + T("③ 别人先走：和你配对的人选了「不等了」、又没人接，你的座位可能也跟着拆下来一部分。币退回排队，下一班最先上；官方扣掉的 5%，由他用他那种币补给你，合起来值一样多。你要是正在等人接，就都直接发到你钱包。") + "</p>" +
      "<h4>" + T("拿回来的数量会变") + "</h4><p>" + T("拿回的还是当初那种币。池子里两种币的价钱一变，数量就跟着变：") + '</p><table class="lp2-tb"><tr><th>' + T("AiLGNS 对 LGNS 的价") + "</th><th>AiLGNS</th><th>LGNS</th></tr><tr><td>" + T("没变") + "</td><td>100%</td><td>100%</td></tr><tr><td>" + T("涨一倍") + "</td><td>71%</td><td>141%</td></tr><tr><td>" + T("跌一半") + "</td><td>141%</td><td>71%</td></tr></table><p>" + T("上面是等人接的走法。选「不等了」，再乘 0.9。") + "</p></details>";
  }
  // ---------- 客户：我的车票 ----------
  function pageMine() {
    if (!acct()) return '<section class="card lp2-none"><p>' + T("连上钱包，看你的座位和收益") + "</p>" + go("login", T("连接钱包")) + note0() + "</section>";
    if (!me || !me.on) return '<section class="card lp2-none"><p>' + T("这个钱包还没有上过车。") + "</p>" + go("tab-in", T("去上车")) + note0() + "</section>";
    var P = D.pool, t = now(), val = function (p) { return p.lp * P["r" + p.s] / P.ls; }, tiny = function (d) { return d.q < 1e4; };
    var K1 = { in: "转进来", go: "上车", back: "退回", off: "下车", bk: "搭档走了，退回排队", comp: "搭档补给你", w: "收益", pay: "发到钱包" };
    return (me.hold ? '<p class="lp2-warn">' + T("这个钱包暂时冻结了，请联系客服。") + "</p>" : "") +
      '<section class="card lp2-bal"><div><span>' + T("累计收益") + "</span><b>" + coin("a", me.got) + "</b><em>" + dai(me.got) + "</em></div><div><span>" + T("攒着没发的") + "</span><b>" + coin("a", me.bal - me.bal % 1e3) + "</b><em>" + (me.mode ? T("下一班自动复投") : T("满 0.001 就发")) + "</em></div></section>" +
      '<section class="card"><h3>' + T("收益怎么处理") + '</h3><div class="lp2-side">' + [[1, "自动复投", "攒着，下一班跟着上车"], [0, "每天发到钱包", "满 0.001 AiLGNS 就发"]].map(function (m) { return '<button type="button" class="' + (me.mode === m[0] ? "on" : "") + '" data-mode="' + m[0] + '"' + (busy ? " disabled" : "") + "><b>" + T(m[1]) + "</b><span>" + T(m[2]) + "</span></button>"; }).join("") + "</div>" + note0() + "</section>" +
      me.dep.filter(function (d) { return !tiny(d); }).map(function (d) { return '<section class="card lp2-seat"><div class="h"><b>' + coin(d.s, d.q) + "</b><i>" + (d.src === "?" ? T("等人工认领") : d.src === "re" ? T("复投，等下一班") : d.src === "bk" ? T("下一班最先上") : T("排队中")) + "</i></div><p>" + (d.src === "?" ? T("这笔不是从你的钱包直接转来的，要人工核对，请联系客服。") : T("{t} 发车，配得上就上车；配不上的接着排下一班。", { t: bj(D.due ? now() : D.next) })) + "</p>" + (d.src === "?" || me.hold ? "" : go("back-" + d.id, T("不上了，退给我"), "sub", !d.go)) + "</section>"; }).join("") +
      me.pos.map(function (p) {
        var ok = p.lock <= t, h = '<section class="card lp2-seat on"><div class="h"><b>' + coin(p.s, p.n) + "</b><i>" + T(p.out ? "要下车" : ok ? "可以下车" : "锁定中") + "</i></div><p>" + (coin(p.s, p.n) === coin(p.s, val(p)) ? T(p.lock ? "{t} 上车" : "{t} 收益复投（不锁）", { t: bj(p.t, 1) }) : T(p.lock ? "{t} 上车，现在值 {n}" : "{t} 收益复投（不锁），现在值 {n}", { t: bj(p.t, 1), n: coin(p.s, val(p)) })) + (p.lock > t ? "<br>" + T("{t} 以后能下车", { t: bj(p.lock) }) : "") + "</p>", raw = p.nwd >= 1e6 ? p.nw : 0, dry = raw >= p.lp && t - p.t > 86400; if (raw && raw < p.lp) h += '<p class="lp2-warn">' + T("其中 {n} 还没押进官方：押上以后才有收益，才下得了车。", { n: coin(p.s, raw * P["r" + p.s] / P.ls) }) + "</p>"; if (dry) h += '<p class="lp2-warn">' + T("这一块还没押进官方（不到 100 DAI 官方不收）：现在没有收益，也还下不了车。下一班凑够了一起押上，就都有了。") + "</p>";
        if (me.hold) return h + "</section>";
        if (p.out) return h + (dry ? "" : '<p class="lp2-fine">' + (p.out === 1 ? T("正在等人接你的座位，等的时候照样有收益。") : T("下一班就走，到时候把币发到你钱包。")) + "</p>") + '<div class="lp2-2">' + go("out0-" + p.id, T("不走了"), "sub", !D.going) + (p.out === 1 ? go("out2-" + p.id, T("不等了，马上走"), "sub", !D.going) : "") + "</div></section>";
        if (!ok) return h + "</section>";
        if (open !== p.id) return h + go("ask-" + p.id, T("这一笔要下车"), "sub", !D.going) + "</section>";
        var more = me.dep.reduce(function (n, d) { return n + (d.s === p.s && d.src !== "?" && !tiny(d) ? d.q : 0); }, 0); // 他自己还排着的同一种币
        return h + '<div class="lp2-way"><div><b>' + T("等人接（一分不扣）") + "</b><p>" + T("大约拿回 {n}。有新客户带同一种币来就轮到你，等的时候照样有收益。", { n: coin(p.s, val(p)) }) + "</p>" + go("out1-" + p.id, T("等人接")) + "</div><div><b>" + T("不等了（大约少一成）") + "</b><p>" + T("大约拿回 {n}，下一班就走。", { n: coin(p.s, val(p) * .9) }) + "</p>" + go("out2-" + p.id, T("马上走"), "sub") + "</div></div>" + (more ? '<p class="lp2-fine">' + T("你还排着队的 {n} 会一起退到你钱包，不然它又会把你的座位接回去。", { n: coin(p.s, more) }) + "</p>" : "") + "</section>";
      }).join("") +
      (me.pay.length ? '<section class="card"><h3>' + T("正在发给你") + "</h3>" + me.pay.map(function (p) { return '<p class="lp2-row"><span>' + bj(p.t) + "</span><b>" + coin(p.s, p.n) + "</b></p>"; }).join("") + '<p class="lp2-fine">' + T("每天发一次，发到你的钱包。") + "</p></section>" : "") +
      (me.led.length ? '<section class="card"><h3>' + T("记录") + "</h3>" + me.led.slice(0, more ? 60 : 8).map(function (l) { return '<p class="lp2-row log"><span>' + bj(l.t) + " " + T(K1[l.k] || l.k) + "</span><b" + (l.k === "w" ? ' class="re">+' : ">") + coin(l.s, l.n) + "</b>" + (/^0x[0-9a-f]{64}$/.test(l.x) ? '<a class="lp2-tx" href="#/scan/' + l.x + '">' + T("凭证") + "</a>" : "") + "</p>"; }).join("") + (me.led.length > 8 && !more ? '<button type="button" class="lp2-link" data-do="more">' + T("看更早的") + "</button>" : "") + "</section>" : "");
  }
  function name(u) { return A.nameTag ? A.nameTag(u) : esc(A.short(u)); }
  function pageTop() {
    return '<section class="card lp2-top"><h3>' + T("感谢带 AiLGNS 来的人") + '</h3><p class="lp2-fine">' + T("AiLGNS 是最缺的一边。没有他们，LGNS 上不了车。") + "</p>" + (D.top.length ? "<ol>" + D.top.map(function (r, i) { return '<li class="' + (i < 3 ? "t" + (i + 1) : "") + '"><i>' + (i + 1) + "</i><span>" + name(r.u) + "</span><b>" + coin("a", r.n) + "</b></li>"; }).join("") + "</ol>" : '<p class="lp2-none">' + T("第一班车还没开，你可以做第一个。") + "</p>") + (me && me.rank ? '<p class="lp2-me">' + T("你排第 {n}，一共带来 {x}", { n: me.rank, x: coin("a", me.ga) }) + "</p>" : "") + "</section>";
  }

  // ---------- 团队长 ----------
  // 站长 2027-01-01：钱包里有 1 枚创世域名就能自己申请、当场生效；一共 108 个席位；席位跟着那枚域名走
  function chairs() {
    var z = D.seat, left; if (!z) return ""; left = Math.max(0, z.n - z.used);
    return '<div class="lp2-chair"><span>' + T("团队长席位") + "</span><b>" + (left ? T("还剩 {n} 个", { n: "<i>" + left + "</i>" }) : T("满了")) + "</b><em>" + (left ? T("一共 {n} 个，先到先得", { n: z.n }) : T("一共 {n} 个。有人把域名卖掉或转走，就会空出来", { n: z.n })) + "</em></div>";
  }
  function pageTeam() {
    var t = me && me.team, h = '<section class="card lp2-team"><h3>' + T("开一辆自己社区的车") + "</h3><p>" + T("官方社区里排在你下面的人（不管隔了几层）来拼车，都算你的业绩。上下级直接看官方的，不用再绑一次。") + "</p>";
    if (t && t.st === 2) return h + '<p class="lp2-warn">' + T("平台取消了这个钱包的团队长资格，有疑问请联系客服。") + "</p>" + note0() + "</section>";
    if (!t || t.st !== 1) return h + chairs() + (t && t.st === 3 ? '<p class="lp2-warn">' + T("创世域名离开过这个钱包，原来的席位没有保留。") + T(!D.seat || D.seat.used < D.seat.n ? "域名转回来，就可以再申请。" : "现在满了，等有人空出来再来申请。") + "</p>" : "") + '<ul class="lp2-3"><li>' + T("钱包里有 1 枚创世域名，就能申请") + "</li><li>" + T("自己申请，有空位就当场生效，不花钱") + "</li><li>" + T("域名卖掉、转走或者挂出去卖，你的席位就空出来，给别人申请") + "</li></ul>" + (acct() ? go("team", T(!D.seat || D.seat.used < D.seat.n ? "申请开社区拼车" : "有空位就申请")) : go("login", T("连接钱包"))) + (!D.seat || D.seat.used < D.seat.n ? '<p class="lp2-fine lp2-buy">' + T("还没有创世域名？") + '<a href="#/names/otc">' + T("去域名市场看看") + "</a></p>" : "") + note0() + "</section>";
    if (!crew) return h + '<p class="lp2-me">' + T("你的社区车已经开了（{n}）。", { n: name(me.a) }) + (/^\d+:/.test(t.nm) ? "<br>" + T("别把创世域名 #{n} 卖掉、转走或者挂出去卖，不然席位会空出来，给别人申请。", { n: parseInt(t.nm, 10) }) : "") + "</p>" + go("mine", T("看我的业绩和奖励")) + '<p class="lp2-fine">' + T("只有你自己能看，要钱包签一下名，不花钱。") + "</p>" + note0() + "</section>";
    var c = crew.crew;
    return h + (c.slow ? '<p class="lp2-warn">' + T("人多，还没数完。过一分钟再看一次。") + "</p>" + go("mine", T("再看一次"), "sub") : "") + note0() + '</section><section class="card lp2-bal"><div><span>' + T("我的奖励") + "</span><b>" + coin("a", crew.led) + "</b><em>" + dai(crew.led) + "</em></div><div><span>" + T("参与人数") + "</span><b>" + c.n + "</b></div><p>" + T("奖励和收益一起，发到你的钱包") + "</p></section>" +
      '<section class="card"><h3>' + T("社区业绩") + '</h3><div class="lp2-sum"><p class="lp2-row"><span>' + T("在车上") + "</span><b>" + coin("a", c.a) + "<br>" + coin("b", c.b) + '</b></p><p class="lp2-row"><span>' + T("在排队") + "</span><b>" + coin("a", c.qa) + "<br>" + coin("b", c.qb) + "</b></p></div>" + (c.list.length ? '<h4 class="lp2-h4">' + T("成员明细") + "</h4>" : "") + c.list.map(function (r) { return '<p class="lp2-row"><span>' + name(r.u) + "</span><b>" + [r.a && coin("a", r.a), r.b && coin("b", r.b), r.qa && T("排队 {n}", { n: coin("a", r.qa) }), r.qb && T("排队 {n}", { n: coin("b", r.qb) })].filter(Boolean).join("<br>") + "</b></p>"; }).join("") + "</section>" +
      '<section class="card"><h3>' + T("邀请社区的人") + "</h3><p>" + T("点下面的按钮复制网址，发给社区的人就行。自己社区的 LGNS，会优先配自己社区的 AiLGNS。") + "</p>" + go("copy", T("复制网址"), "sub") + '<p class="lp2-fine">' + T("从 V1 搬过来的钱，头 30 天只算业绩，不算奖励。") + "</p></section>";
  }

  // ---------- 外框 ----------
  function paint() {
    if (!A.isCurrent(pid)) return; if (/^#\/lp2\/admin/.test(location.hash)) return paintBoss(); var on = /^#\/lp2\/team/.test(location.hash) ? "team" : tab;
    if (!D) { A.app.innerHTML = '<div class="lp2"><section class="card lp2-none"><p>' + T("正在读…") + "</p></section></div>"; return; }
    if (D.off) { A.app.innerHTML = '<div class="lp2"><section class="card lp2-none"><h2>' + T("LP 拼车 V2 还没开张") + "</h2><p>" + T("先坐现在的 LP 拼车。") + '</p><a class="lp2-go" href="#/lpmatch">' + T("去 LP 拼车") + "</a></section></div>"; return; }
    A.app.innerHTML = '<div class="lp2"><header class="lp2-head"><div><h1>' + T("LP 拼车") + " <i>V2</i></h1><p>" + T("你出一种币，别人出另一种，合起来放进官方池子，天天分收益。谁都能上车，不用有域名。") + '</p></div><button type="button" class="lp2-who" data-do="login">' + (acct() ? esc(A.short(acct())) : T("连接钱包")) + "</button></header>" +
      A.countdown("lp2", D.next * 1000) + '<div class="lp2-now"><div><span>' + T("所有客户 · 在车上") + "</span><b>" + coin("a", D.car.a) + "</b><b>" + coin("b", D.car.b) + "</b></div><div><span>" + T("所有客户 · 等下一班") + "</span><b>" + coin("a", D.wait.a) + "</b><b>" + coin("b", D.wait.b) + "</b></div></div>" + (D.due || D.going ? '<p class="lp2-me">' + T("这一班正在安排上车，几个小时内办好。") + "</p>" : "") + (D.stop ? '<p class="lp2-warn">' + T("系统正在核对一笔账，收币和发钱先停一停，核对完再继续。") + "</p>" : "") +
      '<nav class="lp2-tabs">' + [["in", "我要上车"], ["me", "我的车票"], ["top", "感谢榜"], ["team", "团队长"]].map(function (z) { return '<button type="button" class="' + (on === z[0] ? "on" : "") + '" data-tab="' + z[0] + '">' + T(z[1]) + "</button>"; }).join("") + "</nav>" +
      (on === "in" ? pageIn() : on === "me" ? pageMine() : on === "top" ? pageTop() : pageTeam()) + "</div>";
    if (A.countdown.run) A.countdown.run(); if (A.fillNames) A.fillNames(A.app);
  }
  function wallet() { var a = acct(), z = K(); if (!a) { bal = null; return Promise.resolve(); } return Promise.all([z.balance(AIL, a), z.balance(LGN, a)]).then(function (r) { if (a === acct()) bal = { a: Number(r[0] / 1000000000n) / 1e9, b: Number(r[1]) / 1e9, wa: r[0], wb: r[1] }; }, function () {}); }
  function reload() { return Promise.all([fresh(), wallet()]).then(function () { if (!busy) paint(); }); }

  function board() {
    var hash = "", s = side, dec = s === "a" ? 18 : 9, tok = s === "a" ? AIL : LGN, w = put(s), a;
    return login().then(function () {
      a = acct(); if (!w || w <= 0n) { wallet().then(function () { if (!busy) paint(); }); throw Object.assign(new Error(T("先填放多少")), { code: 400 }); }
      if (w < (s === "a" ? 1000000000000000n : 10000000000n)) throw Object.assign(new Error(s === "a" ? T("最少 0.001 AiLGNS") : T("最少 10 LGNS")), { code: 400 });
      return K().ready();
    }).then(function () { return Promise.all([K().balance(tok, a), A.rpc("eth_getCode", [a, "latest"]), fresh(), A.rpc("eth_getTransactionCount", [a, "latest"])]); }).then(function (r) {
      var no = function (m) { throw Object.assign(new Error(m), { code: 400 }); };
      if (acct() !== a) no(T("钱包换了，请再点一次")); if (r[0] < w) no(T("钱包里的币不够")); if (r[1] !== "0x" && String(r[1]).indexOf("0xef0100") !== 0) no(T("这种合约钱包暂时不能上车，请换一个普通钱包"));
      if (parseInt(r[3], 16) >= 9900) no(T("这个钱包的交易太多，系统分不清是不是交易所的。请换一个自己的钱包。")); if (me && me.hold) no(T("这个钱包暂时冻结了，请联系客服。")); if (!D.on || D.stop) no(T("现在暂停收新的")); if (D.v !== VAULT) no(T("专户地址对不上，先别转，请联系客服")); if (Number(w / (s === "a" ? 1000000000n : 1000n)) > most(s)) no(T("现在只能再收 {n}", { n: coin(s, most(s)) }));
      return K().send(tok, "0xa9059cbb" + pad(D.v) + pad(w.toString(16)), function (m) { say(/合约开源/.test(m) ? T("请在钱包里确认：转 {n} 到拼车专户", { n: plain(w, dec) + (s === "a" ? " AiLGNS" : " LGNS") }) : m); }, T("上车"));
    }).then(function (rc) {
      say(T("转好了，正在记账…")); var n = 0, h = hash = String((rc && rc.transactionHash) || "").toLowerCase();
      return (function look() { return wait(n ? 5000 : 6000).then(function () { return api({ act: "sync", a: a }); }).then(take, function () {}).then(function () { if (acct() !== a || (me && me.dep.some(function (d) { return !h || d.x.indexOf(h) === 0; })) || ++n > 6) return; return look(); }); })();
    }).then(function () { var g = me && me.dep.filter(function (d) { return !hash || d.x.indexOf(hash) === 0; })[0]; amt = ""; wallet(); if (g) { tab = "me"; return g.src === "?" ? T("收到了，要人工核对一下才能上车，请联系客服。") : T("收到了！下一班发车就上车，发车前随时能全额退。"); } return T("币已经转到了，记账慢一点，一两分钟后看「我的车票」。"); });
  }
  function act(k, x, m) { run(k, function () { return login().then(function () { return sign(x.act, x); }).then(function (q) { return api(q); }).then(function (j) { if (j.me) mine(j.me); if (j.seat && D) D.seat = j.seat; open = 0; return m; }); }); }
  function click(e) {
    var b = e.target.closest ? e.target.closest("button") : null, k, z; if (!b || !A.app.contains(b) || !A.isCurrent(pid)) return; z = b.dataset;
    if (z.tab) { note = null; open = 0; if (z.tab === "team") { location.hash = "#/lp2/team"; return; } tab = z.tab; if (/team/.test(location.hash)) { location.hash = "#/lp2"; return; } return paint(); }
    if (z.side) { side = z.side; amt = ""; note = null; return paint(); }
    if (z.mode) return me.mode === Number(z.mode) ? null : act("mode", { act: "mode", v: Number(z.mode) }, T("改好了"));
    k = z.do; if (!k) return; if (/^b-/.test(k)) return boss(k.slice(2), b);
    if (k === "in") return acct() ? run("in", board) : run("in", function () { return login().then(reload); }); if (k === "login") return run("login", function () { return (acct() ? K().connect("pick") : login()).then(function () { crew = null; return reload(); }).then(function () {}); });
    if (k === "all") { amt = side === "a" ? plain(bal.wa, 18) : plain(bal.wb, 9); return paint(); } if (k === "more") { more = true; return paint(); } if (k === "tab-in") { tab = "in"; return paint(); }
    if (k === "copy") return A.copyText("https://ailgns.dev/#/lp2", b); if (k === "team") return act("team", { act: "team" }, T("好了，你的社区车已经开了。")); if (k === "mine") return run("mine", function () { return sign("mine", {}).then(function (q) { return (function look(n) { return api(q).then(function (j) { if (acct() !== q.a) return; crew = j; if (j.crew && j.crew.slow && n < 5) return wait(2000).then(function () { return look(n + 1); }); }); })(0); }); });
    z = k.split("-"); if (z[0] === "ask") { open = Number(z[1]); return paint(); } if (z[0] === "back") return act(k, { act: "back", id: Number(z[1]) }, T("好了，下次发钱时退到你钱包（每天一次）。"));
    if (/^out[012]$/.test(z[0])) return act(k, { act: "out", id: Number(z[1]), v: Number(z[0].charAt(3)) }, z[0] === "out0" ? T("好，继续坐着。") : T("记下了。轮到你的时候，币会发到你钱包。"));
  }
  function plain(w, d) { var s = w.toString().padStart(d + 1, "0"), f = s.slice(-d).replace(/0+$/, ""); return s.slice(0, -d) + (f ? "." + f : ""); }

  A.pages.lp2 = function (id) {
    pid = id; note = null; busy = ""; more = false; clearInterval(timer); paint();
    if (K().M().chain !== "anubis") K().useMarket("ailgns");
    K().silentAccount().catch(function () {}).then(function () { if (!A.isCurrent(id)) return; if (/admin/.test(location.hash)) return bossLoad().catch(function (e) { if (!A.isCurrent(id)) return; paint(); say(nice(e), "bad"); if (key()) bossLater(6000); }); return reload().catch(function (e) { if (A.isCurrent(id)) { if (!D) A.app.innerHTML = '<div class="lp2"><section class="card lp2-none"><p>' + esc(nice(e)) + '</p><button type="button" class="lp2-go" data-do="login">' + T("再试一次") + "</button></section></div>"; } }); }); // 口令不对：换成填口令的框；接口一时没答上来：说一声，过几秒自己再问
    timer = setInterval(function () { if (!A.isCurrent(id)) return clearInterval(timer); if (document.hidden || busy || /admin/.test(location.hash) || (document.activeElement && document.activeElement.id === "lp2-amt")) return; reload().catch(function () {}); }, 30000);
  };
  document.addEventListener("click", click);
  document.addEventListener("input", function (e) { if (/^lp2-(own|t0|cap|lead|who)$/.test(e.target.id)) FM[e.target.id] = e.target.value; if (e.target.id !== "lp2-amt") return; amt = e.target.value; var y = document.querySelector(".lp2-yield"); if (y) y.outerHTML = yields(); });
  A.wallets.onAccounts(function () { me = null; crew = null; bal = null; if (A.isCurrent(pid) && /^#\/lp2/.test(location.hash) && !busy) { if (/admin/.test(location.hash)) paint(); else reload().catch(function () {}); } });

  // ---------- 站长后台（#/lp2/admin）：一次只亮一个按钮，写明第几步、钱包会弹什么。合约、动作、收款人有一样对不上，就不叫钱包 ----------
  var GAUGE = "0x5ddc8a13eabda89593beb885ab8b2afda26a3587", ROUTER = "0x0527935979d10685b8571fa02a8dedbd6f3024e3", TURB = "0xe884a336550a4482ca6a17a3f93aa30ed4ed9bad", SEND = "0x5de6907df4af1e21fbae8b0031139c73c77227c1", PAIR = "0xc5029d6e80d2fdce321b2b51010e9ce3b1edf1a2", DAI = "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14";
  var NM = {}, GIVE = {}, FM = {}, B = null, sub = "", L = null, F = null;
  NM[GAUGE] = "官方质押合约"; NM[ROUTER] = "官方加池合约"; NM[TURB] = "官方涡轮合约"; NM[SEND] = "批量发币合约"; NM[AIL] = "AiLGNS"; NM[LGN] = "LGNS"; NM[DAI] = "DAI"; NM[PAIR] = "LP";
  GIVE[AIL] = [SEND, ROUTER]; GIVE[LGN] = [SEND, ROUTER]; GIVE[DAI] = [TURB]; GIVE[PAIR] = [GAUGE, ROUTER];
  var MAY = { add: [ROUTER, "0xe8e33700"], stake: [GAUGE, "0x47e7ef24"], rem: [ROUTER, "0x44483d53"], exit: [GAUGE, "0xef693bed"], claim: [GAUGE, "0x1e83409a"], act: [TURB, "0xd96c5110"], unl: [TURB, "0xadaace55"], pay: [SEND, "0xc824bdee"] };
  function key(v) { try { if (v) localStorage.setItem("fbKey", v); return localStorage.getItem("fbKey") || ""; } catch (e) { return ""; } }
  function no(m) { return Object.assign(new Error(m), { code: 400 }); }
  function tell(q) { return api(q, key()); }
  function wf(v, d) { return num(Number(BigInt(v || 0)) / Math.pow(10, d), 4); }
  function check(st) {
    var d = String(st.data || ""), w = d.slice(10).match(/.{64}/g) || [], m = MAY[st.k], n = (st.L || []).length, ok;
    if (st.k === "allow") ok = d.slice(0, 10) === "0x095ea7b3" && st.to === st.coin && (GIVE[st.coin] || []).indexOf(st.spender) >= 0 && w[0] === pad(st.spender) && BigInt("0x" + w[1]) === BigInt(st.v) && (st.spender !== ROUTER || BigInt(st.v) < 1n << 90n);
    else ok = !!m && st.to === m[0] && d.slice(0, 10) === m[1];
    if (st.k === "add") ok = ok && w.length === 8 && w[0] === pad(AIL) && w[1] === pad(LGN) && !!B && !!B.cfg && B.cfg.v === VAULT && w[6] === pad(VAULT); // 加池换回来的 LP 必须回到专户
    if (st.k === "pay") ok = ok && n > 0 && w.length === 7 + 3 * n && w[0] === pad(st.s === "a" ? AIL : LGN) && [128, 160 + 32 * n, 192 + 64 * n, n].every(function (x, i) { return Number("0x" + w[1 + i]) === x; }) && st.L.every(function (p, i) { return w[6 + n + i] === pad(p.dst) && BigInt("0x" + w[7 + 2 * n + i]) === BigInt(p.n) * (st.s === "a" ? 1000000000n : 1000n); });
    if (!ok) throw no("这一步的合约或金额对不上，没有叫钱包。先别点，告诉技术人员。");
  }
  function doing(st) { // 第几步、按钮上写什么、说明
    var c = st.s === "b" ? "LGNS" : "AiLGNS";
    if (st.k === "allow") return st.first ? [0, "授权 " + NM[st.coin] + " 给" + NM[st.spender], "一共 4 个授权，只做这一次，以后不用再点。"] : [4, (st.coin === PAIR ? "下车" : "发车") + "：授权 " + NM[st.coin], "正好授权这一班要用的数：" + wf(st.v, st.coin === LGN ? 9 : 18) + " " + NM[st.coin]];
    if (st.k === "claim") return [1, "第一步：领昨天的收益", wf(st.v, 18) + " AiLGNS，先进涡轮。"];
    if (st.k === "act") return [2, "第二步：开涡轮", "付大约 " + wf(st.q, 18) + " DAI，买回 " + wf(st.v, 18) + " AiLGNS，马上到专户；领的那一份 24 小时后解锁。"];
    if (st.k === "unl") return [3, "第三步：解锁昨天的", wf(st.v, 18) + " AiLGNS 到专户，自动分好给每个人。"];
    if (st.k === "go") return [4, "第四步：安排这一班车", "算好谁上车、谁下车。这一下不用钱包确认。"];
    if (st.k === "add") return [4, "发车：两种币加进池子", coin("a", st.a) + " 配 " + coin("b", st.b)];
    if (st.k === "stake") return [4, "发车：去官方质押", wf(st.v, 18) + " LP。点完这一下，客户就上车了。"];
    if (st.k === "exit") return [4, "下车：从官方质押里退出来", num(st.x / 1e12, 6) + " LP，官方会扣 5%。"];
    if (st.k === "rem") return [4, "下车：拆成两种币", wf(st.v, 18) + " LP"];
    if (st.k === "pay") return [5, "第五步：发钱（" + st.L.length + " 笔 " + c + "）", "一共 " + coin(st.s, st.L.reduce(function (s, p) { return s + p.n; }, 0)) + "，一次发完。" + (st.more ? "后面还有 " + st.more + " 笔，发完再点一次。" : "")];
    return [9, "", ""];
  }
  function when(t) { var d = new Date(t * 1000), two = function (x) { return (x < 10 ? "0" : "") + x; }; return "北京 " + bj(t) + "（你手机上是 " + (d.getMonth() + 1) + " 月 " + d.getDate() + " 日 " + two(d.getHours()) + ":" + two(d.getMinutes()) + "）"; }
  function later(st) { var t = now(), one = Math.floor((t + 25200) / 86400) * 86400 - 25200 + 86400, day = st.lock ? Math.max(one, st.lock) : one; return B.sched.due ? one : Math.min(day, Math.max(t, st.next)); } // 每天北京 1 点以后（官方发完收益）、昨天的也解锁了，来一次就全办完；发车那天按发车时间；到点了没发成的，最近的 1 点就来
  function full(t) { return new Date((t + 28800) * 1000).toISOString().slice(0, 16).replace("T", " "); }
  function row(a, b) { return '<p class="lp2-row"><span>' + a + "</span><b>" + b + "</b></p>"; }
  function inp(id, lb, v, tip) { return '<label class="lp2-f" for="' + id + '">' + lb + '<input id="' + id + '" autocomplete="off" value="' + esc(id in FM ? FM[id] : v) + '">' + (tip ? "<em>" + tip + "</em>" : "") + "</label>"; }
  function val(id) { var e = document.getElementById(id); return e ? e.value.trim() : ""; }

  function paintBoss() {
    var top = '<div class="lp2 lp2-boss" data-nolang="1" data-addrguard-skip="1">', end = '<div class="lp2-nav">' + A.adNav("lp2") + "</div></div>", st = B && B.st, d, h;
    if (!key()) { A.app.innerHTML = top + '<section class="card lp2-none"><h2>拼车 V2 后台</h2><p>和工单后台同一个口令</p><input id="lp2-key" type="password" placeholder="口令" autocomplete="current-password">' + go("b-key", "进入") + note0() + "</section>" + end; return; }
    if (!B) { A.app.innerHTML = top + '<section class="card lp2-none"><p>正在对账…</p>' + go("b-load", "再看一次", "sub") + note0() + "</section>" + end; return; }
    if (st.k === "new") { A.app.innerHTML = top + opening() + end; return; }
    d = doing(st); h = B.sched.due || d[0] === 4 ? "今天要办" : "下一班 " + bj(B.sched.next); var lack = Number((BigInt(st.short || 0) + 10n ** 15n - 1n) / 10n ** 15n) / 1000, low = lack > 0 && st.k === "idle", held = !!(B.wild || B.dumb), late = st.k === "idle" && B.sched.due && !held, off = function (i) { return held ? i < 4 : late && i === 3; };   // 只差 DAI、官方那边停着、到点了还不能发车：都别写「没事了」
    var list = [["第一步", "领昨天的收益", ""], ["第二步", "开涡轮", ""], ["第三步", "解锁昨天的", ""], ["第四步", "发车、下车", h], ["第五步", "发钱", ""]].map(function (r, i) { var k = off(i) ? "" : st.k === "idle" ? (low && i === 1 ? "on" : "ok") : d[0] === 9 ? "" : i + 1 < d[0] ? "ok" : i + 1 === d[0] ? "on" : ""; return '<li class="' + k + '"><i>' + (k === "ok" ? "✓" : i + 1) + "</i><span>" + r[1] + "</span><em>" + (k === "on" ? (low ? "DAI 不够" : "现在点这个") : off(i) ? (held ? "先停着" : st.who === 2 ? "先不发" : "再等等") : r[2]) + "</em></li>"; }).join("");
    A.app.innerHTML = top + '<section class="card lp2-do"><h2>' + (low ? "先往专户转 DAI" : st.k === "idle" ? (held ? "钱都发了，别的先停着" : late ? (st.who === 2 ? "钱都发了，这一班先不发" : "钱都发了，发车再等等") : "今天没事了 ✓") : st.k === "stop" ? "先停一停" : "今天要做的事") + "</h2>" + (st.first ? '<p class="lp2-me">先做准备：4 个授权，只做这一次</p>' : '<ol class="lp2-steps">' + list + "</ol>") +
      (st.k === "stop" ? '<div class="lp2-warn"><b>账对不上，已经自动停下，先不要动专户。</b>' + st.why.map(function (w) { return "<p>" + esc(w) + "</p>"; }).join("") + "</div>" + go("b-load", "重新对一次账", "sub") + go("b-seen", "我核对过了，继续", "sub") :
        st.k === "wait" ? '<p class="lp2-me"><i class="lp2-spin"></i>上一笔还没上链，等几秒…</p><p class="lp2-fine">等了 5 分钟还是这样：打开钱包，把那笔没完成的点「加速」，或者点「取消交易」，再回来。</p>' : st.k === "sync" ? '<p class="lp2-me"><i class="lp2-spin"></i>正在对账，还差 ' + Math.ceil(st.left / 60) + " 分钟的记录…</p>" + (st.why ? '<p class="lp2-warn">十几分钟了还没对上，客户那一页已经自动停收，钱没动。过一会儿再看一次；还是这样，把这句话发给技术人员：' + esc(st.why) + "</p>" : st.slow ? '<p class="lp2-fine">节点现在答得慢，正在一小段一小段地补，这一页会自己接着来，钱没动。</p>' : "") + (st.slow ? go("b-load", "再看一次", "sub") : "") : st.k === "who" ? '<p class="lp2-me"><i class="lp2-spin"></i>正在核对团队长的域名和客户的上下级。一般几秒钟，慢的时候要几分钟，这一页会自己接着来…</p>' : st.k === "twice" ? '<div class="lp2-warn"><b>这一步 ' + bj(st.at) + " 点过一次，链上还没看到。</b><p>打开钱包看两样：① 有没点的弹窗，点「拒绝」；② 交易历史里有没有「进行中」的，有就等它走完。这一步要是确认两次，官方会多扣一次 5%。</p></div>" + go("b-load", "再看一次") + (now() < st.at + st.hold ? '<p class="lp2-fine">两样都没有的话，' + bj(st.at + st.hold) + " 以后，这里会出现「重新来」。</p>" : go("b-free", "两样都没有，重新来", "sub")) :
        low ? '<p class="lp2-warn">还差 <b>' + num(lack, 2) + " DAI</b>，开不了涡轮。建议一次转 <b>" + num(Math.ceil((lack + B.sum.use * 5) / 100) * 100, 0) + " DAI</b>，够 5 天。</p>" + go("b-copy", "复制专户地址") + '<p class="lp2-what">涡轮换回来的 AiLGNS 会在「发钱」那一步一起到你的收款钱包，卖掉就是下次的 DAI。</p>' + go("b-load", "转好了，接着走", "sub") :
        st.k === "idle" ? (held ? "" : '<p class="lp2-me">下次来：<b>' + when(later(st)) + "</b></p>") + (st.light ? '<p class="lp2-fine">有不到 100 DAI 的 LP 官方还不收，先放在专户里，下一班凑够了一起押，不影响发钱、发车，也不影响别人下车；这一小块里的人，要等押上以后才下得了。一直凑不够，就告诉技术人员。</p>' : "") + (st.who === 2 ? '<p class="lp2-warn">有新客户的官方上下级一直查不出来，这一班先不发；收益和发钱照常。告诉技术人员。</p>' : B.sched.due ? '<p class="lp2-fine">这一班到点了，要等官方今天的收益发完（北京 1 点左右）才能发车。</p>' : "") + go("b-load", "再看一次", "sub") :
        go("b-step", d[1]) + '<p class="lp2-what">' + d[2] + "</p>" + (st.k === "go" ? "" : '<p class="lp2-fine">钱包会弹出和「' + (st.k === "allow" ? NM[st.coin] + " 授权" : NM[MAY[st.k][0]]) + "」的交互，地址 " + A.short(st.k === "allow" ? st.coin : MAY[st.k][0]) + "，转出的 DAI 是 0。不一样就点拒绝。</p>")) +
      (lack > 0 && !low ? '<p class="lp2-warn">专户里的 DAI 不够开涡轮，还差 <b>' + num(lack, 2) + " DAI</b>。往专户转 DAI 就行，别的步骤照常点。</p>" : "") + (st.no && st.no.length ? '<p class="lp2-warn">有 ' + st.no.length + " 个地址收不了币，这次先跳过：" + st.no.map(function (p) { return esc(p.dst) + (p.dst === p.u ? "" : "（客户 " + esc(p.u) + "）"); }).join("、") + "</p>" : "") +
      (B.wild ? '<div class="lp2-warn"><b>官方换了新版本的合约，领收益、发车先停，发钱照常。</b><p>让技术人员看过新合约再点下面。</p>' + go("b-wild", "看过了，用新版本", "sub") + "</div>" : B.dumb ? '<div class="lp2-warn"><b>官方的合约这会儿读不出来，领收益、发车先停，发钱照常。</b><p>过几分钟再看一次。一直这样，告诉技术人员。</p></div>' : "") + note0() + "</section>" + ledger() + panels() + end;
  }
  function ledger() {
    var s = B.sum, P = B.pool, g = function (x, k) { return coin(k, x * P["r" + k] / P.ls); };
    return '<section class="card"><h3>总账</h3>' + row("专户", '<a href="#/scan/' + B.cfg.v + '">' + A.short(B.cfg.v) + "</a>") + row("客户", s.people + " 人") + row("已经在车上", g(s.lp, "a") + "<br>" + g(s.lp, "b")) + row("等下一班" + (B.ask.length ? "（有 " + B.ask.length + " 笔待认领）" : ""), coin("a", s.qa) + "<br>" + coin("b", s.qb)) + row("客户攒着没发的", coin("a", s.ba)) + row("专户里的 DAI", (s.dai === null || s.dai === undefined ? "正在读…" : num(Number(BigInt(s.dai) / 10n ** 15n) / 1000, 2) + " DAI") + (s.use ? "<br>一天大约用 " + num(s.use, 0) + " DAI" : "")) + row("平台自己的（跟着发钱一起走）", wf(s.own.ex, 18) + " AiLGNS") + "</section>";
  }
  function panels() {
    var c = B.cfg, h = '<nav class="lp2-tabs b">' + [["lead", "团队长"], ["ask", "待认领" + (B.ask.length ? " " + B.ask.length : "")], ["find", "查客户"], ["set", "设置"]].map(function (z) { return '<button type="button" class="' + (sub === z[0] ? "on" : "") + '" data-do="b-sub~' + z[0] + '">' + z[1] + "</button>"; }).join("") + "</nav>"; if (!sub) return h;
    if (sub === "lead") h += '<section class="card"><h3>团队长席位' + (L ? "：" + L.filter(function (l) { return l.st === 1; }).length + " / " + L.n : "") + "</h3>" + (c.leadOn ? "" : '<p class="lp2-warn">团队长奖励现在关着：只算业绩、不发奖励。要发，到「设置」里打开。</p>') + '<p class="lp2-fine">有创世域名的自己申请、当场生效，不用你点。域名卖掉或转走，席位每天领收益之前自动空出来。</p>' + (L ? L.map(function (l) { return '<div class="lp2-item"><b>' + name(l.a) + '</b> <a href="#/scan/' + l.a + '">看这个钱包</a><p>' + (l.st === 1 ? "有席位" + (/^\d+:/.test(l.nm) ? "（创世 #" + parseInt(l.nm, 10) + "）" : "") : l.st === 2 ? "你取消的" : "域名不在了，席位空出来了") + " · 归他的客户 " + l.own + " 个 · 奖励 " + coin("a", l.led) + "</p>" + (l.st === 1 ? go("b-lead~" + l.a + "~2", "取消资格", "sub") : l.st === 2 ? go("b-lead~" + l.a + "~0", "让他能再申请", "sub") : "") + "</div>"; }).join("") || "<p>还没有人申请。</p>" : "<p>正在读…</p>") + "</section>";
    if (sub === "ask") h += '<section class="card"><h3>不是从客户钱包直接转来的</h3>' + (B.ask.map(function (d) { return '<div class="lp2-item"><b>' + coin(d.s, d.q) + "</b> " + bj(d.t) + "<p>从 " + A.short(d.u) + ' 转来 <a href="#/scan/' + d.x.slice(0, 66) + '">看这一笔</a></p>' + go("b-take~" + d.id, "是客户的", "sub") + go("b-mine~" + d.id, "不是客户的", "sub") + "</div>"; }).join("") || "<p>没有。</p>") + "</section>";
    if (sub === "find") h += '<section class="card"><h3>查客户</h3>' + inp("lp2-who", "钱包地址", F ? F.me.a : "") + go("b-find", "查", "sub") + (F ? (F.row ? row("余额 / 累计收益", coin("a", F.me.bal) + "<br>" + coin("a", F.me.got)) + row("座位", F.me.pos.map(function (p) { return "第 " + p.id + " 号 " + coin(p.s, p.n) + (p.out ? "（要下车）" : ""); }).join("<br>") || "没有") + row("排队", F.me.dep.map(function (p) { return coin(p.s, p.q); }).join("<br>") || "没有") + row("要发给他的", F.me.pay.map(function (p) { return coin(p.s, p.n); }).join("<br>") || "没有") + row("收款地址", F.row.dst ? A.short(F.row.dst) + "（换过）" : "他自己的钱包") + go("b-hold~" + F.me.a + "~" + (F.row.hold ? 0 : 1), F.row.hold ? "解冻" : "冻结", "sub") + go("b-dst~" + F.me.a, "换收款地址", "sub") : "<p>这个钱包没上过 V2 的车。</p>") : "") + "</section>";
    if (sub === "set") h += '<section class="card"><h3>设置</h3>' + row("收新客户的币", c.open ? "开着" : "停着") + go("b-open~" + (c.open ? 0 : 1), c.open ? "先停收" : "开始收", "sub") + inp("lp2-cap", "AiLGNS 这边最多收多少个", c.cap / UA, "两边加起来大约 " + num(c.cap / UA * B.pool.px * 2, 0) + " DAI") + go("b-cap", "改上限", "sub") + inp("lp2-t0", "下一班发车（北京时间）", full(B.sched.next), "以后每 " + num(c.step / 86400, 1) + " 天同一时间一班") + go("b-t0", "改发车时间", "sub") + row("团队长奖励", c.leadOn ? "开着" : "关着") + go("b-leadon~" + (c.leadOn ? 0 : 1), c.leadOn ? "关掉" : "打开", "sub") + '<p class="lp2-fine">改设置要用专户钱包签名，不花钱。</p></section>';
    return h;
  }
  function opening() { // 第一次开张
    var t = Math.floor((now() + 28800) / 86400) * 86400 + 3 * 86400 + 43200;
    return '<section class="card lp2-do"><h2>开张</h2><ul class="lp2-3"><li>在钱包里换到专户，连上这一页</li><li>填好下面几样，签一次名，不花钱</li><li>开张以后，往专户里转 1,000 DAI，付涡轮和矿工费</li></ul><p class="lp2-me">专户：<b>' + VAULT + '</b></p><p class="lp2-me">现在连的钱包：<b>' + (acct() || "还没连") + "</b>" + (acct() ? acct() === VAULT ? "<br>✓ 就是专户，可以签" : "<br>✗ 不是专户，先在钱包里换过去" : "") + "</p>" + inp("lp2-own", "平台收款地址", "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6", "服务费发到这里") + inp("lp2-t0", "第一班发车（北京时间）", full(t - 28800), "以后每 3 天同一时间一班") + inp("lp2-cap", "AiLGNS 这边最多收多少个", 50, "50 个，两边加起来大约 10 万 DAI") + inp("lp2-lead", "团队长奖励，占收益的百分之几", "", "只存在后台，页面上不显示") + go("b-setup", "用这个钱包签名，开张") + '<p class="lp2-fine">开张以后还不会收客户的币，要到「设置」里点「开始收」。专户定了就不能换。</p>' + note0() + "</section>";
  }
  // 节点答得慢：不占着按钮等（别的按钮要点得动），每 6 秒自己在后面再问一次，直到追上
  function bossLater(ms, n) { clearTimeout(again); again = setTimeout(function () { again = 0; if (!A.isCurrent(pid)) return; if (busy) return bossLater(2000, n); bossLoad(n).catch(function () { bossLater(6000, n); }); }, ms); }
  function bossLoad(n) { if (!key()) return Promise.resolve(); clearTimeout(again); again = 0; return tell({ act: "next" }).then(function (j) { B = j; if (!busy && !(document.activeElement && /^lp2-/.test(document.activeElement.id))) paint(); if (!A.isCurrent(pid)) return; if (j.st.slow) return bossLater(6000); if (/^(wait|sync|who)$/.test(j.st.k)) return (n || 0) >= 60 ? bossLater(10000, 60) : wait(j.st.k === "wait" ? 3000 : 1000).then(function () { return bossLoad((n || 0) + 1); }); }, function (e) { if (e.code === 403) { try { localStorage.removeItem("fbKey"); } catch (x) {} } throw e; }); }
  function vault() { return login().then(function () { var v = B.cfg ? B.cfg.v : VAULT; if (acct() !== v) throw no("现在连的是 " + A.short(acct()) + "，请在钱包里换成专户 " + A.short(v)); }); } // 开张也要核对：专户定了就不能换，连错账户签下去就卡住了
  function sig(act, d) { return vault().then(function () { return sign(act, { d: d }); }).then(tell); }
  function doStep() {
    var s0 = B.st, tag = function (s) { return [s.k, s.coin, s.spender, s.s].join(); }; if (s0.k === "go") return tell({ act: "go" }).then(function (j) { B = j; });
    return vault().then(function () { return K().ready(); }).then(function () { return tell({ act: "next", arm: 1 }); }).then(function (j) {
      B = j; var st = j.st, tx, open = false; if (st.k === "twice") return;
      return Promise.resolve().then(function () { if (tag(st) !== tag(s0)) throw no("情况刚变了，看一下新的这一步再点。"); check(st); tx = { from: acct(), to: st.to, data: st.data }; return Promise.all([A.rpc("eth_call", [tx, "latest"]), A.rpc("eth_estimateGas", [tx])]); })
        .then(function (r) { tx.gas = "0x" + (BigInt(r[1]) * 13n / 10n).toString(16); if (st.nonce) tx.nonce = st.nonce; say("请看钱包：" + doing(st)[1]); open = true; return A.wallets.ask(A.wallet.get(), { method: "eth_sendTransaction", params: [tx] }); })
        .catch(function (e) { if (st.k !== "exit" || (open && Number(e && e.code) !== 4001)) throw e; return tell({ act: "free", no: 1 }).then(function () { throw e; }, function () { throw e; }); }) // 弹窗没出来，或者点了拒绝：这一步可以重新来
        .then(function (h) { say("已经发出去了，等链上确认…"); return A.wallet.waitOn("anubis", h); }).then(function () { say("确认了，正在记账…"); return wait(3000); }).then(function () { return bossLoad(); }).then(function () { return B.st.slow ? "链上已经成了。节点现在答得慢，记账要等一会儿，这一页会自己接着来，不用重新点。" : B.st.k !== "idle" ? "好了，接着点下一个。" : BigInt(B.st.short || 0) > 0n ? "这一步好了。还差 DAI，转进来再接着点。" : B.wild || B.dumb ? "钱都发了。官方那边的几步先停着，看上面的说明。" : B.sched.due ? "钱都发了。这一班还不能发，看上面的说明。" : "好了，今天的都办完了。"; });
    });
  }
  function boss(k, b) {
    var z = k.split("~"), me1 = "b-" + k, done = function (m) { return function () { return bossLoad().then(function () { return m || "好了"; }); }; }, set = function (d, m) { run(me1, function () { return sig("cfg", d).then(function () { FM = {}; return done(m)(); }); }); }, t, v, tm = function () { return Math.floor(Date.parse(val("lp2-t0").replace(" ", "T") + ":00Z") / 1000) - 28800; };
    if (z[0] === "key") { if (!val("lp2-key")) return; key(val("lp2-key")); return run(me1, function () { return bossLoad(); }); } if (z[0] === "load") return run(me1, function () { return bossLoad(); }); if (z[0] === "step") return run(me1, doStep); if (z[0] === "free") return A.sure2("钱包里没有没点的弹窗，也没有「进行中」的交易，对吗？\n这一步要是确认两次，官方会多扣一次 5%。") && run(me1, function () { return tell({ act: "free" }).then(function (j) { B = j; return "好了，重新点一下上面的按钮。"; }); });
    if (z[0] === "sub") { sub = sub === z[1] ? "" : z[1]; paint(); if (sub === "lead") tell({ act: "leadlist" }).then(function (j) { L = j.list; L.n = j.n; paint(); }, function (e) { say(nice(e), "bad"); }); return; }
    if (z[0] === "seen") return A.sure2("真的核对过了吗？\n点了以后，系统会接着往下走。") && run(me1, function () { return sig("seen", {}).then(done()); });
    if (z[0] === "copy") return A.copyText(B.cfg.v, b); if (z[0] === "wild") return A.sure2("技术人员看过新合约了吗？") && set({ impl: B.wild }); if (z[0] === "open") return set({ open: Number(z[1]) }); if (z[0] === "leadon") return set({ leadOn: Number(z[1]) });
    if (z[0] === "cap") { v = parseFloat(val("lp2-cap")); return v >= 0 && v < 1e4 ? set({ cap: Math.round(v * UA) }) : say("上限要填 0 到 10000 的数", "bad"); }
    if (z[0] === "setup") { v = parseFloat(val("lp2-cap")); t = tm(); z = parseFloat(val("lp2-lead")); if (!(v > 0 && v < 1e4) || !(t > now()) || !(z >= 0 && z <= 10) || !/^0x[0-9a-fA-F]{40}$/.test(val("lp2-own"))) return say("有一格填得不对：发车时间要在以后，奖励要在 0 到 10 之间", "bad"); return set({ own: val("lp2-own").toLowerCase(), t0: t, cap: Math.round(v * UA), lead: Math.round(z * 100) }, "开张了。接着做 4 个授权。"); }
    if (z[0] === "lead") return run(me1, function () { return sig("lead", { u: z[1], st: Number(z[2]) }).then(function () { return tell({ act: "leadlist" }); }).then(function (j) { L = j.list; L.n = j.n; return "好了"; }); });
    if (z[0] === "t0") { t = tm(); return t > now() ? set({ t0: t }) : say("发车时间要在以后，照这个格式填：2027-01-03 12:00", "bad"); }
    if (z[0] === "find") return (v = val("lp2-who").toLowerCase()) && run(me1, function () { var a = v; F = null; return tell({ act: "find", u: a }).then(function (j) { F = j; }); });
    if (z[0] === "mine") return A.sure2("确定不是客户的？\n点了以后，这笔币归平台。") && run(me1, function () { return sig("take", { id: Number(z[1]), u: "" }).then(done()); });
    if (z[0] === "hold") return run(me1, function () { return sig("hold", { u: z[1], v: Number(z[2]) }).then(function () { return tell({ act: "find", u: z[1] }); }).then(function (j) { F = j; return "好了"; }); });
    if (z[0] === "take" || z[0] === "dst") return A.askText(z[0] === "take" ? "这笔币记给哪个钱包？（粘贴地址）" : "以后把钱发到哪个地址？（留空 = 发回他自己的钱包）", "").then(function (a) { if (a === null || a === undefined) return; a = String(a).trim().toLowerCase(); if (!/^0x[0-9a-f]{40}$/.test(a) && !(z[0] === "dst" && !a)) return say("地址不对", "bad"); run(me1, function () { return sig(z[0], z[0] === "take" ? { id: Number(z[1]), u: a } : { u: z[1], v: a }).then(function () { return z[0] === "dst" ? tell({ act: "find", u: z[1] }).then(function (j) { F = j; }) : 0; }).then(done()); }); });
  }
})();
