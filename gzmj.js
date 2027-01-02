// 🐔 贵州捉鸡麻将（满堂摇摆 · 乌骨金鸡 · 隐藏内测预览 #/gzmj）
// 规则：108 张（万条筒，无风字花，免定缺免换三张，不可吃牌）
// 特色：三豆通行证（闷豆/爬坡豆/点豆）· 幺鸡/乌骨鸡/金鸡/摇摆鸡/满堂鸡/星期鸡 · 冲锋鸡/责任鸡 · 天听报听杀报 · 热炮全烧/抢杠烧鸡 · 连庄加码 · 流局查叫
// 红线：纯单机免费记分试玩，欢乐豆仅存本机 localStorage（gzmj:beans），不可提现、不可转赠、不上链、不涉及真币输赢。
(function () {
  "use strict";

  var A = window.AIL;
  var SUIT = ["万", "条", "筒"];
  var NAMES = ["你", "下家", "对家", "上家"];
  var T_YAOJI = 9;   // 1 条（幺鸡）
  var T_WUGU = 25;   // 8 筒（乌骨鸡）

  var PRESETS = {
    full: {
      id: "full",
      name: "爆爽满堂鸡",
      tag: "最刺激",
      desc: "摇摆双翻 + 满堂全桌算鸡 + 乌骨金鸡 + 冲锋责任 + 热炮全烧",
      swing: true, allTable: true, wugu: true, week: true, baoting: true, repao: true, mult: 1
    },
    classic: {
      id: "classic",
      name: "经典贵阳捉鸡",
      tag: "原味地道",
      desc: "标准单翻 +1 鸡 + 幺鸡乌骨金鸡 + 三豆通行证 + 冲锋责任",
      swing: false, allTable: false, wugu: true, week: false, baoting: true, repao: true, mult: 1
    },
    turbo: {
      id: "turbo",
      name: "极速翻倍狂飙",
      tag: "2× 暴击",
      desc: "满堂摇摆 + 星期鸡全开，所有豆分与鸡分双倍暴击翻天",
      swing: true, allTable: true, wugu: true, week: true, baoting: true, repao: true, mult: 2
    }
  };

  // ====================== 1. 纯计算规则引擎（严格零和、无副作用） ======================
  function zero() { var a = [], i; for (i = 0; i < 27; i++) a.push(0); return a; }
  function sum(c) { var n = 0, i; for (i = 0; i < 27; i++) n += c[i]; return n; }
  function tn(t) { return (t % 9 + 1) + SUIT[(t / 9) | 0]; }
  function nextTile(t) { return ((t / 9) | 0) * 9 + ((t % 9 + 1) % 9); }
  function prevTile(t) { return ((t / 9) | 0) * 9 + ((t % 9 + 8) % 9); }
  function bjDow() {
    var d = new Date(Date.now() + 8 * 3600e3).getUTCDay();
    return d === 0 ? 7 : d; // 1=周一 .. 7=周日
  }

  function dec(a, i) {
    while (i < 9 && !a[i]) i++;
    if (i >= 9) return true;
    var ok = false;
    if (a[i] >= 3) { a[i] -= 3; ok = dec(a, i); a[i] += 3; if (ok) return true; }
    if (i < 7 && a[i + 1] && a[i + 2]) {
      a[i]--; a[i + 1]--; a[i + 2]--;
      ok = dec(a, i);
      a[i]++; a[i + 1]++; a[i + 2]++;
    }
    return ok;
  }
  function suitOk(c, s) { return dec(c.slice(s * 9, s * 9 + 9), 0); }
  function isQiDui(c) {
    var n = 0, i;
    for (i = 0; i < 27; i++) { if (c[i] & 1) return false; n += c[i]; }
    return n === 14;
  }
  function isStd(c) {
    var p, ok;
    for (p = 0; p < 27; p++) {
      if (c[p] >= 2) {
        c[p] -= 2;
        ok = suitOk(c, 0) && suitOk(c, 1) && suitOk(c, 2);
        c[p] += 2;
        if (ok) return true;
      }
    }
    return false;
  }
  function canHu(c) { return isQiDui(c) || isStd(c); }
  function waits(c) {
    var w = [], t;
    for (t = 0; t < 27; t++) {
      if (c[t] >= 4) continue;
      c[t]++;
      if (canHu(c)) w.push(t);
      c[t]--;
    }
    return w;
  }

  // 牌型判番（地道贵阳捉鸡加法番体系，清晰易懂且上限爆发极爽）
  function patternOf(c, melds, flags) {
    var f = flags || {}, names = [], fan = 0, i, n = sum(c), qd = (n === 14 && melds.length === 0 && isQiDui(c));
    var suits = {}, gen4 = 0, pairs = 0, allTrip = !qd;
    for (i = 0; i < 27; i++) {
      if (!c[i]) continue;
      suits[(i / 9) | 0] = 1;
      if (c[i] === 4) gen4++;
      if (c[i] === 2) pairs++;
      else if (c[i] !== 3) allTrip = false;
    }
    for (i = 0; i < melds.length; i++) suits[(melds[i].tile / 9) | 0] = 1;
    var qing = Object.keys(suits).length === 1;
    var daDui = allTrip && pairs === 1;
    var jinGou = daDui && n === 2;
    var isBig = false;

    if (qd) {
      isBig = true;
      if (gen4 > 0) {
        fan += qing ? 30 : 20;
        names.push(qing ? "清龙背" : "龙七对");
        if (gen4 > 1) { fan += (gen4 - 1) * 5; names.push("多龙×" + gen4); }
      } else {
        fan += qing ? 20 : 10;
        names.push(qing ? "清七对" : "七对");
      }
    } else if (jinGou) {
      isBig = true;
      fan += qing ? 20 : 10;
      names.push(qing ? "清金钩钓" : "金钩钓");
    } else if (daDui) {
      isBig = true;
      fan += qing ? 15 : 5;
      names.push(qing ? "清大对" : "大对子");
    } else if (qing) {
      isBig = true;
      fan += 10;
      names.push("清一色");
    } else {
      fan += 1;
      names.push("平胡");
    }

    if (f.baoting) { fan += 10; names.push(f.shabao ? "杀报" : "天听报听"); isBig = true; }
    if (f.zimo) { fan += 1; names.push("自摸"); }
    if (f.gangHua) { fan += 3; names.push("杠上开花"); isBig = true; }
    if (f.gangPao) { fan += 3; names.push("热炮"); isBig = true; }
    if (f.qiangGang) { fan += 3; names.push("抢杠胡"); isBig = true; }
    if (f.streak > 0) { fan += f.streak; names.push("连庄+" + f.streak); }
    return { fan: fan, names: names, isBig: isBig };
  }

  function hasDou(g, s) { return g.dous[s].length > 0 && !g.burned[s]; }

  // 点炮通行证校验：有豆 / 已报听 / 大牌 / 热炮 / 抢杠
  function canClaimHu(g, s, tile, flags) {
    var c = g.hand[s].slice();
    c[tile]++;
    if (!canHu(c)) return { ok: false, reason: "" };
    var p = patternOf(c, g.melds[s], Object.assign({}, flags || {}, { baoting: g.baoting[s], streak: (g.dealer === s ? g.streak : 0) }));
    if (hasDou(g, s) || g.baoting[s] || p.isBig) return { ok: true, pat: p };
    return { ok: false, reason: "no_dou", pat: p };
  }

  function newGame(o) {
    var cfg = Object.assign({}, PRESETS.full, o.cfg || {});
    var rnd = o.rnd || Math.random, wall = [], i, j, x, s, g;
    for (i = 0; i < 108; i++) wall.push(i % 27);
    for (i = 107; i > 0; i--) { j = (rnd() * (i + 1)) | 0; x = wall[i]; wall[i] = wall[j]; wall[j] = x; }
    g = {
      base: o.base || 100,
      cfg: cfg,
      dow: o.dow || bjDow(),
      rnd: rnd,
      wall: wall,
      hand: [],
      melds: [[], [], [], []],
      river: [[], [], [], []], // 每项: { t, chong, claimed, claimer }
      dous: [[], [], [], []],  // 每项: { k: 'an'|'bu'|'zhi', tile, from, fan }
      score: [0, 0, 0, 0],
      delta: [0, 0, 0, 0],
      baoting: [false, false, false, false],
      firstTurn: [true, true, true, true],
      anyMeld: false,
      burned: [false, false, false, false], // 热炮或被抢杠 -> 豆鸡全烧作废
      chongYao: null, // { seat, idx, zeRen: false, holder }
      chongWu: null,  // { seat, idx, zeRen: false, holder }
      dealer: o.dealer || 0,
      streak: o.streak || 0,
      turn: -1,
      drawn: -1,
      last: null,
      winners: [], // { seat, tile, from, pat, zimo, qiangGang, gangPao, gangHua, shabao }
      flipTile: -1,
      chickenSummary: null,
      breakdown: null,
      msg: "",
      flash: "",
      over: false
    };
    for (s = 0; s < 4; s++) {
      g.hand[s] = zero();
      for (i = 0; i < 13; i++) g.hand[s][wall.pop()]++;
    }
    return g;
  }

  function pay(g, from, to, amt) {
    if (!amt || from === to) return;
    g.score[from] -= amt;
    g.score[to] += amt;
    g.delta[from] -= amt;
    g.delta[to] += amt;
  }

  function hasPeng(g, s, t) {
    for (var i = 0; i < g.melds[s].length; i++) if (g.melds[s][i].k === "peng" && g.melds[s][i].tile === t) return true;
    return false;
  }

  // 检查某玩家哪些弃牌可以触发起手「报听」
  function baotingDiscards(g, s) {
    if (!g.cfg.baoting || g.baoting[s] || !g.firstTurn[s] || g.anyMeld || g.melds[s].length) return [];
    var c = g.hand[s], out = [], t;
    for (t = 0; t < 27; t++) {
      if (!c[t]) continue;
      c[t]--;
      if (waits(c).length > 0) out.push(t);
      c[t]++;
    }
    return out;
  }

  function turnOpts(g, s, drawn) {
    var c = g.hand[s], locked = g.baoting[s], o = { hu: false, gangs: [], discards: [], baotingList: [], locked: locked }, t, w0;
    if (drawn >= 0) {
      o.hu = canHu(c);
      if (g.wall.length > 0) {
        if (locked) {
          if (c[drawn] === 4) {
            c[drawn]--; w0 = waits(c).join(); c[drawn] -= 3;
            if (waits(c).join() === w0) o.gangs.push({ tile: drawn, k: "an" });
            c[drawn] += 4;
          } else if (hasPeng(g, s, drawn)) {
            o.gangs.push({ tile: drawn, k: "bu" });
          }
        } else {
          for (t = 0; t < 27; t++) {
            if (!c[t]) continue;
            if (c[t] === 4) o.gangs.push({ tile: t, k: "an" });
            else if (hasPeng(g, s, t)) o.gangs.push({ tile: t, k: "bu" });
          }
        }
      }
    }
    if (locked) {
      o.discards = drawn >= 0 ? [drawn] : [];
    } else {
      for (t = 0; t < 27; t++) if (c[t]) o.discards.push(t);
      if (drawn >= 0) o.baotingList = baotingDiscards(g, s);
    }
    return o;
  }

  function claimOpts(g, s, d, flags) {
    var c = g.hand[s], locked = g.baoting[s], o = { hu: false, blockedNoDou: false, peng: false, gang: false, locked: locked }, chk, w0;
    chk = canClaimHu(g, s, d, flags);
    if (chk.ok) o.hu = true;
    else if (chk.reason === "no_dou") o.blockedNoDou = true;
    if (flags && flags.qiangGang) return o; // 抢杠只判胡
    if (!locked) {
      o.peng = c[d] >= 2;
      o.gang = c[d] === 3 && g.wall.length > 0;
    } else if (c[d] === 3 && g.wall.length > 0) {
      w0 = waits(c).join();
      c[d] -= 3;
      if (waits(c).join() === w0) o.gang = true;
      c[d] += 3;
    }
    return o;
  }

  // 记录并触发冲锋鸡 / 责任鸡
  function markDiscardChong(g, s, tile, riverIdx) {
    var hit = "";
    if (tile === T_YAOJI && !g.chongYao) {
      g.chongYao = { seat: s, idx: riverIdx, zeRen: false, holder: s };
      g.river[s][riverIdx].chong = "yao";
      hit = "冲锋鸡";
    } else if (g.cfg.wugu && tile === T_WUGU && !g.chongWu) {
      g.chongWu = { seat: s, idx: riverIdx, zeRen: false, holder: s };
      g.river[s][riverIdx].chong = "wu";
      hit = "冲锋乌骨鸡";
    }
    return hit;
  }

  function checkZeRenOnClaim(g, claimer, fromSeat, riverIdx, tile) {
    if (g.chongYao && tile === T_YAOJI && g.chongYao.seat === fromSeat && g.chongYao.idx === riverIdx && !g.chongYao.zeRen) {
      g.chongYao.zeRen = true;
      g.chongYao.holder = claimer;
      return "责任鸡（" + NAMES[fromSeat] + "担责）";
    }
    if (g.chongWu && tile === T_WUGU && g.chongWu.seat === fromSeat && g.chongWu.idx === riverIdx && !g.chongWu.zeRen) {
      g.chongWu.zeRen = true;
      g.chongWu.holder = claimer;
      return "责任乌骨鸡（" + NAMES[fromSeat] + "担责）";
    }
    return "";
  }

  // 终局统一清算：牌型胡分 + 豆分 + 翻鸡/满堂鸡/冲锋/责任/金鸡/乌骨/星期鸡 + 流局查叫（严格零和）
  function settleRound(g) {
    var base = g.base, mult = g.cfg.mult || 1, s, o, i, m, r;
    var huScore = [0, 0, 0, 0], douScore = [0, 0, 0, 0], jiScore = [0, 0, 0, 0];
    var winnerSet = {};
    g.winners.forEach(function (w) { winnerSet[w.seat] = 1; });
    var hasWinner = g.winners.length > 0;
    var isTing = [false, false, false, false];
    var bestTingFan = [0, 0, 0, 0];

    for (s = 0; s < 4; s++) {
      if (winnerSet[s]) { isTing[s] = true; continue; }
      var ws = waits(g.hand[s]);
      if (ws.length > 0) {
        isTing[s] = true;
        ws.forEach(function (wt) {
          var tc = g.hand[s].slice(); tc[wt]++;
          var pf = patternOf(tc, g.melds[s], { baoting: g.baoting[s], streak: (g.dealer === s ? g.streak : 0) }).fan;
          if (pf > bestTingFan[s]) bestTingFan[s] = pf;
        });
      }
    }

    function addTransfer(bucket, from, to, amt) {
      if (!amt || from === to) return;
      bucket[from] -= amt; bucket[to] += amt;
      pay(g, from, to, amt);
    }

    var notes = [];
    // 1) 胡牌牌型分 / 流局查叫
    if (hasWinner) {
      g.winners.forEach(function (w) {
        var amt = w.pat.fan * base;
        if (w.qiangGang) {
          addTransfer(huScore, w.from, w.seat, amt * 3);
          notes.push("⚡ " + NAMES[w.seat] + "抢杠胡" + NAMES[w.from] + "（" + w.pat.names.join("·") + " " + w.pat.fan + "番，包三家 +" + (amt * 3) + "）");
        } else if (w.zimo) {
          for (o = 0; o < 4; o++) if (o !== w.seat) addTransfer(huScore, o, w.seat, amt);
          notes.push("✨ " + NAMES[w.seat] + "自摸 " + tn(w.tile) + "（" + w.pat.names.join("·") + " " + w.pat.fan + "番，三家各付 " + amt + "）");
        } else {
          addTransfer(huScore, w.from, w.seat, amt);
          notes.push((w.gangPao ? "🌋 " : w.shabao ? "💥 " : "🀄 ") + NAMES[w.seat] + "胡" + NAMES[w.from] + " " + tn(w.tile) + "（" + w.pat.names.join("·") + " " + w.pat.fan + "番 +" + amt + "）");
        }
      });
    } else {
      // 流局查叫：没听牌赔听牌最大番
      var anyTing = isTing.some(Boolean), allTing = isTing.every(Boolean);
      if (anyTing && !allTing) {
        for (s = 0; s < 4; s++) if (!isTing[s]) {
          for (o = 0; o < 4; o++) if (isTing[o]) {
            var chajiaoAmt = Math.max(1, bestTingFan[o]) * base;
            addTransfer(huScore, s, o, chajiaoAmt);
            notes.push("查叫：" + NAMES[s] + "无叫赔" + NAMES[o] + "（" + bestTingFan[o] + "番 -" + chajiaoAmt + "）");
          }
        }
      } else {
        notes.push(allTing ? "流局：四家全听，平局退场" : "流局：四家均无叫，平局退场");
      }
    }

    // 2) 三豆结算（只有胡牌或听牌且未被烧豆的玩家才能收豆！）
    var douItems = [];
    for (s = 0; s < 4; s++) {
      if (!g.dous[s].length) continue;
      if (g.burned[s]) {
        notes.push("🔥 " + NAMES[s] + "豆分因热炮/抢杠全烧作废！");
        continue;
      }
      if (!isTing[s]) {
        notes.push(NAMES[s] + "未听牌，" + g.dous[s].length + " 颗豆作废不收分");
        continue;
      }
      g.dous[s].forEach(function (d) {
        var unit = d.fan * base * mult;
        var label = d.k === "an" ? "闷豆" : d.k === "bu" ? "爬坡豆" : "点豆";
        if (d.k === "zhi") {
          addTransfer(douScore, d.from, s, unit);
          douItems.push({ seat: s, tile: d.tile, label: label, fan: d.fan * mult, got: unit });
        } else {
          for (o = 0; o < 4; o++) if (o !== s) addTransfer(douScore, o, s, unit);
          douItems.push({ seat: s, tile: d.tile, label: label, fan: d.fan * mult, got: unit * 3 });
        }
      });
    }

    // 3) 翻鸡与满堂摇摆乌骨金鸡清算
    var flipTile = -1, flipChickens = [], goldYao = false, goldWu = false;
    if (hasWinner && g.wall.length > 0) {
      flipTile = g.wall.pop();
      g.flipTile = flipTile;
      var nxt = nextTile(flipTile);
      flipChickens.push(nxt);
      if (g.cfg.swing) {
        var prv = prevTile(flipTile);
        if (prv !== nxt) flipChickens.push(prv);
      }
      if (flipChickens.indexOf(T_YAOJI) >= 0) goldYao = true;
      if (g.cfg.wugu && flipChickens.indexOf(T_WUGU) >= 0) goldWu = true;
    }

    // 计算某张牌如果是普通鸡（非冲锋特例）的基础鸡番及标签
    function weekHit(t) { return g.cfg.week && ((t % 9) + 1) === g.dow; }

    var jiCards = []; // 供翻鸡开奖仪式浮层展示
    function addJiCard(key, title, tile, badge, seat, count, perFan, totalAmt, hot) {
      jiCards.push({ key: key, title: title, tile: tile, badge: badge, seat: seat, count: count, perFan: perFan, totalAmt: totalAmt, hot: !!hot });
    }

    // 统计各家持有的有效牌清单（满堂鸡：手牌+碰杠+河牌；经典捉鸡：手牌+碰杠）
    // 注意：冲锋鸡单独按冲锋/责任高倍率算，不重复当普通幺鸡/乌骨鸡计算
    for (s = 0; s < 4; s++) {
      if (!isTing[s] || g.burned[s]) continue;
      // 收集本家所有计鸡牌
      var pool = zero();
      for (i = 0; i < 27; i++) pool[i] += g.hand[s][i];
      // 胡牌玩家把别人点炮胡进来的那张也计入本人手牌算鸡！
      g.winners.forEach(function (w) { if (w.seat === s && !w.zimo && w.tile >= 0) pool[w.tile]++; });
      for (i = 0; i < g.melds[s].length; i++) {
        m = g.melds[s][i];
        pool[m.tile] += (m.k === "peng" ? 3 : 4);
      }
      if (g.cfg.allTable) {
        for (i = 0; i < g.river[s].length; i++) {
          r = g.river[s][i];
          if (!r.claimed) pool[r.t]++;
        }
      }

      // 冲锋鸡 / 责任鸡（幺鸡）
      var chongYaoHandled = 0;
      if (g.chongYao && g.chongYao.holder === s) {
        // 如果非满堂鸡且冲锋鸡在牌河里未被碰走，仍要按冲锋鸡结算
        var cFan = (goldYao ? 6 : 3) * mult;
        if (g.chongYao.zeRen) {
          // 责任鸡：打出者单独双倍担责 + 其余两家正常付
          var zrFrom = g.chongYao.seat;
          var zrExtra = cFan * base;
          addTransfer(jiScore, zrFrom, s, zrExtra * 2);
          for (o = 0; o < 4; o++) if (o !== s && o !== zrFrom) addTransfer(jiScore, o, s, zrExtra);
          addJiCard("zr_yao_" + s, goldYao ? "金责任鸡" : "责任鸡", T_YAOJI, "责×" + cFan, s, 1, cFan, zrExtra * 4, true);
        } else {
          var cyUnit = cFan * base;
          for (o = 0; o < 4; o++) if (o !== s) addTransfer(jiScore, o, s, cyUnit);
          addJiCard("cf_yao_" + s, goldYao ? "金冲锋鸡" : "冲锋鸡", T_YAOJI, "冲×" + cFan, s, 1, cFan, cyUnit * 3, true);
        }
        if (pool[T_YAOJI] > 0) { pool[T_YAOJI]--; chongYaoHandled = 1; }
      }

      // 冲锋乌骨鸡 / 责任乌骨鸡（8 筒）
      if (g.cfg.wugu && g.chongWu && g.chongWu.holder === s) {
        var cwFan = (goldWu ? 8 : 4) * mult;
        if (g.chongWu.zeRen) {
          var zwFrom = g.chongWu.seat;
          var zwUnit = cwFan * base;
          addTransfer(jiScore, zwFrom, s, zwUnit * 2);
          for (o = 0; o < 4; o++) if (o !== s && o !== zwFrom) addTransfer(jiScore, o, s, zwUnit);
          addJiCard("zr_wu_" + s, goldWu ? "金责任乌骨" : "责任乌骨鸡", T_WUGU, "责×" + cwFan, s, 1, cwFan, zwUnit * 4, true);
        } else {
          var cwUnit = cwFan * base;
          for (o = 0; o < 4; o++) if (o !== s) addTransfer(jiScore, o, s, cwUnit);
          addJiCard("cf_wu_" + s, goldWu ? "金冲锋乌骨" : "冲锋乌骨鸡", T_WUGU, "冲×" + cwFan, s, 1, cwFan, cwUnit * 3, true);
        }
        if (pool[T_WUGU] > 0) pool[T_WUGU]--;
      }

      // 常鸡：幺鸡（金幺鸡 2 番，普通幺鸡 1 番）
      if (pool[T_YAOJI] > 0) {
        var yCnt = pool[T_YAOJI], yFan = (goldYao ? 2 : 1) * mult, yUnit = yCnt * yFan * base;
        for (o = 0; o < 4; o++) if (o !== s) addTransfer(jiScore, o, s, yUnit);
        addJiCard("yao_" + s, goldYao ? "金幺鸡" : "幺鸡", T_YAOJI, (goldYao ? "金×" : "幺×") + yFan, s, yCnt, yFan, yUnit * 3, goldYao);
      }

      // 常鸡：乌骨鸡（8 筒，金乌骨鸡 4 番，普通乌骨鸡 2 番）
      if (g.cfg.wugu && pool[T_WUGU] > 0) {
        var wCnt = pool[T_WUGU], wFan = (goldWu ? 4 : 2) * mult, wUnit = wCnt * wFan * base;
        for (o = 0; o < 4; o++) if (o !== s) addTransfer(jiScore, o, s, wUnit);
        addJiCard("wu_" + s, goldWu ? "金乌骨鸡" : "乌骨鸡", T_WUGU, (goldWu ? "金乌×" : "乌×") + wFan, s, wCnt, wFan, wUnit * 3, true);
      }

      // 翻牌摇摆鸡（避开已按金幺鸡/金乌骨鸡算过的 T_YAOJI / T_WUGU）
      flipChickens.forEach(function (ft) {
        if (ft === T_YAOJI || (g.cfg.wugu && ft === T_WUGU)) return;
        if (pool[ft] > 0) {
          var fCnt = pool[ft], fFan = 1 * mult, fUnit = fCnt * fFan * base;
          for (o = 0; o < 4; o++) if (o !== s) addTransfer(jiScore, o, s, fUnit);
          addJiCard("flip_" + ft + "_" + s, (g.cfg.swing ? "摇摆鸡·" : "翻牌鸡·") + tn(ft), ft, "翻×" + fFan, s, fCnt, fFan, fUnit * 3, false);
        }
      });

      // 星期鸡（按北京时间周几 1~7，全三门同点数额外加 1 番）
      if (g.cfg.week && hasWinner) {
        var wkCnt = 0, wkSample = g.dow - 1;
        for (i = 0; i < 3; i++) {
          var wt = i * 9 + (g.dow - 1);
          if (pool[wt] > 0) { wkCnt += pool[wt]; wkSample = wt; }
        }
        if (wkCnt > 0) {
          var wkFan = 1 * mult, wkUnit = wkCnt * wkFan * base;
          for (o = 0; o < 4; o++) if (o !== s) addTransfer(jiScore, o, s, wkUnit);
          addJiCard("week_" + s, "星期鸡(周" + "一二三四五六日".charAt(g.dow - 1) + ")", wkSample, "星×" + wkFan, s, wkCnt, wkFan, wkUnit * 3, false);
        }
      }
    }

    // 按含金量降序排（玩家自己的与金鸡/冲锋鸡排最前）
    jiCards.sort(function (a, b) {
      return ((b.seat === 0 ? 1 : 0) - (a.seat === 0 ? 1 : 0)) || ((b.hot ? 1 : 0) - (a.hot ? 1 : 0)) || (b.totalAmt - a.totalAmt);
    });

    g.chickenSummary = {
      flipTile: flipTile,
      flipChickens: flipChickens,
      goldYao: goldYao,
      goldWu: goldWu,
      dow: g.dow,
      cards: jiCards,
      douItems: douItems
    };
    g.breakdown = { hu: huScore, dou: douScore, ji: jiScore, notes: notes, isTing: isTing };
    g.over = true;
  }

  // ====================== 2. 聪明懂捉鸡的 AI 机器人 ======================
  function keepScore(g, s, c, t) {
    var k = c[t] * 12, r = t % 9;
    if (r > 0 && c[t - 1]) k += 6;
    if (r < 8 && c[t + 1]) k += 6;
    if (r > 1 && c[t - 2]) k += 3;
    if (r < 7 && c[t + 2]) k += 3;
    // 贵州捉鸡特色策略：爱留幺鸡、乌骨鸡，但如果第一张还没人冲锋且完全孤张，偶尔敢打出去抢冲锋鸡！
    if (t === T_YAOJI) {
      if (!g.chongYao && c[t] === 1 && !c[t + 1] && !c[t + 2]) k -= 10; // 孤张敢抢冲锋鸡！
      else k += 14;
    }
    if (g.cfg.wugu && t === T_WUGU) {
      if (!g.chongWu && c[t] === 1 && !c[t - 1] && !c[t + 1]) k -= 8;
      else k += 18;
    }
    return k;
  }

  function botDiscard(g, s, list) {
    var c = g.hand[s], best = list[0], bs = -1e9, i, t, w, sc;
    for (i = 0; i < list.length; i++) {
      t = list[i];
      c[t]--;
      w = waits(c);
      sc = w.reduce(function (acc, x) { return acc + (4 - c[x]); }, 0) * 120 - keepScore(g, s, c, t);
      c[t]++;
      if (sc > bs) { bs = sc; best = t; }
    }
    return best;
  }

  function bot(g, q) {
    var c = g.hand[q.seat];
    if (q.type === "claim") {
      if (q.hu) return "hu";
      if (q.gang) return "gang"; // 有豆必开，拿通行证+加分！
      if (q.peng) {
        // 冲锋鸡能碰必碰抢责任鸡！或没听牌时积极碰
        if ((q.tile === T_YAOJI && g.chongYao && !g.chongYao.zeRen && g.chongYao.seat === q.from) ||
            (g.cfg.wugu && q.tile === T_WUGU && g.chongWu && !g.chongWu.zeRen && g.chongWu.seat === q.from)) {
          return "peng";
        }
        if (!waits(c).length) return "peng";
      }
      return "pass";
    }
    if (q.hu) return { hu: true };
    if (q.gangs && q.gangs.length) return { gang: 0 };
    if (q.baotingList && q.baotingList.length) {
      // 起手可天听报听：选听口最宽的那张果断报听！
      var btBest = q.baotingList[0], btScore = -1;
      q.baotingList.forEach(function (t) {
        c[t]--;
        var w = waits(c).length;
        c[t]++;
        if (w > btScore) { btScore = w; btBest = t; }
      });
      return { baoting: btBest };
    }
    return { discard: botDiscard(g, q.seat, q.discards) };
  }

  // ====================== 3. 一局完整流程生成器 ======================
  function* play(g) {
    var seat = g.dealer, drawn = -1, afterGang = false, mustDraw = true, opts, act, gk, m, claims, wins, pg, d, s, o, idx, chongTxt, zrTxt, qgWins, i;
    g.turn = seat;
    g.msg = "发牌完成！无需定缺，直接捉鸡开打！";
    yield { type: "ev", ev: "start" };

    while (true) {
      g.delta = [0, 0, 0, 0];
      g.flash = "";
      if (mustDraw) {
        if (!g.wall.length) break;
        drawn = g.wall.pop();
        g.hand[seat][drawn]++;
      } else {
        drawn = -1;
      }
      g.turn = seat;
      g.drawn = drawn;
      opts = turnOpts(g, seat, drawn);

      act = yield Object.assign({ type: "turn", seat: seat, drawn: drawn }, opts);

      // 自摸 / 杠上开花
      if (act && act.hu && opts.hu) {
        var pat = patternOf(g.hand[seat], g.melds[seat], {
          zimo: true, gangHua: afterGang, baoting: g.baoting[seat],
          streak: (g.dealer === seat ? g.streak : 0)
        });
        g.winners.push({ seat: seat, tile: drawn, from: -1, pat: pat, zimo: true, gangHua: afterGang, qiangGang: false, gangPao: false, shabao: false });
        g.msg = (afterGang ? "🌸 杠上开花！" : "✨ ") + NAMES[seat] + "自摸 " + tn(drawn) + "（" + pat.names.join("·") + " " + pat.fan + "番）";
        g.flash = "hu";
        yield { type: "ev", ev: "hu" };
        break;
      }

      // 闷豆（暗杠）/ 爬坡豆（补杠）
      if (act && act.gang != null && opts.gangs[act.gang]) {
        gk = opts.gangs[act.gang];
        g.anyMeld = true;
        g.firstTurn[seat] = false;
        if (gk.k === "an") {
          g.hand[seat][gk.tile] -= 4;
          g.melds[seat].push({ k: "an", tile: gk.tile });
          g.dous[seat].push({ k: "an", tile: gk.tile, from: -1, fan: 2 });
          g.msg = "🫘 " + NAMES[seat] + "闷豆（暗杠）" + tn(gk.tile) + "！三家各 2 番";
          g.flash = "dou";
          yield { type: "ev", ev: "gang" };
          afterGang = true; mustDraw = true;
          continue;
        } else {
          // 爬坡豆（补杠）先检抢杠胡！
          g.hand[seat][gk.tile]--;
          qgWins = [];
          for (i = 1; i < 4; i++) {
            o = (seat + i) % 4;
            var qco = claimOpts(g, o, gk.tile, { qiangGang: true });
            if (qco.hu) {
              var qans = yield Object.assign({ type: "claim", seat: o, tile: gk.tile, from: seat, qiang: true }, qco);
              if (qans === "hu") qgWins.push(o);
            }
          }
          if (qgWins.length) {
            if (g.cfg.repao) g.burned[seat] = true; // 抢杠全烧被抢杠者豆鸡！
            qgWins.forEach(function (ws) {
              var tc = g.hand[ws].slice(); tc[gk.tile]++;
              var qpat = patternOf(tc, g.melds[ws], { qiangGang: true, baoting: g.baoting[ws], streak: (g.dealer === ws ? g.streak : 0) });
              g.winners.push({ seat: ws, tile: gk.tile, from: seat, pat: qpat, zimo: false, qiangGang: true, gangHua: false, gangPao: false, shabao: false });
            });
            g.msg = "⚡ 抢杠胡！" + qgWins.map(function (ws) { return NAMES[ws]; }).join("、") + "抢了" + NAMES[seat] + "的爬坡豆 " + tn(gk.tile) + (g.cfg.repao ? "（烧豆烧鸡！）" : "");
            g.flash = "hu";
            yield { type: "ev", ev: "hu" };
            break;
          }
          // 无人抢杠 -> 爬坡豆成！
          for (i = 0; i < g.melds[seat].length; i++) {
            if (g.melds[seat][i].k === "peng" && g.melds[seat][i].tile === gk.tile) { g.melds[seat][i].k = "bu"; break; }
          }
          g.dous[seat].push({ k: "bu", tile: gk.tile, from: -1, fan: 3 });
          g.msg = "🫘 " + NAMES[seat] + "爬坡豆（补杠）" + tn(gk.tile) + "！三家各 3 番";
          g.flash = "dou";
          yield { type: "ev", ev: "gang" };
          afterGang = true; mustDraw = true;
          continue;
        }
      }

      // 起手报听（天听）
      var didBaoting = false;
      if (act && act.baoting != null && opts.baotingList.indexOf(act.baoting) >= 0) {
        d = act.baoting;
        g.baoting[seat] = true;
        didBaoting = true;
      } else {
        d = (act && act.discard != null && opts.discards.indexOf(act.discard) >= 0) ? act.discard : opts.discards[0];
      }

      g.firstTurn[seat] = false;
      g.hand[seat][d]--;
      idx = g.river[seat].length;
      g.river[seat].push({ t: d, chong: "", claimed: false, claimer: -1 });
      g.last = { seat: seat, tile: d, idx: idx };
      chongTxt = markDiscardChong(g, seat, d, idx);

      if (didBaoting) {
        g.msg = "🔥 " + NAMES[seat] + "起手报听（天听 +10 番）！打出 " + tn(d) + (chongTxt ? " · " + chongTxt + "！" : "");
        g.flash = "baoting";
      } else if (chongTxt) {
        g.msg = "⚡ " + NAMES[seat] + "打出" + chongTxt + " " + tn(d) + "！";
        g.flash = "chong";
      } else {
        g.msg = NAMES[seat] + "打出 " + tn(d);
      }
      yield { type: "ev", ev: chongTxt ? "chong" : didBaoting ? "baoting" : "discard" };

      // 其他三家响应：胡（支持一炮多响） > 点豆（明杠） / 碰
      claims = {}; wins = []; pg = null;
      var claimFlags = { gangPao: afterGang };
      for (i = 1; i < 4; i++) {
        o = (seat + i) % 4;
        var co = claimOpts(g, o, d, claimFlags);
        if (o === 0 && co.blockedNoDou && !co.hu) {
          g.msg = NAMES[seat] + "打出 " + tn(d) + "（你无豆不能点炮平胡，快开豆或自摸！）";
        }
        if (co.hu || co.gang || co.peng) {
          claims[o] = yield Object.assign({ type: "claim", seat: o, tile: d, from: seat, gangPao: afterGang }, co);
        }
      }
      for (i = 1; i < 4; i++) {
        o = (seat + i) % 4;
        if (claims[o] === "hu") wins.push(o);
        else if (!pg && (claims[o] === "gang" || claims[o] === "peng")) pg = { seat: o, k: claims[o] };
      }

      if (wins.length) {
        if (afterGang && g.cfg.repao) g.burned[seat] = true; // 🌋 热炮全烧！
        wins.forEach(function (ws) {
          var tc = g.hand[ws].slice(); tc[d]++;
          var isShaBao = g.baoting[ws];
          var wpat = patternOf(tc, g.melds[ws], {
            gangPao: afterGang, baoting: g.baoting[ws], shabao: isShaBao,
            streak: (g.dealer === ws ? g.streak : 0)
          });
          g.winners.push({ seat: ws, tile: d, from: seat, pat: wpat, zimo: false, gangHua: false, qiangGang: false, gangPao: afterGang, shabao: isShaBao });
        });
        g.river[seat][idx].claimed = true;
        g.river[seat][idx].claimer = wins[0];
        g.msg = (afterGang ? "🌋 热炮全烧！" : wins.some(function (ws) { return g.baoting[ws]; }) ? "💥 天听杀报！" : "🀄 ") +
          wins.map(function (ws) { return NAMES[ws]; }).join("、") + "胡了" + NAMES[seat] + "的 " + tn(d) + "！";
        g.flash = "hu";
        yield { type: "ev", ev: "hu" };
        break;
      }

      afterGang = false;
      if (pg) {
        g.anyMeld = true;
        g.firstTurn[pg.seat] = false;
        g.river[seat][idx].claimed = true;
        g.river[seat][idx].claimer = pg.seat;
        zrTxt = checkZeRenOnClaim(g, pg.seat, seat, idx, d);
        if (pg.k === "gang") {
          g.hand[pg.seat][d] -= 3;
          g.melds[pg.seat].push({ k: "zhi", tile: d, from: seat });
          g.dous[pg.seat].push({ k: "zhi", tile: d, from: seat, fan: 1 });
          g.msg = "🫘 " + NAMES[pg.seat] + "点豆（明杠）" + tn(d) + (zrTxt ? " · 💣 " + zrTxt + "！" : "！");
          g.flash = zrTxt ? "zeren" : "dou";
          yield { type: "ev", ev: zrTxt ? "zeren" : "gang" };
          seat = pg.seat; afterGang = true; mustDraw = true;
        } else {
          g.hand[pg.seat][d] -= 2;
          g.melds[pg.seat].push({ k: "peng", tile: d, from: seat });
          g.msg = NAMES[pg.seat] + "碰 " + tn(d) + (zrTxt ? " · 💣 " + zrTxt + "！" : "");
          g.flash = zrTxt ? "zeren" : "";
          yield { type: "ev", ev: zrTxt ? "zeren" : "peng" };
          seat = pg.seat; mustDraw = false;
        }
      } else {
        seat = (seat + 1) % 4;
        mustDraw = true;
      }
    }

    settleRound(g);
    yield { type: "ev", ev: "end" };
  }

  // 导出纯引擎，供自动化测试与未来房卡联机无缝复用
  window.AILGZMJ = {
    PRESETS: PRESETS, newGame: newGame, play: play, bot: bot,
    canHu: canHu, waits: waits, patternOf: patternOf, claimOpts: claimOpts,
    tn: tn, sum: sum, nextTile: nextTile, prevTile: prevTile
  };

  // ====================== 4. 音频系统（复用四川语音 + 捉鸡专属合成打击乐） ======================
  var AC = null, WOKE = false, VOX = null, VBYTES = null, VBUSY = false, VTRY = 0, VSRC = null;
  var VOXURL = "/snd/mj-voice-2.m4a", VSLOT = 1.1;
  function ls(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, String(v)); } catch (e) {} }
  function sndOn() { return ls("gzmj:snd") !== "0"; }

  function voxLoad() {
    try {
      if (VOX || VBUSY || VTRY >= 3 || !sndOn()) return;
      if (!VBYTES) {
        if (!window.fetch) return;
        VBUSY = true; VTRY++;
        fetch(VOXURL).then(function (r) { if (!r.ok) throw new Error("v"); return r.arrayBuffer(); })
          .then(function (b) { VBYTES = b; VBUSY = false; VTRY = 0; voxLoad(); }, function () { VBUSY = false; });
        return;
      }
      if (!AC) return;
      VBUSY = true; VTRY++;
      var b = VBYTES; VBYTES = null;
      var p = AC.decodeAudioData(b, function (buf) { VBUSY = false; if (buf && buf.duration > VSLOT * 30) VOX = buf; }, function () { VBUSY = false; });
      if (p && p.catch) p.catch(function () {});
    } catch (e) { VBUSY = false; }
  }
  function vox(i) {
    try {
      if (!VOX || !AC || AC.state !== "running" || !(i >= 0 && i < 31)) return false;
      var src = AC.createBufferSource(), g = AC.createGain(), now = AC.currentTime;
      if (VSRC) { try { VSRC.g.gain.setTargetAtTime(0.0001, now, 0.01); VSRC.s.stop(now + 0.06); } catch (e1) {} }
      src.buffer = VOX; g.gain.value = 1; src.connect(g); g.connect(AC.destination);
      src.start(now, i * VSLOT + 0.08, VSLOT - 0.1);
      VSRC = { s: src, g: g };
      return true;
    } catch (e) { return false; }
  }
  function sndWake() {
    try {
      var C = window.AudioContext || window.webkitAudioContext;
      if (!sndOn()) return;
      try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch (e0) {}
      if (!AC && C) AC = new C();
      if (AC && AC.state !== "running") AC.resume();
      voxLoad();
      if (WOKE) return;
      WOKE = true;
      if (AC) { var b = AC.createBuffer(1, 1, 22050), src = AC.createBufferSource(); src.buffer = b; src.connect(AC.destination); src.start(0); }
    } catch (e) {}
  }
  function tone(f, at, dur, vol, type, f2) {
    var o = AC.createOscillator(), g = AC.createGain(), t = AC.currentTime + at;
    o.type = type || "sine"; o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(AC.destination); o.start(t); o.stop(t + dur + 0.03);
  }
  function clack(at, vol) {
    var len = (AC.sampleRate * 0.065) | 0, buf = AC.createBuffer(1, len, AC.sampleRate), d = buf.getChannelData(0), i;
    for (i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    var src = AC.createBufferSource(), f = AC.createBiquadFilter(), g = AC.createGain();
    src.buffer = buf; f.type = "bandpass"; f.frequency.value = 2500; f.Q.value = 0.85; g.gain.value = vol * 2;
    src.connect(f); f.connect(g); g.connect(AC.destination); src.start(AC.currentTime + at);
    tone(1180, at, 0.055, vol * 0.42, "triangle", 400);
  }
  function sfx(ev, tile, zimo) {
    try {
      if (!sndOn() || !AC || AC.state !== "running") return;
      if (ev === "discard") { clack(0, 0.48); if (tile >= 0) vox(tile); }
      else if (ev === "peng") { clack(0, 0.55); clack(0.09, 0.55); tone(660, 0.02, 0.2, 0.16, "triangle"); vox(27); }
      else if (ev === "gang") { tone(160, 0, 0.28, 0.45, "sine", 55); clack(0, 0.65); clack(0.11, 0.6); tone(880, 0.08, 0.28, 0.16, "triangle"); tone(1320, 0.18, 0.36, 0.15, "triangle"); vox(28); }
      else if (ev === "chong") { clack(0, 0.65); tone(587, 0.02, 0.14, 0.22, "sawtooth", 880); tone(880, 0.14, 0.22, 0.22, "triangle", 1175); if (tile >= 0) vox(tile); }
      else if (ev === "zeren") { tone(310, 0, 0.18, 0.32, "sawtooth", 190); tone(240, 0.16, 0.28, 0.32, "sawtooth", 130); }
      else if (ev === "baoting") { [440, 554, 659, 880].forEach(function (f, i) { tone(f, i * 0.06, 0.22, 0.18, "triangle"); }); }
      else if (ev === "hu") { clack(0, 0.7); [523, 659, 784, 1047, 1319].forEach(function (f, i) { tone(f, 0.04 + i * 0.08, i === 4 ? 0.65 : 0.22, 0.2, "triangle"); }); vox(zimo ? 30 : 29); }
      else if (ev === "flip") { tone(494, 0, 0.12, 0.18, "triangle", 740); tone(988, 0.12, 0.36, 0.22, "triangle", 1480); }
      else if (ev === "gold") { [784, 988, 1175, 1568].forEach(function (f, i) { tone(f, i * 0.055, 0.32, 0.2, "triangle"); }); }
    } catch (e) {}
  }

  // ====================== 5. SVG 牌面精灵（自包含，零外部依赖） ======================
  var SPR = false;
  function ensureSprite() {
    if (SPR || document.getElementById("gzmj-sprite")) { SPR = true; return; }
    SPR = true;
    var B = "#1662ad", GR = "#0d8556", R = "#c92b28", IV = "#fffdf6", CN = "一二三四五六七八九";
    var FF = "'Songti SC','STSong','Noto Serif CJK SC','Source Han Serif SC',serif", h = "", k, i, a, box;
    function dot(x, y, r, c) { return '<g transform="translate(' + x + " " + y + ") scale(" + (r / 10) + ')" style="color:' + c + '"><use href="#gzd"/></g>'; }
    function bam(x, y, c, sc, rot) { return '<g transform="translate(' + x + " " + y + ")" + (rot ? " rotate(" + rot + ")" : "") + " scale(" + (sc || 1) + ')" style="color:' + c + '"><use href="#gzb"/></g>'; }
    function dotc(x, y, c, r) { return dot(x, y, r, c); }
    function grid(fn, xs, ys, c, sc) { var o = ""; ys.forEach(function (y, yi) { xs.forEach(function (x, xi) { o += fn(x, y, typeof c === "function" ? c(xi, yi) : c, sc); }); }); return o; }
    var F = [];
    // 万
    for (k = 0; k < 9; k++) F.push('<text x="20" y="' + (k ? 24 : 21) + '" text-anchor="middle" font-size="23" font-weight="900" fill="#17233f" font-family="' + FF + '">' + CN.charAt(k) + '</text><text x="20" y="50" text-anchor="middle" font-size="24" font-weight="900" fill="' + R + '" font-family="' + FF + '">萬</text>');
    // 幺鸡（精致彩凤金鸡，贵州捉鸡灵魂牌！）
    F.push(
      '<path d="M13 36Q5 42 5 50M16 39Q10 46 11 52M18 40Q17 47 18 52" fill="none" stroke="' + B + '" stroke-width="2.7" stroke-linecap="round"/>' +
      '<circle cx="5" cy="50" r="2.2" fill="#e59a12"/><circle cx="11" cy="52" r="2.2" fill="' + R + '"/><circle cx="18" cy="52" r="2.2" fill="' + GR + '"/>' +
      '<path d="M23 41L25 49M25 49L22 51.5M25 49L28.5 51" fill="none" stroke="#d9890b" stroke-width="1.8" stroke-linecap="round"/>' +
      '<ellipse cx="19" cy="30" rx="9" ry="12.5" transform="rotate(-22 19 30)" fill="' + GR + '"/>' +
      '<ellipse cx="16.5" cy="32" rx="4.6" ry="8.5" transform="rotate(-22 16.5 32)" fill="#075a3d"/>' +
      '<path d="M14 27Q17 32 17.5 38" fill="none" stroke="#9bf0c9" stroke-width="1.3" stroke-linecap="round"/>' +
      '<path d="M23.5 8L21.5 3M27 7.5L27.5 2.5M29.8 9L33 5" fill="none" stroke="#e59a12" stroke-width="1.7" stroke-linecap="round"/>' +
      '<circle cx="26.5" cy="14" r="6.3" fill="' + R + '"/>' +
      '<path d="M32 12.5L37.5 15.5L31.5 17.5Z" fill="#f5b324"/>' +
      '<circle cx="28" cy="12.8" r="1.9" fill="#fff"/><circle cx="28.5" cy="12.8" r=".95" fill="#17233f"/>'
    );
    F.push(bam(20, 15, GR) + bam(20, 41, GR));
    F.push(bam(20, 15, GR) + bam(11, 41, GR) + bam(29, 41, GR));
    F.push(grid(bam, [11, 29], [15, 41], GR));
    F.push(grid(bam, [9, 31], [14, 42], GR, 0.92) + bam(20, 28, R, 0.92));
    F.push(grid(bam, [9, 20, 31], [15, 41], GR));
    F.push(bam(20, 10, R, 0.72) + grid(bam, [9, 20, 31], [28, 45.5], GR, 0.72));
    F.push(bam(6, 15, GR, 0.9) + bam(15, 15, GR, 0.9, -22) + bam(25, 15, GR, 0.9, 22) + bam(34, 15, GR, 0.9) + bam(6, 41, GR, 0.9) + bam(15, 41, GR, 0.9, 22) + bam(25, 41, GR, 0.9, -22) + bam(34, 41, GR, 0.9));
    F.push(grid(bam, [9, 20, 31], [10, 28, 46], function (xi) { return xi === 1 ? R : GR; }, 0.72));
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
    // 8 筒（乌骨鸡：深墨青配色突显乌骨鸡神韵！）
    F.push(grid(dotc, [11, 29], [8, 21.3, 34.7, 48], "#1c2434", 6));
    F.push(grid(dotc, [8.5, 20, 31.5], [10, 28, 46], function (xi, yi) { return [GR, R, B][yi]; }, 5.6));
    for (k = 0; k < 27; k++) h += '<symbol id="gzf' + k + '" viewBox="0 0 40 56">' + F[k] + "</symbol>";
    var d = document.createElement("div");
    d.id = "gzmj-sprite"; d.setAttribute("aria-hidden", "true"); d.setAttribute("data-nolang", "1");
    d.className = "gzmj-spr-wrap";
    d.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0"><defs>' +
      '<g id="gzd"><circle r="10" fill="currentColor"/><circle r="6.9" fill="none" stroke="' + IV + '" stroke-width="1.7"/><circle r="3.5" fill="' + IV + '"/><circle r="1.7" fill="currentColor"/></g>' +
      '<g id="gzb"><rect x="-2.6" y="-9" width="5.2" height="18" rx="2.2" fill="currentColor"/><rect x="-3.5" y="-9.6" width="7" height="2.7" rx="1.35" fill="currentColor"/><rect x="-3.5" y="-1.35" width="7" height="2.7" rx="1.35" fill="currentColor"/><rect x="-3.5" y="6.9" width="7" height="2.7" rx="1.35" fill="currentColor"/><rect x="-1" y="-6.1" width="1.3" height="3.9" rx=".65" fill="#fff" opacity=".55"/><rect x="-1" y="2.2" width="1.3" height="3.9" rx=".65" fill="#fff" opacity=".55"/></g>' +
      "</defs>" + h + "</svg>";
    document.body.appendChild(d);
  }

  // ====================== 6. 状态、战绩、渲染与翻鸡开奖仪式 ======================
  var run = 0, G = null, pend = null, pick = -1, baotingMode = false, bound = false;
  var dealerSeat = 0, winStreak = 0, revealStep = 0, revealTimers = [];
  var DELAY = { start: 650, discard: 460, chong: 950, baoting: 950, peng: 650, gang: 850, zeren: 1050, hu: 1150, end: 320 };

  function n(v) { return Number(v || 0).toLocaleString("en-US"); }
  function sgn(v) { return (v > 0 ? "+" : "") + n(v); }
  function esc(v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return "&#" + c.charCodeAt(0) + ";"; }); }
  function beans() { var v = ls("gzmj:beans"); return v == null ? 20000 : Math.max(0, Number(v) || 0); }
  function getStats() {
    try { var j = JSON.parse(ls("gzmj:stats") || "{}"); return { plays: j.plays || 0, wins: j.wins || 0, best: j.best || 0, maxJi: j.maxJi || 0 }; }
    catch (e) { return { plays: 0, wins: 0, best: 0, maxJi: 0 }; }
  }
  function saveStats(st) { lsSet("gzmj:stats", JSON.stringify(st)); }
  function loadCfg() {
    var pid = ls("gzmj:preset") || "full";
    var base = Object.assign({}, PRESETS[pid] || PRESETS.full);
    ["swing", "week", "baoting", "repao"].forEach(function (k) {
      var v = ls("gzmj:opt:" + k);
      if (v === "0") base[k] = false;
      else if (v === "1") base[k] = true;
    });
    return base;
  }
  function getBase() { return Number(ls("gzmj:base")) || 500; }

  // 牌面渲染（带贵州捉鸡专属 12px 切角微标：幺/乌/冲/责；新摸牌独立左上翡翠「新」标避免与金色选中混同）
  function tileHtml(t, opts) {
    ensureSprite();
    var o = opts || {};
    var cls = "gzmj-t" + (o.sm ? " sm" : "") + (o.cls ? " " + o.cls : "");
    var badge = "";
    if (o.chong === "zeren") badge = '<em class="gzmj-mk zr" data-nolang="1">责</em>';
    else if (o.chong === "yao" || o.chong === "wu") badge = '<em class="gzmj-mk cf" data-nolang="1">冲</em>';
    else if (t === T_YAOJI) badge = '<em class="gzmj-mk yao" data-nolang="1">幺</em>';
    else if (t === T_WUGU && (!G || G.cfg.wugu)) badge = '<em class="gzmj-mk wu" data-nolang="1">乌</em>';
    var newTag = o.isNew ? '<em class="gzmj-new-mk">新</em>' : "";
    var attr = o.attr || "";
    return '<i class="' + cls + '"' + attr + ' title="' + tn(t) + '"><svg viewBox="0 0 40 56"><use href="#gzf' + t + '"/></svg>' + badge + newTag + "</i>";
  }

  function clearRevealTimers() {
    while (revealTimers.length) clearTimeout(revealTimers.pop());
  }

  // ---------- A. 苗银翡翠金鸡大厅（桌面 56:44 双栏 / 手机优雅单列） ----------
  function renderLobby() {
    run++; G = null; pend = null; pick = -1; baotingMode = false; clearRevealTimers();
    var root = document.getElementById("gzmj-root");
    if (!root) return;
    var cfg = loadCfg(), base = getBase(), b = beans(), st = getStats(), dow = bjDow();
    var winRate = st.plays ? Math.round((st.wins / st.plays) * 100) + "%" : "—";
    var dowCn = "一二三四五六日".charAt(dow - 1);

    var heroHtml =
      '<div class="gzmj-hero">' +
        '<div class="gzmj-hero-rings" aria-hidden="true"></div>' +
        '<div class="gzmj-hero-top">' +
          '<span class="gzmj-badge-priv">内部预览 · 仅本机记分</span>' +
          '<span class="gzmj-badge-week">今日星期鸡：' + dow + ' 点（周' + dowCn + '）</span>' +
        '</div>' +
        '<div class="gzmj-hero-main">' +
          '<div class="gzmj-hero-tiles" aria-hidden="true">' +
            tileHtml(T_YAOJI, { cls: "hero-t main-ji" }) +
            tileHtml(T_WUGU, { cls: "hero-t sub-ji" }) +
          '</div>' +
          '<div class="gzmj-hero-copy">' +
            '<h1 class="gzmj-title">贵州捉鸡</h1>' +
            '<p class="gzmj-subtitle">满堂摇摆 · 乌骨金鸡 · 豆豆翻天</p>' +
            '<p class="gzmj-hero-desc">108 张免定缺直接开打，开豆拿通行证，胡后翻鸡一秒逆天翻倍</p>' +
          '</div>' +
        '</div>' +
      '</div>';

    var statsHtml =
      '<div class="gzmj-wallet-bar">' +
        '<div class="gzmj-bal">' +
          '<span class="gzmj-k">本机欢乐豆</span>' +
          '<b class="gzmj-v">' + n(b) + '</b>' +
          (b < 3000 ? '<button type="button" class="gzmj-refill" data-act="refill">免费补 20,000</button>' : '<small class="gzmj-note-tag">纯单机记分</small>') +
        '</div>' +
        '<div class="gzmj-kpi-row">' +
          '<div><span>已抓局数</span><b>' + n(st.plays) + '</b></div>' +
          '<div><span>胡牌胜率</span><b>' + winRate + '</b></div>' +
          '<div><span>最高单局</span><b class="gold">' + (st.best ? "+" + n(st.best) : "—") + '</b></div>' +
        '</div>' +
      '</div>';

    var guideHtml =
      '<div class="gzmj-guide-card">' +
        '<div class="gzmj-guide-hd"><b>为什么贵州捉鸡最上头？</b><span>三大核心暴击机制</span></div>' +
        '<div class="gzmj-guide-grid">' +
          '<div class="gzmj-g-item">' + tileHtml(T_YAOJI, { sm: true, chong: "yao" }) +
            '<div><b>冲锋鸡 · 金幺鸡</b><small>首张打幺鸡 ×3，撞翻金鸡直接 ×6；被碰杠变责任鸡双倍担责</small></div>' +
          '</div>' +
          '<div class="gzmj-g-item">' + tileHtml(T_WUGU, { sm: true }) +
            '<div><b>乌骨鸡 · 满堂摇摆</b><small>8 筒乌骨鸡天生 ×2（金乌 ×4），胡后 ±1 摇摆双翻全桌算鸡</small></div>' +
          '</div>' +
          '<div class="gzmj-g-item"><span class="gzmj-g-dou" data-nolang="1">豆</span>' +
            '<div><b>三豆通行 · 热炮全烧</b><small>闷豆 2 番 / 爬坡豆 3 番，有豆可点炮；热炮或被抢杠豆鸡全烧</small></div>' +
          '</div>' +
        '</div>' +
      '</div>';

    var rulesHtml =
      '<details class="gzmj-rules-card">' +
        '<summary><span>完整捉鸡算番与查叫细则</span><em>展开 / 收起</em></summary>' +
        '<ol class="gzmj-rules">' +
          '<li><b>免定缺直接干</b>：万、条、筒共 108 张，不用换三张也不用定缺，不可吃牌，起手就能碰杠开干。</li>' +
          '<li><b>三豆是通行证</b>：<b>闷豆（暗杠）</b>三家各 2 番，<b>爬坡豆（补杠）</b>三家各 3 番，<b>点豆（明杠）</b>点杠者 1 番。手中有豆才能点炮平胡，无豆只能自摸、大牌或报听。</li>' +
          '<li><b>冲锋鸡 &amp; 责任鸡</b>：开局首张打出的<b>幺鸡（1条）</b>为冲锋鸡（×3倍），首张<b>乌骨鸡（8筒）</b>为冲锋乌骨鸡（×4倍）；若被人碰杠抢走立刻变<b>责任鸡</b>，原打出者双倍担责赔付！</li>' +
          '<li><b>胡后翻鸡 &amp; 金鸡暴击</b>：胡牌后翻牌墙下张，摇摆鸡前后 ±1 均算鸡，满堂鸡全桌手牌/副露/牌河全算；若撞中幺鸡变<b>金幺鸡（×2）</b>，撞中 8 筒变<b>金乌骨鸡（×4）</b>，撞中冲锋鸡直接 ×6～×8 核爆！</li>' +
          '<li><b>天听报听 · 热炮抢杠全烧</b>：起手听牌可点「报听」直加 <b>+10 番</b>杀报；开豆后点炮触发<b>热炮</b>、爬坡豆被<b>抢杠胡</b>均把当事人的豆与鸡全部烧光作废！</li>' +
        '</ol>' +
      '</details>';

    var presetCards = ["full", "classic", "turbo"].map(function (id) {
      var p = PRESETS[id], on = cfg.id === id;
      return '<button type="button" class="gzmj-mode' + (on ? " on" : "") + '" data-preset="' + id + '">' +
        '<div class="gzmj-mode-h"><b>' + p.name + '</b><em>' + p.tag + '</em></div>' +
        '<small>' + p.desc + '</small>' +
      '</button>';
    }).join("");

    var toggles = [
      ["swing", "摇摆鸡 (±1双翻)", cfg.swing],
      ["week", "星期鸡 (今日" + dow + "点)", cfg.week],
      ["baoting", "天听报听 (+10番)", cfg.baoting],
      ["repao", "热炮/抢杠全烧", cfg.repao]
    ].map(function (t) {
      return '<button type="button" class="gzmj-chip' + (t[2] ? " on" : "") + '" data-toggle="' + t[0] + '" aria-pressed="' + (t[2] ? "true" : "false") + '">' +
        '<i class="gzmj-dot"></i><span>' + t[1] + '</span></button>';
    }).join("");

    var bases = [100, 500, 1000, 5000].map(function (x) {
      return '<button type="button" class="gzmj-base' + (x === base ? " on" : "") + '" data-base="' + x + '">' + n(x) + '</button>';
    }).join("");

    root.className = "gzmj-app";
    root.innerHTML =
      '<div class="gzmj-lobby">' +
        '<div class="gzmj-col-left">' + heroHtml + statsHtml + guideHtml + rulesHtml + '</div>' +
        '<div class="gzmj-col-right gzmj-card">' +
          '<div class="gzmj-sec-hd"><span>玩法档位</span><small>选你最上头的节奏</small></div>' +
          '<div class="gzmj-modes">' + presetCards + '</div>' +
          '<div class="gzmj-sec-hd"><span>刺激加料开关</span><small>自由微调</small></div>' +
          '<div class="gzmj-chips">' + toggles + '</div>' +
          '<div class="gzmj-sec-hd"><span>底分</span><small>每 1 番对应豆数</small></div>' +
          '<div class="gzmj-bases">' + bases + '</div>' +
          '<button type="button" class="gzmj-cta gzmj-desk-cta" data-act="start">立即抓鸡开局</button>' +
          '<p class="gzmj-legal">纯免费单机记分体验，欢乐豆仅存于本机浏览器，不连钱包、不收费、不可提现。</p>' +
        '</div>' +
      '</div>' +
      '<div class="gzmj-sticky-bar">' +
        '<div class="gzmj-sticky-info"><b>' + esc(cfg.name) + '</b><small>底分 ' + n(base) + ' 豆</small></div>' +
        '<button type="button" class="gzmj-cta gzmj-sticky-btn" data-act="start">立即抓鸡开局</button>' +
      '</div>';
  }

  // ---------- B. 牌桌实时渲染 ----------
  function seatBadges(s) {
    var g = G, out = "";
    if (g.dealer === s) out += '<span class="gzmj-st dealer">' + (g.streak > 0 ? "连庄×" + (g.streak + 1) : "庄") + "</span>";
    if (g.baoting[s]) out += '<span class="gzmj-st bt">报听</span>';
    if (g.burned[s]) out += '<span class="gzmj-st burn">已烧</span>';
    else if (g.dous[s].length) out += '<span class="gzmj-st dou">豆×' + g.dous[s].length + "</span>";
    else out += '<span class="gzmj-st nodou">无豆</span>';
    return out;
  }

  function meldsHtml(s) {
    var g = G;
    return g.melds[s].map(function (m) {
      var k = m.k === "peng" ? 3 : 4, h = "", i;
      var tag = m.k === "an" ? "闷豆" : m.k === "bu" ? "爬坡" : m.k === "zhi" ? "点豆" : "";
      for (i = 0; i < k; i++) h += tileHtml(m.tile, { sm: true, cls: m.k === "an" && i < 3 ? "an" : "" });
      return '<span class="gzmj-meld' + (tag ? " dou-m" : "") + '">' + (tag ? "<u>" + tag + "</u>" : "") + h + "</span>";
    }).join("");
  }

  function oppHtml(s, pos) {
    var g = G, d = g.delta[s];
    return '<div class="gzmj-opp gzmj-p-' + pos + (g.turn === s ? " on" : "") + '">' +
      '<div class="gzmj-oh"><b>' + NAMES[s] + '</b>' + seatBadges(s) +
        '<span class="gzmj-cnt">' + sum(g.hand[s]) + '张</span>' +
        '<span class="gzmj-sc' + (g.score[s] > 0 ? " pos" : g.score[s] < 0 ? " neg" : "") + '">' + sgn(g.score[s]) + '</span>' +
        (d ? '<span class="gzmj-fl ' + (d > 0 ? "up" : "dn") + '">' + sgn(d) + '</span>' : '') +
      '</div>' +
      '<div class="gzmj-melds">' + meldsHtml(s) + '</div>' +
    '</div>';
  }

  function riverHtml(s, posCls) {
    var g = G, r = g.river[s];
    return '<div class="gzmj-river ' + posCls + '">' + r.map(function (it, i) {
      var isLast = g.last && g.last.seat === s && g.last.idx === i && !it.claimed;
      var ch = it.chong ? ((it.chong === "yao" && g.chongYao && g.chongYao.zeRen) || (it.chong === "wu" && g.chongWu && g.chongWu.zeRen) ? "zeren" : it.chong) : "";
      return tileHtml(it.t, { sm: true, chong: ch, cls: (isLast ? "last" : "") + (it.claimed ? " taken" : "") });
    }).join("") + "</div>";
  }

  function mySortedHand() {
    var g = G, c = g.hand[0].slice(), out = [], t, k, dr = (g.turn === 0 ? g.drawn : -1);
    if (dr >= 0 && c[dr] > 0) c[dr]--; else dr = -1;
    for (t = 0; t < 27; t++) for (k = 0; k < c[t]; k++) out.push(t);
    if (dr >= 0) out.push(dr);
    return { list: out, drawn: dr };
  }

  function actionBarHtml() {
    var g = G, q = pend && pend.req, btns = "", tip = "";
    if (!q) {
      if (g.baoting[0]) {
        var bw = waits(g.hand[0]);
        tip = "已报听（+10番锁定自动打），听：" + bw.map(function (t) { return tileHtml(t, { sm: true }); }).join("");
      } else {
        tip = g.turn > 0 ? "等待" + NAMES[g.turn] + "决策…" : "";
      }
    } else if (q.type === "turn") {
      if (q.hu) btns += '<button type="button" class="gzmj-btn hu" data-act="zimo">自摸胡！</button>';
      if (q.gangs && q.gangs.length) {
        q.gangs.forEach(function (x, i) {
          var lb = x.k === "an" ? "闷豆 " : "爬坡豆 ";
          btns += '<button type="button" class="gzmj-btn dou" data-act="gang' + i + '">' + lb + tn(x.tile) + "</button>";
        });
      }
      if (q.baotingList && q.baotingList.length) {
        btns += '<button type="button" class="gzmj-btn bt' + (baotingMode ? " armed" : "") + '" data-act="toggle_bt">' + (baotingMode ? "取消报听" : "报听 (+10番)") + "</button>";
      }
      var ml = mySortedHand();
      if (baotingMode) {
        tip = "报听模式：请点选带紫色听标的牌打出并锁定报听！";
      } else if (pick >= 0 && ml.list[pick] != null) {
        var pt = ml.list[pick], tc = g.hand[0].slice(); tc[pt]--;
        var ws = waits(tc);
        var hasJi = (pt === T_YAOJI || (g.cfg.wugu && pt === T_WUGU));
        if (ws.length) {
          tip = "打出后听：" + ws.map(function (t) { return tileHtml(t, { sm: true }); }).join("") + (hasDou(g, 0) ? " · 有豆可点炮" : " · 无豆限自摸/大牌") + "，再点打出";
        } else {
          tip = (hasJi ? "提示：这是" + (pt === T_YAOJI ? "幺鸡" : "乌骨鸡") + (pt === T_YAOJI && !g.chongYao ? "（首位打出=冲锋鸡×3！）" : pt === T_WUGU && !g.chongWu ? "（首位打出=冲锋乌骨×4！）" : "，留手可算鸡") + " · " : "") + "再点一次打出 " + tn(pt);
        }
      } else {
        tip = hasDou(g, 0) ? "轮到你（已有豆通行证）：点选一张牌，再点打出" : "轮到你（暂无豆：可开豆拿通行证，或自摸/做大牌）";
      }
    } else if (q.type === "claim") {
      tip = NAMES[q.from] + (q.qiang ? "爬坡补杠 " : q.gangPao ? "杠后打出（热炮！）" : "打出 ") + tileHtml(q.tile, { sm: true }) + (q.blockedNoDou ? "（无豆不能点炮平胡）" : "，要不要？");
      if (q.hu) btns += '<button type="button" class="gzmj-btn hu" data-act="hu">' + (q.qiang ? "抢杠烧鸡胡！" : q.gangPao ? "热炮胡！" : "胡！") + "</button>";
      if (q.gang) btns += '<button type="button" class="gzmj-btn dou" data-act="cgang">点豆 (杠)</button>';
      if (q.peng) btns += '<button type="button" class="gzmj-btn peng" data-act="peng">碰</button>';
      btns += '<button type="button" class="gzmj-btn pass" data-act="pass">过</button>';
    }
    return '<div class="gzmj-actions">' + btns + '</div><div class="gzmj-tip">' + tip + "</div>";
  }

  function paintTable() {
    var g = G, root = document.getElementById("gzmj-root");
    if (!g || !root) return;
    var q = pend && pend.req;
    var canDiscard = q && q.type === "turn" ? (baotingMode ? q.baotingList : q.discards) : null;
    var ml = mySortedHand();
    var handHtml = ml.list.map(function (t, i) {
      var isNew = ml.drawn >= 0 && i === ml.list.length - 1;
      var dim = canDiscard && canDiscard.indexOf(t) < 0;
      var btOk = baotingMode && q && q.baotingList && q.baotingList.indexOf(t) >= 0;
      return tileHtml(t, {
        isNew: isNew,
        cls: (isNew ? "new" : "") + (pick === i ? " up" : "") + (dim ? " dim" : "") + (btOk ? " btok" : ""),
        attr: ' data-t="' + t + '" data-i="' + i + '"'
      });
    }).join("");

    var chongStatus = [];
    if (g.chongYao) chongStatus.push(g.chongYao.zeRen ? "责任幺鸡→" + NAMES[g.chongYao.holder] : "冲锋幺鸡→" + NAMES[g.chongYao.holder]);
    if (g.chongWu) chongStatus.push(g.chongWu.zeRen ? "责任乌骨→" + NAMES[g.chongWu.holder] : "冲锋乌骨→" + NAMES[g.chongWu.holder]);

    root.className = "gzmj-app gzmj-in-game";
    root.innerHTML =
      '<div class="gzmj-board">' +
        '<div class="gzmj-topbar">' +
          '<div class="gzmj-tb-meta">' +
            '<span class="gzmj-pill-mode">' + esc(g.cfg.name) + (g.cfg.mult > 1 ? " · " + g.cfg.mult + "×" : "") + '</span>' +
            '<span>底分 <b>' + n(g.base) + '</b></span>' +
            '<span>余牌 <b>' + g.wall.length + '</b></span>' +
            (g.cfg.week ? '<span class="gzmj-wk-tag">星期鸡 ' + g.dow + '点</span>' : '') +
          '</div>' +
          '<div class="gzmj-tb-btns">' +
            '<button type="button" class="gzmj-ico-btn" data-act="snd" aria-label="声音开关">' + (sndOn() ? "声开" : "静音") + '</button>' +
            '<button type="button" class="gzmj-ico-btn" data-act="quit">回大厅</button>' +
          '</div>' +
        '</div>' +
        '<div class="gzmj-table">' +
          oppHtml(2, "top") +
          oppHtml(3, "left") +
          '<div class="gzmj-mid">' +
            riverHtml(2, "rv-t") +
            riverHtml(3, "rv-l") +
            '<div class="gzmj-compass">' +
              [[2, "t"], [3, "l"], [1, "r"], [0, "b"]].map(function (x) {
                return '<i class="gzmj-w w-' + x[1] + (g.turn === x[0] ? " on" : "") + '" data-nolang="1">' + "东南西北".charAt((x[0] - g.dealer + 4) % 4) + '</i>';
              }).join("") +
              '<b>' + g.wall.length + '</b><small>余张</small>' +
            '</div>' +
            riverHtml(1, "rv-r") +
            riverHtml(0, "rv-b") +
          '</div>' +
          oppHtml(1, "right") +
        '</div>' +
        '<div class="gzmj-banner' + (g.flash ? " flash-" + g.flash : "") + '">' +
          '<span>' + esc(g.msg || "牌局进行中") + '</span>' +
          (chongStatus.length ? '<em class="gzmj-chong-bar">' + esc(chongStatus.join(" · ")) + '</em>' : '') +
        '</div>' +
        '<div class="gzmj-me' + (g.turn === 0 ? " on" : "") + '">' +
          '<div class="gzmj-oh"><b>你</b>' + seatBadges(0) +
            '<span class="gzmj-dou-hint">' + (hasDou(g, 0) ? "通行证已解锁" : g.baoting[0] ? "报听免豆" : "无豆限自摸/大牌") + '</span>' +
            '<span class="gzmj-sc' + (g.score[0] > 0 ? " pos" : g.score[0] < 0 ? " neg" : "") + '">' + sgn(g.score[0]) + '</span>' +
          '</div>' +
          '<div class="gzmj-melds">' + meldsHtml(0) + '</div>' +
          '<div class="gzmj-hand">' + handHtml + '</div>' +
          actionBarHtml() +
        '</div>' +
      '</div>';
  }

  // ---------- C. 3D 翻鸡开奖仪式浮层 ----------
  function showRevealModal() {
    var g = G, root = document.getElementById("gzmj-root");
    if (!g || !root) return;
    var meTotal = g.score[0];
    var newBal = Math.max(0, beans() + meTotal);
    lsSet("gzmj:beans", newBal);

    // 更新本机战绩与连庄
    var st = getStats();
    st.plays++;
    var iWon = g.winners.some(function (w) { return w.seat === 0; });
    if (iWon || meTotal > 0) st.wins++;
    if (meTotal > st.best) st.best = meTotal;
    saveStats(st);

    if (g.winners.some(function (w) { return w.seat === g.dealer; })) {
      winStreak = g.streak + 1;
    } else if (g.winners.length > 0) {
      dealerSeat = g.winners[0].seat;
      winStreak = 0;
    } else {
      dealerSeat = (g.dealer + 1) % 4;
      winStreak = 0;
    }

    var cs = g.chickenSummary, bd = g.breakdown;
    var hasFlip = cs.flipTile >= 0;
    var headline = g.winners.length
      ? (g.winners.some(function (w) { return w.qiangGang; }) ? "⚡ 抢杠烧鸡大逆转！"
        : g.winners.some(function (w) { return w.gangPao; }) ? "🌋 热炮全烧大翻盘！"
        : g.winners.some(function (w) { return w.shabao; }) ? "💥 天听杀报暴击！"
        : g.winners.some(function (w) { return w.gangHua; }) ? "🌸 杠上开花！"
        : iWon ? "胡牌抓鸡大丰收！" : NAMES[g.winners[0].seat] + "胡牌 · 翻鸡开奖")
      : "流局查叫结算";

    var flipStageHtml = hasFlip
      ? '<div class="gzmj-flip-stage">' +
          '<div class="gzmj-flip-card" id="gzmj-flip-card">' +
            '<div class="gzmj-flip-face gzmj-flip-back"><span>翻鸡</span></div>' +
            '<div class="gzmj-flip-face gzmj-flip-front">' + tileHtml(cs.flipTile, { cls: "flip-big" }) + '</div>' +
          '</div>' +
          '<div class="gzmj-flip-info" id="gzmj-flip-info">' +
            '<div class="gzmj-flip-lbl">翻开牌墙：<b>' + tn(cs.flipTile) + '</b></div>' +
            '<div class="gzmj-flip-targets">' +
              '<span>本局捉鸡：</span>' +
              cs.flipChickens.map(function (t) { return tileHtml(t, { sm: true, cls: "hit-glow" }); }).join("") +
            '</div>' +
            (cs.goldYao ? '<div class="gzmj-gold-hit">撞中幺鸡 · 全场金幺鸡 ×2！</div>' : '') +
            (cs.goldWu ? '<div class="gzmj-gold-hit wu">撞中 8 筒 · 全场金乌骨鸡 ×4！</div>' : '') +
          '</div>' +
        '</div>'
      : '<div class="gzmj-no-flip">牌墙已摸尽 · 本局流局查叫（按手牌与常鸡清算）</div>';

    var jiGridHtml = cs.cards.length
      ? '<div class="gzmj-ji-grid" id="gzmj-ji-grid">' + cs.cards.slice(0, 10).map(function (c, idx) {
          return '<div class="gzmj-ji-item' + (c.hot ? " hot" : "") + (c.seat === 0 ? " mine" : "") + '" data-idx="' + idx + '">' +
            tileHtml(c.tile, { sm: true }) +
            '<div class="gzmj-ji-meta">' +
              '<b class="gzmj-ji-name">' + esc(c.title) + '</b>' +
              '<div class="gzmj-ji-bot"><small>' + NAMES[c.seat] + ' · ' + c.count + '只 (' + esc(c.badge) + ')</small><em class="gzmj-ji-val">+' + n(c.totalAmt) + '</em></div>' +
            '</div>' +
          '</div>';
        }).join("") + '</div>'
      : '<p class="gzmj-ji-empty">本局听牌玩家均未捉到鸡牌</p>';

    var notesHtml = bd.notes.length
      ? '<ul class="gzmj-notes">' + bd.notes.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + '</ul>'
      : "";

    var tableRows = [0, 1, 2, 3].map(function (s) {
      return '<tr class="' + (s === 0 ? "me-row" : "") + '">' +
        '<td>' + NAMES[s] + (g.dealer === s ? '<sup>庄</sup>' : '') + (g.burned[s] ? '<em>烧</em>' : '') + '</td>' +
        '<td>' + sgn(bd.hu[s]) + '</td>' +
        '<td>' + sgn(bd.dou[s]) + '</td>' +
        '<td>' + sgn(bd.ji[s]) + '</td>' +
        '<td class="' + (g.score[s] >= 0 ? "pos" : "neg") + '"><b>' + sgn(g.score[s]) + '</b></td>' +
      '</tr>';
    }).join("");

    var modal = document.createElement("div");
    modal.className = "gzmj-modal-wrap";
    modal.id = "gzmj-reveal";
    modal.innerHTML =
      '<div class="gzmj-modal" role="dialog" aria-modal="true" aria-label="翻鸡开奖结算">' +
        '<div class="gzmj-m-hd">' +
          '<h2>' + esc(headline) + '</h2>' +
          '<div class="gzmj-m-hd-r">' +
            '<button type="button" class="gzmj-skip" data-act="skip_anim">跳过动画</button>' +
            '<button type="button" class="gzmj-m-x" data-act="lobby" aria-label="关闭返回大厅">✕</button>' +
          '</div>' +
        '</div>' +
        '<div class="gzmj-m-body">' +
          flipStageHtml +
          '<div class="gzmj-m-sub">本局命中鸡牌明细</div>' +
          jiGridHtml +
          '<div class="gzmj-total-box ' + (meTotal >= 0 ? "pos" : "neg") + '">' +
            '<div class="gzmj-t-split"><span>牌型 ' + sgn(bd.hu[0]) + '</span><span>豆 ' + sgn(bd.dou[0]) + '</span><span>鸡 ' + sgn(bd.ji[0]) + '</span></div>' +
            '<div class="gzmj-t-num" id="gzmj-total-num">' + sgn(meTotal) + ' 豆</div>' +
            '<div class="gzmj-t-bal">当前欢乐豆余额：<b>' + n(newBal) + '</b></div>' +
          '</div>' +
          '<table class="gzmj-res-tbl"><thead><tr><th>玩家</th><th>牌型</th><th>豆分</th><th>鸡分</th><th>合计</th></tr></thead><tbody>' + tableRows + '</tbody></table>' +
          notesHtml +
        '</div>' +
        '<div class="gzmj-m-foot">' +
          '<button type="button" class="gzmj-btn-ghost" data-act="lobby">回大厅</button>' +
          '<button type="button" class="gzmj-cta" data-act="start">再抓一局</button>' +
        '</div>' +
      '</div>';

    var old = document.getElementById("gzmj-reveal");
    if (old) old.remove();
    root.appendChild(modal);

    // 仪式感分步动效：180ms 入场 -> 520ms 翻牌 -> 每 80ms 点亮一只鸡
    clearRevealTimers();
    var reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced || !hasFlip) {
      finishRevealAnim();
      return;
    }
    revealTimers.push(setTimeout(function () {
      var fc = document.getElementById("gzmj-flip-card");
      if (fc) fc.classList.add("flipped");
      sfx(cs.goldYao || cs.goldWu ? "gold" : "flip");
    }, 220));
    revealTimers.push(setTimeout(function () {
      var fi = document.getElementById("gzmj-flip-info");
      if (fi) fi.classList.add("show");
      var items = document.querySelectorAll("#gzmj-ji-grid .gzmj-ji-item");
      Array.prototype.forEach.call(items, function (el, idx) {
        revealTimers.push(setTimeout(function () { el.classList.add("lit"); }, idx * 80));
      });
    }, 760));
    revealTimers.push(setTimeout(function () {
      var sk = document.querySelector("#gzmj-reveal .gzmj-skip");
      if (sk) sk.hidden = true;
    }, 760 + Math.min(cs.cards.length, 10) * 80 + 260));
  }

  function finishRevealAnim() {
    clearRevealTimers();
    var fc = document.getElementById("gzmj-flip-card"); if (fc) fc.classList.add("flipped");
    var fi = document.getElementById("gzmj-flip-info"); if (fi) fi.classList.add("show");
    var items = document.querySelectorAll("#gzmj-ji-grid .gzmj-ji-item");
    Array.prototype.forEach.call(items, function (el) { el.classList.add("lit"); });
    var sk = document.querySelector("#gzmj-reveal .gzmj-skip"); if (sk) sk.hidden = true;
  }

  // ---------- D. 单机对局循环与事件委托 ----------
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function startMatch() {
    clearRevealTimers();
    if (beans() <= 0) lsSet("gzmj:beans", 20000);
    var cfg = loadCfg(), base = getBase(), my = ++run;
    var g = G = newGame({ base: base, cfg: cfg, dealer: dealerSeat, streak: winStreak });
    var it = play(g), r;
    pend = null; pick = -1; baotingMode = false;

    function alive() { return my === run && !!document.getElementById("gzmj-root"); }
    function ask(q) {
      return new Promise(function (res) {
        pend = { req: q, res: res };
        pick = -1; baotingMode = false;
        paintTable();
      });
    }
    function loop() {
      if (!alive()) return;
      if (r.done) { paintTable(); showRevealModal(); return; }
      var q = r.value, p, ans;
      if (q.type === "ev") {
        paintTable();
        sfx(q.ev, g.last ? g.last.tile : -1, g.winners.length && g.winners[0].zimo);
        p = sleep(DELAY[q.ev] || 420);
      } else if (q.seat === 0 && !q.locked) {
        p = ask(q);
      } else {
        ans = bot(g, q);
        if (q.type === "turn" || (q.type === "claim" && ans !== "pass")) {
          paintTable();
          p = sleep(q.seat === 0 ? 520 : 420).then(function () { return ans; });
        } else {
          p = Promise.resolve(ans);
        }
      }
      p.then(function (v) {
        if (!alive()) return;
        pend = null; pick = -1; baotingMode = false;
        r = it.next(v);
        loop();
      }).catch(function (err) {
        if (!alive()) return;
        G = null; pend = null;
        if (window.console) console.error("gzmj", err);
        renderLobby();
      });
    }
    try { r = it.next(); loop(); } catch (e) { if (window.console) console.error("gzmj", e); renderLobby(); }
  }

  function resolvePend(v) { var p = pend; if (!p) return; pend = null; p.res(v); }

  function onClick(e) {
    if (!document.getElementById("gzmj-root") || !e.target || !e.target.closest) return;
    var el = e.target.closest("[data-act],[data-preset],[data-toggle],[data-base],[data-t]");
    if (!el || !el.closest("#gzmj-root")) return;
    sndWake();
    try {
      var pr = el.getAttribute("data-preset");
      if (pr && PRESETS[pr]) {
        lsSet("gzmj:preset", pr);
        ["swing", "week", "baoting", "repao"].forEach(function (k) { lsSet("gzmj:opt:" + k, PRESETS[pr][k] ? "1" : "0"); });
        renderLobby();
        return;
      }
      var tg = el.getAttribute("data-toggle");
      if (tg) {
        var cur = loadCfg();
        lsSet("gzmj:opt:" + tg, cur[tg] ? "0" : "1");
        renderLobby();
        return;
      }
      var bs = el.getAttribute("data-base");
      if (bs) { lsSet("gzmj:base", bs); renderLobby(); return; }

      var act = el.getAttribute("data-act");
      if (act === "refill") { lsSet("gzmj:beans", 20000); renderLobby(); return; }
      if (act === "start") { startMatch(); return; }
      if (act === "lobby" || act === "quit") { renderLobby(); return; }
      if (act === "skip_anim") { finishRevealAnim(); return; }
      if (act === "snd") { lsSet("gzmj:snd", sndOn() ? "0" : "1"); if (sndOn()) sndWake(); paintTable(); return; }

      var q = pend && pend.req;
      if (!q) return;
      if (act === "zimo") { resolvePend({ hu: true }); return; }
      if (act && act.indexOf("gang") === 0) { resolvePend({ gang: Number(act.slice(4)) }); return; }
      if (act === "toggle_bt") { baotingMode = !baotingMode; pick = -1; paintTable(); return; }
      if (act === "hu" || act === "peng" || act === "pass") { resolvePend(act); return; }
      if (act === "cgang") { resolvePend("gang"); return; }

      if (el.getAttribute("data-t") != null && q.type === "turn") {
        var i = Number(el.getAttribute("data-i")), t = Number(el.getAttribute("data-t"));
        if (baotingMode) {
          if (q.baotingList && q.baotingList.indexOf(t) >= 0) resolvePend({ baoting: t });
          return;
        }
        if (q.discards.indexOf(t) < 0) return;
        if (pick === i) resolvePend({ discard: t });
        else { pick = i; paintTable(); }
      }
    } catch (err) {
      if (window.console) console.error("gzmj", err);
    }
  }

  A.pages.gzmj = function () {
    try {
      if (!bound) { bound = true; document.addEventListener("click", onClick); }
      if (document.getElementById("gzmj-root")) return;
      A.app.innerHTML = '<section id="gzmj-root" class="gzmj-app"></section>';
      renderLobby();
    } catch (e) {
      A.app.innerHTML = '<section class="card"><p class="note">贵州捉鸡麻将页面加载失败，请刷新重试。</p></section>';
    }
  };
})();
