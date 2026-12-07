(function () {
  "use strict";

  var SDK = window.AIL_GAME || {
    ready: function () {}, onLang: function () {}, onSave: function () {},
    save: function () {}, score: function () {}, buyItem: function () { return Promise.resolve(false); },
    sfx: { tile: function () {}, combo: function () {}, jackpot: function () {}, heartbeat: function () {},
      shield: function () {}, boom: function () {}, powerup: function () {}, clear: function () {}, gameover: function () {} }
  };

  var cv = document.getElementById("cv");
  var ctx = cv.getContext("2d");
  var W = 360, H = 500, dpr = Math.min(window.devicePixelRatio || 1, 2);
  var N = 6, cell = 50, ox = 0, oy = 0;

  var L = {
    zh: { sc: "分数", wave: "关卡", best: "最佳", rst: "重来", ovT: "差一点就成功了！", ovSub: "使用道具逃出车库！", rev: "复活", again: "再来一局", coins: "金币" },
    hant: { sc: "分數", wave: "關卡", best: "最佳", rst: "重來", ovT: "差一點就成功了！", ovSub: "使用道具逃出車庫！", rev: "復活", again: "再來一局", coins: "金幣" },
    en: { sc: "SCORE", wave: "LEVEL", best: "BEST", rst: "RESET", ovT: "Almost had it!", ovSub: "Use a power-up to escape!", rev: "REVIVE", again: "PLAY AGAIN", coins: "COINS" },
    ko: { sc: "점수", wave: "레벨", best: "최고", rst: "리셋", ovT: "거의 다 왔어요!", ovSub: "파워업으로 탈출하세요!", rev: "부활", again: "다시 하기", coins: "코인" },
    hi: { sc: "स्कोर", wave: "स्तर", best: "सर्वश्रेष्ठ", rst: "रीसेट", ovT: "बस थोड़ा और!", ovSub: "पावर-अप से बाहर निकलें!", rev: "पुनर्जीवित", again: "फिर खेलें", coins: "सिक्के" }
  };
  var lang = "en";
  function T(k) { return (L[lang] && L[lang][k]) || L.en[k]; }

  var state = { level: 1, coins: 0, best: 0, clears: 0, score: 0, moves: 0, maxMoves: 0, playing: false, over: false };
  var cars = [], parts = [], pops = [], shake = 0, hitstop = 0, t0 = 0, elapsed = 0, last = 0;
  var COLORS = ["#ff3d7f", "#3ddcff", "#ffd23d", "#7dff6b", "#c06bff", "#ff8a3d", "#4d7dff", "#ff5ce0"];

  function resize() {
    var r = cv.getBoundingClientRect();
    W = r.width || 360; H = r.height || 500;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = W * dpr; cv.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cell = Math.min(W, H) * 0.86 / N;
    ox = (W - cell * N) / 2; oy = (H - cell * N) / 2 + 10;
  }
  window.addEventListener("resize", resize);

  function rnd(a, b) { return a + Math.random() * (b - a); }
  function pick(a) { return a[(Math.random() * a.length) | 0]; }

  function makeCar(x, y, dir, color) {
    return { x: x, y: y, dir: dir, color: color, px: x, py: y, anim: 0, dead: false, glow: 0 };
  }

  function genLevel(lv) {
    cars = []; parts = []; pops = []; elapsed = 0; t0 = performance.now();
    state.moves = 0;
    state.maxMoves = lv === 1 ? 12 : 10 + lv * 2;
    var count = lv === 1 ? 3 : Math.min(4 + lv * 2, 22);
    var used = {};
    var dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (var i = 0; i < count; i++) {
      var tries = 0, x, y, key;
      do { x = (Math.random() * N) | 0; y = (Math.random() * N) | 0; key = x + "," + y; tries++; } while (used[key] && tries < 60);
      used[key] = 1;
      var d = pick(dirs);
      cars.push(makeCar(x, y, d, COLORS[(Math.random() * COLORS.length) | 0]));
    }
    state.playing = true; state.over = false;
    document.getElementById("ov").hidden = true;
    updateHUD();
  }

  function updateHUD() {
    document.getElementById("lbl-sc").textContent = T("sc");
    document.getElementById("lbl-wave").textContent = T("wave");
    document.getElementById("lbl-best").textContent = T("best");
    document.getElementById("val-sc").textContent = state.score;
    document.getElementById("val-wave").textContent = state.level;
    document.getElementById("val-best").textContent = state.best;
    document.getElementById("btn-rst").textContent = T("rst");
  }

  function persist() {
    SDK.save({ level: state.level, coins: state.coins, best: state.best, clears: state.clears, score: state.score });
  }

  function cellAt(px, py) {
    var gx = Math.floor((px - ox) / cell), gy = Math.floor((py - oy) / cell);
    if (gx < 0 || gy < 0 || gx >= N || gy >= N) return null;
    return { x: gx, y: gy };
  }

  function carAt(x, y) {
    for (var i = 0; i < cars.length; i++) if (!cars[i].dead && cars[i].x === x && cars[i].y === y) return cars[i];
    return null;
  }

  function pathClear(car) {
    var dx = car.dir[0], dy = car.dir[1], x = car.x + dx, y = car.y + dy;
    while (x >= 0 && y >= 0 && x < N && y < N) {
      if (carAt(x, y)) return false;
      x += dx; y += dy;
    }
    return true;
  }

  function slideCar(car) {
    if (!pathClear(car)) { car.glow = 1; SDK.sfx.boom(); shake = 4; return false; }
    var dx = car.dir[0], dy = car.dir[1];
    var steps = 0;
    while (car.x + dx >= 0 && car.y + dy >= 0 && car.x + dx < N && car.y + dy < N) { car.x += dx; car.y += dy; steps++; }
    car.anim = 1; car.px = car.x - dx * steps; car.py = car.y - dy * steps;
    state.moves++;
    SDK.sfx.tile();
    burst(car.x, car.y, car.color);
    car.dead = true;
    var gain = 10 + steps * 5;
    state.score += gain;
    pops.push({ x: car.x, y: car.y, txt: "+" + gain, life: 1, color: car.color });
    hitstop = 0.06; shake = 6;
    if (cars.filter(function (c) { return !c.dead; }).length === 0) winLevel();
    else if (state.moves >= state.maxMoves) loseLevel();
    updateHUD();
    return true;
  }

  function burst(gx, gy, color) {
    for (var i = 0; i < 14; i++) {
      parts.push({ x: ox + gx * cell + cell / 2, y: oy + gy * cell + cell / 2,
        vx: rnd(-3, 3), vy: rnd(-4, 1), life: 1, color: color, size: rnd(2, 5) });
    }
  }

  function winLevel() {
    state.playing = false;
    state.clears++;
    var bonus = 50 + state.level * 20;
    state.coins += bonus;
    state.score += bonus;
    if (state.score > state.best) state.best = state.score;
    SDK.sfx.jackpot();
    SDK.score(state.score, false);
    persist();
    pops.push({ x: 2.5, y: 2.5, txt: "+" + bonus + " " + T("coins"), life: 1.6, color: "#ffd23d" });
    setTimeout(function () {
      state.level++;
      genLevel(state.level);
    }, 900);
  }

  function loseLevel() {
    state.playing = false; state.over = true;
    SDK.sfx.gameover();
    if (state.score > state.best) state.best = state.score;
    persist();
    var ov = document.getElementById("ov");
    document.getElementById("ov-t").textContent = T("ovT");
    document.getElementById("ov-sc").textContent = state.score;
    document.getElementById("ov-sub").textContent = T("ovSub");
    document.getElementById("btn-rev").textContent = T("rev");
    document.getElementById("btn-again").textContent = T("again");
    ov.hidden = false;
    updateHUD();
  }

  function revive() {
    state.over = false; state.playing = true;
    state.maxMoves += 10;
    document.getElementById("ov").hidden = true;
    SDK.sfx.shield();
  }

  function usePower(idx) {
    if (idx === 0) {
      var blocking = cars.filter(function (c) { return !c.dead && !pathClear(c); });
      if (blocking.length) { var c = pick(blocking); c.dead = true; burst(c.x, c.y, c.color); SDK.sfx.powerup(); shake = 8; }
    } else if (idx === 1) {
      var alive = cars.filter(function (c) { return !c.dead; });
      var used = {};
      alive.forEach(function (c) {
        var x, y, k, t = 0;
        do { x = (Math.random() * N) | 0; y = (Math.random() * N) | 0; k = x + "," + y; t++; } while (used[k] && t < 40);
        used[k] = 1; c.x = x; c.y = y; c.anim = 1;
      });
      SDK.sfx.powerup();
    } else {
      state.maxMoves += 10;
      if (cars.filter(function (c) { return !c.dead; }).length === 0) winLevel();
      SDK.sfx.powerup();
    }
    if (state.over) revive();
    updateHUD();
  }

  function drawTile(gx, gy, color, dir, glow, anim) {
    var x = ox + gx * cell, y = oy + gy * cell, s = cell * 0.86, pad = (cell - s) / 2;
    x += pad; y += pad;
    var lift = anim * 6;
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.5)"; ctx.shadowBlur = 12; ctx.shadowOffsetY = 6;
    var g = ctx.createLinearGradient(x, y - lift, x, y + s - lift);
    g.addColorStop(0, color); g.addColorStop(1, shade(color, -0.4));
    roundRect(x, y - lift, s, s, 10); ctx.fillStyle = g; ctx.fill();
    ctx.restore();
    ctx.save();
    var hg = ctx.createLinearGradient(x, y - lift, x, y + s * 0.5 - lift);
    hg.addColorStop(0, "rgba(255,255,255,0.55)"); hg.addColorStop(1, "rgba(255,255,255,0)");
    roundRect(x + 3, y + 3 - lift, s - 6, s * 0.5, 8); ctx.fillStyle = hg; ctx.fill();
    ctx.restore();
    if (glow > 0) {
      ctx.save(); ctx.globalAlpha = glow * 0.8;
      ctx.strokeStyle = "#fff"; ctx.lineWidth = 3; roundRect(x, y - lift, s, s, 10); ctx.stroke();
      ctx.restore();
    }
    var cx = x + s / 2, cy = y + s / 2 - lift;
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(Math.atan2(dir[1], dir[0]) + Math.PI / 2);
    ctx.fillStyle = "rgba(255,255,255,0.95)";
    ctx.beginPath(); ctx.moveTo(0, -s * 0.22); ctx.lineTo(s * 0.16, s * 0.1); ctx.lineTo(-s * 0.16, s * 0.1); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  function shade(hex, amt) {
    var n = parseInt(hex.slice(1), 16);
    var r = Math.max(0, Math.min(255, ((n >> 16) & 255) + amt * 255));
    var g = Math.max(0, Math.min(255, ((n >> 8) & 255) + amt * 255));
    var b = Math.max(0, Math.min(255, (n & 255) + amt * 255));
    return "rgb(" + (r | 0) + "," + (g | 0) + "," + (b | 0) + ")";
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    if (shake > 0) { ctx.translate(rnd(-shake, shake), rnd(-shake, shake)); }
    ctx.save();
    ctx.globalAlpha = 0.18;
    ctx.fillStyle = "#0a0e1a";
    roundRect(ox - 8, oy - 8, cell * N + 16, cell * N + 16, 18); ctx.fill();
    ctx.restore();
    for (var gy = 0; gy < N; gy++) for (var gx = 0; gx < N; gx++) {
      var x = ox + gx * cell, y = oy + gy * cell;
      ctx.save();
      ctx.globalAlpha = 0.12;
      ctx.fillStyle = "#7dd3ff";
      roundRect(x + 2, y + 2, cell - 4, cell - 4, 6); ctx.fill();
      ctx.restore();
    }
    for (var i = 0; i < cars.length; i++) {
      var c = cars[i];
      if (c.dead) continue;
      c.glow = Math.max(0, c.glow - 0.04);
      c.anim = Math.max(0, c.anim - 0.08);
      drawTile(c.x, c.y, c.color, c.dir, c.glow, c.anim);
    }
    for (var p = parts.length - 1; p >= 0; p--) {
      var pt = parts[p];
      pt.x += pt.vx; pt.y += pt.vy; pt.vy += 0.15; pt.life -= 0.025;
      if (pt.life <= 0) { parts.splice(p, 1); continue; }
      ctx.save(); ctx.globalAlpha = pt.life;
      ctx.fillStyle = pt.color; ctx.shadowColor = pt.color; ctx.shadowBlur = 8;
      ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.size * pt.life, 0, 6.28); ctx.fill();
      ctx.restore();
    }
    for (var q = pops.length - 1; q >= 0; q--) {
      var pp = pops[q];
      pp.life -= 0.02; pp.y -= 0.02;
      if (pp.life <= 0) { pops.splice(q, 1); continue; }
      ctx.save(); ctx.globalAlpha = Math.min(1, pp.life);
      ctx.font = "bold " + (cell * 0.42) + "px system-ui,sans-serif";
      ctx.textAlign = "center"; ctx.fillStyle = pp.color;
      ctx.shadowColor = pp.color; ctx.shadowBlur = 12;
      ctx.fillText(pp.txt, ox + pp.x * cell + cell / 2, oy + pp.y * cell + cell / 2);
      ctx.restore();
    }
    ctx.restore();
    ctx.save();
    ctx.font = "bold 13px system-ui,sans-serif"; ctx.textAlign = "center";
    ctx.fillStyle = "rgba(255,255,255,0.9)";
    ctx.fillText("MOVES " + state.moves + " / " + state.maxMoves, W / 2, oy - 14);
    ctx.restore();
  }

  function loop(ts) {
    var dt = Math.min(0.05, (ts - last) / 1000 || 0.016); last = ts;
    if (hitstop > 0) { hitstop -= dt; }
    else {
      if (shake > 0) shake *= 0.88;
      if (state.playing) elapsed += dt;
    }
    draw();
    requestAnimationFrame(loop);
  }

  function onPointer(e) {
    if (!state.playing) return;
    var r = cv.getBoundingClientRect();
    var px = (e.touches ? e.touches[0].clientX : e.clientX) - r.left;
    var py = (e.touches ? e.touches[0].clientY : e.clientY) - r.top;
    var cellPos = cellAt(px, py);
    if (!cellPos) return;
    var car = carAt(cellPos.x, cellPos.y);
    if (car) slideCar(car);
  }

  cv.addEventListener("pointerdown", onPointer);
  cv.addEventListener("touchstart", function (e) { e.preventDefault(); onPointer(e); }, { passive: false });

  document.getElementById("btn-rst").addEventListener("click", function () {
    state.level = 1; state.score = 0; genLevel(1); SDK.sfx.clear();
  });
  document.getElementById("btn-again").addEventListener("click", function () {
    state.score = 0; state.level = 1; genLevel(1);
  });
  document.getElementById("btn-rev").addEventListener("click", function () {
    SDK.buyItem("infinite_steps", 40, { zh: "无限步数", hant: "無限步數", en: "Infinite Steps", ko: "무한 스텝", hi: "अनंत कदम" }).then(function (ok) {
      if (ok) { state.coins += 40; revive(); }
    });
  });

  ["it-0", "it-1", "it-2"].forEach(function (id, idx) {
    var el = document.getElementById(id);
    if (!el) return;
    el.addEventListener("click", function () {
      var items = [
        { id: "helicopter", cost: 15, n: { zh: "直升机吊车", hant: "直升機吊車", en: "Helicopter Lift", ko: "헬리콥터 리프트", hi: "हेलीकॉप्टर लिफ्ट" } },
        { id: "reshuffle", cost: 25, n: { zh: "重新洗牌", hant: "重新洗牌", en: "Reshuffle", ko: "리셔플", hi: "रीशफल" } },
        { id: "infinite_steps", cost: 40, n: { zh: "无限步数", hant: "無限步數", en: "Infinite Steps", ko: "무한 스텝", hi: "अनंत कदम" } }
      ];
      var it = items[idx];
      SDK.buyItem(it.id, it.cost, it.n).then(function (ok) {
        if (ok) { state.coins += it.cost; usePower(idx); }
      });
    });
  });

  function applyLang(l) {
    lang = L[l] ? l : "en";
    updateHUD();
    var items = [
      { zh: "直升机吊车", hant: "直升機吊車", en: "Helicopter Lift", ko: "헬리콥터 리프트", hi: "हेलीकॉप्टर लिफ्ट" },
      { zh: "重新洗牌", hant: "重新洗牌", en: "Reshuffle", ko: "리셔플", hi: "रीशफल" },
      { zh: "无限步数", hant: "無限步數", en: "Infinite Steps", ko: "무한 스텝", hi: "अनंत कदम" }
    ];
    for (var i = 0; i < 3; i++) {
      var t = document.getElementById("t-" + i);
      if (t) t.textContent = items[i][lang] || items[i].en;
    }
  }

  SDK.onLang(applyLang);
  SDK.onSave(function (data) {
    if (!data) return;
    state.level = data.level || 1;
    state.coins = data.coins || 0;
    state.best = data.best || 0;
    state.clears = data.clears || 0;
    state.score = data.score || 0;
    updateHUD();
  });

  SDK.ready({ slug: "parking-escape-3d" });
  resize();
  genLevel(1);
  applyLang("en");
  requestAnimationFrame(loop);
})();
