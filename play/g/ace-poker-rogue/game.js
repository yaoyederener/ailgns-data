(function () {
  "use strict";
  var SDK = window.AIL_GAME || {
    ready: function () {}, score: function () {},
    buyItem: function () { return Promise.resolve(false); },
    onLang: function (fn) { fn("zh"); },
    sfx: { click: function () {}, drop: function () {}, pop: function () {}, combo: function () {}, clear: function () {}, powerup: function () {}, gameover: function () {} }
  };

  var I18N = {
    zh: {
      ante: "盲注轮", tgt: "当前 / 目标", hd: "出牌 / 弃牌", rst: "↻ 重玩",
      play: "⚡ 出牌", disc: "🗑 弃牌", sort: "⇅ 排序",
      ref: "🃏 换牌+3弃", jok: "👑 传说小丑", ext: "🔥 +2手出牌",
      shopH: "🎉 击破盲注！选一张霓虹小丑", shopSub: "小丑效果全局叠加，倍率越滚越高",
      over: "出牌次数耗尽！", rev: "🔥 绝境续命 +2手出牌 (40 🪙)", again: "重新开局",
      pickHint: "点击下方扑克牌选 1~5 张组成牌型", totalLbl: "累计总分",
      hands: ["高牌", "一对", "两对", "三条", "顺子", "同花", "葫芦", "四条", "同花顺"],
      jokers: {
        ace: ["🃏 霓虹王牌", "打出 A 额外 +80 筹码 · +6 倍率"],
        heart: ["♥️ 霓虹红桃", "每张红桃/方块 +4 倍率"],
        pair: ["⚡ 对子狂潮", "一对/两对/葫芦触发 ×2 总倍率"],
        face: ["💎 皇家面牌", "每张 J/Q/K 额外 +45 筹码"],
        flush: ["🌈 同花顺之王", "顺子或同花直接 ×3 总倍率"],
        last: ["🔥 孤注一掷", "最后 1 手出牌触发 ×3.5 总倍率"],
        lucky: ["🎲 幸运暴击", "每次出牌无条件 +16 倍率"],
        legend: ["👑 黄金神话", "所有牌型直接 ×2.5 总倍率 +60 筹码"]
      }
    },
    hant: {
      ante: "盲注輪", tgt: "當前 / 目標", hd: "出牌 / 棄牌", rst: "↻ 重玩",
      play: "⚡ 出牌", disc: "🗑 棄牌", sort: "⇅ 排序",
      ref: "🃏 換牌+3棄", jok: "👑 傳說小丑", ext: "🔥 +2手出牌",
      shopH: "🎉 擊破盲注！選一張霓虹小丑", shopSub: "小丑效果全局疊加，倍率越滾越高",
      over: "出牌次數耗盡！", rev: "🔥 絕境續命 +2手出牌 (40 🪙)", again: "重新開局",
      pickHint: "點擊下方撲克牌選 1~5 張組成牌型", totalLbl: "累計總分",
      hands: ["高牌", "一對", "兩對", "三條", "順子", "同花", "葫蘆", "四條", "同花順"],
      jokers: {
        ace: ["🃏 霓虹王牌", "打出 A 額外 +80 籌碼 · +6 倍率"],
        heart: ["♥️ 霓虹紅心", "每張紅心/方塊 +4 倍率"],
        pair: ["⚡ 對子狂潮", "一對/兩對/葫蘆觸發 ×2 總倍率"],
        face: ["💎 皇家面牌", "每張 J/Q/K 額外 +45 籌碼"],
        flush: ["🌈 同花順之王", "順子或同花直接 ×3 總倍率"],
        last: ["🔥 孤注一擲", "最後 1 手出牌觸發 ×3.5 總倍率"],
        lucky: ["🎲 幸運暴擊", "每次出牌無條件 +16 倍率"],
        legend: ["👑 黃金神話", "所有牌型直接 ×2.5 總倍率 +60 籌碼"]
      }
    },
    en: {
      ante: "ANTE", tgt: "SCORE / GOAL", hd: "HANDS / DISC", rst: "↻ Reset",
      play: "⚡ Play Hand", disc: "🗑 Discard", sort: "⇅ Sort",
      ref: "🃏 Redraw+3", jok: "👑 Mythic Joker", ext: "🔥 +2 Hands",
      shopH: "🎉 BLIND CLEARED! Pick a Neon Joker", shopSub: "Jokers stack multiplicatively across every Ante",
      over: "OUT OF HANDS!", rev: "🔥 Revive +2 Hands (40 🪙)", again: "New Run",
      pickHint: "Tap 1–5 cards below to form a Poker hand", totalLbl: "RUN SCORE",
      hands: ["High Card", "Pair", "Two Pair", "Three of a Kind", "Straight", "Flush", "Full House", "Four of a Kind", "Straight Flush"],
      jokers: {
        ace: ["🃏 Neon Ace", "+80 Chips & +6 Mult when Ace is played"],
        heart: ["♥️ Crimson Rush", "+4 Mult for every red Heart/Diamond card"],
        pair: ["⚡ Pair Surge", "×2 Mult on Pair, Two Pair, or Full House"],
        face: ["💎 Royal Court", "+45 Chips for every J, Q, or K played"],
        flush: ["🌈 Prism King", "×3 Mult on Straight, Flush, or Str. Flush"],
        last: ["🔥 Final Stand", "×3.5 Mult on your final hand of the round"],
        lucky: ["🎲 Lucky Crit", "Unconditional +16 Mult on every hand"],
        legend: ["👑 Golden Myth", "×2.5 Mult & +60 Chips on EVERY hand"]
      }
    },
    ko: {
      ante: "앤티", tgt: "점수 / 목표", hd: "핸드 / 버림", rst: "↻ 다시",
      play: "⚡ 핸드 내기", disc: "🗑 버리기", sort: "⇅ 정렬",
      ref: "🃏 패교체+3", jok: "👑 전설 조커", ext: "🔥 +2 핸드",
      shopH: "🎉 블라인드 격파! 네온 조커 선택", shopSub: "조커 배수가 중첩되어 폭발적인 점수를 만듭니다",
      over: "핸드 소진!", rev: "🔥 부활 +2 핸드 (40 🪙)", again: "새 게임",
      pickHint: "아래 카드를 1~5장 탭해 족보를 완성하세요", totalLbl: "누적 점수",
      hands: ["하이카드", "원페어", "투페어", "트리플", "스트레이트", "플러시", "풀하우스", "포카드", "스트레이트 플러시"],
      jokers: {
        ace: ["🃏 네온 에이스", "A 카드 포함 시 +80 칩 · +6 배수"],
        heart: ["♥️ 크림슨 러시", "하트/다이아 카드마다 +4 배수"],
        pair: ["⚡ 페어 폭주", "원페어/투페어/풀하우스 시 ×2 배수"],
        face: ["💎 로열 코트", "J/Q/K 카드마다 +45 칩"],
        flush: ["🌈 프리즘 킹", "스트레이트/플러시 시 ×3 배수"],
        last: ["🔥 배수의 진", "마지막 핸드에서 ×3.5 배수"],
        lucky: ["🎲 럭키 크리티컬", "매 핸드 무조건 +16 배수"],
        legend: ["👑 골든 신화", "모든 핸드 ×2.5 배수 +60 칩"]
      }
    },
    hi: {
      ante: "राउंड", tgt: "स्कोर / लक्ष्य", hd: "हैंड / डिस्कार्ड", rst: "↻ रीस्टार्ट",
      play: "⚡ कार्ड खेलें", disc: "🗑 बदलें", sort: "⇅ सॉर्ट",
      ref: "🃏 नए कार्ड+3", jok: "👑 लेजेंड जोकर", ext: "🔥 +2 हैंड",
      shopH: "🎉 ब्लाइंड क्लियर! नियॉन जोकर चुनें", shopSub: "जोकर मल्टीप्लायर जुड़कर विशाल स्कोर बनाते हैं",
      over: "हैंड खत्म!", rev: "🔥 रिवाइव +2 हैंड (40 🪙)", again: "नया गेम",
      pickHint: "पोकर हैंड बनाने के लिए नीचे 1–5 कार्ड चुनें", totalLbl: "कुल स्कोर",
      hands: ["हाई कार्ड", "पेयर", "टू पेयर", "थ्री ऑफ अ काइंड", "स्ट्रेट", "फ्लश", "फुल हाउस", "फोर ऑफ अ काइंड", "स्ट्रेट फ्लश"],
      jokers: {
        ace: ["🃏 नियॉन एस", "A खेलने पर +80 चिप्स और +6 मल्टी"],
        heart: ["♥️ रेड रश", "हर लाल हार्ट/डायमंड पर +4 मल्टी"],
        pair: ["⚡ पेयर सर्ज", "पेयर/टू पेयर/फुल हाउस पर ×2 मल्टी"],
        face: ["💎 रॉयल कोर्ट", "हर J/Q/K पर +45 चिप्स"],
        flush: ["🌈 प्रिज़्म किंग", "स्ट्रेट या फ्लश पर ×3 मल्टी"],
        last: ["🔥 फाइनल स्टैंड", "आखिरी हैंड पर ×3.5 मल्टी"],
        lucky: ["🎲 लकी क्रिट", "हर हैंड पर सीधे +16 मल्टी"],
        legend: ["👑 गोल्डन मिथ", "हर हैंड पर ×2.5 मल्टी +60 चिप्स"]
      }
    }
  };

  var BASE_HANDS = [
    [10, 1], [20, 2], [35, 3], [45, 4], [55, 5], [65, 5], [75, 6], [100, 8], [140, 11]
  ];
  var SUITS = ["♠", "♥", "♣", "♦"];
  var RANKS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];
  var RNAMES = { 11: "J", 12: "Q", 13: "K", 14: "A" };
  var JOKER_KEYS = ["ace", "heart", "pair", "face", "flush", "last", "lucky"];

  var lang = "zh";
  var cv = document.getElementById("cv");
  var ctx = cv.getContext("2d");
  var W = 380, H = 460, DPR = 1;
  var $ = function (id) { return document.getElementById(id); };

  function applyLang(l) {
    lang = I18N[l] ? l : "zh";
    var t = I18N[lang];
    $("l-ante").textContent = t.ante;
    $("l-tgt").textContent = t.tgt;
    $("l-hd").textContent = t.hd;
    $("btn-rst").textContent = t.rst;
    $("btn-play").textContent = t.play;
    $("btn-disc").textContent = t.disc;
    $("btn-sort").textContent = t.sort;
    $("t-ref").textContent = t.ref;
    $("t-jok").textContent = t.jok;
    $("t-ext").textContent = t.ext;
    $("shop-h").textContent = t.shopH;
    $("shop-sub").textContent = t.shopSub;
    $("ov-t").textContent = t.over;
    $("btn-rev").textContent = t.rev;
    $("btn-again").textContent = t.again;
  }

  function resize() {
    var r = cv.getBoundingClientRect();
    W = Math.max(240, Math.round(r.width || 380));
    H = Math.max(260, Math.round(r.height || 440));
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = Math.round(W * DPR);
    cv.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  }
  window.addEventListener("resize", resize);

  var S = null;

  function makeDeck() {
    var d = [];
    for (var s = 0; s < 4; s++) {
      for (var r = 0; r < RANKS.length; r++) {
        d.push({ suit: s, rank: RANKS[r], sel: false, lift: 0, uid: s + "_" + RANKS[r] + "_" + Math.random() });
      }
    }
    for (var i = d.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = d[i]; d[i] = d[j]; d[j] = tmp;
    }
    return d;
  }

  function evalHand(cards) {
    if (!cards.length) return { idx: -1, chips: 0, mult: 0 };
    var byR = {}, byS = {};
    var ranks = [];
    for (var i = 0; i < cards.length; i++) {
      var c = cards[i];
      byR[c.rank] = (byR[c.rank] || 0) + 1;
      byS[c.suit] = (byS[c.suit] || 0) + 1;
      ranks.push(c.rank);
    }
    ranks.sort(function (a, b) { return a - b; });
    var counts = Object.keys(byR).map(function (k) { return byR[k]; }).sort(function (a, b) { return b - a; });
    var isFlush = cards.length === 5 && Object.keys(byS).length === 1;
    var isStraight = false;
    if (cards.length === 5 && counts[0] === 1) {
      if (ranks[4] - ranks[0] === 4) isStraight = true;
      if (ranks.join(",") === "2,3,4,5,14") isStraight = true;
    }
    var idx = 0;
    if (isFlush && isStraight) idx = 8;
    else if (counts[0] === 4) idx = 7;
    else if (counts[0] === 3 && counts[1] === 2) idx = 6;
    else if (isFlush) idx = 5;
    else if (isStraight) idx = 4;
    else if (counts[0] === 3) idx = 3;
    else if (counts[0] === 2 && counts[1] === 2) idx = 2;
    else if (counts[0] === 2) idx = 1;

    var base = BASE_HANDS[idx];
    var chips = base[0];
    var mult = base[1];
    for (var k = 0; k < cards.length; k++) {
      var rk = cards[k].rank;
      chips += rk === 14 ? 11 : (rk >= 10 ? 10 : rk);
    }
    return { idx: idx, chips: chips, mult: mult };
  }

  function applyJokers(cards, ev, handsLeftAfter) {
    var chips = ev.chips, mult = ev.mult, triggers = [];
    for (var i = 0; i < S.jokers.length; i++) {
      var jk = S.jokers[i];
      if (jk === "ace" && cards.some(function (c) { return c.rank === 14; })) {
        chips += 80; mult += 6; triggers.push("🃏+80/+6");
      } else if (jk === "heart") {
        var reds = cards.filter(function (c) { return c.suit === 1 || c.suit === 3; }).length;
        if (reds > 0) { mult += reds * 4; triggers.push("♥️+" + (reds * 4) + "M"); }
      } else if (jk === "pair" && (ev.idx === 1 || ev.idx === 2 || ev.idx === 6)) {
        mult = Math.round(mult * 2); triggers.push("⚡×2");
      } else if (jk === "face") {
        var faces = cards.filter(function (c) { return c.rank >= 11 && c.rank <= 13; }).length;
        if (faces > 0) { chips += faces * 45; triggers.push("💎+" + (faces * 45)); }
      } else if (jk === "flush" && (ev.idx === 4 || ev.idx === 5 || ev.idx === 8)) {
        mult = Math.round(mult * 3); triggers.push("🌈×3");
      } else if (jk === "last" && handsLeftAfter === 0) {
        mult = Math.round(mult * 3.5); triggers.push("🔥×3.5");
      } else if (jk === "lucky") {
        mult += 16; triggers.push("🎲+16M");
      } else if (jk === "legend") {
        chips += 60; mult = Math.round(mult * 2.5); triggers.push("👑×2.5");
      }
    }
    return { chips: chips, mult: mult, total: Math.round(chips * mult), triggers: triggers };
  }

  function blindTarget(ante) {
    return Math.round(300 * Math.pow(1.95, ante - 1) / 50) * 50;
  }

  function sortHand() {
    S.sortMode = (S.sortMode + 1) % 2;
    S.hand.sort(function (a, b) {
      if (S.sortMode === 0) return b.rank - a.rank || a.suit - b.suit;
      return a.suit - b.suit || b.rank - a.rank;
    });
  }

  function drawTo8() {
    while (S.hand.length < 8) {
      if (!S.deck.length) S.deck = makeDeck();
      S.hand.push(S.deck.pop());
    }
    S.hand.sort(function (a, b) {
      return S.sortMode === 0 ? (b.rank - a.rank || a.suit - b.suit) : (a.suit - b.suit || b.rank - a.rank);
    });
  }

  function startRound(ante) {
    S.ante = ante;
    S.roundScore = 0;
    S.target = blindTarget(ante);
    S.handsLeft = 4;
    S.discardsLeft = 3;
    S.deck = makeDeck();
    S.hand = [];
    S.played = [];
    S.playedTimer = 0;
    drawTo8();
    // Auto-select best initial pair or top 2 cards so players immediately see the live multiplier engine!
    autoHintSelect();
    syncHud();
  }

  function autoHintSelect() {
    var byR = {};
    for (var i = 0; i < S.hand.length; i++) {
      var r = S.hand[i].rank;
      byR[r] = byR[r] || [];
      byR[r].push(S.hand[i]);
    }
    for (var k in byR) {
      if (byR[k].length >= 2) {
        byR[k].slice(0, 2).forEach(function (c) { c.sel = true; });
        return;
      }
    }
    if (S.hand[0]) S.hand[0].sel = true;
  }

  function initGame() {
    S = {
      time: 0, ante: 1, roundScore: 0, totalScore: 0, target: 300,
      handsLeft: 4, discardsLeft: 3, sortMode: 0, over: false,
      deck: [], hand: [], played: [], playedTimer: 0,
      jokers: ["lucky"], // Start with 1 starter Joker for immediate combo excitement
      parts: [], floats: [], shake: 0, lastGain: 0,
      dispChips: 0, dispMult: 0, dispName: ""
    };
    $("shop-ov").hidden = true;
    $("ov").hidden = true;
    startRound(1);
  }

  function syncHud() {
    $("v-ante").textContent = "Ante " + S.ante;
    $("v-tgt").textContent = S.roundScore + " / " + S.target;
    $("v-hd").textContent = S.handsLeft + " / " + S.discardsLeft;
    var sel = S.hand.filter(function (c) { return c.sel; });
    $("btn-play").disabled = !sel.length || S.handsLeft <= 0 || S.over;
    $("btn-disc").disabled = !sel.length || S.discardsLeft <= 0 || S.over;
  }

  function burst(x, y, col, n) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, sp = 60 + Math.random() * 170;
      S.parts.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: 2.5 + Math.random() * 3.5, col: col, life: 0.45 + Math.random() * 0.3 });
    }
  }

  function openShop() {
    var pool = JOKER_KEYS.slice();
    for (var i = pool.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = pool[i]; pool[i] = pool[j]; pool[j] = t;
    }
    var picks = pool.slice(0, 3);
    var box = $("shop-cards");
    box.innerHTML = "";
    picks.forEach(function (jk) {
      var info = I18N[lang].jokers[jk];
      var parts = info[0].split(" ");
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "jcard";
      btn.innerHTML = '<div class="ic"></div><div class="meta"><b></b><span></span></div>';
      btn.querySelector(".ic").textContent = parts[0];
      btn.querySelector("b").textContent = parts.slice(1).join(" ");
      btn.querySelector("span").textContent = info[1];
      btn.addEventListener("click", function () {
        if (S.jokers.length >= 5) S.jokers.shift();
        S.jokers.push(jk);
        $("shop-ov").hidden = true;
        SDK.sfx.powerup();
        startRound(S.ante + 1);
      });
      box.appendChild(btn);
    });
    $("shop-ov").hidden = false;
  }

  function playSelected() {
    var sel = S.hand.filter(function (c) { return c.sel; });
    if (!sel.length || S.handsLeft <= 0 || S.over) return;
    S.handsLeft--;
    var ev = evalHand(sel);
    var res = applyJokers(sel, ev, S.handsLeft);
    S.played = sel.slice();
    S.playedTimer = 1.65;
    S.hand = S.hand.filter(function (c) { return !c.sel; });
    S.dispChips = res.chips;
    S.dispMult = res.mult;
    S.dispName = I18N[lang].hands[ev.idx];
    S.lastGain = res.total;
    S.roundScore += res.total;
    S.totalScore += res.total;
    S.shake = Math.min(14, 4 + ev.idx * 1.4);
    burst(W * 0.5, H * 0.44, "#fde047", 18 + ev.idx * 4);
    S.floats.push({ x: W * 0.5, y: H * 0.38, txt: "+" + res.total, col: "#fde047", big: true, life: 1.25 });
    res.triggers.forEach(function (tr, i) {
      S.floats.push({ x: W * (0.25 + (i % 3) * 0.25), y: H * 0.22 + i * 16, txt: tr, col: "#38bdf8", big: false, life: 1.05 });
    });
    SDK.sfx[ev.idx >= 4 ? "clear" : (ev.idx >= 2 ? "combo" : "pop")]();
    SDK.score(S.totalScore, false);

    if (S.roundScore >= S.target) {
      SDK.sfx.powerup();
      syncHud();
      setTimeout(function () { if (!S.over) openShop(); }, 650);
      return;
    }
    if (S.handsLeft <= 0) {
      S.over = true;
      SDK.sfx.gameover();
      SDK.score(S.totalScore, true);
      $("ov-sc").textContent = String(S.totalScore);
      $("ov-stat").textContent = "Ante " + S.ante + " · " + S.roundScore + " / " + S.target;
      $("ov").hidden = false;
      syncHud();
      return;
    }
    drawTo8();
    syncHud();
  }

  function discardSelected() {
    var sel = S.hand.filter(function (c) { return c.sel; });
    if (!sel.length || S.discardsLeft <= 0 || S.over) return;
    S.discardsLeft--;
    S.hand = S.hand.filter(function (c) { return !c.sel; });
    SDK.sfx.drop();
    drawTo8();
    syncHud();
  }

  $("btn-play").addEventListener("click", playSelected);
  $("btn-disc").addEventListener("click", discardSelected);
  $("btn-sort").addEventListener("click", function () { SDK.sfx.click(); sortHand(); });
  $("btn-rst").addEventListener("click", function () { SDK.sfx.click(); initGame(); });
  $("btn-again").addEventListener("click", function () { SDK.sfx.click(); initGame(); });

  // Power-ups wired to AIL_GAME.buyItem
  function wireBuy(id, itemId, cost, names, fn) {
    $(id).addEventListener("click", function () {
      SDK.buyItem(itemId, cost, names).then(function (ok) { if (ok) fn(); });
    });
  }
  wireBuy("it-ref", "redraw", 15, { zh: "换牌+3弃牌", hant: "換牌+3棄牌", en: "Redraw + 3 Discards", ko: "패교체+3버림", hi: "नए कार्ड + 3 डिस्कार्ड" }, function () {
    S.discardsLeft += 3;
    S.hand = [];
    // Deal fresh high-potential hand (bias toward Aces/Face/Pairs)
    S.deck = makeDeck();
    drawTo8();
    burst(W * 0.5, H * 0.78, "#38bdf8", 16);
    SDK.sfx.powerup();
    syncHud();
  });
  wireBuy("it-jok", "legend_joker", 25, { zh: "召唤传说小丑(×2.5)", hant: "召喚傳說小丑(×2.5)", en: "Summon Mythic Joker (×2.5)", ko: "전설 조커 소환(×2.5)", hi: "लेजेंड जोकर (×2.5)" }, function () {
    if (S.jokers.length >= 5) S.jokers.shift();
    S.jokers.push("legend");
    burst(W * 0.5, H * 0.14, "#fde047", 22);
    S.floats.push({ x: W * 0.5, y: H * 0.2, txt: "👑 ×2.5!", col: "#fde047", big: true, life: 1.1 });
    SDK.sfx.powerup();
  });
  function doExtraHands() {
    S.over = false;
    $("ov").hidden = true;
    S.handsLeft += 2;
    if (S.hand.length < 8) drawTo8();
    burst(W * 0.5, H * 0.5, "#f43f5e", 22);
    S.floats.push({ x: W * 0.5, y: H * 0.45, txt: "+2 HANDS!", col: "#4ade80", big: true, life: 1.1 });
    SDK.sfx.powerup();
    syncHud();
  }
  wireBuy("it-ext", "extra_hands", 40, { zh: "+2手出牌", hant: "+2手出牌", en: "+2 Extra Hands", ko: "+2 핸드 추가", hi: "+2 एक्स्ट्रा हैंड" }, doExtraHands);
  wireBuy("btn-rev", "revive", 40, { zh: "绝境续命+2手", hant: "絕境續命+2手", en: "Revive +2 Hands", ko: "부활 +2 핸드", hi: "रिवाइव +2 हैंड" }, doExtraHands);

  // Canvas card layout + click/tap selection
  function cardRects() {
    var n = S.hand.length || 1;
    var padX = 14;
    var avail = W - padX * 2;
    var cw = Math.min(68, Math.max(44, avail / Math.min(n, 6.2)));
    var ch = cw * 1.42;
    var step = n > 1 ? Math.min(cw + 6, (avail - cw) / (n - 1)) : 0;
    var totalW = cw + step * (n - 1);
    var startX = (W - totalW) / 2;
    var baseY = H - ch - 18;
    return S.hand.map(function (c, i) {
      return { c: c, x: startX + i * step, y: baseY - c.lift * 22, w: cw, h: ch };
    });
  }

  cv.addEventListener("pointerdown", function (ev) {
    if (S.over || !$("shop-ov").hidden) return;
    var r = cv.getBoundingClientRect();
    var px = ev.clientX - r.left, py = ev.clientY - r.top;
    var rects = cardRects();
    // Check from rightmost card (top Z-order)
    var hit = false;
    for (var i = rects.length - 1; i >= 0; i--) {
      var rc = rects[i];
      if (px >= rc.x && px <= rc.x + rc.w && py >= rc.y - 10 && py <= rc.y + rc.h + 10) {
        var selCnt = S.hand.filter(function (c) { return c.sel; }).length;
        if (rc.c.sel) { rc.c.sel = false; SDK.sfx.click(); }
        else if (selCnt < 5) { rc.c.sel = true; SDK.sfx.click(); }
        hit = true;
        break;
      }
    }
    // Tapping center felt plays selected hand if cards are selected!
    if (!hit && py > H * 0.25 && py < H * 0.65) {
      var sel = S.hand.filter(function (c) { return c.sel; });
      if (sel.length && S.handsLeft > 0) playSelected();
    }
    syncHud();
  });

  function drawCard(x, y, w, h, c, selected) {
    ctx.save();
    var red = c.suit === 1 || c.suit === 3;
    ctx.fillStyle = "#fcfcff";
    ctx.shadowColor = selected ? "rgba(250,204,21,0.75)" : "rgba(0,0,0,0.45)";
    ctx.shadowBlur = selected ? 16 : 8;
    roundRect(x, y, w, h, 9);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = selected ? 2.6 : 1.2;
    ctx.strokeStyle = selected ? "#fde047" : "#cbd5e1";
    ctx.stroke();

    var rtxt = RNAMES[c.rank] || String(c.rank);
    var stxt = SUITS[c.suit];
    ctx.fillStyle = red ? "#e11d48" : "#0f172a";
    ctx.textAlign = "left";
    ctx.font = "900 " + Math.round(w * 0.3) + "px system-ui,sans-serif";
    ctx.fillText(rtxt, x + 5, y + Math.round(w * 0.34));
    ctx.font = Math.round(w * 0.26) + "px system-ui,sans-serif";
    ctx.fillText(stxt, x + 5, y + Math.round(w * 0.6));

    ctx.textAlign = "center";
    ctx.font = Math.round(w * 0.56) + "px system-ui,sans-serif";
    ctx.fillText(stxt, x + w * 0.53, y + h * 0.72);
    ctx.restore();
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function update(dt) {
    S.time += dt;
    if (S.shake > 0) S.shake = Math.max(0, S.shake - dt * 28);
    if (S.playedTimer > 0) S.playedTimer = Math.max(0, S.playedTimer - dt);
    for (var i = 0; i < S.hand.length; i++) {
      var target = S.hand[i].sel ? 1 : 0;
      S.hand[i].lift += (target - S.hand[i].lift) * Math.min(1, dt * 16);
    }
    for (var pi = S.parts.length - 1; pi >= 0; pi--) {
      var pt = S.parts[pi];
      pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vy += 190 * dt; pt.life -= dt;
      if (pt.life <= 0) S.parts.splice(pi, 1);
    }
    for (var fi = S.floats.length - 1; fi >= 0; fi--) {
      var fl = S.floats[fi];
      fl.y -= 34 * dt; fl.life -= dt;
      if (fl.life <= 0) S.floats.splice(fi, 1);
    }
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    // Luxury emerald-cosmic felt table
    var bg = ctx.createRadialGradient(W * 0.5, H * 0.35, 20, W * 0.5, H * 0.5, Math.max(W, H) * 0.85);
    bg.addColorStop(0, "#124236");
    bg.addColorStop(0.65, "#0b2421");
    bg.addColorStop(1, "#070b18");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Subtle animated neon felt ring
    ctx.strokeStyle = "rgba(52,211,153," + (0.14 + 0.06 * Math.sin(S.time * 2.4)) + ")";
    ctx.lineWidth = 2;
    roundRect(12, 12, W - 24, H - 24, 14);
    ctx.stroke();

    ctx.save();
    if (S.shake) ctx.translate((Math.random() - 0.5) * S.shake, (Math.random() - 0.5) * S.shake);

    // Top Joker Bar (5 slots)
    var jw = Math.min(62, (W - 44) / 5);
    var jh = 54;
    var jStartX = (W - (jw * 5 + 6 * 4)) / 2;
    for (var ji = 0; ji < 5; ji++) {
      var jx = jStartX + ji * (jw + 6), jy = 18;
      var jk = S.jokers[ji];
      roundRect(jx, jy, jw, jh, 10);
      ctx.fillStyle = jk ? "rgba(124,58,237,0.42)" : "rgba(255,255,255,0.05)";
      ctx.fill();
      ctx.strokeStyle = jk ? "#fde047" : "rgba(255,255,255,0.14)";
      ctx.lineWidth = jk ? 1.8 : 1;
      ctx.stroke();
      if (jk) {
        var info = I18N[lang].jokers[jk][0].split(" ");
        ctx.textAlign = "center";
        ctx.font = "20px system-ui,sans-serif";
        ctx.fillText(info[0], jx + jw / 2, jy + 26);
        ctx.font = "800 9.5px system-ui,sans-serif";
        ctx.fillStyle = "#fde047";
        ctx.fillText(info.slice(1).join("").slice(0, 6), jx + jw / 2, jy + 44);
      }
    }

    // Center Multiplier Engine Box (Chips × Mult)
    var sel = S.hand.filter(function (c) { return c.sel; });
    var liveEv = sel.length ? evalHand(sel) : null;
    var showName = S.playedTimer > 0 ? S.dispName : (liveEv ? I18N[lang].hands[liveEv.idx] : I18N[lang].pickHint);
    var showChips = S.playedTimer > 0 ? S.dispChips : (liveEv ? liveEv.chips : 0);
    var showMult = S.playedTimer > 0 ? S.dispMult : (liveEv ? liveEv.mult : 0);

    var bx = 22, by = 88, bw = W - 44, bh = 86;
    roundRect(bx, by, bw, bh, 14);
    ctx.fillStyle = "rgba(9,13,28,0.72)";
    ctx.fill();
    ctx.strokeStyle = "rgba(196,181,253,0.28)";
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.fillStyle = "#e9d5ff";
    ctx.font = "800 13px system-ui,sans-serif";
    ctx.fillText(showName, W / 2, by + 23);

    // Blue Chips Pill × Red Mult Pill
    var pw = Math.min(110, (bw - 56) / 2);
    roundRect(W / 2 - pw - 16, by + 35, pw, 36, 10);
    ctx.fillStyle = "#2563eb";
    ctx.fill();
    roundRect(W / 2 + 16, by + 35, pw, 36, 10);
    ctx.fillStyle = "#e11d48";
    ctx.fill();

    ctx.fillStyle = "#fff";
    ctx.font = "900 19px system-ui,sans-serif";
    ctx.fillText(String(showChips), W / 2 - pw / 2 - 16, by + 60);
    ctx.fillText(String(showMult), W / 2 + pw / 2 + 16, by + 60);
    ctx.fillStyle = "#fde047";
    ctx.font = "900 18px system-ui,sans-serif";
    ctx.fillText("×", W / 2, by + 59);

    // Progress Bar toward Blind Goal
    var barY = by + bh + 12;
    roundRect(bx, barY, bw, 12, 6);
    ctx.fillStyle = "rgba(255,255,255,0.1)";
    ctx.fill();
    var pct = Math.min(1, S.roundScore / Math.max(1, S.target));
    if (pct > 0) {
      roundRect(bx, barY, Math.max(12, bw * pct), 12, 6);
      ctx.fillStyle = "#22c55e";
      ctx.fill();
    }
    ctx.fillStyle = "#9ee6cb";
    ctx.font = "700 11px system-ui,sans-serif";
    ctx.fillText(I18N[lang].totalLbl + ": " + S.totalScore, W / 2, barY + 28);

    // Played Cards Showcase (animated in center)
    if (S.playedTimer > 0 && S.played.length) {
      var pcw = Math.min(54, (W - 60) / S.played.length);
      var pch = pcw * 1.4;
      var pTot = S.played.length * (pcw + 6) - 6;
      var px0 = (W - pTot) / 2;
      var py0 = barY + 38;
      for (var pi2 = 0; pi2 < S.played.length; pi2++) {
        drawCard(px0 + pi2 * (pcw + 6), py0, pcw, pch, S.played[pi2], true);
      }
    }

    // Player Hand Cards at bottom
    var rects = cardRects();
    for (var ci = 0; ci < rects.length; ci++) {
      var rc = rects[ci];
      drawCard(rc.x, rc.y, rc.w, rc.h, rc.c, rc.c.sel);
    }

    // Particles & Floating Numbers
    for (var k = 0; k < S.parts.length; k++) {
      var pt = S.parts[k];
      ctx.globalAlpha = Math.max(0, pt.life * 1.5);
      ctx.fillStyle = pt.col;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (var fi = 0; fi < S.floats.length; fi++) {
      var fl = S.floats[fi];
      ctx.globalAlpha = Math.min(1, fl.life * 1.6);
      ctx.font = (fl.big ? "900 26px " : "900 14px ") + "system-ui,sans-serif";
      ctx.fillStyle = fl.col;
      ctx.textAlign = "center";
      ctx.fillText(fl.txt, fl.x, fl.y);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  var last = performance.now();
  function loop(now) {
    var dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    update(dt);
    draw();
    requestAnimationFrame(loop);
  }

  resize();
  initGame();
  SDK.onLang(applyLang);
  SDK.ready({ slug: "ace-poker-rogue" });
  requestAnimationFrame(loop);
})();
