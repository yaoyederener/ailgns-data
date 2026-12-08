(function () {
  "use strict";
  var SDK = window.AIL_GAME || {
    ready: function () {}, onLang: function () {}, onSave: function () {},
    save: function () {}, score: function () {}, buyItem: function () { return Promise.resolve(false); },
    sfx: { tile: function () {}, combo: function () {}, jackpot: function () {}, heartbeat: function () {},
      shield: function () {}, boom: function () {}, powerup: function () {}, clear: function () {}, gameover: function () {} }
  };
  var cv = document.getElementById("cv"), ctx = cv.getContext("2d");
  var W = 360, H = 500, dpr = Math.min(window.devicePixelRatio || 1, 2);
  function resize() {
    var r = cv.getBoundingClientRect();
    W = Math.max(240, r.width || 360); H = Math.max(320, r.height || 500);
    cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener("resize", resize);

  var LANG = "en";
  var TXT = {
    zh: { sc: "分数", wave: "关卡", best: "最高", rst: "重来", ovT: "差一点！", ovS: "用道具完成最后一击！", rev: "复活", again: "再来一局", win: "Boss 已粉碎！" },
    hant: { sc: "分數", wave: "關卡", best: "最高", rst: "重來", ovT: "差一點！", ovS: "用道具完成最後一擊！", rev: "復活", again: "再來一局", win: "Boss 已粉碎！" },
    en: { sc: "SCORE", wave: "WAVE", best: "BEST", rst: "RESET", ovT: "Almost had it!", ovS: "Use a power-up to finish the job!", rev: "REVIVE", again: "PLAY AGAIN", win: "BOSS SMASHED!" },
    ko: { sc: "점수", wave: "웨이브", best: "최고", rst: "리셋", ovT: "거의 다 왔어요!", ovS: "파워업으로 마무리하세요!", rev: "부활", again: "다시 하기", win: "보스 격파!" },
    hi: { sc: "स्कोर", wave: "वेव", best: "सर्वश्रेष्ठ", rst: "रीसेट", ovT: "बस थोड़ा और!", ovS: "पावर-अप से अंत करें!", rev: "पुनर्जीवित", again: "फिर खेलें", win: "बॉस टूट गया!" }
  };
  function applyLang(l) {
    LANG = TXT[l] ? l : "en"; var t = TXT[LANG];
    set("lbl-sc", t.sc); set("lbl-wave", t.wave); set("lbl-best", t.best); set("btn-rst", t.rst);
    set("ov-t", t.ovT); set("ov-sub", t.ovS); set("btn-rev", t.rev); set("btn-again", t.again);
  }
  function set(id, v) { var e = document.getElementById(id); if (e) e.textContent = v; }
  function $(id) { return document.getElementById(id); }

  var P = { ballCount: 20, maxBallCount: 150, coins: 0, bossLevel: 1, totalClears: 0, laserUnlocked: false, doubleUnlocked: false, reviveUnlocked: false, highScore: 0 };
  SDK.onSave(function (d) { if (d && typeof d === "object") { for (var k in P) if (d[k] != null) P[k] = d[k]; } });
  function persist() { try { SDK.save(P); } catch (e) {} }

  var state = "aim"; // aim | fire | over | win
  var score = 0, wave = 1, bossHP = 100, bossMax = 100, shake = 0, hitstop = 0;
  var balls = [], bricks = [], parts = [], pops = [], aimAng = -Math.PI / 2, dragging = false, invincible = 0, doubleNext = false;
  var launchY = 0, launchX = 0, ballR = 5, baseSpeed = 5.2;

  function newWave() {
    wave = P.bossLevel; bossMax = 90 + wave * 55; bossHP = bossMax;
    bricks = []; balls = []; parts = []; pops = []; state = "aim"; invincible = 0; doubleNext = false;
    var cols = 7, rows = Math.min(6, 3 + Math.floor(wave / 2)), pad = 6;
    var bw = (W - 24 - pad * (cols - 1)) / cols, bh = 22;
    var top = H * 0.24;
    for (var r = 0; r < rows; r++) for (var c = 0; c < cols; c++) {
      if ((r + c) % 7 === 3) continue;
      bricks.push({ x: 12 + c * (bw + pad), y: top + r * (bh + pad), w: bw, h: bh, hp: 1 + Math.floor(wave / 2) + (r === 0 ? 1 : 0), max: 1 + Math.floor(wave / 2) + (r === 0 ? 1 : 0), flash: 0 });
    }
    launchY = H - 46; launchX = W / 2; aimAng = -Math.PI / 2;
    updateHUD();
  }
  function updateHUD() {
    set("val-sc", score); set("val-wave", wave); set("val-best", P.highScore);
  }

  function launch() {
    if (state !== "aim") return;
    state = "fire";
    var n = P.ballCount * (doubleNext ? 2 : 1); doubleNext = false;
    var spread = Math.min(1.4, 0.35 + n * 0.008);
    for (var i = 0; i < n; i++) {
      var a = aimAng + (n > 1 ? (i / (n - 1) - 0.5) * spread : 0);
      balls.push({ x: launchX, y: launchY, vx: Math.cos(a) * baseSpeed, vy: Math.sin(a) * baseSpeed, trail: [] });
    }
    SDK.sfx.powerup();
  }

  function spawnParts(x, y, col, n) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, s = 1 + Math.random() * 4;
      parts.push({ x: x, y: y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 1, col: col, r: 1 + Math.random() * 3 });
    }
  }
  function popup(x, y, txt, col) { pops.push({ x: x, y: y, txt: txt, col: col, life: 1 }); }

  function hitBrick(b, dmg) {
    b.hp -= dmg; b.flash = 1;
    if (b.hp <= 0) {
      spawnParts(b.x + b.w / 2, b.y + b.h / 2, "#5ff", 14);
      score += 10 * wave; P.coins += 1;
      SDK.sfx.tile();
      return true;
    }
    return false;
  }

  function damageBoss(d) {
    bossHP -= d; shake = Math.min(14, shake + 4); hitstop = 2;
    SDK.sfx.boom();
    if (bossHP <= 0) { bossHP = 0; winWave(); }
  }

  function winWave() {
    state = "win"; SDK.sfx.jackpot();
    P.bossLevel++; P.totalClears++;
    if (P.ballCount < P.maxBallCount) P.ballCount++;
    P.coins += 20 + wave * 5;
    score += 200 * wave;
    if (score > P.highScore) P.highScore = score;
    persist(); updateHUD();
    setTimeout(function () { if (state === "win") newWave(); }, 900);
  }

  function gameOver() {
    state = "over"; SDK.sfx.gameover();
    if (score > P.highScore) P.highScore = score;
    persist(); updateHUD();
    var ov = $("ov"); if (ov) ov.hidden = false;
    set("ov-sc", score);
  }

  function step() {
    if (hitstop > 0) { hitstop--; return; }
    if (state === "fire") {
      for (var i = balls.length - 1; i >= 0; i--) {
        var b = balls[i];
        b.trail.push({ x: b.x, y: b.y }); if (b.trail.length > 6) b.trail.shift();
        b.x += b.vx; b.y += b.vy;
        if (b.x < ballR) { b.x = ballR; b.vx = Math.abs(b.vx); SDK.sfx.tile(); }
        if (b.x > W - ballR) { b.x = W - ballR; b.vx = -Math.abs(b.vx); SDK.sfx.tile(); }
        if (b.y < ballR + 4) { b.y = ballR + 4; b.vy = Math.abs(b.vy); SDK.sfx.tile(); }
        // boss hit
        if (b.y < H * 0.22 && b.y > H * 0.06 && Math.abs(b.x - W / 2) < W * 0.28) {
          damageBoss(1); b.vy = Math.abs(b.vy); spawnParts(b.x, b.y, "#f55", 6);
        }
        // bricks
        for (var j = bricks.length - 1; j >= 0; j--) {
          var br = bricks[j];
          if (b.x > br.x - ballR && b.x < br.x + br.w + ballR && b.y > br.y - ballR && b.y < br.y + br.h + ballR) {
            var cx = b.x < br.x ? br.x : (b.x > br.x + br.w ? br.x + br.w : b.x);
            var cy = b.y < br.y ? br.y : (b.y > br.y + br.h ? br.y + br.h : b.y);
            var dx = b.x - cx, dy = b.y - cy;
            if (Math.abs(dx) > Math.abs(dy)) b.vx = -b.vx; else b.vy = -b.vy;
            if (hitBrick(br, 1)) { bricks.splice(j, 1); popup(br.x + br.w / 2, br.y, "+" + (10 * wave), "#7ff"); }
            break;
          }
        }
        if (b.y > H + 20) balls.splice(i, 1);
      }
      if (balls.length === 0) {
        if (bricks.length === 0) { damageBoss(15); if (state === "fire") { state = "aim"; } }
        else if (state === "fire") { state = "aim"; }
        if (state === "aim" && bossHP > 0 && bricks.length > 0 && balls.length === 0) {
          // check lose condition: no bricks broken this round? simplified: if boss still alive and no balls, allow re-aim
        }
      }
    }
    // particles
    for (var p = parts.length - 1; p >= 0; p--) {
      var pt = parts[p]; pt.x += pt.vx; pt.y += pt.vy; pt.vy += 0.12; pt.life -= 0.03;
      if (pt.life <= 0) parts.splice(p, 1);
    }
    for (var q = pops.length - 1; q >= 0; q--) { pops[q].y -= 0.8; pops[q].life -= 0.02; if (pops[q].life <= 0) pops.splice(q, 1); }
    for (var f = 0; f < bricks.length; f++) if (bricks[f].flash > 0) bricks[f].flash -= 0.08;
    if (shake > 0) shake *= 0.85;
    if (invincible > 0) invincible--;
  }

  function drawTile(x, y, w, h, hp, max, flash) {
    var t = hp / max;
    var g = ctx.createLinearGradient(x, y, x, y + h);
    var c1 = "hsl(" + (200 - t * 40) + ",90%," + (58 + t * 8) + "%)";
    var c2 = "hsl(" + (200 - t * 40) + ",80%," + (32 + t * 6) + "%)";
    g.addColorStop(0, c1); g.addColorStop(1, c2);
    ctx.save();
    ctx.shadowColor = "rgba(0,220,255,0.6)"; ctx.shadowBlur = 10 + flash * 20;
    ctx.fillStyle = g;
    roundRect(x, y, w, h, 5); ctx.fill();
    ctx.shadowBlur = 0;
    // bevel highlight
    ctx.fillStyle = "rgba(255,255,255," + (0.35 + flash * 0.5) + ")";
    roundRect(x + 2, y + 2, w - 4, h * 0.35, 4); ctx.fill();
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    roundRect(x + 2, y + h - 6, w - 4, 4, 2); ctx.fill();
    ctx.fillStyle = "#fff"; ctx.font = "bold " + Math.min(13, h * 0.6) + "px system-ui,sans-serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(hp, x + w / 2, y + h / 2 + 1);
    ctx.restore();
  }
  function roundRect(x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  function drawBoss() {
    var cx = W / 2, cy = H * 0.13, s = Math.min(W * 0.22, 60);
    ctx.save();
    ctx.translate(cx, cy);
    var pulse = 1 + Math.sin(Date.now() / 300) * 0.03;
    ctx.scale(pulse, pulse);
    // body
    var g = ctx.createRadialGradient(-s * 0.3, -s * 0.3, 4, 0, 0, s);
    g.addColorStop(0, "#4a5a7a"); g.addColorStop(0.6, "#1a2238"); g.addColorStop(1, "#0a0e1a");
    ctx.fillStyle = g; ctx.shadowColor = "rgba(255,40,60,0.7)"; ctx.shadowBlur = 20;
    roundRect(-s, -s * 0.7, s * 2, s * 1.4, 12); ctx.fill();
    ctx.shadowBlur = 0;
    // eyes
    ctx.fillStyle = "#ff2a3a"; ctx.shadowColor = "#ff2a3a"; ctx.shadowBlur = 14;
    ctx.beginPath(); ctx.arc(-s * 0.4, -s * 0.15, s * 0.14, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(s * 0.4, -s * 0.15, s * 0.14, 0, 7); ctx.fill();
    ctx.shadowBlur = 0;
    // hp bar
    var bw = s * 2.2, bh = 8, bx = -bw / 2, by = -s * 0.95;
    ctx.fillStyle = "rgba(0,0,0,0.5)"; roundRect(bx, by, bw, bh, 4); ctx.fill();
    var hg = ctx.createLinearGradient(bx, 0, bx + bw, 0);
    hg.addColorStop(0, "#ff3a5a"); hg.addColorStop(1, "#ffb03a");
    ctx.fillStyle = hg; roundRect(bx, by, bw * (bossHP / bossMax), bh, 4); ctx.fill();
    ctx.restore();
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    if (shake > 0.5) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    // holographic grid
    ctx.strokeStyle = "rgba(80,220,255,0.08)"; ctx.lineWidth = 1;
    for (var gx = 0; gx < W; gx += 32) { ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, H); ctx.stroke(); }
    for (var gy = 0; gy < H; gy += 32) { ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(W, gy); ctx.stroke(); }
    drawBoss();
    for (var i = 0; i < bricks.length; i++) { var b = bricks[i]; drawTile(b.x, b.y, b.w, b.h, b.hp, b.max, b.flash); }
    // aim line
    if (state === "aim") {
      ctx.save(); ctx.strokeStyle = "rgba(120,255,255,0.7)"; ctx.lineWidth = 2; ctx.setLineDash([6, 6]);
      ctx.beginPath(); ctx.moveTo(launchX, launchY);
      ctx.lineTo(launchX + Math.cos(aimAng) * 200, launchY + Math.sin(aimAng) * 200); ctx.stroke();
      ctx.setLineDash([]); ctx.restore();
    }
    // balls
    for (var k = 0; k < balls.length; k++) {
      var bl = balls[k];
      for (var t = 0; t < bl.trail.length; t++) {
        var tr = bl.trail[t], a = t / bl.trail.length;
        ctx.fillStyle = "rgba(90,240,255," + (a * 0.4) + ")";
        ctx.beginPath(); ctx.arc(tr.x, tr.y, ballR * a, 0, 7); ctx.fill();
      }
      var bg = ctx.createRadialGradient(bl.x - 2, bl.y - 2, 1, bl.x, bl.y, ballR);
      bg.addColorStop(0, "#fff"); bg.addColorStop(0.5, "#5ff"); bg.addColorStop(1, "#0af");
      ctx.fillStyle = bg; ctx.shadowColor = "#5ff"; ctx.shadowBlur = 12;
      ctx.beginPath(); ctx.arc(bl.x, bl.y, ballR, 0, 7); ctx.fill(); ctx.shadowBlur = 0;
    }
    // launcher
    ctx.fillStyle = "rgba(120,255,255,0.9)"; ctx.shadowColor = "#5ff"; ctx.shadowBlur = 16;
    roundRect(launchX - 22, launchY - 4, 44, 10, 5); ctx.fill(); ctx.shadowBlur = 0;
    // particles
    for (var p = 0; p < parts.length; p++) {
      var pt = parts[p]; ctx.globalAlpha = pt.life; ctx.fillStyle = pt.col;
      ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.r, 0, 7); ctx.fill();
    }
    ctx.globalAlpha = 1;
    // popups
    for (var q = 0; q < pops.length; q++) {
      var po = pops[q]; ctx.globalAlpha = po.life; ctx.fillStyle = po.col;
      ctx.font = "bold 14px system-ui,sans-serif"; ctx.textAlign = "center";
      ctx.fillText(po.txt, po.x, po.y);
    }
    ctx.globalAlpha = 1;
    // ball count
    ctx.fillStyle = "rgba(255,255,255,0.85)"; ctx.font = "bold 12px system-ui,sans-serif"; ctx.textAlign = "left";
    ctx.fillText("● " + P.ballCount + (doubleNext ? " ×2" : ""), 12, H - 12);
    ctx.textAlign = "right"; ctx.fillStyle = "#ffd54a";
    ctx.fillText("◈ " + P.coins, W - 12, H - 12);
    ctx.restore();
  }

  function loop() { step(); draw(); requestAnimationFrame(loop); }

  // Input
  function pos(e) {
    var r = cv.getBoundingClientRect();
    var t = e.touches ? e.touches[0] : e;
    return { x: t.clientX - r.left, y: t.clientY - r.top };
  }
  function aimTo(p) {
    var dx = p.x - launchX, dy = p.y - launchY;
    if (dy > -10) dy = -10;
    aimAng = Math.atan2(dy, dx);
    if (aimAng > -0.15) aimAng = -0.15; if (aimAng < -Math.PI + 0.15) aimAng = -Math.PI + 0.15;
  }
  function down(e) { if (state !== "aim") return; dragging = true; aimTo(pos(e)); e.preventDefault(); }
  function move(e) { if (!dragging) return; aimTo(pos(e)); e.preventDefault(); }
  function up(e) { if (!dragging) return; dragging = false; launch(); e.preventDefault(); }
  cv.addEventListener("mousedown", down); cv.addEventListener("mousemove", move); window.addEventListener("mouseup", up);
  cv.addEventListener("touchstart", down, { passive: false }); cv.addEventListener("touchmove", move, { passive: false }); cv.addEventListener("touchend", up, { passive: false });
  window.addEventListener("keydown", function (e) {
    if (state !== "aim") return;
    if (e.key === "ArrowLeft") aimAng -= 0.08;
    else if (e.key === "ArrowRight") aimAng += 0.08;
    else if (e.key === " " || e.key === "Enter") { launch(); e.preventDefault(); }
    if (aimAng > -0.15) aimAng = -0.15; if (aimAng < -Math.PI + 0.15) aimAng = -Math.PI + 0.15;
  });

  // Power-ups
  function buy(id, cost, names, onOk) {
    SDK.buyItem(id, cost, names).then(function (ok) { if (ok) { P.coins += cost; onOk(); persist(); updateHUD(); } });
  }
  function laserClear() {
    var bottom = -1;
    for (var i = 0; i < bricks.length; i++) if (bricks[i].y > bottom) bottom = bricks[i].y;
    for (var j = bricks.length - 1; j >= 0; j--) if (bricks[j].y >= bottom - 1) { spawnParts(bricks[j].x + bricks[j].w / 2, bricks[j].y, "#5ff", 10); bricks.splice(j, 1); }
    damageBoss(12); SDK.sfx.clear(); popup(W / 2, H * 0.4, "LASER!", "#5ff");
  }
  function doubleFrenzy() { doubleNext = true; SDK.sfx.powerup(); popup(W / 2, H * 0.5, "×2 BALLS", "#ffd54a"); }
  function clearHalf() {
    var n = Math.floor(bricks.length / 2);
    for (var i = 0; i < n; i++) { var b = bricks.splice(Math.floor(Math.random() * bricks.length), 1)[0]; spawnParts(b.x + b.w / 2, b.y + b.h / 2, "#f5f", 12); }
    damageBoss(30); invincible = 300; SDK.sfx.shield(); popup(W / 2, H * 0.45, "INVINCIBLE!", "#f5f");
  }
  function wireItem(idx, cost, names, fn) {
    var btn = $("it-" + idx); if (!btn) return;
    btn.addEventListener("click", function () {
      SDK.buyItem("item" + (idx + 1), cost, names).then(function (ok) { if (ok) fn(); });
    });
  }
  wireItem(0, 15, { zh: "激光清底行", hant: "雷射清底行", en: "Laser Clear", ko: "레이저 클리어", hi: "लेजर क्लियर" }, laserClear);
  wireItem(1, 25, { zh: "双倍弹球狂潮", hant: "雙倍彈球狂潮", en: "Double Ball Frenzy", ko: "더블 볼 프렌지", hi: "डबल बॉल फ्रेंजी" }, doubleFrenzy);
  wireItem(2, 40, { zh: "清半屏+无敌复活", hant: "清半屏+無敵復活", en: "Clear Half + Revive", ko: "절반 클리어 + 부활", hi: "आधा क्लियर + पुनर्जीवन" }, clearHalf);

  var revBtn = $("btn-rev");
  if (revBtn) revBtn.addEventListener("click", function () {
    SDK.buyItem("item3", 40, { zh: "无敌复活", hant: "無敵復活", en: "Invincible Revive", ko: "무적 부활", hi: "अजेय पुनर्जीवन" }).then(function (ok) {
      if (ok) { var ov = $("ov"); if (ov) ov.hidden = true; invincible = 300; bossHP = Math.max(bossHP, bossMax * 0.3); state = "aim"; newWave(); }
    });
  });
  var againBtn = $("btn-again");
  if (againBtn) againBtn.addEventListener("click", function () { var ov = $("ov"); if (ov) ov.hidden = true; score = 0; P.bossLevel = 1; newWave(); });
  var rstBtn = $("btn-rst");
  if (rstBtn) rstBtn.addEventListener("click", function () { score = 0; P.bossLevel = 1; newWave(); });

  SDK.onLang(applyLang);
  SDK.ready({ slug: "brick-boss-breaker" });
  resize(); applyLang("en"); newWave(); loop();
})();
