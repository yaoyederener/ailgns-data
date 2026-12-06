(function () {
  "use strict";
  var SDK = window.AIL_GAME || {
    onLang: function(){}, onSave: function(){}, save: function(){}, ready: function(){},
    score: function(){}, buyItem: function(){ return Promise.resolve(false); },
    sfx: { tile:function(){}, combo:function(){}, jackpot:function(){}, heartbeat:function(){},
      shield:function(){}, boom:function(){}, powerup:function(){}, clear:function(){}, gameover:function(){} }
  };

  var COLORS = ["#ff3b6b","#3b8bff","#2ee06a","#ffcf3b","#b45bff","#ff8a3b","#22e0d0","#ff5bd0"];
  var GLOW   = ["#ff9ab4","#9ac6ff","#9dffc4","#ffe89a","#d9b0ff","#ffc89a","#9afff4","#ffb8e6"];
  var NAMES = {
    zh:   { sc:"分数", wave:"关卡", best:"最佳", rst:"重来", ov:"差一点！", sub:"没有步数了 — 继续挑战？", rev:"看广告 +3 步", again:"再来一局", items:["撤回3步","增加空试管","魔力破局"], next:"下一关", bank:"立即兑现 2x", risk:"冒险冲 5x", stars:"星级", lvlDone:"关卡完成！" },
    hant: { sc:"分數", wave:"關卡", best:"最佳", rst:"重來", ov:"差一點！", sub:"沒有步數了 — 繼續挑戰？", rev:"看廣告 +3 步", again:"再來一局", items:["撤回3步","增加空試管","魔力破局"], next:"下一關", bank:"立即兌現 2x", risk:"冒險衝 5x", stars:"星級", lvlDone:"關卡完成！" },
    en:   { sc:"SCORE", wave:"LEVEL", best:"BEST", rst:"RESET", ov:"Almost There!", sub:"Out of moves — keep going?", rev:"Watch Ad +3 Moves", again:"Play Again", items:["Undo 3","Extra Vial","Magic Solve"], next:"Next Level", bank:"Bank 2x Now", risk:"Risk for 5x", stars:"STARS", lvlDone:"Level Clear!" },
    ko:   { sc:"점수", wave:"레벨", best:"최고", rst:"재시작", ov:"거의 다 왔어요!", sub:"이동 횟수 소진 — 계속할까요?", rev:"광고 보고 +3 이동", again:"다시 하기", items:["3회 취소","빈 바이알","매직 솔브"], next:"다음 레벨", bank:"지금 2배 받기", risk:"5배 도전", stars:"별", lvlDone:"레벨 클리어!" },
    hi:   { sc:"स्कोर", wave:"स्तर", best:"सर्वश्रेष्ठ", rst:"रीसेट", ov:"बस थोड़ा और!", sub:"चालें खत्म — जारी रखें?", rev:"विज्ञापन +3 चालें", again:"फिर खेलें", items:["3 पूर्ववत","खाली शीशी","मैजिक सॉल्व"], next:"अगला स्तर", bank:"अभी 2x बैंक करें", risk:"5x के लिए जोखिम", stars:"सितारे", lvlDone:"स्तर पूरा!" }
  };
  var L = NAMES.en;

  var cv = document.getElementById("cv"), ctx = cv.getContext("2d");
  var W = 360, H = 500, dpr = Math.min(window.devicePixelRatio || 1, 2);
  var elSc = document.getElementById("val-sc"), elWave = document.getElementById("val-wave"),
      elBest = document.getElementById("val-best"), elRst = document.getElementById("btn-rst"),
      ov = document.getElementById("ov"), ovT = document.getElementById("ov-t"),
      ovSc = document.getElementById("ov-sc"), ovSub = document.getElementById("ov-sub"),
      btnRev = document.getElementById("btn-rev"), btnAgain = document.getElementById("btn-again");

  var state = {
    level: 1, coins: 60, totalClears: 0, bestMoves: 0, unlockedVials: 4,
    score: 0, best: 0, moves: 0, maxMoves: 30,
    vials: [], sel: -1, history: [], particles: [], pops: [],
    shake: 0, t: 0, over: false, pourAnim: null, winFlash: 0,
    inventory: { undo: 0, extraVial: 0, magicSolve: 0 },
    levelDone: false, stars: 0, pendingBonus: 0, riskArmed: false
  };

  function persist() {
    return { level: state.level, coins: state.coins, totalClears: state.totalClears,
      bestMoves: state.bestMoves, unlockedVials: state.unlockedVials,
      best: state.best, powerupInventory: state.inventory };
  }
  function saveNow() { try { SDK.save(persist()); } catch(e){} }

  function resize() {
    var r = cv.getBoundingClientRect();
    W = Math.max(240, r.width || 360); H = Math.max(320, r.height || 500);
    cv.width = W * dpr; cv.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  // Difficulty curve: colors grow, move budget tightens, free empty vial only early
  function levelConfig(lv) {
    var colors = Math.min(2 + Math.floor((lv - 1) / 2), 6);
    var vials = colors + 1; // one spare vial for pour space
    if (lv >= 5) vials = colors; // no free empty at higher levels
    var moves = Math.max(10, 16 + colors * 3 - Math.floor(lv / 2));
    return { colors: colors, vials: vials, moves: moves };
  }

  function buildLevel() {
    var cfg = levelConfig(state.level);
    var pool = [];
    for (var c = 0; c < cfg.colors; c++) for (var k = 0; k < 4; k++) pool.push(c);
    for (var i = pool.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp; }
    var vials = [];
    for (var v = 0; v < cfg.vials; v++) vials.push([]);
    var idx = 0;
    for (var p = 0; p < pool.length; p++) { vials[idx % cfg.vials].push(pool[p]); idx++; }
    // guarantee at least one empty vial only for early levels
    if (state.level < 5) vials.push([]);
    state.vials = vials; state.moves = cfg.moves; state.maxMoves = cfg.moves;
    state.sel = -1; state.history = []; state.over = false; state.pourAnim = null;
    state.particles.length = 0; state.pops.length = 0;
    state.levelDone = false; state.stars = 0; state.pendingBonus = 0; state.riskArmed = false;
    updateHUD();
  }

  function updateHUD() {
    if (elSc) elSc.textContent = state.score;
    if (elWave) elWave.textContent = state.level;
    if (elBest) elBest.textContent = state.best;
    if (elRst) elRst.textContent = L.rst;
    if (ovT) ovT.textContent = state.levelDone ? L.lvlDone : L.ov;
    if (ovSub) ovSub.textContent = state.levelDone ? (L.stars + " " + state.stars + "/3  •  +" + state.pendingBonus + " coins") : L.sub;
    if (btnRev) btnRev.textContent = L.rev;
    if (btnAgain) btnAgain.textContent = state.levelDone ? L.next : L.again;
    for (var i = 0; i < 3; i++) { var t = document.getElementById("t-" + i); if (t) t.textContent = L.items[i]; }
  }

  function vialGeom() {
    var n = state.vials.length;
    var cols = Math.min(n, 4), rows = Math.ceil(n / cols);
    var padX = 18, padTop = 60, padBot = 40;
    var cw = (W - padX * 2) / cols, ch = (H - padTop - padBot) / rows;
    var vw = Math.min(cw * 0.62, 54), vh = Math.min(ch * 0.78, 130);
    var out = [];
    for (var i = 0; i < n; i++) {
      var r = Math.floor(i / cols), c = i % cols;
      var rowCount = Math.min(cols, n - r * cols);
      var offX = (W - rowCount * cw) / 2;
      out.push({ x: offX + c * cw + cw / 2, y: padTop + r * ch + ch / 2, w: vw, h: vh });
    }
    return out;
  }

  function hitTest(px, py) {
    var g = vialGeom();
    for (var i = 0; i < g.length; i++) {
      var v = g[i];
      if (Math.abs(px - v.x) < v.w * 0.75 && Math.abs(py - v.y) < v.h * 0.65) return i;
    }
    return -1;
  }

  function topColor(v) { return v.length ? v[v.length - 1] : -1; }
  function isUniform(v) { if (!v.length) return true; for (var i = 1; i < v.length; i++) if (v[i] !== v[0]) return false; return true; }

  function canPour(from, to) {
    if (from === to) return false;
    var a = state.vials[from], b = state.vials[to];
    if (!a.length) return false;
    if (b.length >= 4) return false;
    if (!b.length) return true;
    return topColor(a) === topColor(b);
  }

  function doPour(from, to) {
    var a = state.vials[from], b = state.vials[to];
    var col = topColor(a);
    var moved = 0;
    while (a.length && b.length < 4 && topColor(a) === col) { b.push(a.pop()); moved++; }
    state.history.push({ from: from, to: to, n: moved });
    state.moves--;
    state.score += moved * 10;
    if (state.score > state.best) state.best = state.score;
    // pour arc animation
    var g = vialGeom();
    state.pourAnim = { from: g[from], to: g[to], col: col, t: 0 };
    spawnSplash(g[to], col);
    if (isUniform(b) && b.length === 4) {
      state.pops.push({ x: g[to].x, y: g[to].y - g[to].h / 2, txt: "+" + (moved * 10), life: 1, col: col });
      SDK.sfx.combo(4);
    } else SDK.sfx.tile();
    state.sel = -1;
    updateHUD();
    checkWin();
    if (!state.over && state.moves <= 0) triggerLoss();
  }

  function checkWin() {
    for (var i = 0; i < state.vials.length; i++) {
      var v = state.vials[i];
      if (v.length && !(v.length === 4 && isUniform(v))) return;
    }
    state.over = true; state.winFlash = 1; state.levelDone = true;
    state.totalClears++;
    // star rating based on moves remaining
    var ratio = state.moves / state.maxMoves;
    state.stars = ratio > 0.5 ? 3 : ratio > 0.2 ? 2 : 1;
    var bonus = (50 + state.level * 20) * state.stars;
    state.pendingBonus = bonus;
    state.coins += bonus; state.score += bonus;
    if (state.bestMoves === 0 || state.moves > state.bestMoves) state.bestMoves = state.moves;
    SDK.sfx.jackpot(); SDK.score(state.score, true);
    for (var p = 0; p < 40; p++) spawnConfetti();
    saveNow();
    if (ovSc) ovSc.textContent = state.score;
    if (ov) ov.classList.remove("hidden");
    updateHUD();
  }

  function triggerLoss() {
    state.over = true; SDK.sfx.gameover();
    if (ovSc) ovSc.textContent = state.score;
    if (ov) ov.classList.remove("hidden");
    updateHUD();
  }

  function spawnSplash(g, col) {
    for (var i = 0; i < 12; i++) {
      state.particles.push({ x: g.x + (Math.random() - 0.5) * g.w, y: g.y - g.h / 2 + Math.random() * 10,
        vx: (Math.random() - 0.5) * 4, vy: -Math.random() * 4 - 1,
        life: 1, col: COLORS[col % COLORS.length], r: 2 + Math.random() * 3 });
    }
  }
  function spawnConfetti() {
    state.particles.push({ x: Math.random() * W, y: -10, vx: (Math.random() - 0.5) * 3, vy: 1 + Math.random() * 3,
      life: 1.5, col: COLORS[Math.floor(Math.random() * COLORS.length)], r: 3 + Math.random() * 4 });
  }

  function onTap(px, py) {
    if (state.over) return;
    var i = hitTest(px, py);
    if (i < 0) { state.sel = -1; return; }
    if (state.sel === -1) {
      if (state.vials[i].length) { state.sel = i; SDK.sfx.tile(); }
    } else if (state.sel === i) {
      state.sel = -1;
    } else if (canPour(state.sel, i)) {
      doPour(state.sel, i);
    } else {
      state.shake = 8; SDK.sfx.boom();
      state.sel = state.vials[i].length ? i : -1;
    }
  }

  function undo() {
    if (!state.history.length) { SDK.sfx.boom(); return false; }
    for (var k = 0; k < 3 && state.history.length; k++) {
      var h = state.history.pop();
      for (var m = 0; m < h.n; m++) { if (state.vials[h.from].length < 4) state.vials[h.from].push(state.vials[h.to].pop()); }
      state.moves++;
    }
    state.over = false; if (ov) ov.classList.add("hidden");
    SDK.sfx.powerup(); updateHUD(); return true;
  }
  function extraVial() {
    if (state.vials.length >= 8) { SDK.sfx.boom(); return false; }
    state.vials.push([]); SDK.sfx.powerup(); updateHUD(); return true;
  }
  function magicSolve() {
    var counts = {};
    for (var i = 0; i < state.vials.length; i++) for (var j = 0; j < state.vials[i].length; j++) {
      var c = state.vials[i][j]; counts[c] = (counts[c] || 0) + 1;
    }
    var target = -1;
    for (var key in counts) if (counts[key] >= 4) { target = parseInt(key, 10); break; }
    if (target < 0) { SDK.sfx.boom(); return false; }
    var collected = [];
    for (var v = 0; v < state.vials.length; v++) {
      var arr = state.vials[v];
      for (var q = arr.length - 1; q >= 0; q--) if (arr[q] === target) { collected.push(arr.splice(q, 1)[0]); }
    }
    var dest = -1;
    for (var d = 0; d < state.vials.length; d++) if (!state.vials[d].length) { dest = d; break; }
    if (dest < 0) { for (var e = 0; e < state.vials.length; e++) if (state.vials[e].length < 4) { dest = e; break; } }
    if (dest < 0) return false;
    while (collected.length && state.vials[dest].length < 4) state.vials[dest].push(collected.pop());
    var g = vialGeom();
    spawnSplash(g[dest], target);
    SDK.sfx.powerup(); state.score += 30; updateHUD(); checkWin(); return true;
  }

  function spendCoins(cost) {
    if (state.coins < cost) return false;
    state.coins -= cost; saveNow(); return true;
  }

  function wireButtons() {
    var b0 = document.getElementById("it-0"), b1 = document.getElementById("it-1"), b2 = document.getElementById("it-2");
    if (b0) b0.addEventListener("click", function () {
      SDK.buyItem("item1", 15, { zh:"撤回3步", hant:"撤回3步", en:"Undo 3 Moves", ko:"3회 실행 취소", hi:"3 चालें पूर्ववत करें" }).then(function (ok) {
        if (ok) { if (!spendCoins(15)) return; if (!undo()) { state.coins += 15; saveNow(); } }
      });
    });
    if (b1) b1.addEventListener("click", function () {
      SDK.buyItem("item2", 25, { zh:"增加空试管", hant:"增加空試管", en:"Extra Empty Vial", ko:"추가 빈 바이알", hi:"अतिरिक्त खाली शीशी" }).then(function (ok) {
        if (ok) { if (!spendCoins(25)) return; if (!extraVial()) { state.coins += 25; saveNow(); } }
      });
    });
    if (b2) b2.addEventListener("click", function () {
      SDK.buyItem("item3", 40, { zh:"魔力一键破局", hant:"魔力一鍵破局", en:"Magic Solve", ko:"매직 솔브", hi:"मैजिक सॉल्व" }).then(function (ok) {
        if (ok) { if (!spendCoins(40)) return; if (!magicSolve()) { state.coins += 40; saveNow(); } }
      });
    });
    if (btnRev) btnRev.addEventListener("click", function () {
      SDK.buyItem("item1", 15, { zh:"撤回3步", hant:"撤回3步", en:"Undo 3 Moves", ko:"3회 실행 취소", hi:"3 चालें पूर्ववत करें" }).then(function (ok) {
        if (ok) { state.moves += 3; state.over = false; if (ov) ov.classList.add("hidden"); SDK.sfx.shield(); updateHUD(); }
      });
    });
    if (btnAgain) btnAgain.addEventListener("click", function () {
      if (ov) ov.classList.add("hidden");
      if (state.levelDone) { state.level++; state.score = 0; buildLevel(); }
      else { state.score = 0; buildLevel(); }
    });
    if (elRst) elRst.addEventListener("click", function () { state.score = 0; buildLevel(); });
    cv.addEventListener("pointerdown", function (e) {
      var r = cv.getBoundingClientRect();
      onTap(e.clientX - r.left, e.clientY - r.top);
    });
    window.addEventListener("keydown", function (e) {
      if (e.key === "r" || e.key === "R") { state.score = 0; buildLevel(); }
      if (e.key === "u" || e.key === "U") undo();
    });
  }

  function drawVial(g, v, idx) {
    var sel = state.sel === idx;
    var lift = sel ? -10 : 0;
    var x = g.x, y = g.y + lift, w = g.w, h = g.h;
    ctx.save();
    // drop shadow
    ctx.fillStyle = "rgba(0,0,0,0.4)";
    ctx.beginPath(); ctx.ellipse(x, y + h / 2 + 8, w * 0.55, 7, 0, 0, Math.PI * 2); ctx.fill();
    // caustic glow behind liquid
    if (v.length) {
      var cg = ctx.createRadialGradient(x, y, 4, x, y, w * 1.2);
      cg.addColorStop(0, GLOW[v[v.length - 1] % GLOW.length] + "88");
      cg.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = cg; ctx.beginPath(); ctx.arc(x, y, w * 1.2, 0, Math.PI * 2); ctx.fill();
    }
    // glass body base
    var grad = ctx.createLinearGradient(x - w / 2, y, x + w / 2, y);
    grad.addColorStop(0, "rgba(255,255,255,0.32)");
    grad.addColorStop(0.5, "rgba(255,255,255,0.06)");
    grad.addColorStop(1, "rgba(255,255,255,0.26)");
    ctx.fillStyle = grad;
    roundRect(x - w / 2, y - h / 2, w, h, 12); ctx.fill();
    // liquid layers
    var layerH = h / 4;
    for (var i = 0; i < v.length; i++) {
      var col = v[i];
      var ly = y + h / 2 - (i + 1) * layerH;
      var lg = ctx.createLinearGradient(x - w / 2, ly, x + w / 2, ly + layerH);
      lg.addColorStop(0, COLORS[col % COLORS.length]);
      lg.addColorStop(0.5, GLOW[col % GLOW.length]);
      lg.addColorStop(1, COLORS[col % COLORS.length]);
      ctx.fillStyle = lg;
      roundRect(x - w / 2 + 3, ly + 1, w - 6, layerH - 2, 6); ctx.fill();
      // specular streak
      ctx.fillStyle = "rgba(255,255,255,0.45)";
      ctx.fillRect(x - w / 2 + 6, ly + 3, 3, layerH - 6);
      // bottom inner shadow for bevel
      ctx.fillStyle = "rgba(0,0,0,0.18)";
      ctx.fillRect(x - w / 2 + 3, ly + layerH - 4, w - 6, 3);
    }
    // top inner shadow (bevel)
    var topSh = ctx.createLinearGradient(x, y - h / 2, x, y - h / 2 + 10);
    topSh.addColorStop(0, "rgba(0,0,0,0.35)"); topSh.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = topSh;
    roundRect(x - w / 2 + 2, y - h / 2 + 2, w - 4, 10, 8); ctx.fill();
    // bottom inner shadow
    var botSh = ctx.createLinearGradient(x, y + h / 2 - 10, x, y + h / 2);
    botSh.addColorStop(0, "rgba(0,0,0,0)"); botSh.addColorStop(1, "rgba(0,0,0,0.4)");
    ctx.fillStyle = botSh;
    roundRect(x - w / 2 + 2, y + h / 2 - 10, w - 4, 8, 6); ctx.fill();
    // rim highlight arc
    ctx.strokeStyle = "rgba(255,255,255,0.7)"; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(x, y - h / 2 + 8, w / 2 - 3, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
    // outer rim
    ctx.strokeStyle = sel ? "#ffe27a" : "rgba(255,255,255,0.55)";
    ctx.lineWidth = sel ? 2.5 : 1.5;
    roundRect(x - w / 2, y - h / 2, w, h, 12); ctx.stroke();
    if (sel) {
      ctx.shadowColor = "#ffe27a"; ctx.shadowBlur = 20;
      roundRect(x - w / 2, y - h / 2, w, h, 12); ctx.stroke();
    }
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

  function render() {
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    if (state.shake > 0) { ctx.translate((Math.random() - 0.5) * state.shake, (Math.random() - 0.5) * state.shake); state.shake *= 0.85; if (state.shake < 0.5) state.shake = 0; }
    var g = vialGeom();
    for (var i = 0; i < state.vials.length; i++) drawVial(g[i], state.vials[i], i);
    // pour arc animation
    if (state.pourAnim) {
      var pa = state.pourAnim; pa.t += 0.06;
      if (pa.t >= 1) state.pourAnim = null;
      else {
        var px = pa.from.x + (pa.to.x - pa.from.x) * pa.t;
        var py = pa.from.y - pa.from.h / 2 + (pa.to.y - pa.to.y + pa.from.h / 2) * pa.t - Math.sin(pa.t * Math.PI) * 40;
        ctx.fillStyle = COLORS[pa.col % COLORS.length];
        ctx.beginPath(); ctx.arc(px, py, 6, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,0.6)";
        ctx.beginPath(); ctx.arc(px - 2, py - 2, 2, 0, Math.PI * 2); ctx.fill();
      }
    }
    // particles
    for (var p = state.particles.length - 1; p >= 0; p--) {
      var pt = state.particles[p];
      pt.x += pt.vx; pt.y += pt.vy; pt.vy += 0.15; pt.life -= 0.02;
      if (pt.life <= 0) { state.particles.splice(p, 1); continue; }
      ctx.globalAlpha = Math.max(0, pt.life);
      ctx.fillStyle = pt.col;
      ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    // pops
    for (var q = state.pops.length - 1; q >= 0; q--) {
      var pop = state.pops[q]; pop.life -= 0.02; pop.y -= 1.2;
      if (pop.life <= 0) { state.pops.splice(q, 1); continue; }
      ctx.globalAlpha = pop.life; ctx.fillStyle = GLOW[pop.col % GLOW.length];
      ctx.font = "bold 20px system-ui"; ctx.textAlign = "center";
      ctx.fillText(pop.txt, pop.x, pop.y);
    }
    ctx.globalAlpha = 1;
    // moves counter
    ctx.fillStyle = "rgba(255,255,255,0.9)"; ctx.font = "bold 14px system-ui"; ctx.textAlign = "center";
    ctx.fillText("MOVES " + state.moves + " / " + state.maxMoves, W / 2, 30);
    if (state.winFlash > 0) {
      ctx.fillStyle = "rgba(255,226,122," + (state.winFlash * 0.4) + ")";
      ctx.fillRect(0, 0, W, H); state.winFlash -= 0.03;
    }
    ctx.restore();
  }

  function loop() { state.t += 0.016; render(); requestAnimationFrame(loop); }

  function applyLang(code) {
    L = NAMES[code] || NAMES.en;
    updateHUD();
  }

  function init() {
    resize();
    window.addEventListener("resize", resize);
    wireButtons();
    buildLevel();
    SDK.ready({ slug: "potion-sort-alchemy" });
    SDK.onLang(applyLang);
    SDK.onSave(function (data) {
      if (!data) return;
      if (typeof data.level === "number") state.level = data.level;
      if (typeof data.coins === "number") state.coins = data.coins;
      if (typeof data.totalClears === "number") state.totalClears = data.totalClears;
      if (typeof data.bestMoves === "number") state.bestMoves = data.bestMoves;
      if (typeof data.unlockedVials === "number") state.unlockedVials = data.unlockedVials;
      if (typeof data.best === "number") state.best = data.best;
      if (data.powerupInventory) state.inventory = data.powerupInventory;
      buildLevel();
    });
    requestAnimationFrame(loop);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
