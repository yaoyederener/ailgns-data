// 🀄 血流成河麻将 · 试玩版 #/mj（站长 2026-11-11 定方向）
// 红线：欢乐豆只是记分，只存在本机，只进不出：不能提现、不能转赠、不上链、不换任何东西。
// 单机试玩：不收费、不联网、不碰合约，一个人对三个机器人。
// 联机（站长 2026-11-11「真人多房间，房卡用 lgns dai 和 ailgns，一张 1dai」）：房卡 = 开房间的固定服务费，钱全进收入钱包；桌上积分只是这一桌的记分，打完清零。
// 房间服务器在香港机（hk/mj/server.mjs），它直接加载本文件上半截的规则引擎，所以引擎部分不能碰页面（document、localStorage 都不行）。
(function () {
  var A = window.AIL, SUIT = ["万", "条", "筒"], NAMES = ["你", "下家", "对家", "上家"], CAP = 6, PIG = 16; // 6 番封顶（64 倍）；花猪赔 16 倍

  // ====================== 规则引擎（纯计算，不碰页面） ======================
  function zero() { var a = [], i; for (i = 0; i < 27; i++) a.push(0); return a; }
  function sum(c) { var n = 0, i; for (i = 0; i < 27; i++) n += c[i]; return n; }
  function tn(t) { return (t % 9 + 1) + SUIT[(t / 9) | 0]; }
  function dec(a, i) { // 一门牌能不能正好拆成若干「三张一样」或「顺子」
    while (i < 9 && !a[i]) i++;
    if (i >= 9) return true;
    var ok = false;
    if (a[i] >= 3) { a[i] -= 3; ok = dec(a, i); a[i] += 3; if (ok) return true; }
    if (i < 7 && a[i + 1] && a[i + 2]) { a[i]--; a[i + 1]--; a[i + 2]--; ok = dec(a, i); a[i]++; a[i + 1]++; a[i + 2]++; }
    return ok;
  }
  function suitOk(c, s) { return dec(c.slice(s * 9, s * 9 + 9), 0); }
  function isQiDui(c) { var n = 0, i; for (i = 0; i < 27; i++) { if (c[i] & 1) return false; n += c[i]; } return n === 14; }
  function isStd(c) {
    var p, ok;
    for (p = 0; p < 27; p++) if (c[p] >= 2) { c[p] -= 2; ok = suitOk(c, 0) && suitOk(c, 1) && suitOk(c, 2); c[p] += 2; if (ok) return true; }
    return false;
  }
  function canHu(c, que) { // c 里已经含要胡的那张
    var i;
    if (que >= 0) for (i = que * 9; i < que * 9 + 9; i++) if (c[i]) return false;
    return isQiDui(c) || isStd(c);
  }
  function waits(c, que) { // 现在听哪些牌
    var w = [], t;
    for (t = 0; t < 27; t++) { if (((t / 9) | 0) === que || c[t] >= 4) continue; c[t]++; if (canHu(c, que)) w.push(t); c[t]--; }
    return w;
  }
  function fanOf(c, melds, f) { // 算番。c 含胡的那张
    var names = [], fan = 0, i, n = sum(c), qd = n === 14 && isQiDui(c), suits = {}, gen = 0, pairs = 0, dd = !qd;
    for (i = 0; i < 27; i++) {
      if (!c[i]) continue;
      suits[(i / 9) | 0] = 1;
      if (c[i] === 4) gen++;
      if (c[i] === 2) pairs++; else if (c[i] !== 3) dd = false;
    }
    melds.forEach(function (m) { suits[(m.tile / 9) | 0] = 1; if (m.k !== "peng" || c[m.tile] === 1) gen++; });
    dd = dd && pairs === 1;
    if (qd) { fan += 2; names.push(gen ? "龙七对" : "七对"); }
    else if (dd) { if (n === 2) { fan += 2; names.push("金钩钓"); } else { fan += 1; names.push("对对胡"); } }
    if (Object.keys(suits).length === 1) { fan += 2; names.push("清一色"); }
    if (!names.length) names.push("平胡");
    if (gen) { fan += gen; if (!qd) names.push("根×" + gen); }
    f = f || {};
    if (f.zimo) { fan++; names.push("自摸"); }
    if (f.gangHua) { fan++; names.push("杠上开花"); }
    if (f.gangPao) { fan++; names.push("杠上炮"); }
    if (f.qiangGang) { fan++; names.push("抢杠胡"); }
    if (f.haidi) { fan++; names.push(f.zimo ? "海底捞月" : "海底炮"); }
    if (fan > CAP) fan = CAP;
    return { fan: fan, names: names, mul: Math.pow(2, fan) };
  }
  function newGame(o) {
    var rnd = o.rnd || Math.random, wall = [], i, j, x, s, g;
    for (i = 0; i < 108; i++) wall.push(i % 27);
    for (i = 107; i > 0; i--) { j = (rnd() * (i + 1)) | 0; x = wall[i]; wall[i] = wall[j]; wall[j] = x; }
    g = { base: o.base || 100, rnd: rnd, wall: wall, hand: [], melds: [[], [], [], []], river: [[], [], [], []], que: [-1, -1, -1, -1], hus: [[], [], [], []],
      score: [0, 0, 0, 0], delta: [0, 0, 0, 0], dealer: o.dealer || 0, turn: -1, drawn: -1, last: null, gangLog: [], taken: 0, msg: "", flash: "", endNotes: [], over: false };
    for (s = 0; s < 4; s++) { g.hand[s] = zero(); for (i = 0; i < 13; i++) g.hand[s][wall.pop()]++; }
    return g;
  }
  function pay(g, a, b, amt) { g.score[a] -= amt; g.score[b] += amt; g.delta[a] -= amt; g.delta[b] += amt; }
  function hasPeng(g, s, t) { return g.melds[s].some(function (m) { return m.k === "peng" && m.tile === t; }); }
  function turnOpts(g, s, drawn) { // 轮到 s：能不能自摸、能杠哪些、能打哪些
    var c = g.hand[s], q = g.que[s], locked = g.hus[s].length > 0, o = { hu: false, gangs: [], discards: [], locked: locked }, t, w0;
    if (drawn >= 0) {
      o.hu = canHu(c, q);
      if (g.wall.length) {
        if (locked) { // 胡过以后手牌锁住：只能杠刚摸的那张，而且不能改变听的牌
          if (c[drawn] === 4) { c[drawn]--; w0 = waits(c, q).join(); c[drawn] -= 3; if (waits(c, q).join() === w0) o.gangs.push({ tile: drawn, k: "an" }); c[drawn] += 4; }
          else if (hasPeng(g, s, drawn)) o.gangs.push({ tile: drawn, k: "bu" });
        } else for (t = 0; t < 27; t++) {
          if (((t / 9) | 0) === q || !c[t]) continue;
          if (c[t] === 4) o.gangs.push({ tile: t, k: "an" }); else if (hasPeng(g, s, t)) o.gangs.push({ tile: t, k: "bu" });
        }
      }
    }
    if (locked) o.discards = [drawn];
    else { for (t = q * 9; t < q * 9 + 9; t++) if (c[t]) o.discards.push(t); if (!o.discards.length) for (t = 0; t < 27; t++) if (c[t]) o.discards.push(t); }
    return o;
  }
  function claimOpts(g, s, d) { // 别人打出 d，s 能干什么
    var c = g.hand[s], q = g.que[s], locked = g.hus[s].length > 0, o = { hu: false, peng: false, gang: false, locked: locked }, w0;
    if (((d / 9) | 0) === q) return o;
    c[d]++; o.hu = canHu(c, q); c[d]--;
    if (!locked) { o.peng = c[d] >= 2; o.gang = c[d] === 3 && g.wall.length > 0; }
    else if (c[d] === 3 && g.wall.length) { w0 = waits(c, q).join(); c[d] -= 3; o.gang = waits(c, q).join() === w0; c[d] += 3; }
    return o;
  }
  function nm(g, s) { return (g.names || NAMES)[s]; } // 联机时用玩家昵称
  function settleHu(g, w, tile, from, f) {
    var c = g.hand[w].slice(), r, amt, got = 0, o;
    c[tile]++; r = fanOf(c, g.melds[w], f); amt = g.base * r.mul;
    if (from < 0) { for (o = 0; o < 4; o++) if (o !== w) { pay(g, o, w, amt); got += amt; } } else { pay(g, from, w, amt); got = amt; }
    g.hus[w].push({ tile: tile, from: from, fan: r.fan, names: r.names, got: got });
    return nm(g, w) + (from < 0 ? "自摸 " : "胡了" + nm(g, from) + "的 ") + tn(tile) + "：" + r.names.join(" ") + "，" + r.fan + " 番 +" + got;
  }
  function payGang(g, s, k, from) {
    var pays = [], o, amt = g.base * (k === "bu" ? 1 : 2);
    if (k === "zhi") { pay(g, from, s, amt); pays.push([from, amt]); } else for (o = 0; o < 4; o++) if (o !== s) { pay(g, o, s, amt); pays.push([o, amt]); }
    g.gangLog.push({ s: s, pays: pays });
    return amt * pays.length;
  }
  function okSwap(c, p) {
    if (!p || p.length !== 3) return false;
    var s = (p[0] / 9) | 0, k = {}, i;
    for (i = 0; i < 3; i++) { if (((p[i] / 9) | 0) !== s) return false; k[p[i]] = (k[p[i]] || 0) + 1; if (k[p[i]] > c[p[i]]) return false; }
    return true;
  }
  function endSettle(g) { // 牌摸完：查花猪、查大叫、退税
    var pig = [], w = [], noHu = [], best = [], s, a, b, t, c, m;
    g.delta = [0, 0, 0, 0];
    for (s = 0; s < 4; s++) {
      pig[s] = false; for (t = g.que[s] * 9; t < g.que[s] * 9 + 9; t++) if (g.hand[s][t]) pig[s] = true;
      noHu[s] = !g.hus[s].length; w[s] = pig[s] ? [] : waits(g.hand[s], g.que[s]); best[s] = 0;
      if (noHu[s]) w[s].forEach(function (x) { c = g.hand[s].slice(); c[x]++; m = fanOf(c, g.melds[s], {}).mul; if (m > best[s]) best[s] = m; });
    }
    for (a = 0; a < 4; a++) if (pig[a]) { for (b = 0; b < 4; b++) if (!pig[b]) pay(g, a, b, g.base * PIG); g.endNotes.push(nm(g, a) + "是花猪（缺的那门没打完），赔每人 " + g.base * PIG); }
    for (a = 0; a < 4; a++) if (noHu[a] && !pig[a] && !w[a].length) for (b = 0; b < 4; b++) if (noHu[b] && w[b].length) { pay(g, a, b, g.base * best[b]); g.endNotes.push(nm(g, a) + "没听牌，赔给听牌的" + nm(g, b) + " " + g.base * best[b]); }
    g.gangLog.forEach(function (x) {
      if (!noHu[x.s] || w[x.s].length) return;
      var back = 0; x.pays.forEach(function (p) { pay(g, x.s, p[0], p[1]); back += p[1]; });
      g.endNotes.push(nm(g, x.s) + "没听牌，杠来的 " + back + " 退回");
    });
  }
  // 一局的流程。每到要人拿主意的地方就 yield 一个问题，外面（页面或机器人）把答案送回来
  function* play(g) {
    var s, i, a, picks = [], dir, seat, drawn, afterGang = false, mustDraw = true, opts, act, gk, m, claims, wins, pg, d, txt;
    for (s = 0; s < 4; s++) { a = yield { type: "swap", seat: s }; picks[s] = okSwap(g.hand[s], a) ? a : botSwap(g.hand[s]); }
    dir = 1 + ((g.rnd() * 3) | 0); g.swapIn = []; g.swapDir = dir;
    for (s = 0; s < 4; s++) picks[s].forEach(function (t) { g.hand[s][t]--; });
    for (s = 0; s < 4; s++) { g.swapIn[(s + dir) % 4] = picks[s]; picks[s].forEach(function (t) { g.hand[(s + dir) % 4][t]++; }); }
    g.msg = "换三张：每人把牌换给" + NAMES[dir] + "。你换到了 " + g.swapIn[0].map(tn).join(" ");
    yield { type: "ev", ev: "swap" };
    for (s = 0; s < 4; s++) { a = yield { type: "que", seat: s }; g.que[s] = a === 0 || a === 1 || a === 2 ? a : botQue(g.hand[s]); }
    g.msg = "定缺完成，" + nm(g, g.dealer) + "先出牌"; g.swapIn = null;
    yield { type: "ev", ev: "que" };
    seat = g.dealer;
    for (;;) {
      if (mustDraw) { if (!g.wall.length) break; drawn = g.wall.pop(); g.hand[seat][drawn]++; } else drawn = -1;
      mustDraw = true; g.turn = seat; g.drawn = drawn;
      opts = turnOpts(g, seat, drawn);
      act = (yield { type: "turn", seat: seat, drawn: drawn, hu: opts.hu, gangs: opts.gangs, discards: opts.discards, locked: opts.locked }) || {};
      g.delta = [0, 0, 0, 0]; g.flash = "";
      if (act.hu && opts.hu) { // 自摸
        g.hand[seat][drawn]--; g.taken++; g.drawn = -1;
        g.msg = g.flash = settleHu(g, seat, drawn, -1, { zimo: true, gangHua: afterGang, haidi: !g.wall.length });
        yield { type: "ev", ev: "hu" };
        afterGang = false; seat = (seat + 1) % 4; continue;
      }
      gk = act.gang != null ? opts.gangs[act.gang] : null;
      if (gk) {
        g.drawn = -1;
        if (gk.k === "bu") {
          g.hand[seat][gk.tile]--; wins = [];
          for (i = 1; i < 4; i++) { // 抢杠胡
            s = (seat + i) % 4; m = claimOpts(g, s, gk.tile);
            if (m.hu) { a = yield { type: "claim", seat: s, tile: gk.tile, from: seat, hu: true, peng: false, gang: false, locked: m.locked, qiang: true }; if (a === "hu") wins.push(s); }
          }
          if (wins.length) {
            g.taken++; txt = wins.map(function (x) { return settleHu(g, x, gk.tile, seat, { qiangGang: true }); });
            g.msg = g.flash = txt.join("；"); yield { type: "ev", ev: "hu" };
            afterGang = false; seat = wins.length === 1 ? (wins[0] + 1) % 4 : (seat + 1) % 4; continue;
          }
          g.melds[seat].forEach(function (x) { if (x.k === "peng" && x.tile === gk.tile) x.k = "bu"; });
          g.msg = nm(g, seat) + "补杠 " + tn(gk.tile) + "（刮风）+" + payGang(g, seat, "bu", -1);
        } else {
          g.hand[seat][gk.tile] -= 4; g.melds[seat].push({ k: "an", tile: gk.tile });
          g.msg = nm(g, seat) + "暗杠（下雨）+" + payGang(g, seat, "an", -1);
        }
        yield { type: "ev", ev: "gang" };
        afterGang = true; continue;
      }
      d = opts.discards.indexOf(act.discard) >= 0 ? act.discard : opts.discards[opts.discards.length - 1];
      g.hand[seat][d]--; g.river[seat].push(d); g.last = { seat: seat, tile: d }; g.drawn = -1;
      g.msg = nm(g, seat) + "打出 " + tn(d);
      yield { type: "ev", ev: "discard" };
      claims = [];
      for (i = 1; i < 4; i++) {
        s = (seat + i) % 4; m = claimOpts(g, s, d);
        if (m.hu || m.peng || m.gang) { a = yield { type: "claim", seat: s, tile: d, from: seat, hu: m.hu, peng: m.peng, gang: m.gang, locked: m.locked }; claims.push({ s: s, a: a, m: m }); }
      }
      wins = claims.filter(function (x) { return x.a === "hu" && x.m.hu; }).map(function (x) { return x.s; });
      if (wins.length) { // 点炮，可以一炮多响
        g.river[seat].pop(); g.taken++; g.last = null;
        txt = wins.map(function (x) { return settleHu(g, x, d, seat, { gangPao: afterGang, haidi: !g.wall.length }); });
        g.msg = g.flash = txt.join("；"); yield { type: "ev", ev: "hu" };
        afterGang = false; seat = wins.length === 1 ? (wins[0] + 1) % 4 : (seat + 1) % 4; continue;
      }
      afterGang = false;
      pg = claims.filter(function (x) { return x.a === "gang" && x.m.gang; })[0] || claims.filter(function (x) { return x.a === "peng" && x.m.peng; })[0];
      if (pg) {
        g.river[seat].pop(); g.last = null;
        if (pg.a === "gang") {
          g.hand[pg.s][d] -= 3; g.melds[pg.s].push({ k: "zhi", tile: d, from: seat });
          g.msg = nm(g, pg.s) + "杠了" + nm(g, seat) + "的 " + tn(d) + "（刮风）+" + payGang(g, pg.s, "zhi", seat);
          g.turn = pg.s; yield { type: "ev", ev: "gang" };
          afterGang = true; seat = pg.s; continue;
        }
        g.hand[pg.s][d] -= 2; g.melds[pg.s].push({ k: "peng", tile: d, from: seat });
        g.msg = nm(g, pg.s) + "碰 " + tn(d); g.turn = pg.s;
        yield { type: "ev", ev: "peng" };
        seat = pg.s; mustDraw = false; continue;
      }
      seat = (seat + 1) % 4;
    }
    g.turn = -1; g.drawn = -1; g.last = null; endSettle(g); g.over = true; g.msg = "牌摸完了，这局结束";
    yield { type: "ev", ev: "end" };
  }

  // ---------- 机器人（也用来给玩家出主意、玩家胡牌后自动打） ----------
  function keep(c, t) { // 这张牌有多值得留
    var r = t % 9, v = c[t] >= 3 ? 8 : c[t] === 2 ? 5 : 0;
    if (r > 0 && c[t - 1]) v += 2.5; if (r < 8 && c[t + 1]) v += 2.5;
    if (r > 1 && c[t - 2]) v += 1; if (r < 7 && c[t + 2]) v += 1;
    return v + (r === 0 || r === 8 ? 0 : r === 1 || r === 7 ? 0.3 : 0.6);
  }
  function suitCount(c, s) { var n = 0, i; for (i = s * 9; i < s * 9 + 9; i++) n += c[i]; return n; }
  function botSwap(c) {
    var best = -1, s, n, list = [], t, k;
    for (s = 0; s < 3; s++) { n = suitCount(c, s); if (n >= 3 && (best < 0 || n < suitCount(c, best))) best = s; }
    for (t = best * 9; t < best * 9 + 9; t++) for (k = 0; k < c[t]; k++) list.push(t);
    list.sort(function (x, y) { return keep(c, x) - keep(c, y); });
    return list.slice(0, 3);
  }
  function botQue(c) {
    var best = 0, s, v = [], t;
    for (s = 0; s < 3; s++) { v[s] = suitCount(c, s) * 100; for (t = s * 9; t < s * 9 + 9; t++) if (c[t]) v[s] += keep(c, t); if (v[s] < v[best]) best = s; }
    return best;
  }
  function botDiscard(g, s, list) {
    var c = g.hand[s], q = g.que[s], best = list[0], bs = -1e9, i, t, w, sc, k;
    if (((best / 9) | 0) === q) return best;
    for (i = 0; i < list.length; i++) {
      t = list[i]; k = keep(c, t); c[t]--; w = waits(c, q); c[t]++;
      sc = w.reduce(function (n, x) { return n + 4 - c[x]; }, 0) * 100 - k;
      if (sc > bs) { bs = sc; best = t; }
    }
    return best;
  }
  function bot(g, q) {
    var c = g.hand[q.seat];
    if (q.type === "swap") return botSwap(c);
    if (q.type === "que") return botQue(c);
    if (q.type === "claim") return q.hu ? "hu" : q.gang ? "gang" : q.peng && !waits(c, g.que[q.seat]).length ? "peng" : "pass";
    if (q.hu) return { hu: true };
    if (q.gangs.length) return { gang: 0 };
    return { discard: botDiscard(g, q.seat, q.discards) };
  }
  window.AILMJ = { newGame: newGame, play: play, bot: bot, canHu: canHu, waits: waits, fanOf: fanOf, claimOpts: claimOpts, tn: tn, sum: sum, REL: NAMES };

  // ====================== 页面 ======================
  var run = 0, G = null, pend = null, sel = [], pick = -1, bound = false, DELAY = { discard: 420, peng: 650, gang: 900, hu: 1500, swap: 1800, que: 700, end: 500 };
  function ls(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, String(v)); } catch (e) { /* 存不上就算了 */ } }
  // ===== 音效（站长 2026-11-11「麻将没有声音」）：拍牌声是浏览器现场合成的；报牌用一小段录音（见下面 VOXURL）；这里出任何错都不能影响打牌 =====
  var AC = null, WOKE = false, SAYU = null, SND = { key: "" };
  // 报牌录音（站长 2026-11-12「有声音了，但是不报牌」：很多手机没有中文朗读）：31 句排在一个文件里，每句占 1.1 秒一格，
  // 顺序 = 27 张牌（一万…九万、幺鸡、二条…九条、一筒…九筒）+ 碰、杠、胡了、自摸。mj-voice-2 是四川话（站长 2026-11-12「报牌声音很生硬，有没有四川的」），由开源语音模型 CosyVoice 2（Apache 2.0，可商用）在本机生成，音色是合成声不是真人；mj-voice-1 是旧的普通话版，留着给还缓存着旧页面的人用。
  // 换录音要换文件名里的数字（文件按名字长期缓存）。
  var VOXURL = "/snd/mj-voice-2.m4a", VSLOT = 1.1, VOX = null, VBYTES = null, VTRY = 0, VBUSY = false, VSRC = null;
  function voxLoad() { // 分两步：先把文件拿下来（不用等人点屏幕），等声音设备被点醒后再解码
    try {
      if (VOX || VBUSY || VTRY >= 3 || !sndOn()) return;
      if (!VBYTES) {
        if (!window.fetch) return;
        VBUSY = true; VTRY++;
        fetch(VOXURL).then(function (r) { if (!r.ok) throw new Error("voice " + r.status); return r.arrayBuffer(); })
          .then(function (b) { VBYTES = b; VBUSY = false; VTRY = 0; voxLoad(); }, function () { VBUSY = false; });
        return;
      }
      if (!AC) return;
      VBUSY = true; VTRY++;
      var b = VBYTES, done = function (buf) { VBUSY = false; if (buf && buf.duration > VSLOT * 30) VOX = buf; }, fail = function () { VBUSY = false; }, p;
      VBYTES = null; // 解码会把这块数据用掉；失败了下次重新下载
      p = AC.decodeAudioData(b, done, fail);
      if (p && p.catch) p.catch(function () { /* 上面 fail 已经处理 */ });
    } catch (e) { VBUSY = false; }
  }
  function vox(i) { // 放第 i 句录音；放不了返回 false，外面改用手机朗读
    try {
      if (!VOX || !AC || AC.state !== "running" || !(i >= 0 && i < 31)) return false;
      var src = AC.createBufferSource(), g = AC.createGain(), now = AC.currentTime;
      if (VSRC) { try { VSRC.g.gain.setTargetAtTime(0.0001, now, 0.01); VSRC.s.stop(now + 0.06); } catch (e1) { /* 上一句已经放完 */ } } // 上一句没念完就收掉，不叠在一起
      src.buffer = VOX; g.gain.value = 1; src.connect(g); g.connect(AC.destination);
      src.start(now, i * VSLOT + 0.08, VSLOT - 0.1); // 每格开头留了 0.12 秒空白，从 0.08 秒处起播：出声快，各种手机解码差几十毫秒也切不到字
      VSRC = { s: src, g: g };
      return true;
    } catch (e) { return false; }
  }
  function sndOn() { return ls("mj:snd") !== "0"; }
  function sndWake() { // 手机要人点过一下屏幕才让出声，所以每次点击都叫醒一下
    try {
      var C = window.AudioContext || window.webkitAudioContext, b, src, u;
      if (!sndOn()) return;
      try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch (e0) { /* 老系统没有这个开关 */ } // iPhone 侧面静音键拨着也照样出声
      if (!AC && C) AC = new C();
      if (AC && AC.state !== "running") AC.resume();
      voxLoad();
      if (WOKE) return;
      WOKE = true; // 下面两步只在第一次点击时做：iPhone 要在「手指点击」的那一下里真的放过一次声、念过一次字，之后才肯自动出声
      if (AC) { b = AC.createBuffer(1, 1, 22050); src = AC.createBufferSource(); src.buffer = b; src.connect(AC.destination); src.start(0); }
      if (window.speechSynthesis && window.SpeechSynthesisUtterance) { u = new SpeechSynthesisUtterance(" "); u.volume = 0; u.lang = "zh-CN"; window.speechSynthesis.speak(u); }
    } catch (e) { /* 出不了声就算了 */ }
  }
  function tone(f, at, dur, vol, type, f2) {
    var o = AC.createOscillator(), g = AC.createGain(), t = AC.currentTime + at;
    o.type = type || "sine"; o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(AC.destination); o.start(t); o.stop(t + dur + 0.03);
  }
  function clack(at, vol) { // 牌拍在桌上的「啪」：一小段沙沙声 + 一个往下掉的短音
    var len = (AC.sampleRate * 0.07) | 0, buf = AC.createBuffer(1, len, AC.sampleRate), d = buf.getChannelData(0), i,
      src = AC.createBufferSource(), f = AC.createBiquadFilter(), g = AC.createGain();
    for (i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    src.buffer = buf; f.type = "bandpass"; f.frequency.value = 2400; f.Q.value = 0.8; g.gain.value = vol * 2; // 手机喇叭小，放大一倍
    src.connect(f); f.connect(g); g.connect(AC.destination); src.start(AC.currentTime + at);
    tone(1200, at, 0.06, vol * 0.45, "triangle", 420);
  }
  function say(w) { // 喊「碰」「杠」「胡了」：手机自带的中文朗读，没有这功能的浏览器就只有音效
    try {
      var ss = window.speechSynthesis, u;
      if (!ss || !window.SpeechSynthesisUtterance) return;
      u = SAYU = new SpeechSynthesisUtterance(w); u.lang = "zh-CN"; u.rate = 1.2; u.pitch = 1.15; u.volume = 1; // SAYU 留着这句话，免得手机没念完就把它回收了
      if (ss.speaking || ss.pending) { ss.cancel(); setTimeout(function () { try { if (SAYU === u) ss.speak(u); } catch (e) { /* 不喊也行 */ } }, 60); } // 有些手机「打断」后马上念会被吞掉，隔一小会儿再念
      else ss.speak(u);
    } catch (e) { /* 不喊也行 */ }
  }
  function tsay(t) { return t === 9 ? "幺鸡" : "一二三四五六七八九".charAt(t % 9) + SUIT[(t / 9) | 0]; } // 播报用的牌名：三万、五条、七筒，1 条叫幺鸡
  function snd(k, zimo, t) {
    try {
      if (!sndOn()) return;
      window.__mjSnd = (window.__mjSnd || 0) + 1; // 自检用：数一数响了几次
      var i = k === "tile" ? (t >= 0 ? t : -1) : k === "peng" ? 27 : k === "gang" ? 28 : k === "hu" ? (zimo ? 30 : 29) : -1, // 第几句录音
        w = i < 0 ? "" : i < 27 ? tsay(i) : ["碰", "杠", "胡了", "自摸"][i - 27];
      if (!AC) { if (w) say(w); return; }
      if (AC.state === "running") { fx(k); if (w && !vox(i)) say(w); } // 有录音放录音，没有（还没下载完 / 手机解不了）才用手机朗读
      else { if (w && !VOX) say(w); var t0 = Date.now(); AC.resume().then(function () { if (Date.now() - t0 < 600) { try { fx(k); if (w && VOX) vox(i); } catch (e) { /* 出不了声就算了 */ } } }, function () { /* 还没被点醒 */ }); } // 刚点醒还差一口气：等它醒了马上补上这一声，过期的就不补了
    } catch (e) { /* 出不了声就算了 */ }
  }
  function fx(k) {
    try {
      if (k === "tile") clack(0, 0.5);
      else if (k === "peng") { clack(0, 0.6); clack(0.1, 0.6); tone(660, 0.02, 0.22, 0.18, "triangle"); }
      else if (k === "gang") { tone(170, 0, 0.3, 0.5, "sine", 55); clack(0, 0.7); clack(0.12, 0.6); clack(0.24, 0.6); tone(880, 0.1, 0.3, 0.16, "triangle"); tone(1320, 0.2, 0.4, 0.14, "triangle"); }
      else if (k === "hu") { clack(0, 0.7); [523, 659, 784, 1047, 1319].forEach(function (f, i) { tone(f, 0.05 + i * 0.09, i === 4 ? 0.7 : 0.25, 0.2, "triangle"); }); tone(262, 0.05, 0.9, 0.16, "sine"); }
    } catch (e) { /* 出不了声就算了 */ }
  }
  function sndScan(g) { // 每次重画牌桌前，跟上一次比一比：多了胡 / 杠 / 碰 / 新打出的牌，就响对应的声音（单机、联机都走这里）
    try {
      var key = ON ? "o" + ON.room + ":" + (ON.v && ON.v.k) : "s" + run, hu = 0, gang = 0, peng = 0, last = "", s, p = SND;
      voxLoad();
      for (s = 0; s < 4; s++) {
        hu += ((g.hus || [])[s] || []).length;
        ((g.melds || [])[s] || []).forEach(function (m) { if (m.k === "peng") peng++; else gang++; });
      }
      if (g.last) last = g.last.seat + ":" + g.last.tile + ":" + ((g.river || [])[g.last.seat] || []).length;
      SND = { key: key, hu: hu, gang: gang, peng: peng, last: last };
      if (p.key !== key) return; // 新的一局、刚进房：只记下来，不响
      if (hu > p.hu) snd("hu", /自摸 /.test(g.msg || ""));
      else if (gang > p.gang) snd("gang");
      else if (peng > p.peng) snd("peng");
      else if (last && last !== p.last) snd("tile", false, g.last.tile);
    } catch (e) { /* 出不了声就算了 */ }
  }
  function beans() { var v = ls("mj:beans"); return v == null ? 10000 : Math.max(0, Number(v) || 0); }
  function n(v) { return Number(v || 0).toLocaleString("en-US"); }
  function sgn(v) { return (v > 0 ? "+" : "") + n(v); }
  function esc(v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return "&#" + c.charCodeAt(0) + ";"; }); }
  function un(s) { return G && G.names ? esc(G.names[s]) : NAMES[s]; } // 联机显示昵称，单机显示「下家 / 对家 / 上家」
  var SPR = false;
  function sprite() { // 27 张牌面只画一次，藏在页面最底下；每张牌再用 <use> 引用，重画牌桌时不用反复生成
    if (SPR) return; SPR = true;
    var B = "#1668b8", GR = "#12915a", R = "#d0312d", IV = "#fffdf3", CN = "一二三四五六七八九", FF = "'Songti SC','STSong','Noto Serif CJK SC','Source Han Serif SC',serif", h = "", k, i, a, box;
    function dot(x, y, r, c) { return '<g transform="translate(' + x + " " + y + ") scale(" + (r / 10) + ')" style="color:' + c + '"><use href="#mjd"/></g>'; }
    function bam(x, y, c, sc, rot) { return '<g transform="translate(' + x + " " + y + ")" + (rot ? " rotate(" + rot + ")" : "") + " scale(" + (sc || 1) + ')" style="color:' + c + '"><use href="#mjb"/></g>'; }
    function dotc(x, y, c, r) { return dot(x, y, r, c); }
    function grid(fn, xs, ys, c, sc) { var o = ""; ys.forEach(function (y, yi) { xs.forEach(function (x, xi) { o += fn(x, y, typeof c === "function" ? c(xi, yi) : c, sc); }); }); return o; }
    var F = [];
    for (k = 0; k < 9; k++) F.push('<text x="20" y="' + (k ? 24 : 21) + '" text-anchor="middle" font-size="24" font-weight="900" fill="#17233f" font-family="' + FF + '">' + CN.charAt(k) + '</text><text x="20" y="51" text-anchor="middle" font-size="25" font-weight="900" fill="' + R + '" font-family="' + FF + '">萬</text>');
    // 条
    F.push('<path d="M14 36Q6 42 5 50M16 39Q11 46 11 52M18 40Q17 47 18 52" fill="none" stroke="' + B + '" stroke-width="2.8" stroke-linecap="round"/><circle cx="5" cy="50" r="2.3" fill="' + R + '"/><circle cx="11" cy="52" r="2.3" fill="' + R + '"/><circle cx="18" cy="52" r="2.3" fill="' + R + '"/>' +
      '<path d="M23 41L25 49M25 49L22 51.5M25 49L28.5 51" fill="none" stroke="#e59a12" stroke-width="1.7" stroke-linecap="round"/>' +
      '<ellipse cx="19" cy="30" rx="9" ry="12.5" transform="rotate(-22 19 30)" fill="' + GR + '"/><ellipse cx="16.5" cy="32" rx="4.6" ry="8.5" transform="rotate(-22 16.5 32)" fill="#0b6b42"/><path d="M14 27Q17 32 17.5 38" fill="none" stroke="#8fe3b9" stroke-width="1.2" stroke-linecap="round"/>' +
      '<path d="M24 8L22.5 3M27 7.5L27.5 2.5M29.5 9L32.5 5" fill="none" stroke="' + B + '" stroke-width="1.5" stroke-linecap="round"/><circle cx="26.5" cy="14" r="6.3" fill="' + R + '"/><path d="M32 12.5L37.5 15.5L31.5 17.5Z" fill="#f0a81c"/><circle cx="28" cy="12.8" r="1.9" fill="#fff"/><circle cx="28.5" cy="12.8" r=".95" fill="#17233f"/>');
    F.push(bam(20, 15, GR) + bam(20, 41, GR));
    F.push(bam(20, 15, GR) + bam(11, 41, GR) + bam(29, 41, GR));
    F.push(grid(bam, [11, 29], [15, 41], GR));
    F.push(grid(bam, [9, 31], [14, 42], GR, .92) + bam(20, 28, R, .92));
    F.push(grid(bam, [9, 20, 31], [15, 41], GR));
    F.push(bam(20, 10, R, .72) + grid(bam, [9, 20, 31], [28, 45.5], GR, .72));
    F.push(bam(6, 15, GR, .9) + bam(15, 15, GR, .9, -22) + bam(25, 15, GR, .9, 22) + bam(34, 15, GR, .9) + bam(6, 41, GR, .9) + bam(15, 41, GR, .9, 22) + bam(25, 41, GR, .9, -22) + bam(34, 41, GR, .9));
    F.push(grid(bam, [9, 20, 31], [10, 28, 46], function (xi) { return xi === 1 ? R : GR; }, .72));
    // 筒
    box = '<circle cx="20" cy="28" r="16.5" fill="' + B + '"/><circle cx="20" cy="28" r="12.8" fill="' + IV + '"/><circle cx="20" cy="28" r="10.6" fill="' + R + '"/><circle cx="20" cy="28" r="6" fill="' + IV + '"/><circle cx="20" cy="28" r="3.6" fill="' + GR + '"/>';
    for (i = 0; i < 12; i++) { a = i * Math.PI / 6; box += '<circle cx="' + (20 + 14.6 * Math.cos(a)).toFixed(1) + '" cy="' + (28 + 14.6 * Math.sin(a)).toFixed(1) + '" r="1" fill="' + IV + '"/>'; }
    for (i = 0; i < 8; i++) { a = i * Math.PI / 4; box += '<circle cx="' + (20 + 8.3 * Math.cos(a)).toFixed(1) + '" cy="' + (28 + 8.3 * Math.sin(a)).toFixed(1) + '" r="1.1" fill="' + IV + '"/>'; }
    F.push(box);
    F.push(dot(20, 15, 9.5, B) + dot(20, 41, 9.5, GR));
    F.push(dot(10, 11, 7.6, B) + dot(20, 28, 7.6, R) + dot(30, 45, 7.6, GR));
    F.push(dot(11, 15, 8.4, B) + dot(29, 15, 8.4, GR) + dot(11, 41, 8.4, GR) + dot(29, 41, 8.4, B));
    F.push(dot(10, 12, 6.8, B) + dot(30, 12, 6.8, GR) + dot(20, 28, 6.8, R) + dot(10, 44, 6.8, GR) + dot(30, 44, 6.8, B));
    F.push(grid(dotc, [11, 29], [10], GR, 7.2) + grid(dotc, [11, 29], [29, 46], R, 7.2));
    F.push(dot(9, 7, 4.8, GR) + dot(20, 12, 4.8, GR) + dot(31, 17, 4.8, GR) + dot(11, 32, 6.6, R) + dot(29, 32, 6.6, R) + dot(11, 47.5, 6.6, R) + dot(29, 47.5, 6.6, R));
    F.push(grid(dotc, [11, 29], [8, 21.3, 34.7, 48], B, 6));
    F.push(grid(dotc, [8.5, 20, 31.5], [10, 28, 46], function (xi, yi) { return [GR, R, B][yi]; }, 5.6));
    for (k = 0; k < 27; k++) h += '<symbol id="mjf' + k + '" viewBox="0 0 40 56">' + F[k] + "</symbol>";
    var d = document.createElement("div");
    d.id = "mj-sprite"; d.setAttribute("aria-hidden", "true"); d.style.cssText = "position:absolute;width:0;height:0;overflow:hidden";
    d.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0"><defs>' +
      '<g id="mjd"><circle r="10" fill="currentColor"/><circle r="6.9" fill="none" stroke="' + IV + '" stroke-width="1.7"/><circle r="3.5" fill="' + IV + '"/><circle r="1.7" fill="currentColor"/></g>' +
      '<g id="mjb"><rect x="-2.6" y="-9" width="5.2" height="18" rx="2.2" fill="currentColor"/><rect x="-3.5" y="-9.6" width="7" height="2.7" rx="1.35" fill="currentColor"/><rect x="-3.5" y="-1.35" width="7" height="2.7" rx="1.35" fill="currentColor"/><rect x="-3.5" y="6.9" width="7" height="2.7" rx="1.35" fill="currentColor"/><rect x="-1" y="-6.1" width="1.3" height="3.9" rx=".65" fill="#fff" opacity=".55"/><rect x="-1" y="2.2" width="1.3" height="3.9" rx=".65" fill="#fff" opacity=".55"/></g>' +
      "</defs>" + h + "</svg>";
    document.body.appendChild(d);
  }
  function tile(t, cls, attr) {
    if (t < 0) return '<i class="mj-t mj-bk' + (cls || "") + '"></i>';
    try { sprite(); } catch (e) { /* 画不出图案就退回数字 */ return '<i class="mj-t mj-s' + ((t / 9) | 0) + (cls || "") + '"' + (attr || "") + "><b>" + (t % 9 + 1) + "</b><em>" + SUIT[(t / 9) | 0] + "</em></i>"; }
    return '<i class="mj-t mj-s' + ((t / 9) | 0) + (cls || "") + '"' + (attr || "") + ' title="' + (t % 9 + 1) + SUIT[(t / 9) | 0] + '"><svg viewBox="0 0 40 56"><use href="#mjf' + t + '"/></svg></i>';
  }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function lobby() {
    run++; G = null; pend = null; ON = null; BUY = null;
    var b = beans(), base = Number(ls("mj:base")) || 100;
    A.app.innerHTML = '<section class="card mj" id="mj-root"><h1 class="mj-hero"><span class="mj-fan">' + tile(0) + tile(9) + tile(18) + '</span><span class="mj-logo">血流成河</span><span class="mj-sub2">四川麻将</span><small class="mj-tag">试玩版</small></h1>' +
      '<p class="sub">四川麻将，你一个人对三个机器人。胡了不下桌，一局能胡好多次。</p>' +
      '<div class="mj-bean"><span>我的欢乐豆</span><b>' + n(b) + "</b>" + (b < 2000 ? '<button type="button" class="ghost" data-act="refill">免费领 10,000 豆</button>' : "") + "</div>" +
      '<p class="mj-lb">选底分（底分越大，输赢越大）</p><div class="mj-bases">' + [50, 100, 500, 1000].map(function (x) { return '<button type="button" class="' + (x === base ? "on" : "") + '" data-base="' + x + '">' + n(x) + "</button>"; }).join("") + "</div>" +
      '<button type="button" class="mj-start" data-act="start">开一局</button>' +
      '<p class="mj-warn">⚠️ 欢乐豆只是游戏里的记分，只存在你这台手机上：不能提现、不能转赠、不能兑换任何东西。现在是试玩，不收费。</p></section>' + onCard() +
      '<section class="card mj"><h2>怎么玩</h2><ol class="mj-rules">' +
      "<li><b>牌</b>：只有万、条、筒，一共 108 张。不能吃，可以碰、可以杠。</li>" +
      "<li><b>换三张</b>：开局先挑 3 张同一花色的牌，和别人交换。</li>" +
      "<li><b>定缺</b>：选一门不要的花色。这门牌必须先打完，才能胡。</li>" +
      "<li><b>血流成河</b>：胡了不下桌。手牌锁住继续摸，摸到或别人打出你要的牌，就再胡一次，直到牌摸完。</li>" +
      "<li><b>算分</b>：底分 × 2 的「番」次方，6 番封顶（64 倍）。自摸三家都给，点炮谁打的谁给。</li>" +
      "<li><b>番</b>：平胡 0 番；对对胡 1 番；七对、金钩钓、清一色各 2 番；手里每有 4 张一样的（根）加 1 番；自摸、杠上开花、杠上炮、抢杠胡、海底各加 1 番。</li>" +
      "<li><b>杠</b>：暗杠三家各给 2 倍底分；补杠三家各给 1 倍；杠别人打的牌，他给 2 倍。</li>" +
      "<li><b>牌摸完时</b>：缺的那门没打完（花猪）赔每人 16 倍；没胡过又没听牌的，要赔给听牌的人，杠来的豆也退回去。</li></ol></section>";
    loadCards();
  }

  function melds(s) {
    var g = G;
    return g.melds[s].map(function (m) { var k = m.k === "peng" ? 3 : 4, h = "", i; for (i = 0; i < k; i++) h += tile(m.tile, " sm"); return '<span class="mj-meld' + (m.k === "an" ? " an" : "") + '">' + h + "</span>"; }).join("") +
      (g.hus[s].length ? '<span class="mj-meld hu"><u>胡</u>' + g.hus[s].map(function (h) { return tile(h.tile, " sm"); }).join("") + "</span>" : "");
  }
  function head(s) {
    var g = G, d = g.delta[s], st = ON && ON.v && ON.v.seats[s];
    return '<div class="mj-oh"><b>' + un(s) + (g.dealer === s ? "<sup>庄</sup>" : "") + "</b>" + (st && !st.bot && (st.off || st.auto) ? '<span class="mj-cnt">' + (st.off ? "离线" : "托管") + "</span>" : "") + (g.que[s] >= 0 ? '<span class="mj-que mj-s' + g.que[s] + '">缺' + SUIT[g.que[s]] + "</span>" : "") +
      (g.hus[s].length ? '<span class="mj-hun">胡×' + g.hus[s].length + "</span>" : "") + (s ? '<span class="mj-cnt">' + (g.cnt ? g.cnt[s] : sum(g.hand[s])) + " 张</span>" : "") +
      '<span class="mj-sc' + (g.score[s] < 0 ? " neg" : g.score[s] > 0 ? " pos" : "") + '">' + sgn(g.score[s]) + "</span>" + (d ? '<span class="mj-fl ' + (d > 0 ? "up" : "dn") + '">' + sgn(d) + "</span>" : "") + "</div>";
  }
  function seat(s, pos) { return '<div class="mj-opp mj-p-' + pos + (G.turn === s ? " on" : "") + '">' + head(s) + '<div class="mj-row">' + melds(s) + "</div></div>"; }
  function river(s, cls) {
    var g = G, r = g.river[s];
    return '<div class="mj-river' + (cls || "") + '">' + r.map(function (t, i) { return tile(t, " sm" + (g.last && g.last.seat === s && i === r.length - 1 ? " last" : "")); }).join("") + "</div>";
  }
  function myList() { // 我的手牌：按花色点数排，缺的那门放最后；刚摸的那张单独放最右
    var g = G, c = g.hand[0].slice(), q = g.que[0], out = [], t, k, dr = g.turn === 0 ? g.drawn : -1;
    if (dr >= 0 && c[dr] > 0) c[dr]--; else dr = -1;
    for (t = 0; t < 27; t++) if (((t / 9) | 0) !== q) for (k = 0; k < c[t]; k++) out.push(t);
    if (q >= 0) for (t = q * 9; t < q * 9 + 9; t++) for (k = 0; k < c[t]; k++) out.push(t);
    if (dr >= 0) out.push(dr);
    return { list: out, drawn: dr };
  }
  function acts() { // 现在要我拿什么主意
    var g = G, q = pend && pend.req, h = "", tip = "", w, c;
    if (!q) {
      if (ON && ON.v.auto) { tip = "机器人正在替你打（两次没在时间内出牌，就会自动托管）。"; h = '<button type="button" class="pri" data-act="back">取消托管，我自己打</button>'; }
      else if (g.hus[0].length) { w = waits(g.hand[0], g.que[0]); tip = "你已经胡了，手牌锁住自动打。还在等：" + w.map(function (t) { return tile(t, " sm"); }).join(""); }
      else if (ON && (ON.v.wait || (ON.v.q && ON.v.q.qid === doneQid))) tip = "好了，等其他人…";
      else tip = g.turn > 0 ? "等" + un(g.turn) + "出牌…" : "";
    } else if (q.type === "swap") {
      tip = "换三张：挑 3 张同一花色的牌换出去。已经帮你挑好了，想改就点牌。";
      h = '<button type="button" class="pri" data-act="swap"' + (sel.length === 3 ? "" : " disabled") + ">换这三张</button>";
    } else if (q.type === "que") {
      c = botQue(g.hand[0]); tip = "定缺：选一门不要的花色，这门牌要先打完才能胡。";
      h = [0, 1, 2].map(function (s) { return '<button type="button" class="' + (s === c ? "pri" : "") + '" data-act="que' + s + '">缺' + SUIT[s] + (s === c ? "（推荐）" : "") + "</button>"; }).join("");
    } else if (q.type === "turn") {
      if (q.hu) h += '<button type="button" class="hu" data-act="zimo">自摸，胡！</button>';
      q.gangs.forEach(function (x, i) { h += '<button type="button" class="pri" data-act="gang' + i + '">杠 ' + tn(x.tile) + "</button>"; });
      if (pick >= 0) { c = g.hand[0].slice(); c[myList().list[pick]]--; w = waits(c, g.que[0]); tip = w.length ? "打这张后听：" + w.map(function (t) { return tile(t, " sm"); }).join("") + " 再点一下打出" : "再点一下打出"; }
      else tip = ((q.discards[0] / 9) | 0) === g.que[0] ? "轮到你：先把缺的那门（灰色的牌）打完。点一下选牌，再点一下打出。" : "轮到你：点一下选牌，再点一下打出。";
    } else {
      tip = un(q.from) + (q.qiang ? "要补杠 " : "打出 ") + tile(q.tile, " sm") + " 你要不要？";
      if (q.hu) h += '<button type="button" class="hu" data-act="hu">胡！</button>';
      if (q.gang) h += '<button type="button" class="pri" data-act="cgang">杠</button>';
      if (q.peng) h += '<button type="button" class="pri" data-act="peng">碰</button>';
      h += '<button type="button" data-act="pass">过</button>';
    }
    return '<div class="mj-acts">' + h + '</div><p class="mj-tip">' + tip + "</p>";
  }
  function paint() {
    var g = G, root = document.getElementById("mj-root"), q = pend && pend.req, can = q && q.type === "turn" ? q.discards : null, ml, hand;
    if (!g || !root) return;
    sndScan(g);
    ml = myList();
    hand = ml.list.map(function (t, i) {
      var isNew = ml.drawn >= 0 && i === ml.list.length - 1;
      return tile(t, (isNew ? " new" : "") + (sel.indexOf(i) >= 0 || pick === i ? " up" : "") + (((t / 9) | 0) === g.que[0] ? " q" : "") + (can && can.indexOf(t) < 0 ? " dim" : ""), ' data-t="' + t + '" data-i="' + i + '"');
    }).join("");
    root.innerHTML = '<div class="mj-top">' + (ON ? "<span>第 <b>" + ON.v.k + "/" + ON.v.n + "</b> 局</span><span>房 <b>" + esc(ON.v.code) + "</b></span><span>剩 <b>" + g.wall.length + '</b></span><span class="mj-cd" id="mj-cd"></span>' : "<span>底分 <b>" + n(g.base) + "</b></span><span>还剩 <b>" + g.wall.length + "</b> 张</span>") + '<button type="button" class="mj-quit mj-snd" data-act="snd" aria-label="声音开关">' + (sndOn() ? "🔊" : "🔇") + '</button><button type="button" class="mj-quit" data-act="quit">退出</button></div>' +
      '<div class="mj-table">' + seat(2, "top") + seat(3, "left") + // 四家围一桌（站长 2026-11-12 发来别家麻将截图）：对家在上、上家在左、下家在右，打出的牌都放到中间，正中是东南西北转盘
      '<div class="mj-mid">' + river(2, " mj-rv-t") + river(3, " mj-rv-l") +
      '<div class="mj-cp">' + [[2, "t"], [3, "l"], [1, "r"], [0, "b"]].map(function (x) { return '<i class="mj-w mj-w' + x[1] + (g.turn === x[0] ? " on" : "") + '">' + "东南西北".charAt((x[0] - (g.dealer || 0) + 4) % 4) + "</i>"; }).join("") + "<b>" + g.wall.length + "</b><small>剩余</small></div>" + // 庄家是东，按出牌顺序往下数：南、西、北；轮到谁谁的字亮
      river(1, " mj-rv-r") + river(0, " mj-rv-b") + "</div>" + seat(1, "right") + "</div>" +
      '<div class="mj-msg' + (g.flash ? " big" : "") + '">' + esc(g.msg || "发牌中…") + "</div>" +
      '<div class="mj-me' + (g.turn === 0 ? " on" : "") + '">' + head(0) + '<div class="mj-row">' + melds(0) + '</div><div class="mj-hand">' + hand + "</div>" + acts() + "</div>";
    if (ON) tick();
  }
  function finish() {
    var g = G, me = g.score[0], b = Math.max(0, beans() + me), root = document.getElementById("mj-root");
    lsSet("mj:beans", b); G = null; pend = null;
    if (!root) return;
    root.className = "card mj";
    root.innerHTML = "<h1>这局结束</h1>" + '<div class="mj-res ' + (me >= 0 ? "pos" : "neg") + '"><span>你这局</span><b>' + sgn(me) + ' 豆</b><small>现在有 ' + n(b) + " 豆</small></div>" +
      '<table class="mj-tbl"><tr><th>谁</th><th>胡了几次</th><th>输赢</th></tr>' + [0, 1, 2, 3].map(function (s) { return "<tr><td>" + NAMES[s] + "</td><td>" + g.hus[s].length + '</td><td class="' + (g.score[s] >= 0 ? "pos" : "neg") + '">' + sgn(g.score[s]) + "</td></tr>"; }).join("") + "</table>" +
      (g.hus[0].length ? '<p class="mj-lb">你胡的牌</p><ul class="mj-list">' + g.hus[0].map(function (h) { return "<li>" + tile(h.tile, " sm") + " " + h.names.join(" ") + "，" + h.fan + " 番 <b>+" + n(h.got) + "</b></li>"; }).join("") + "</ul>" : '<p class="mj-lb">这局你没胡到，再来一局。</p>') +
      (g.endNotes.length ? '<p class="mj-lb">牌摸完时的结算</p><ul class="mj-list">' + g.endNotes.map(function (x) { return "<li>" + x + "</li>"; }).join("") + "</ul>" : "") +
      '<button type="button" class="mj-start" data-act="start">再来一局</button><button type="button" class="ghost mj-back" data-act="lobby">回大厅</button>' +
      '<p class="mj-warn">欢乐豆只是记分，不能提现、不能转赠、不能兑换任何东西。</p>';
  }
  function preSwap() { var want = botSwap(G.hand[0]), l = myList().list, used = {}; sel = []; want.forEach(function (t) { var i = l.indexOf(t); while (used[i]) i = l.indexOf(t, i + 1); used[i] = 1; sel.push(i); }); } // 换三张：先帮你挑好
  function start() {
    var on = document.getElementById("mj-on"); if (on) on.parentNode.removeChild(on); // 单机开打：把联机那一块先收起来
    ON = null; BUY = null;
    var base = Number(ls("mj:base")) || 100, my = ++run, g = G = newGame({ base: base, dealer: (Math.random() * 4) | 0 }), it = play(g), r;
    pend = null; sel = []; pick = -1;
    function alive() { return my === run && !!document.getElementById("mj-root"); }
    function ask(q) { return new Promise(function (res) { pend = { req: q, res: res }; pick = -1; sel = []; if (q.type === "swap") preSwap(); paint(); }); }
    function loop() {
      if (!alive()) return;
      if (r.done) { finish(); return; }
      var q = r.value, p, ans;
      if (q.type === "ev") { paint(); p = sleep((q.ev === "discard" && sndOn() && (VOX || window.speechSynthesis) ? 850 : DELAY[q.ev]) || 400); /* 开着声音时电脑出牌放慢一点，等牌名念完 */ }
      else if (q.seat === 0 && !q.locked) p = ask(q);
      else {
        ans = bot(g, q);
        if (q.type === "turn" || (q.type === "claim" && ans !== "pass")) { paint(); p = sleep(q.seat === 0 ? 650 : 480).then(function () { return ans; }); }
        else p = Promise.resolve(ans);
      }
      p.then(function (v) { if (!alive()) return; pend = null; sel = []; pick = -1; r = it.next(v); loop(); }).catch(fail);
    }
    function fail(e) { if (!alive()) return; G = null; pend = null; var root = document.getElementById("mj-root"); if (root) root.className = "card mj"; if (root) root.innerHTML = '<h1>这局出了点问题</h1><p class="sub">这局不算，豆子没有变化。</p><button type="button" class="mj-start" data-act="lobby">回大厅</button>'; if (window.console) console.error("mj", e); }
    document.getElementById("mj-root").className = "card mj mj-tb";
    try { r = it.next(); loop(); } catch (e) { fail(e); }
  }
  function answer(v) { var p = pend; if (!p) return; pend = null; p.res(v); }
  function onClick(e) {
    if (!document.getElementById("mj-root") || !e.target.closest) return;
    var el = e.target.closest("[data-act],[data-base],[data-t],[data-n],[data-tk]"), a, q, i, t, l;
    if (!el || !el.closest(".mj")) return;
    sndWake();
    try {
      if (el.getAttribute("data-base")) { lsSet("mj:base", el.getAttribute("data-base")); nameNow(); lobby(); return; }
      if (el.getAttribute("data-n") || el.getAttribute("data-tk")) { if (BUY && !BUY.busy) { if (el.getAttribute("data-n")) BUY.n = Number(el.getAttribute("data-n")); else BUY.tk = el.getAttribute("data-tk"); buyQuote(); } return; } // 买房卡：选张数、选币
      a = el.getAttribute("data-act"); q = pend && pend.req;
      if (a === "start") { if (!document.querySelector("#mj-root .mj-top")) { if (beans() <= 0) lsSet("mj:beans", 10000); start(); } return; }
      if (a === "refill") { lsSet("mj:beans", 10000); lobby(); return; }
      if (a === "snd") { lsSet("mj:snd", sndOn() ? "0" : "1"); if (sndOn()) { sndWake(); snd("tile"); say("声音已开"); } else { try { window.speechSynthesis.cancel(); } catch (e2) { /* 没有朗读功能 */ } } paint(); return; }
      if (onAct(a, el)) return; // 联机的按钮
      if (a === "lobby" || a === "quit") { lobby(); return; }
      if (!q) return;
      if (a === "swap") { if (sel.length === 3) { l = myList().list; answer(sel.map(function (x) { return l[x]; })); } return; }
      if (a && a.indexOf("que") === 0) { answer(Number(a.slice(3))); return; }
      if (a === "zimo") { answer({ hu: true }); return; }
      if (a && a.indexOf("gang") === 0) { answer({ gang: Number(a.slice(4)) }); return; }
      if (a === "hu" || a === "peng" || a === "pass") { answer(a); return; }
      if (a === "cgang") { answer("gang"); return; }
      if (el.getAttribute("data-t") == null) return;
      i = Number(el.getAttribute("data-i")); t = Number(el.getAttribute("data-t"));
      if (q.type === "swap") {
        l = myList().list;
        if (sel.indexOf(i) >= 0) sel.splice(sel.indexOf(i), 1);
        else if (sel.length && ((l[sel[0]] / 9) | 0) !== ((t / 9) | 0)) sel = [i];
        else if (sel.length < 3) sel.push(i);
        paint();
      } else if (q.type === "turn") {
        if (q.discards.indexOf(t) < 0) return;
        if (pick === i) answer({ discard: t }); else { pick = i; paint(); }
      }
    } catch (err) { if (window.console) console.error("mj", err); }
  }
  // ====================== 联机：房卡 + 真人房间（服务器在香港机 hk/mj/server.mjs） ======================
  // 房卡 = 开房间的固定服务费，钱直接进收入钱包。收款地址和三种币的合约地址在这里写死，服务器给的报价对不上就不付款。
  var MJAPI = "https://ailgnsotc.cc/mj/api", PAYTO = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6",
    TOK = { dai: "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14", ailgns: "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb", lgns: "0x4d1d808a081fdac440703b3765fc61f8028c06b8" },
    TKN = { dai: "DAI", ailgns: "AiLGNS", lgns: "LGNS" }, ON = null, BUY = null, CARDS = null, SID = "", doneQid = 0, cdTimer = 0, busy = false;
  function u256(v) { return BigInt(v).toString(16).padStart(64, "0"); }
  function utf8hex(str) { var b = unescape(encodeURIComponent(str)), h = "0x", i; for (i = 0; i < b.length; i++) h += b.charCodeAt(i).toString(16).padStart(2, "0"); return h; }
  function api(o) {
    function net() { var e = new Error("连不上麻将服务器，请检查网络，过一会儿再试。"); e.net = true; throw e; }
    var ac = window.AbortController ? new AbortController() : null, tm = ac && setTimeout(function () { ac.abort(); }, 35000); // 手机切网络时请求会一直挂着，35 秒没回音就当断了重连
    return fetch(MJAPI, { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify(o), signal: ac ? ac.signal : undefined }).then(function (r) { return r.json(); })
      .then(function (j) { clearTimeout(tm); return j; }, function () { clearTimeout(tm); net(); })
      .then(function (j) { if (!j || j.err) { var e = new Error((j && j.err) || "服务器开小差了，稍后再试"); e.srv = true; throw e; } return j; });
  }
  function sid() { // 这台手机在牌桌上的身份：随机的一串，只存在本机，和钱包没关系
    var v = SID || ls("mj:sid") || "", a, i;
    if (!/^[0-9a-f]{32}$/.test(v)) { a = new Uint8Array(16); crypto.getRandomValues(a); v = ""; for (i = 0; i < 16; i++) v += (a[i] + 256).toString(16).slice(1); lsSet("mj:sid", v); }
    SID = v; return v;
  }
  function nameNow() { var el = document.getElementById("mj-name"); if (el) lsSet("mj:name", el.value.trim().slice(0, 8)); return ls("mj:name") || ""; }
  function note(t) { var el = document.getElementById("mj-say"); if (ON) ON.say = t || ""; if (el) el.textContent = t || ""; }
  function setCards(v) { CARDS = v; var el = document.getElementById("mj-cards"); if (el) el.textContent = n(v) + " 张"; }
  function onCard() {
    var room = ls("mj:room");
    return '<section class="card mj" id="mj-on"><h2>🧑‍🤝‍🧑 和朋友开房（真人联机）</h2>' +
      '<p class="sub">开一个房间，把房号发给朋友，4 个人一起打。人不够可以加机器人。</p>' +
      (room ? '<button type="button" class="mj-start" id="mj-rejoin" data-act="rejoin">回到牌局（房号 ' + esc(room) + "）</button>" : "") +
      '<div class="mj-bean"><span>我的房卡</span><b id="mj-cards">' + (CARDS == null ? "—" : n(CARDS) + " 张") + '</b><button type="button" class="ghost" data-act="buy">买房卡</button></div><div id="mj-buy"></div>' +
      '<p class="mj-lb">我的昵称（桌上别人看到的名字）</p><input class="mj-in" id="mj-name" maxlength="8" placeholder="最多 8 个字，不填就随机起一个" value="' + esc(ls("mj:name") || "") + '">' +
      '<div class="mj-two"><button type="button" class="pri" data-act="mk8">开房间 · 8 局<small>用 1 张房卡</small></button><button type="button" data-act="mk16">开房间 · 16 局<small>用 2 张房卡</small></button></div>' +
      '<p class="mj-lb">朋友开好了？输入房号加入（不用房卡，也不用钱包）</p><div class="mj-join"><input class="mj-in" id="mj-code" inputmode="numeric" maxlength="6" placeholder="6 位房号"><button type="button" data-act="join">加入</button></div>' +
      '<p class="mj-say" id="mj-say"></p>' +
      '<p class="mj-warn">⚠️ 房卡是开房间的服务费，1 张 = 1 DAI，可以用 DAI、AiLGNS 或 LGNS 付。房卡在按「开始」的时候才扣；买了不退、不能转给别人、不能换回钱。桌上的积分只是这一桌的记分，打完就清零：不能提现、不能转赠、不能兑换任何东西。</p></section>';
  }
  function loadCards() { // 大厅打开时：查房卡；上次付了款但没记上账的，自动补记
    var a = ls("mj:addr"), tx = ls("mj:tx");
    if (a) api({ act: "cards", addr: a }).then(function (j) { setCards(j.cards); }, function () { /* 查不到就先不显示 */ });
    if (tx && !(BUY && BUY.busy)) api({ act: "buy", tx: tx }).then(function (j) { lsSet("mj:tx", ""); setCards(j.cards); if (j.n) note("上次付的款已经记上了，到账 " + j.n + " 张房卡。"); }, function (e) { if (e.srv && !/查不到/.test(e.message)) lsSet("mj:tx", ""); });
  }

  // ---------- 买房卡 ----------
  function buyDraw() {
    var el = document.getElementById("mj-buy"), b = BUY;
    if (!el) return;
    if (!b) { el.innerHTML = ""; return; }
    el.innerHTML = '<div class="mj-buy"><p class="mj-lb">买几张</p><div class="mj-bases">' + [1, 5, 10].map(function (x) { return '<button type="button" class="' + (x === b.n ? "on" : "") + '" data-n="' + x + '">' + x + " 张</button>"; }).join("") + "</div>" +
      '<p class="mj-lb">用什么付</p><div class="mj-bases">' + ["dai", "ailgns", "lgns"].map(function (k) { return '<button type="button" class="' + (k === b.tk ? "on" : "") + '" data-tk="' + k + '">' + TKN[k] + "</button>"; }).join("") + "</div>" +
      '<div class="mj-res"><span>要付</span><b>' + (b.q ? esc(b.q.show) + " " + TKN[b.tk] : b.err ? "—" : "正在算…") + "</b><small>" + b.n + " 张房卡 = " + b.n + " DAI" + (b.tk === "dai" ? "" : b.tk === "lgns" ? "，LGNS 按池子价的一半折算（和本站其他地方一样）" : "，按现在的价格折算") + "</small></div>" +
      '<p class="mj-say">' + esc(b.err || "") + "</p>" +
      '<button type="button" class="mj-start" data-act="pay"' + (b.q && !b.busy ? "" : " disabled") + ">" + esc(b.busy || "去钱包付款") + '</button><button type="button" class="ghost mj-back" data-act="buyx">先不买</button></div>';
  }
  function buyQuote() {
    var b = BUY, my;
    if (!b) return;
    b.q = null; b.err = ""; my = b.seq = (b.seq || 0) + 1; buyDraw();
    api({ act: "quote", n: b.n, tk: b.tk }).then(function (q) { if (BUY === b && b.seq === my) { b.q = q; buyDraw(); } }, function (e) { if (BUY === b && b.seq === my) { b.err = e.message; buyDraw(); } });
  }
  function confirmTx(tx, left) { // 链上确认后服务器还要几秒才查得到，多试几次
    return api({ act: "buy", tx: tx }).then(null, function (e) { if (left > 0 && (e.net || /查不到/.test(e.message))) return sleep(3000).then(function () { return confirmTx(tx, left - 1); }); throw e; });
  }
  function payCards() {
    var b = BUY, W = A.wallet, eth, me, q, data, sent = false;
    if (!b || !b.q || b.busy) return;
    function st(t) { b.busy = t; b.err = ""; if (BUY === b) buyDraw(); }
    st("正在打开钱包…");
    A.wallets.choose().then(function (p) { eth = p; return A.wallets.ask(eth, { method: "eth_requestAccounts" }); })
      .then(function (acc) { me = String(acc[0]).toLowerCase(); st("正在切换到 Anubis 链…"); return W.switchTo(eth, "anubis"); })
      .then(function () { st("正在核对价格…"); return api({ act: "quote", n: b.n, tk: b.tk }); })
      .then(function (x) {
        q = x;
        if (String(q.payTo).toLowerCase() !== PAYTO || String(q.token).toLowerCase() !== TOK[b.tk] || !/^[0-9a-f]{30}$/.test(q.tag) || !/^[1-9]\d*$/.test(q.amount) || (b.tk === "dai" && q.amount !== String(b.n) + "000000000000000000")) throw new Error("报价核对不上，为了安全先不付款。请提交工单告诉技术人员。");
        b.q = q; data = "0xa9059cbb" + A.pad(q.payTo) + u256(q.amount) + q.tag;
        return W.rpcOn("anubis", "eth_call", [{ from: me, to: q.token, data: data }, "latest"]).then(null, function () { throw new Error("钱包里的 " + TKN[b.tk] + " 不够（要 " + q.show + "），或者没有 DAI 付 Gas。可以换一种币付。"); });
      })
      .then(function () { st("请在钱包里确认：付 " + q.show + " " + TKN[b.tk]); return A.wallets.ask(eth, { method: "eth_sendTransaction", params: [{ from: me, to: q.token, data: data }] }); })
      .then(function (tx) {
        sent = true; lsSet("mj:tx", tx); lsSet("mj:addr", me);
        if ((ls("mj:tok") || "").split(".")[0] !== me) lsSet("mj:tok", ""); // 换了钱包付款：开房间时重新签名，用这个钱包的房卡
        st("已付款，等链上确认…");
        return W.waitOn("anubis", tx).then(function () {
          try { fetch("/api/agg", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "record", type: "card", game: "mj", cards: b.n, tx: tx }) }).catch(function () {}); } catch (e) {}
          st("正在记账…"); return confirmTx(tx, 8);
        });
      })
      .then(function (j) { lsSet("mj:tx", ""); BUY = null; buyDraw(); setCards(j.cards); note(j.n ? "买好了，到账 " + j.n + " 张房卡。" : "这笔付款之前已经记过账了。"); })
      .then(null, function (e) {
        b.busy = ""; b.err = sent ? "付款已经发出，但还没记上账。不用再付一次：过一会儿回到这个页面会自动补记；一直没到就提交工单。" : W.error(e);
        if (BUY === b) buyDraw();
      });
  }

  // ---------- 登录（只有开房间要）：钱包签一句话，证明房卡是你的；不花钱 ----------
  function token() { var t = ls("mj:tok") || "", p = t.split("."); return p.length === 3 && Number(p[1]) > Date.now() / 1000 + 3600 ? t : ""; }
  function login() {
    var t = token(), eth, me, ts;
    if (t) return Promise.resolve(t);
    return A.wallets.choose().then(function (p) { eth = p; return A.wallets.ask(eth, { method: "eth_requestAccounts" }); })
      .then(function (acc) { me = String(acc[0]).toLowerCase(); ts = Math.floor(Date.now() / 1000); return A.wallets.ask(eth, { method: "personal_sign", params: [utf8hex("AiLGNS 麻将登录\n钱包: " + me + "\n时间: " + ts), me] }); })
      .then(function (sig) { return api({ act: "login", addr: me, ts: ts, sig: sig }); })
      .then(function (j) { lsSet("mj:tok", j.token); lsSet("mj:addr", j.addr); setCards(j.cards); return j.token; });
  }
  function make(rounds) {
    if (busy) return;
    busy = true; var name = nameNow();
    note(token() ? "正在开房间…" : "请在钱包里签个名，证明这是你的钱包（不花钱）…");
    login().then(function (t) { return api({ act: "create", token: t, sid: sid(), name: name, rounds: rounds }); })
      .then(function (j) { busy = false; CARDS = j.cards; enter(j.room); }, function (e) {
        busy = false; var m = A.wallet.error(e);
        if (e && e.srv && /登录|签名/.test(m)) lsSet("mj:tok", "");
        note(m);
        if (e && e.srv && /房卡不够/.test(m) && !BUY) { BUY = { n: 1, tk: "dai" }; buyQuote(); }
      });
  }
  function join(code) {
    code = String(code || "").replace(/\D/g, "");
    if (code.length !== 6) { note("房号是 6 位数字，问开房间的朋友要。"); return; }
    if (busy) return;
    busy = true; note("正在进房间…");
    api({ act: "join", room: code, sid: sid(), name: nameNow() }).then(function () { busy = false; enter(code); }, function (e) {
      busy = false; note(e.message);
      if (e.srv && ls("mj:room") === code) { lsSet("mj:room", ""); var bn = document.getElementById("mj-rejoin"); if (bn) bn.parentNode.removeChild(bn); }
    });
  }

  // ---------- 房间：一直问服务器「有没有新情况」，有就重画 ----------
  function enter(code) {
    run++; G = null; pend = null; sel = []; pick = -1; BUY = null; doneQid = 0;
    ON = { room: code, ver: 0, v: null, at: 0, fail: 0, say: "" };
    lsSet("mj:room", code);
    A.app.innerHTML = '<section class="card mj" id="mj-root"><p class="sub">正在进房间…</p></section>';
    if (!cdTimer) cdTimer = setInterval(tick, 500);
    pollLoop(ON);
  }
  function pollLoop(o) {
    var t0 = Date.now();
    if (ON !== o) return;
    if (!document.getElementById("mj-root")) { ON = null; return; } // 去了别的页面：停下，回来时大厅有「回到牌局」
    api({ act: "poll", room: o.room, sid: sid(), ver: o.ver }).then(function (v) {
      if (ON !== o) return;
      o.fail = 0;
      if (v.st) { o.ver = v.ver; o.v = v; o.at = Date.now(); show(); if (v.st === "done") { lsSet("mj:room", ""); return; } } // 打完了：不用再问
      if (!v.st && Date.now() - t0 < 1500) setTimeout(function () { pollLoop(o); }, 1500); // 同一个人开了两个页面会互相顶，慢一点问
      else pollLoop(o);
    }, function (e) {
      if (ON !== o) return;
      if (e.srv) { ON = null; lsSet("mj:room", ""); lobby(); note(e.message); return; } // 房间没了、被请出去了
      if (++o.fail === 3 && o.v && o.v.st === "wait") note("网络不太好，正在重连…");
      setTimeout(function () { pollLoop(o); }, 2000);
    });
  }
  function cmd(act, extra) { var o = ON, b = { act: act, room: o.room, sid: sid() }, k; for (k in extra || {}) b[k] = extra[k]; return api(b).then(null, function (e) { if (ON === o) note(e.message); }); }
  function sendAct(v) { // 我拿好主意了：告诉服务器
    var o = ON, q = o && o.v && o.v.q;
    if (!q) return;
    doneQid = q.qid; sel = []; pick = -1; paint();
    api({ act: "act", room: o.room, sid: sid(), qid: q.qid, v: v }).then(null, function (e) {
      if (ON !== o || !e.net || !o.v.q || o.v.q.qid !== q.qid) return;
      doneQid = 0; pend = { req: o.v.q, res: sendAct }; if (q.type === "swap") preSwap(); paint(); // 没发出去：让我再点一次
    });
  }
  function tick() { // 倒计时
    var o = ON, v = o && o.v, el = document.getElementById("mj-cd"), ms, s;
    if (!o) { clearInterval(cdTimer); cdTimer = 0; return; }
    if (!el || !v) return;
    if (o.fail >= 2) { el.textContent = "📶 网络不好，重连中…"; el.className = "mj-cd hot"; return; }
    ms = v.st === "between" ? v.left : v.st === "play" && v.q && v.q.qid !== doneQid ? v.q.left : -1;
    if (ms < 0) { el.textContent = ""; return; }
    s = Math.max(0, Math.ceil((ms - (Date.now() - o.at)) / 1000));
    el.textContent = v.st === "between" ? s : "⏱ " + s; el.className = "mj-cd" + (s <= 5 && v.st === "play" ? " hot" : "");
  }
  function waitHtml(v) {
    var full = v.seats.every(function (s) { return !!s; });
    return "<h1>等人到齐</h1>" + '<div class="mj-code"><span>房号</span><b>' + esc(v.code) + '</b><button type="button" class="ghost" data-act="copy">复制邀请链接</button></div>' +
      '<p class="sub">把房号或链接发给朋友，朋友打开就能进来，不用房卡。一共打 ' + v.n + " 局。</p>" +
      '<ul class="mj-seats">' + v.seats.map(function (s, k) {
        return s ? "<li><b>" + esc(s.name) + "</b>" + (k === 0 ? "<i>我</i>" : "") + (s.host ? "<i>房主</i>" : "") + (s.bot ? "<i>机器人</i>" : s.off ? "<i>离线</i>" : "") + (v.host && k ? '<button type="button" class="ghost" data-act="kick" data-seat="' + s.i + '">请离开</button>' : "") + "</li>" : '<li class="empty">空位，等人来…</li>';
      }).join("") + "</ul>" +
      (v.host ? (full ? "" : '<button type="button" class="ghost mj-back" data-act="addbot">加一个机器人</button>') + '<button type="button" class="mj-start" data-act="go"' + (full ? "" : " disabled") + ">" + (full ? "开始（用 " + v.need + " 张房卡）" : "坐满 4 个才能开始") + "</button>" : '<p class="mj-lb">等房主点开始…</p>') +
      '<p class="mj-say" id="mj-say">' + esc(ON.say || "") + "</p>" +
      '<button type="button" class="ghost mj-back" data-act="quit">' + (v.host ? "解散房间（不扣房卡）" : "离开房间") + "</button>";
  }
  function resHtml(v) { // 一局打完 / 全部打完
    var g = v.g, done = v.st === "done", mine = done ? v.tot[0] : g.score[0], rdy = v.seats[0] && v.seats[0].ready;
    return "<h1>" + (done ? "打完了，一共 " + v.k + " 局" : "第 " + v.k + "/" + v.n + " 局结束") + "</h1>" +
      '<div class="mj-res ' + (mine >= 0 ? "pos" : "neg") + '"><span>' + (done ? "你的总分" : "你这局") + "</span><b>" + sgn(mine) + " 分</b><small>" + (done ? "积分只是这一桌的记分，到这里就清零了" : "累计 " + sgn(v.tot[0]) + " 分") + "</small></div>" +
      '<table class="mj-tbl"><tr><th>谁</th><th>胡了几次</th><th>这局</th><th>累计</th></tr>' + [0, 1, 2, 3].map(function (s) {
        return "<tr><td>" + un(s) + (s ? "" : "（我）") + "</td><td>" + g.hus[s].length + '</td><td class="' + (g.score[s] >= 0 ? "pos" : "neg") + '">' + sgn(g.score[s]) + '</td><td class="' + (v.tot[s] >= 0 ? "pos" : "neg") + '">' + sgn(v.tot[s]) + "</td></tr>";
      }).join("") + "</table>" +
      (g.hus[0].length ? '<p class="mj-lb">这局你胡的牌</p><ul class="mj-list">' + g.hus[0].map(function (h) { return "<li>" + tile(h.tile, " sm") + " " + esc(h.names.join(" ")) + "，" + h.fan + " 番 <b>+" + n(h.got) + "</b></li>"; }).join("") + "</ul>" : "") +
      (g.endNotes.length ? '<p class="mj-lb">牌摸完时的结算</p><ul class="mj-list">' + g.endNotes.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul>" : "") +
      (done ? '<button type="button" class="mj-start" data-act="lobby">回大厅</button>'
        : '<button type="button" class="mj-start" data-act="ready"' + (rdy ? " disabled" : "") + ">" + (rdy ? "准备好了，等其他人…" : "下一局") + '</button><p class="mj-tip"><span class="mj-cd" id="mj-cd"></span> 秒后自动开始下一局</p><button type="button" class="ghost mj-back" data-act="quit">先离开（机器人替我打）</button>') +
      '<p class="mj-warn">积分只是这一桌的记分，不能提现、不能转赠、不能兑换任何东西。</p>';
  }
  function show() {
    var o = ON, v = o.v, root = document.getElementById("mj-root"), q;
    if (!root) return;
    if (v.st === "wait" || !v.g) { G = null; pend = null; root.className = "card mj"; root.innerHTML = waitHtml(v); return; }
    G = v.g;
    if (v.st !== "play") { pend = null; sel = []; pick = -1; root.className = "card mj"; root.innerHTML = resHtml(v); tick(); return; }
    root.className = "card mj mj-tb";
    q = v.q && v.q.qid !== doneQid ? v.q : null;
    if (!q) { pend = null; sel = []; pick = -1; }
    else if (!pend || pend.req.qid !== q.qid) { pend = { req: q, res: sendAct }; sel = []; pick = -1; if (q.type === "swap") preSwap(); }
    else pend.req = q; // 还是同一个问题：我点到一半的牌不动
    paint();
  }
  function copy(t) { function fb() { window.prompt("长按复制：", t); } try { navigator.clipboard.writeText(t).then(function () { note("邀请链接已复制，发给朋友就行。"); }, fb); } catch (e) { fb(); } }
  function onAct(a, el) { // 联机相关的按钮；处理了就返回 true
    var o = ON, v = o && o.v, st;
    if (a === "buy") { if (BUY && BUY.busy) return true; BUY = BUY ? null : { n: 1, tk: "dai" }; if (BUY) buyQuote(); else buyDraw(); return true; }
    if (a === "buyx") { if (!BUY || !BUY.busy) { BUY = null; buyDraw(); } return true; }
    if (a === "pay") { payCards(); return true; }
    if (a === "mk8" || a === "mk16") { make(a === "mk8" ? 8 : 16); return true; }
    if (a === "join") { join((document.getElementById("mj-code") || {}).value); return true; }
    if (a === "rejoin") { join(ls("mj:room")); return true; }
    if (!o) return false;
    if (a === "copy") { copy(location.origin + "/#/mj/" + o.room); return true; }
    if (a === "addbot") { cmd("bot"); return true; }
    if (a === "kick") { cmd("kick", { seat: Number(el.getAttribute("data-seat")) }); return true; }
    if (a === "go") { cmd("start"); return true; }
    if (a === "ready") { cmd("ready"); return true; }
    if (a === "back") { cmd("back"); return true; }
    if (a === "quit" || a === "lobby") {
      st = v && v.st;
      if (st !== "done") api({ act: "leave", room: o.room, sid: sid() }).then(null, function () { /* 没发出去也没关系，掉线一会儿机器人会接手 */ });
      if (st !== "play" && st !== "between") lsSet("mj:room", ""); // 开打以后离开：大厅里留着「回到牌局」
      lobby(); return true;
    }
    return false;
  }

  A.pages.mj = function () {
    try {
      if (!bound) { bound = true; document.addEventListener("click", onClick); }
      var m = /^#\/?mj\/(\d{6})/.exec(location.hash); // 邀请链接 #/mj/123456：直接进那个房间
      if (m) { try { history.replaceState(null, "", "#/mj"); } catch (e2) { /* 改不了地址也不影响 */ } if (!ON || ON.room !== m[1]) { lobby(); join(m[1]); } return; }
      if (document.getElementById("mj-root")) return; // 网站后台刷新数据会重画当前页：牌局、结算、买房卡、正在填的昵称都不能被冲掉
      lobby();
    }
    catch (e) { A.app.innerHTML = '<section class="card"><p class="note">麻将页面打开失败，请刷新再试。</p></section>'; }
  };
})();
