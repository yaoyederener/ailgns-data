(function () {
  "use strict";
  var SDK = window.AIL_GAME || { onLang: function () {}, ready: function () {}, score: function () {}, buyItem: function () { return Promise.resolve(false); }, sfx: { click: function () {}, drop: function () {}, pop: function () {}, combo: function () {}, clear: function () {}, powerup: function () {}, gameover: function () {} } };
  var cv = document.getElementById("cv"), ctx = cv.getContext("2d");
  var el = function (id) { return document.getElementById(id); };
  var W = 390, H = 844, dpr = 1, T = 0, last = 0, running = true, over = false;
  var L = { zh: { sc: "分数", wave: "波次", best: "最佳", shield: "护盾", magnet: "磁铁", revive: "复活", over: "游戏结束", again: "再来一局", rev: "复活", sub: "点击复活或重新开始" },
    hant: { sc: "分數", wave: "波次", best: "最佳", shield: "護盾", magnet: "磁鐵", revive: "復活", over: "遊戲結束", again: "再來一局", rev: "復活", sub: "點擊復活或重新開始" },
    en: { sc: "SCORE", wave: "WAVE", best: "BEST", shield: "Shield", magnet: "Magnet", revive: "Revive", over: "GAME OVER", again: "PLAY AGAIN", rev: "REVIVE", sub: "Tap revive or play again" },
    ko: { sc: "점수", wave: "웨이브", best: "최고", shield: "실드", magnet: "자석", revive: "부활", over: "게임 오버", again: "다시 하기", rev: "부활", sub: "부활 또는 다시 시작" },
    hi: { sc: "स्कोर", wave: "वेव", best: "सर्वश्रेष्ठ", shield: "शील्ड", magnet: "मैग्नेट", revive: "रिवाइव", over: "गेम ओवर", again: "फिर खेलें", rev: "रिवाइव", sub: "रिवाइव या फिर खेलें" } };
  var lang = "en", best = 0, flash = 0, multPulse = 0, slowmo = 0, halvingFlash = 0, vignette = 0;
  var G = { lane: 1, x: 0, y: 0, vy: 0, slide: 0, speed: 320, dist: 0, score: 0, coins: 0, combo: 0, mult: 1, wave: 1, hp: 3, shield: 0, magnet: 0, halving: 0, reviveUsed: false, boss: null, shake: 0, spawn: 0, coinSpawn: 0, bullSpawn: 0, parts: [], pops: [], obs: [], cns: [], bulls: [], trail: [], bg: 0 };
  function laneX(l) { return W * (0.22 + l * 0.28); }
  function resize() {
    var r = cv.getBoundingClientRect();
    W = Math.max(240, r.width || 360); H = Math.max(360, r.height || 520);
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function applyLang(l) {
    lang = L[l] ? l : "en"; var t = L[lang];
    el("lbl-sc").textContent = t.sc; el("lbl-wave").textContent = t.wave; el("lbl-best").textContent = t.best;
    el("t-0").textContent = t.shield; el("t-1").textContent = t.magnet; el("t-2").textContent = t.revive;
    el("ov-t").textContent = t.over; el("btn-again").textContent = t.again; el("btn-rev").textContent = t.rev; el("ov-sub").textContent = t.sub;
  }
  function hud() {
    el("val-sc").textContent = Math.floor(G.score); el("val-wave").textContent = G.wave; el("val-best").textContent = Math.floor(best);
  }
  function reset() {
    G = { lane: 1, x: laneX(1), y: 0, vy: 0, slide: 0, speed: 320, dist: 0, score: 0, coins: 0, combo: 0, mult: 1, wave: 1, hp: 3, shield: 0, magnet: 0, halving: 0, reviveUsed: false, boss: null, shake: 0, spawn: 0, coinSpawn: 0, bullSpawn: 3, parts: [], pops: [], obs: [], cns: [], bulls: [], trail: [], bg: 0 };
    over = false; running = true; flash = 0; multPulse = 0; slowmo = 0; halvingFlash = 0; vignette = 0; el("ov").hidden = true; hud();
  }
  function burst(x, y, c, n) { for (var i = 0; i < n; i++) { var a = Math.random() * 6.28, s = 60 + Math.random() * 180; G.parts.push({ x: x, y: y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.6, c: c }); } }
  function pop(x, y, txt, c) { G.pops.push({ x: x, y: y, t: txt, c: c, life: 1.1 }); }
  function moveLane(d) {
    var n = Math.max(0, Math.min(2, G.lane + d));
    if (n !== G.lane) { G.lane = n; SDK.sfx.click(); burst(G.x, H * 0.72 + G.y, "#ff8c28", 6); }
  }
  function jump() { if (G.y <= 0.1) { G.vy = -560; SDK.sfx.click(); burst(G.x, H * 0.72, "#ff8c28", 5); } }
  function slide() { G.slide = 0.55; SDK.sfx.click(); }
  function hit() {
    flash = 0.35;
    if (G.shield > 0) { G.shield = 0; G.shake = 12; burst(G.x, H * 0.72 + G.y, "#4cf", 18); SDK.sfx.pop(); return; }
    G.hp--; G.mult = 1; G.combo = 0; G.shake = 18; burst(G.x, H * 0.72 + G.y, "#f44", 22); SDK.sfx.drop();
    if (G.hp <= 0) gameOver();
  }
  function gameOver() {
    if (over) return; over = true; running = false;
    if (G.score > best) best = G.score;
    SDK.score(Math.floor(G.score), true); SDK.sfx.gameover();
    el("ov-sc").textContent = Math.floor(G.score); el("ov").hidden = false; hud();
  }
  function collect(c) {
    var v = 10 * (G.halving > 0 ? 2 : 1);
    G.coins++; G.combo++; G.score += v * G.mult;
    if (G.combo % 10 === 0) { G.mult = Math.min(10, G.mult + 1); multPulse = 0.5; vignette = 0.6; SDK.sfx.combo(); pop(c.x, c.y, "x" + G.mult, "#ffd24a"); }
    if (G.combo >= 10 && G.halving <= 0) { G.halving = 5; halvingFlash = 0.6; slowmo = 0.5; pop(c.x, c.y - 20, "HALVING!", "#7f7"); }
    if (G.boss) { G.boss.hp -= 1; if (G.boss.hp <= 0) { G.score += 500 * G.mult; pop(W / 2, H * 0.3, "WHALE DOWN!", "#ffd24a"); burst(W / 2, H * 0.3, "#ffd24a", 40); G.boss = null; SDK.sfx.clear(); } }
    burst(c.x, c.y, "#ffd24a", 8); pop(c.x, c.y, "+" + (v * G.mult), "#ffd24a"); SDK.sfx.pop();
    SDK.score(Math.floor(G.score), false);
  }
  function grabBull(b) {
    var k = Math.floor(Math.random() * 3);
    if (k === 0) { G.shield = 5; pop(b.x, b.y, "SHIELD", "#4cf"); }
    else if (k === 1) { G.magnet = 8; pop(b.x, b.y, "MAGNET", "#7f7"); }
    else { G.halving = 5; halvingFlash = 0.6; slowmo = 0.5; pop(b.x, b.y, "HALVING", "#ffd24a"); }
    burst(b.x, b.y, "#7f7", 16); SDK.sfx.powerup();
  }
  function spawnObs() {
    var lane = Math.floor(Math.random() * 3), type = Math.random() < 0.3 ? "spike" : "bear";
    G.obs.push({ lane: lane, y: -60, type: type, w: type === "spike" ? 34 : 52 });
    if (G.wave >= 3 && Math.random() < 0.4) G.obs.push({ lane: (lane + 1) % 3, y: -60, type: "bear", w: 52 });
  }
  function spawnCoin() { var lane = Math.floor(Math.random() * 3); G.cns.push({ lane: lane, y: -40, x: laneX(lane) }); }
  function spawnBull() { var lane = Math.floor(Math.random() * 3); G.bulls.push({ lane: lane, y: -40, x: laneX(lane) }); }
  function update(dt) {
    if (!running) return;
    var sdt = slowmo > 0 ? dt * 0.35 : dt;
    if (slowmo > 0) slowmo -= dt;
    T += sdt; G.bg += sdt * G.speed * 0.4;
    if (flash > 0) flash -= dt; if (multPulse > 0) multPulse -= dt; if (halvingFlash > 0) halvingFlash -= dt; if (vignette > 0) vignette -= dt;
    G.speed = 320 + G.wave * 45; G.dist += G.speed * sdt;
    G.score += G.speed * sdt * 0.05 * G.mult;
    G.x += (laneX(G.lane) - G.x) * Math.min(1, sdt * 14);
    G.vy += 1600 * sdt; G.y += G.vy * sdt; if (G.y > 0) { G.y = 0; G.vy = 0; }
    if (G.slide > 0) G.slide -= sdt;
    if (G.shield > 0) G.shield -= sdt; if (G.magnet > 0) G.magnet -= sdt; if (G.halving > 0) G.halving -= sdt;
    if (G.shake > 0) G.shake -= sdt * 40;
    var nw = 1 + Math.floor(T / 30); if (nw > G.wave) { G.wave = nw; if (G.wave % 5 === 0 && !G.boss) G.boss = { hp: 10, x: W / 2, y: H * 0.28, t: 0 }; }
    G.spawn -= sdt; G.coinSpawn -= sdt; G.bullSpawn -= sdt;
    if (G.spawn <= 0) { spawnObs(); G.spawn = Math.max(0.35, 0.9 - G.wave * 0.05); }
    if (G.coinSpawn <= 0) { spawnCoin(); G.coinSpawn = 0.5; }
    if (G.bullSpawn <= 0) { spawnBull(); G.bullSpawn = 6 + Math.random() * 4; }
    var py = H * 0.72 + G.y, ph = G.slide > 0 ? 26 : 46;
    G.trail.push({ x: G.x, y: py, life: 0.35 });
    for (var t = G.trail.length - 1; t >= 0; t--) { G.trail[t].life -= sdt; if (G.trail[t].life <= 0) G.trail.splice(t, 1); }
    var px = G.x - ph / 2, pyy = py - ph / 2, pw = ph, phh = ph;
    for (var i = G.obs.length - 1; i >= 0; i--) {
      var o = G.obs[i]; o.y += G.speed * sdt;
      if (o.y > H + 80) { G.obs.splice(i, 1); continue; }
      var ow = o.w, oh = o.w, ox = laneX(o.lane) - ow / 2, oy = o.y - oh / 2;
      if (px < ox + ow && px + pw > ox && pyy < oy + oh && pyy + phh > oy) { hit(); G.obs.splice(i, 1); }
    }
    for (var j = G.cns.length - 1; j >= 0; j--) {
      var c = G.cns[j]; c.y += G.speed * sdt;
      if (G.magnet > 0) { var dx = G.x - c.x, dy = py - c.y, d = Math.hypot(dx, dy); if (d < 220) { c.x += dx / d * 400 * sdt; c.y += dy / d * 400 * sdt; } }
      if (c.y > H + 40) { G.cns.splice(j, 1); continue; }
      if (Math.hypot(c.x - G.x, c.y - py) < 34) { collect(c); G.cns.splice(j, 1); }
    }
    for (var b = G.bulls.length - 1; b >= 0; b--) {
      var bu = G.bulls[b]; bu.y += G.speed * sdt;
      if (bu.y > H + 40) { G.bulls.splice(b, 1); continue; }
      if (Math.hypot(bu.x - G.x, bu.y - py) < 36) { grabBull(bu); G.bulls.splice(b, 1); }
    }
    if (G.boss) { G.boss.t += sdt; if (G.boss.t > 1.2) { G.boss.t = 0; G.obs.push({ lane: Math.floor(Math.random() * 3), y: G.boss.y, type: "proj", w: 20 }); } }
    for (var k = G.parts.length - 1; k >= 0; k--) { var p = G.parts[k]; p.x += p.vx * sdt; p.y += p.vy * sdt; p.vy += 400 * sdt; p.life -= sdt; if (p.life <= 0) G.parts.splice(k, 1); }
    for (var m = G.pops.length - 1; m >= 0; m--) { var q = G.pops[m]; q.y -= 60 * sdt; q.life -= sdt; if (q.life <= 0) G.pops.splice(m, 1); }
    hud();
  }
  function drawAura(x, y, r, col, t) {
    ctx.save(); ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.globalAlpha = 0.6 + Math.sin(t * 8) * 0.3;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 6.28); ctx.stroke(); ctx.restore();
  }
  function draw() {
    ctx.save();
    if (G.shake > 0) ctx.translate((Math.random() - 0.5) * G.shake, (Math.random() - 0.5) * G.shake);
    var g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, "#0a0e1a"); g.addColorStop(1, "#1a0f2e");
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = "rgba(255,140,40,0.12)"; ctx.lineWidth = 2;
    for (var i = 0; i < 3; i++) { var lx = laneX(i); ctx.beginPath(); ctx.moveTo(lx, 0); ctx.lineTo(lx, H); ctx.stroke(); }
    for (var r = 0; r < 12; r++) { var yy = ((r * 90 + G.bg) % (H + 90)) - 45; ctx.strokeStyle = "rgba(255,140,40,0.08)"; ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(W, yy); ctx.stroke(); }
    G.trail.forEach(function (t) { ctx.globalAlpha = t.life / 0.35 * 0.4; ctx.fillStyle = "#ff8c28"; ctx.beginPath(); ctx.arc(t.x, t.y, 14, 0, 6.28); ctx.fill(); });
    ctx.globalAlpha = 1;
    if (G.magnet > 0) {
      var py0 = H * 0.72 + G.y;
      G.cns.forEach(function (c) { var d = Math.hypot(c.x - G.x, c.y - py0); if (d < 220) { ctx.strokeStyle = "rgba(127,255,127," + (1 - d / 220) * 0.6 + ")"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.lineTo(G.x, py0); ctx.stroke(); } });
    }
    G.cns.forEach(function (c) {
      ctx.save(); ctx.shadowColor = "#ffd24a"; ctx.shadowBlur = 16; ctx.fillStyle = "#ffd24a";
      ctx.beginPath(); ctx.arc(c.x, c.y, 12, 0, 6.28); ctx.fill();
      ctx.fillStyle = "#8a5a00"; ctx.font = "bold 14px sans-serif"; ctx.textAlign = "center"; ctx.fillText("₿", c.x, c.y + 5); ctx.restore();
    });
    G.bulls.forEach(function (b) {
      ctx.save(); ctx.shadowColor = "#7f7"; ctx.shadowBlur = 18; ctx.fillStyle = "#7f7";
      ctx.beginPath(); ctx.arc(b.x, b.y, 15, 0, 6.28); ctx.fill();
      ctx.fillStyle = "#0a2a0a"; ctx.font = "bold 16px sans-serif"; ctx.textAlign = "center"; ctx.fillText("↑", b.x, b.y + 6); ctx.restore();
    });
    G.obs.forEach(function (o) {
      ctx.save(); ctx.shadowBlur = 14;
      if (o.type === "proj") { ctx.shadowColor = "#f0f"; ctx.fillStyle = "#f0f"; ctx.beginPath(); ctx.arc(laneX(o.lane), o.y, 10, 0, 6.28); ctx.fill(); }
      else if (o.type === "spike") { ctx.shadowColor = "#f44"; ctx.fillStyle = "#f44"; ctx.beginPath(); ctx.moveTo(laneX(o.lane), o.y - 20); ctx.lineTo(laneX(o.lane) - 18, o.y + 20); ctx.lineTo(laneX(o.lane) + 18, o.y + 20); ctx.closePath(); ctx.fill(); }
      else { ctx.shadowColor = "#f44"; ctx.fillStyle = "#c22"; ctx.fillRect(laneX(o.lane) - 26, o.y - 26, 52, 52); ctx.strokeStyle = "#f66"; ctx.lineWidth = 3; ctx.strokeRect(laneX(o.lane) - 26, o.y - 26, 52, 52); }
      ctx.restore();
    });
    if (G.boss) {
      ctx.save(); ctx.shadowColor = "#f0f"; ctx.shadowBlur = 24; ctx.fillStyle = "#a0f"; ctx.beginPath(); ctx.arc(G.boss.x, G.boss.y, 46, 0, 6.28); ctx.fill();
      ctx.fillStyle = "#fff"; ctx.font = "bold 20px sans-serif"; ctx.textAlign = "center"; ctx.fillText("WHALE", G.boss.x, G.boss.y + 7);
      ctx.fillStyle = "#f0f"; ctx.fillRect(G.boss.x - 50, G.boss.y - 60, 100 * (G.boss.hp / 10), 8); ctx.restore();
    }
    var py = H * 0.72 + G.y, ph = G.slide > 0 ? 26 : 46;
    if (G.shield > 0) drawAura(G.x, py, ph / 2 + 14, "#4cf", T);
    if (G.magnet > 0) drawAura(G.x, py, ph / 2 + 22, "#7f7", T * 1.3);
    if (G.halving > 0) drawAura(G.x, py, ph / 2 + 30, "#ffd24a", T * 1.6);
    ctx.save(); ctx.shadowColor = G.shield > 0 ? "#4cf" : "#ff8c28"; ctx.shadowBlur = 22 + (multPulse > 0 ? 20 : 0);
    ctx.fillStyle = G.shield > 0 ? "#4cf" : "#ff8c28"; ctx.beginPath(); ctx.arc(G.x, py, ph / 2, 0, 6.28); ctx.fill();
    ctx.fillStyle = "#1a0f2e"; ctx.font = "bold 22px sans-serif"; ctx.textAlign = "center"; ctx.fillText("₿", G.x, py + 8);
    ctx.restore();
    G.parts.forEach(function (p) { ctx.globalAlpha = Math.max(0, p.life / 0.6); ctx.fillStyle = p.c; ctx.fillRect(p.x - 3, p.y - 3, 6, 6); });
    ctx.globalAlpha = 1;
    G.pops.forEach(function (q) { ctx.globalAlpha = Math.max(0, q.life / 1.1); ctx.fillStyle = q.c; ctx.font = "bold 22px sans-serif"; ctx.textAlign = "center"; ctx.fillText(q.t, q.x, q.y); });
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#fff"; ctx.font = "bold 16px sans-serif"; ctx.textAlign = "left";
    for (var h = 0; h < 3; h++) { ctx.fillStyle = h < G.hp ? "#f44" : "#333"; ctx.fillText("♥", 16 + h * 22, 30); }
    ctx.fillStyle = "#ffd24a"; ctx.textAlign = "right"; ctx.fillText("x" + G.mult + "  " + G.coins + "₿", W - 16, 30);
    var bw = W - 32, bx = 16, by = 44, prog = (G.combo % 10) / 10;
    ctx.fillStyle = "rgba(255,255,255,0.1)"; ctx.fillRect(bx, by, bw, 6);
    ctx.fillStyle = multPulse > 0 ? "#fff" : "#ffd24a"; ctx.fillRect(bx, by, bw * prog, 6);
    var by2 = 56;
    if (G.shield > 0) { ctx.fillStyle = "#4cf"; ctx.fillRect(bx, by2, bw * (G.shield / 5), 4); by2 += 8; }
    if (G.magnet > 0) { ctx.fillStyle = "#7f7"; ctx.fillRect(bx, by2, bw * (G.magnet / 8), 4); by2 += 8; }
    if (G.halving > 0) { ctx.fillStyle = "#ffd24a"; ctx.fillRect(bx, by2, bw * (G.halving / 5), 4); }
    if (vignette > 0) {
      var vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.7);
      vg.addColorStop(0, "rgba(255,210,74,0)"); vg.addColorStop(1, "rgba(255,210,74," + (vignette * 0.5) + ")");
      ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
    }
    if (halvingFlash > 0) { ctx.fillStyle = "rgba(127,255,127," + (halvingFlash * 0.6) + ")"; ctx.fillRect(0, 0, W, H); }
    if (flash > 0) { ctx.fillStyle = "rgba(255,60,60," + (flash * 1.5) + ")"; ctx.fillRect(0, 0, W, H); }
    ctx.restore();
  }
  function loop(ts) {
    var dt = Math.min(0.05, (ts - last) / 1000 || 0); last = ts;
    update(dt); draw(); requestAnimationFrame(loop);
  }
  function buy(id, cost, name) {
    SDK.buyItem(id, cost, name).then(function (ok) {
      if (!ok) return;
      if (id === "item1") { G.shield = 5; SDK.sfx.powerup(); }
      else if (id === "item2") { G.magnet = 8; SDK.sfx.powerup(); }
      else if (id === "revive") { if (!G.reviveUsed) { G.reviveUsed = true; G.hp = 3; G.mult = 3; over = false; running = true; el("ov").hidden = true; SDK.sfx.powerup(); } }
    });
  }
  function bind() {
    el("it-0").addEventListener("click", function () { buy("item1", 15, L[lang].shield); });
    el("it-1").addEventListener("click", function () { buy("item2", 25, L[lang].magnet); });
    el("it-2").addEventListener("click", function () { buy("revive", 40, L[lang].revive); });
    el("btn-rev").addEventListener("click", function () { buy("revive", 40, L[lang].revive); });
    el("btn-again").addEventListener("click", function () { SDK.sfx.click(); reset(); });
    el("btn-rst").addEventListener("click", function () { SDK.sfx.click(); reset(); });
    var sx = 0, sy = 0, sw = false;
    cv.addEventListener("pointerdown", function (e) { sx = e.clientX; sy = e.clientY; sw = true; });
    cv.addEventListener("pointerup", function (e) {
      if (!sw) return; sw = false; var dx = e.clientX - sx, dy = e.clientY - sy;
      if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 24) moveLane(dx > 0 ? 1 : -1);
      else if (dy < -24) jump(); else if (dy > 24) slide();
      else { var l = Math.round((e.clientX / W - 0.22) / 0.28); moveLane(Math.max(0, Math.min(2, l)) - G.lane); }
    });
    window.addEventListener("keydown", function (e) {
      var k = e.key.toLowerCase();
      if (k === "arrowleft" || k === "a") moveLane(-1);
      else if (k === "arrowright" || k === "d") moveLane(1);
      else if (k === "arrowup" || k === "w") jump();
      else if (k === "arrowdown" || k === "s") slide();
    });
    window.addEventListener("resize", resize);
  }
  function init() {
    resize(); bind(); applyLang("en"); reset();
    if (SDK.onLang) SDK.onLang(applyLang);
    if (SDK.ready) SDK.ready({ slug: "bitcoin-block-dash" });
    requestAnimationFrame(function (t) { last = t; requestAnimationFrame(loop); });
  }
  init();
})();
