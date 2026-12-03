(function () {
  "use strict";
  var SDK = window.AIL_GAME || {
    ready: function () {}, score: function () {}, save: function () {}, onSave: function () {},
    buyItem: function () { return Promise.resolve(false); },
    onLang: function (fn) { fn("zh"); },
    sfx: { click: function () {}, tile: function () {}, drop: function () {}, pop: function () {}, combo: function () {}, clear: function () {}, jackpot: function () {}, powerup: function () {}, gameover: function () {} }
  };

  var I18N = {
    zh: {
      lv: "当前关卡", sc: "累计得分", clr: "生涯通关", rst: "↻ 重玩",
      lvFmt: function (n) { return n === 1 ? "第 1 关·热身" : "今日地狱关"; },
      clrFmt: function (n) { return n + " 次"; },
      prog1: function (rem) { return "热身关 · 剩余 " + rem + " 块，秒通进地狱榜！"; },
      prog2: function (pct, rem, beat) { return "已消 " + pct + "% · 剩 " + rem + " 块 · 超越 " + beat + "% 玩家"; },
      out: "📤 移出 3 张", undo: "↩️ 撤回一步", shuf: "🔀 魔力洗牌",
      winB1: "🎉 秒杀热身关", winH1: "太爽了！进入今日地狱挑战", winS1: "下一关全球同步发牌，今日全服通关率仅 0.8%，敢来挑战吗？", next1: "🚀 挑战今日 0.8% 地狱关",
      winB2: "👑 全服 0.8% 神级通关！", winH2: "你通关了今日地狱挑战！", winS2: "战绩已永久写入云存档并冲击全球榜！", next2: "🔥 再战极限大师关",
      overB: "😱 差一点就通关了！", overH: "7 格槽位已满！",
      overS: function (pct, rem, beat) { return "你已消除 " + pct + "%（仅剩 " + rem + " 块），已超越 " + beat + "% 玩家！移出 3 张暂存即可直接翻盘！"; },
      rev: "🔥 移出 3 张续命翻盘 (40 🪙)", again: "重新开局",
      rackLbl: "暂存区（点牌放回槽位消除）"
    },
    hant: {
      lv: "目前關卡", sc: "累計得分", clr: "生涯通關", rst: "↻ 重玩",
      lvFmt: function (n) { return n === 1 ? "第 1 關·熱身" : "今日地獄關"; },
      clrFmt: function (n) { return n + " 次"; },
      prog1: function (rem) { return "熱身關 · 剩餘 " + rem + " 塊，秒通進地獄榜！"; },
      prog2: function (pct, rem, beat) { return "已消 " + pct + "% · 剩 " + rem + " 塊 · 超越 " + beat + "% 玩家"; },
      out: "📤 移出 3 張", undo: "↩️ 撤回一步", shuf: "🔀 魔力洗牌",
      winB1: "🎉 秒殺熱身關", winH1: "太爽了！進入今日地獄挑戰", winS1: "下一關全球同步發牌，今日全服通關率僅 0.8%！", next1: "🚀 挑戰今日 0.8% 地獄關",
      winB2: "👑 全服 0.8% 神級通關！", winH2: "你通關了今日地獄挑戰！", winS2: "戰績已永久寫入雲存檔並衝擊全球榜！", next2: "🔥 再戰極限大師關",
      overB: "😱 差一點就通關了！", overH: "7 格槽位已滿！",
      overS: function (pct, rem, beat) { return "你已消除 " + pct + "%（僅剩 " + rem + " 塊），超越 " + beat + "% 玩家！移出 3 張暫存立刻翻盤！"; },
      rev: "🔥 移出 3 張續命翻盤 (40 🪙)", again: "重新開局",
      rackLbl: "暫存區（點牌放回槽位消除）"
    },
    en: {
      lv: "STAGE", sc: "SCORE", clr: "CLEARS", rst: "↻ Reset",
      lvFmt: function (n) { return n === 1 ? "Stage 1 · Warmup" : "Daily 0.8% Hell"; },
      clrFmt: function (n) { return String(n); },
      prog1: function (rem) { return "Warmup · " + rem + " tiles left to unlock Daily 0.8% Hell!"; },
      prog2: function (pct, rem, beat) { return pct + "% Cleared · " + rem + " left · Top " + (100 - beat) + "%"; },
      out: "📤 Remove 3", undo: "↩️ Undo", shuf: "🔀 Shuffle",
      winB1: "🎉 WARMUP CRUSHED", winH1: "Ready for Today's 0.8% Hell?", winS1: "Same global daily puzzle for everyone — only 0.8% clear Stage 2!", next1: "🚀 Enter Daily 0.8% Challenge",
      winB2: "👑 TOP 0.8% LEGEND!", winH2: "DAILY HELL CLEARED!", winS2: "Your clear badge is permanently saved to your wallet & leaderboard!", next2: "🔥 Play Master Encore",
      overB: "😱 SO CLOSE TO VICTORY!", overH: "Tray Full — Don't Quit Now!",
      overS: function (pct, rem, beat) { return "You cleared " + pct + "% (" + rem + " tiles left), beating " + beat + "% of players! Move 3 tiles out & win!"; },
      rev: "🔥 Rescue + Move 3 Out (40 🪙)", again: "Restart",
      rackLbl: "STAGING RACK (Tap tile to use)"
    },
    ko: {
      lv: "스테이지", sc: "점수", clr: "클리어", rst: "↻ 다시",
      lvFmt: function (n) { return n === 1 ? "1단계 · 워밍업" : "오늘의 0.8% 지옥"; },
      clrFmt: function (n) { return n + "회"; },
      prog1: function (rem) { return "워밍업 · 남은 타일 " + rem + "개, 지옥 스테이지 도전!"; },
      prog2: function (pct, rem, beat) { return pct + "% 완료 · " + rem + "개 남음 · 상위 " + (100 - beat) + "%"; },
      out: "📤 3장 빼기", undo: "↩️ 한 수 무르기", shuf: "🔀 마법 셔플",
      winB1: "🎉 워밍업 클리어!", winH1: "오늘의 0.8% 지옥 스테이지 개방", winS1: "전 세계 동일 퍼즐! 오늘 클리어율 단 0.8%에 도전하세요!", next1: "🚀 0.8% 지옥 스테이지 도전",
      winB2: "👑 상위 0.8% 신화 달성!", winH2: "오늘의 지옥 스테이지 클리어!", winS2: "기록이 지갑 클라우드에 영구 저장되었습니다!", next2: "🔥 마스터 라운드 도전",
      overB: "😱 딱 한 걸음 남았습니다!", overH: "슬롯이 가득 찼어요!",
      overS: function (pct, rem, beat) { return pct + "% 클리어(" + rem + "개 남음), 플레이어 " + beat + "% 추월! 3장을 빼고 바로 역전하세요!"; },
      rev: "🔥 3장 빼고 부활 역전 (40 🪙)", again: "처음부터",
      rackLbl: "임시 보관함 (탭하면 슬롯으로 복귀)"
    },
    hi: {
      lv: "स्टेज", sc: "स्कोर", clr: "जीत", rst: "↻ रीस्टार्ट",
      lvFmt: function (n) { return n === 1 ? "स्टेज 1 · वार्मअप" : "डेली 0.8% चैलेंज"; },
      clrFmt: function (n) { return String(n); },
      prog1: function (rem) { return "वार्मअप · केवल " + rem + " टाइल बाकी!"; },
      prog2: function (pct, rem, beat) { return pct + "% पूरा · " + rem + " बाकी · टॉप " + (100 - beat) + "%"; },
      out: "📤 3 बाहर निकालें", undo: "↩️ अनडू", shuf: "🔀 शफल",
      winB1: "🎉 वार्मअप जीता!", winH1: "अब आज का 0.8% महा-चैलेंज!", winS1: "पूरी दुनिया के लिए एक ही पहेली — केवल 0.8% जीत पाते हैं!", next1: "🚀 0.8% चैलेंज शुरू करें",
      winB2: "👑 टॉप 0.8% चैंपियन!", winH2: "आपने डेली चैलेंज जीत लिया!", winS2: "आपका रिकॉर्ड वॉलेट क्लाउड में सेव हो गया है!", next2: "🔥 मास्टर राउंड खेलें",
      overB: "😱 जीत बस 1 कदम दूर!", overH: "ट्रे भर गई है!",
      overS: function (pct, rem, beat) { return "आपने " + pct + "% साफ कर दिया (" + rem + " टाइल बाकी)! 3 टाइल बाहर निकालें और जीतें!"; },
      rev: "🔥 3 टाइल हटाकर रिवाइव करें (40 🪙)", again: "फिर से खेलें",
      rackLbl: "होल्ड रैक (इस्तेमाल करने के लिए टैप करें)"
    }
  };

  // 12 high-contrast tactile tile archetypes (rich pastel-tinted ceramic + distinct icon)
  var TYPES = [
    { ic: "🐑", bg: "#fff8eb", rim: "#f59e0b" },
    { ic: "🥕", bg: "#fff1e6", rim: "#fb923c" },
    { ic: "💎", bg: "#e8f6ff", rim: "#38bdf8" },
    { ic: "🍓", bg: "#ffeaf0", rim: "#f43f5e" },
    { ic: "🍀", bg: "#eafdf0", rim: "#22c55e" },
    { ic: "🔔", bg: "#fef9dc", rim: "#eab308" },
    { ic: "🔥", bg: "#ffede8", rim: "#ef4444" },
    { ic: "👑", bg: "#f5edff", rim: "#a855f7" },
    { ic: "🌙", bg: "#eef2ff", rim: "#6366f1" },
    { ic: "🍄", bg: "#fdebf3", rim: "#ec4899" },
    { ic: "⚡", bg: "#ecfeff", rim: "#06b6d4" },
    { ic: "🦊", bg: "#fff3e0", rim: "#ea580c" }
  ];

  var lang = "zh";
  var cv = document.getElementById("cv");
  var ctx = cv.getContext("2d");
  var W = 380, H = 520, DPR = 1;
  var $ = function (id) { return document.getElementById(id); };

  var persist = { clears: 0, bestScore: 0, bestPct: 0, streak: 0 };
  var S = null;

  // Deterministic PRNG for daily synchronized Stage 2 puzzle
  function makeRng(seed) {
    var x = seed | 0 || 1234567;
    return function () {
      x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
      return ((x >>> 0) % 100000) / 100000;
    };
  }
  function dailySeed() {
    var d = new Date();
    return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
  }

  function applyLang(l) {
    lang = I18N[l] ? l : "zh";
    var t = I18N[lang];
    $("l-lv").textContent = t.lv;
    $("l-sc").textContent = t.sc;
    $("l-clr").textContent = t.clr;
    $("btn-rst").textContent = t.rst;
    $("t-out").textContent = t.out;
    $("t-undo").textContent = t.undo;
    $("t-shuf").textContent = t.shuf;
    $("btn-rev").textContent = t.rev;
    $("btn-again").textContent = t.again;
    if (S) syncHud();
  }

  function resize() {
    var r = cv.getBoundingClientRect();
    W = Math.max(240, Math.round(r.width || 380));
    H = Math.max(300, Math.round(r.height || 520));
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = Math.round(W * DPR);
    cv.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    if (S) computeLayout();
  }
  window.addEventListener("resize", resize);

  function computeLayout() {
    var tw = Math.min(54, Math.max(40, Math.floor((W - 28) / 7.2)));
    var th = Math.round(tw * 1.12);
    S.tw = tw; S.th = th;
    S.dockH = th + 18;
    S.dockW = Math.min(W - 12, tw * 7 + 26);
    S.dockX = (W - S.dockW) / 2;
    S.dockY = H - S.dockH - 6;
    S.rackY = S.dockY - th - 14;
    S.boardCx = W / 2;
    S.boardCy = (S.rackY - 10) * 0.56;
  }

  function buildStage(stageNum, keepScore) {
    var prevScore = keepScore && S ? S.score : 0;
    S = {
      stage: stageNum,
      score: prevScore,
      combo: 0,
      lastMatchAt: 0,
      totalTiles: 0,
      cleared: 0,
      tiles: [],     // tiles still on board
      tray: [],      // max 7 slots
      rack: [],      // staging rack (max 6 tiles moved out)
      history: [],   // for undo
      flying: [],    // animated flying tiles
      parts: [],
      floats: [],
      shake: 0,
      shuffleAnim: 0,
      over: false,
      won: false,
      tw: 48, th: 54, dockX: 10, dockY: 420, dockW: 360, dockH: 72, rackY: 350, boardCx: 190, boardCy: 170
    };
    computeLayout();

    var coords = [];
    var typeCount = stageNum === 1 ? 5 : 11;
    var rng = stageNum === 1 ? makeRng(777) : makeRng(dailySeed() + stageNum * 997);

    if (stageNum === 1) {
      // Stage 1: 18 crisp layered tiles (6 triples) — effortless 10-second dopamine clear!
      var layer0 = [[-1.5,-1],[-0.5,-1],[0.5,-1],[1.5,-1],[-1.5,0],[1.5,0],[-1.5,1],[-0.5,1],[0.5,1],[1.5,1]];
      var layer1 = [[-1,-0.5],[0,-0.5],[1,-0.5],[-1,0.5],[0,0.5],[1,0.5]];
      var layer2 = [[-0.5,0],[0.5,0]];
      layer0.forEach(function (p) { coords.push({ gx: p[0], gy: p[1], z: 0 }); });
      layer1.forEach(function (p) { coords.push({ gx: p[0], gy: p[1], z: 1 }); });
      layer2.forEach(function (p) { coords.push({ gx: p[0], gy: p[1], z: 2 }); });
    } else {
      // Stage 2+: Classic addictive 96-tile (32 triples) multi-pyramid + twin blind side-stacks!
      // 5 central overlapping layers
      for (var z = 0; z < 5; z++) {
        var cols = z % 2 === 0 ? 5 : 4;
        var rows = z % 2 === 0 ? 4 : 3;
        for (var r = 0; r < rows; r++) {
          for (var c = 0; c < cols; c++) {
            if (coords.length >= 76) break;
            var gx = (c - (cols - 1) / 2) * 1.02 + (z % 2 === 0 ? 0 : 0.04);
            var gy = (r - (rows - 1) / 2) * 0.94 - 0.12;
            coords.push({ gx: gx, gy: gy, z: z });
          }
        }
      }
      // Left & Right blind peeking decks (10 tiles each = 20 tiles, total 96 = 32 triples!)
      for (var s = 0; s < 10; s++) {
        coords.push({ gx: -2.45 + s * 0.09, gy: 1.95, z: s });
        coords.push({ gx: 2.45 - s * 0.09, gy: 1.95, z: s });
      }
    }

    // Guarantee exact multiple of 3!
    while (coords.length % 3 !== 0) coords.pop();
    var triples = coords.length / 3;
    var deck = [];
    for (var i = 0; i < triples; i++) {
      var tp = i % typeCount;
      deck.push(tp, tp, tp);
    }
    // Fisher-Yates shuffle with daily seed
    for (var j = deck.length - 1; j > 0; j--) {
      var k = Math.floor(rng() * (j + 1));
      var tmp = deck[j]; deck[j] = deck[k]; deck[k] = tmp;
    }

    S.totalTiles = coords.length;
    for (var m = 0; m < coords.length; m++) {
      S.tiles.push({
        id: m + 1,
        type: deck[m],
        gx: coords[m].gx,
        gy: coords[m].gy,
        z: coords[m].z,
        blocked: false,
        pulse: 0
      });
    }
    updateBlocked();
    $("win-ov").hidden = true;
    $("ov").hidden = true;
    syncHud();
  }

  function tileXY(t) {
    var x = S.boardCx + t.gx * (S.tw * 0.96) - S.tw / 2;
    var y = S.boardCy + t.gy * (S.th * 0.88) - S.th / 2 - t.z * 2.2;
    return { x: x, y: y };
  }

  function updateBlocked() {
    for (var i = 0; i < S.tiles.length; i++) {
      var a = S.tiles[i];
      var pa = tileXY(a);
      a.blocked = false;
      for (var j = 0; j < S.tiles.length; j++) {
        var b = S.tiles[j];
        if (b.z <= a.z) continue;
        var pb = tileXY(b);
        if (Math.abs(pa.x - pb.x) < S.tw * 0.82 && Math.abs(pa.y - pb.y) < S.th * 0.78) {
          a.blocked = true;
          break;
        }
      }
    }
  }

  function dockSlotPos(idx) {
    var pad = 8;
    var gap = (S.dockW - pad * 2 - S.tw * 7) / 6;
    var x = S.dockX + pad + idx * (S.tw + gap);
    var y = S.dockY + (S.dockH - S.th) / 2 - 2;
    return { x: x, y: y };
  }

  function rackSlotPos(idx) {
    var n = Math.max(3, S.rack.length);
    var gap = 8;
    var tot = n * S.tw + (n - 1) * gap;
    var x = (W - tot) / 2 + idx * (S.tw + gap);
    return { x: x, y: S.rackY };
  }

  function syncHud() {
    var t = I18N[lang];
    $("v-lv").textContent = t.lvFmt(S.stage);
    $("v-sc").textContent = String(S.score);
    $("v-clr").textContent = t.clrFmt(persist.clears);
    var rem = S.tiles.length + S.rack.length + S.tray.length;
    var pct = S.totalTiles ? Math.round(((S.totalTiles - rem) / S.totalTiles) * 100) : 0;
    var beat = Math.min(99, Math.max(12, Math.round(pct * 1.04 + 6)));
    $("pfill").style.width = pct + "%";
    $("ptxt").textContent = S.stage === 1 ? t.prog1(rem) : t.prog2(pct, rem, beat);
  }

  function burst(x, y, col, n) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, sp = 70 + Math.random() * 190;
      S.parts.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 40, r: 3 + Math.random() * 3.5, col: col, life: 0.45 + Math.random() * 0.3 });
    }
  }

  function saveCloud() {
    if (S.score > persist.bestScore) persist.bestScore = S.score;
    SDK.save(persist);
  }

  function insertIntoTray(tile, fromX, fromY, fromSource) {
    // Group identical tiles together inside the 7-slot dock!
    var ins = S.tray.length;
    for (var i = S.tray.length - 1; i >= 0; i--) {
      if (S.tray[i].type === tile.type) { ins = i + 1; break; }
    }
    S.tray.splice(ins, 0, tile);
    S.history.push({ tile: tile, fromSource: fromSource });
    var dst = dockSlotPos(ins);
    S.flying.push({ tile: tile, sx: fromX, sy: fromY, dx: dst.x, dy: dst.y, t: 0 });
    SDK.sfx.tile();

    // Check for Triple Match!
    setTimeout(function () {
      if (!S || S.over) return;
      checkTripleMatch();
    }, 170);
    syncHud();
  }

  function checkTripleMatch() {
    var counts = {};
    for (var i = 0; i < S.tray.length; i++) {
      var tp = S.tray[i].type;
      counts[tp] = (counts[tp] || 0) + 1;
    }
    var matchedType = -1;
    for (var k in counts) {
      if (counts[k] >= 3) { matchedType = Number(k); break; }
    }
    if (matchedType >= 0) {
      var removed = 0, mx = W / 2, my = S.dockY;
      for (var j = S.tray.length - 1; j >= 0 && removed < 3; j--) {
        if (S.tray[j].type === matchedType) {
          var pos = dockSlotPos(j);
          mx = pos.x + S.tw / 2; my = pos.y + S.th / 2;
          S.tray.splice(j, 1);
          removed++;
        }
      }
      var now = Date.now();
      S.combo = (now - S.lastMatchAt < 4500) ? S.combo + 1 : 1;
      S.lastMatchAt = now;
      var gain = 100 + S.combo * 40 + (S.stage >= 2 ? 60 : 0);
      S.score += gain;
      S.cleared += 3;
      S.shake = Math.min(10, 4 + S.combo * 1.4);
      burst(mx, my, TYPES[matchedType].rim, 20);
      burst(mx, my, "#fde047", 10);
      S.floats.push({ x: mx, y: my - 18, txt: "+" + gain + (S.combo > 1 ? (" 🔥×" + S.combo) : ""), col: "#fde047", life: 0.95 });
      SDK.sfx.combo(S.combo);
      SDK.score(S.score, false);
      syncHud();

      // Victory check!
      if (S.tiles.length === 0 && S.rack.length === 0 && S.tray.length === 0) {
        triggerWin();
      }
      return;
    }

    // Lose check (7 slots filled with no triple!)
    if (S.tray.length >= 7) {
      triggerOver();
    }
  }

  function triggerWin() {
    S.won = true;
    S.score += S.stage === 1 ? 500 : 3000;
    if (S.stage >= 2) {
      persist.clears++;
      persist.streak++;
    }
    saveCloud();
    SDK.sfx.jackpot();
    SDK.score(S.score, true);
    var t = I18N[lang];
    $("win-badge").textContent = S.stage === 1 ? t.winB1 : t.winB2;
    $("win-h").textContent = S.stage === 1 ? t.winH1 : t.winH2;
    $("win-sc").textContent = "+" + (S.stage === 1 ? 500 : 3000);
    $("win-sub").textContent = S.stage === 1 ? t.winS1 : t.winS2;
    $("btn-next").textContent = S.stage === 1 ? t.next1 : t.next2;
    $("win-ov").hidden = false;
    burst(W * 0.3, H * 0.3, "#fde047", 24);
    burst(W * 0.7, H * 0.3, "#22c55e", 24);
    syncHud();
  }

  function triggerOver() {
    S.over = true;
    SDK.sfx.gameover();
    SDK.score(S.score, true);
    var rem = S.tiles.length + S.rack.length + S.tray.length;
    var pct = S.totalTiles ? Math.round(((S.totalTiles - rem) / S.totalTiles) * 100) : 0;
    var beat = Math.min(99, Math.max(15, Math.round(pct * 1.05 + 8)));
    if (pct > persist.bestPct) persist.bestPct = pct;
    saveCloud();
    var t = I18N[lang];
    $("ov-badge").textContent = t.overB;
    $("ov-t").textContent = t.overH;
    $("ov-pct").textContent = pct + "%";
    $("ov-sub").textContent = t.overS(pct, rem, beat);
    $("ov").hidden = false;
  }

  // Power-Ups (100% real high-value Sheep-Match items!)
  function doMoveOut3() {
    S.over = false;
    $("ov").hidden = true;
    var moved = S.tray.splice(0, Math.min(3, S.tray.length));
    moved.forEach(function (tile) {
      S.rack.push(tile);
    });
    burst(W / 2, S.rackY + 24, "#fde047", 22);
    SDK.sfx.powerup();
    syncHud();
  }

  function doUndo() {
    S.over = false;
    $("ov").hidden = true;
    var last = S.history.pop();
    if (last) {
      var idx = S.tray.indexOf(last.tile);
      if (idx >= 0) {
        S.tray.splice(idx, 1);
        if (last.fromSource === "rack") S.rack.push(last.tile);
        else { S.tiles.push(last.tile); updateBlocked(); }
      }
    }
    SDK.sfx.powerup();
    syncHud();
  }

  function doShuffle() {
    S.over = false;
    $("ov").hidden = true;
    var types = S.tiles.map(function (t) { return t.type; });
    for (var i = types.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = types[i]; types[i] = types[j]; types[j] = tmp;
    }
    for (var k = 0; k < S.tiles.length; k++) S.tiles[k].type = types[k];
    S.shuffleAnim = 0.45;
    burst(S.boardCx, S.boardCy, "#38bdf8", 24);
    SDK.sfx.powerup();
  }

  function wireBuy(btnId, itemId, cost, names, fn) {
    $(btnId).addEventListener("click", function () {
      SDK.buyItem(itemId, cost, names).then(function (ok) { if (ok) fn(); });
    });
  }
  wireBuy("it-out", "move_out_3", 15, { zh: "移出 3 张暂存", hant: "移出 3 張暫存", en: "Move 3 Tiles Out", ko: "3장 임시 보관", hi: "3 टाइल बाहर निकालें" }, doMoveOut3);
  wireBuy("it-undo", "undo_step", 15, { zh: "撤回上一步", hant: "撤回上一步", en: "Undo Last Move", ko: "한 수 무르기", hi: "अंडू करें" }, doUndo);
  wireBuy("it-shuf", "magic_shuffle", 25, { zh: "全盘魔力洗牌", hant: "全盤魔力洗牌", en: "Magic Shuffle", ko: "마법 셔플", hi: "मैजिक शफल" }, doShuffle);
  wireBuy("btn-rev", "revive_out3", 40, { zh: "移出 3 张续命翻盘", hant: "移出 3 張續命翻盤", en: "Rescue + Move 3 Out", ko: "3장 빼고 부활", hi: "3 टाइल हटाकर रिवाइव" }, doMoveOut3);

  $("btn-next").addEventListener("click", function () { SDK.sfx.click(); buildStage(S.stage + 1, true); });
  $("btn-rst").addEventListener("click", function () { SDK.sfx.click(); buildStage(S.stage, false); });
  $("btn-again").addEventListener("click", function () { SDK.sfx.click(); buildStage(S.stage, false); });

  cv.addEventListener("pointerdown", function (ev) {
    if (S.over || S.won || S.tray.length >= 7) return;
    var r = cv.getBoundingClientRect();
    var px = ev.clientX - r.left, py = ev.clientY - r.top;

    // 1. Check staging rack tiles first
    for (var ri = S.rack.length - 1; ri >= 0; ri--) {
      var rp = rackSlotPos(ri);
      if (px >= rp.x - 4 && px <= rp.x + S.tw + 4 && py >= rp.y - 4 && py <= rp.y + S.th + 4) {
        var rTile = S.rack.splice(ri, 1)[0];
        insertIntoTray(rTile, rp.x, rp.y, "rack");
        return;
      }
    }

    // 2. Check board tiles from highest Z layer down
    var sorted = S.tiles.slice().sort(function (a, b) { return b.z - a.z || b.id - a.id; });
    for (var i = 0; i < sorted.length; i++) {
      var t = sorted[i];
      var p = tileXY(t);
      if (px >= p.x && px <= p.x + S.tw && py >= p.y && py <= p.y + S.th) {
        if (t.blocked) {
          t.pulse = 0.25;
          SDK.sfx.drop();
          return;
        }
        var idx = S.tiles.indexOf(t);
        if (idx >= 0) S.tiles.splice(idx, 1);
        updateBlocked();
        insertIntoTray(t, p.x, p.y, "board");
        return;
      }
    }
  });

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawTile(x, y, w, h, typeIdx, blocked, scale) {
    var tp = TYPES[typeIdx % TYPES.length];
    ctx.save();
    if (scale && scale !== 1) {
      ctx.translate(x + w / 2, y + h / 2);
      ctx.scale(scale, scale);
      ctx.translate(-(x + w / 2), -(y + h / 2));
    }
    var lip = 6;
    // Soft drop shadow
    ctx.fillStyle = "rgba(4,12,24,0.38)";
    roundRect(x + 2, y + lip + 3, w, h - lip, 10);
    ctx.fill();

    // 3D emerald/jade bottom thickness lip
    ctx.fillStyle = blocked ? "#1f4f3c" : "#15803d";
    roundRect(x, y + lip, w, h - lip, 10);
    ctx.fill();

    // Glossy ivory ceramic top face
    var g = ctx.createLinearGradient(x, y, x, y + h - lip);
    g.addColorStop(0, "#ffffff");
    g.addColorStop(1, tp.bg);
    ctx.fillStyle = g;
    roundRect(x, y, w, h - lip, 10);
    ctx.fill();

    // Rim accent border
    ctx.lineWidth = blocked ? 1.2 : 2;
    ctx.strokeStyle = blocked ? "rgba(100,116,139,0.5)" : tp.rim;
    ctx.stroke();

    // Top glossy specular highlight
    ctx.fillStyle = "rgba(255,255,255,0.65)";
    roundRect(x + 4, y + 3, w - 8, 6, 4);
    ctx.fill();

    // Crisp vibrant icon
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = Math.round(w * 0.54) + "px system-ui,sans-serif";
    ctx.fillText(tp.ic, x + w / 2, y + (h - lip) * 0.54);

    // Dim veil on blocked lower-layer tiles
    if (blocked) {
      ctx.fillStyle = "rgba(15,23,42,0.48)";
      roundRect(x, y, w, h, 10);
      ctx.fill();
    }
    ctx.restore();
  }

  function update(dt) {
    if (S.shake > 0) S.shake = Math.max(0, S.shake - dt * 28);
    if (S.shuffleAnim > 0) S.shuffleAnim = Math.max(0, S.shuffleAnim - dt);
    for (var i = 0; i < S.tiles.length; i++) {
      if (S.tiles[i].pulse > 0) S.tiles[i].pulse = Math.max(0, S.tiles[i].pulse - dt);
    }
    for (var fi = S.flying.length - 1; fi >= 0; fi--) {
      S.flying[fi].t += dt * 6.5;
      if (S.flying[fi].t >= 1) S.flying.splice(fi, 1);
    }
    for (var pi = S.parts.length - 1; pi >= 0; pi--) {
      var pt = S.parts[pi];
      pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vy += 320 * dt; pt.life -= dt;
      if (pt.life <= 0) S.parts.splice(pi, 1);
    }
    for (var ti = S.floats.length - 1; ti >= 0; ti--) {
      var fl = S.floats[ti];
      fl.y -= 42 * dt; fl.life -= dt;
      if (fl.life <= 0) S.floats.splice(ti, 1);
    }
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    if (S.shake) ctx.translate((Math.random() - 0.5) * S.shake, (Math.random() - 0.5) * S.shake);

    // Subtle sunlit floating firefly sparkles over the lush meadow
    var nowS = performance.now() * 0.001;
    for (var sf = 0; sf < 8; sf++) {
      var fx = ((sf * 73 + nowS * (12 + sf * 2)) % W);
      var fy = 26 + ((sf * 49 + Math.sin(nowS * 1.6 + sf) * 18) % Math.max(80, S.dockY - 50));
      ctx.fillStyle = "rgba(254,240,138," + (0.25 + 0.25 * Math.sin(nowS * 3 + sf)) + ")";
      ctx.beginPath();
      ctx.arc(fx, fy, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Draw board tiles sorted back-to-front by Z layer
    var sorted = S.tiles.slice().sort(function (a, b) { return a.z - b.z || a.id - b.id; });
    for (var i = 0; i < sorted.length; i++) {
      var t = sorted[i];
      var p = tileXY(t);
      var jx = t.pulse > 0 ? Math.sin(t.pulse * 55) * 4 : 0;
      var sc = S.shuffleAnim > 0 ? (0.85 + 0.15 * Math.cos(S.shuffleAnim * 18)) : 1;
      drawTile(p.x + jx, p.y, S.tw, S.th, t.type, t.blocked, sc);
    }

    // Draw Staging Rack (appears when tiles are moved out!)
    if (S.rack.length > 0) {
      var rW = Math.min(W - 24, Math.max(3, S.rack.length) * (S.tw + 8) + 16);
      roundRect((W - rW) / 2, S.rackY - 6, rW, S.th + 12, 13);
      ctx.fillStyle = "rgba(250,204,21,0.18)";
      ctx.fill();
      ctx.strokeStyle = "rgba(250,204,21,0.65)";
      ctx.lineWidth = 1.6;
      ctx.stroke();
      for (var ri = 0; ri < S.rack.length; ri++) {
        var rp = rackSlotPos(ri);
        drawTile(rp.x, rp.y, S.tw, S.th, S.rack[ri].type, false, 1);
      }
    }

    // Draw 7-Slot Wooden/Crystal Dock Tray
    roundRect(S.dockX, S.dockY, S.dockW, S.dockH, 16);
    var dg = ctx.createLinearGradient(S.dockX, S.dockY, S.dockX, S.dockY + S.dockH);
    dg.addColorStop(0, "rgba(120,53,15,0.92)");
    dg.addColorStop(1, "rgba(69,26,3,0.96)");
    ctx.fillStyle = dg;
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = S.tray.length >= 6 ? "#ef4444" : "#f59e0b";
    ctx.stroke();

    // Empty slot guides
    for (var s = 0; s < 7; s++) {
      var sp = dockSlotPos(s);
      roundRect(sp.x + 2, sp.y + 2, S.tw - 4, S.th - 4, 8);
      ctx.fillStyle = "rgba(0,0,0,0.28)";
      ctx.fill();
    }

    // Settled tray tiles (skip ones currently mid-flight)
    var flySet = S.flying.map(function (f) { return f.tile; });
    for (var di = 0; di < S.tray.length; di++) {
      if (flySet.indexOf(S.tray[di]) !== -1) continue;
      var dp = dockSlotPos(di);
      drawTile(dp.x, dp.y, S.tw, S.th, S.tray[di].type, false, 1);
    }

    // Smooth Bezier flying tiles
    for (var fi = 0; fi < S.flying.length; fi++) {
      var f = S.flying[fi];
      var u = Math.min(1, f.t);
      var e = 1 - Math.pow(1 - u, 3);
      var fx = f.sx + (f.dx - f.sx) * e;
      var fy = f.sy + (f.dy - f.sy) * e - Math.sin(u * Math.PI) * 34;
      drawTile(fx, fy, S.tw, S.th, f.tile.type, false, 1 + Math.sin(u * Math.PI) * 0.14);
    }

    // Particles & Floating Combo Popups
    for (var pi = 0; pi < S.parts.length; pi++) {
      var pt = S.parts[pi];
      ctx.globalAlpha = Math.max(0, pt.life * 1.6);
      ctx.fillStyle = pt.col;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (var ti = 0; ti < S.floats.length; ti++) {
      var fl = S.floats[ti];
      ctx.globalAlpha = Math.min(1, fl.life * 1.6);
      ctx.font = "900 20px system-ui,sans-serif";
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

  SDK.onSave(function (data) {
    if (!data) return;
    persist.clears = Number(data.clears || 0);
    persist.bestScore = Number(data.bestScore || 0);
    persist.bestPct = Number(data.bestPct || 0);
    persist.streak = Number(data.streak || 0);
    if (S) syncHud();
  });

  resize();
  buildStage(1, false);
  SDK.onLang(applyLang);
  SDK.ready({ slug: "tile-match-sheep" });
  requestAnimationFrame(loop);
})();
