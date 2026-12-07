(function () {
  "use strict";
  var SDK = window.AIL_GAME || {
    onLang: function(){}, onSave: function(){}, save: function(){}, ready: function(){},
    score: function(){}, buyItem: function(){ return Promise.resolve(false); },
    sfx: { tile:function(){}, combo:function(){}, jackpot:function(){}, heartbeat:function(){},
      shield:function(){}, boom:function(){}, powerup:function(){}, clear:function(){}, gameover:function(){} }
  };
  var SLUG = "dragon-merge-idle";
  var cv = document.getElementById("cv"), ctx = cv.getContext("2d");
  var W = 360, H = 500, dpr = Math.min(window.devicePixelRatio || 1, 2);
  function resize() {
    var r = cv.getBoundingClientRect();
    W = Math.max(240, r.width || 360); H = Math.max(320, r.height || 500);
    cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    layout();
  }
  window.addEventListener("resize", resize);

  var S = {
    dragons: [], coins: 0, totalPower: 0, bossLevel: 1, bossHp: 1000, bossMax: 1000,
    flameBoost: 0, lifetimeClears: 0, best: 0, lastSummon: 0, kingUntil: 0
  };
  var GRID = 5, cell = 60, gx = 0, gy = 0, gap = 6;
  var particles = [], popups = [], shake = 0, hitstop = 0, t0 = performance.now(), lastAtk = 0;
  var drag = null, bossFlash = 0, summonCd = 30000, summonReadyAt = 0;
  var overlayShown = false;

  function layout() {
    cell = Math.min((W - 40) / GRID, (H * 0.50) / GRID);
    gap = cell * 0.1;
    gx = (W - (cell * GRID)) / 2;
    gy = H * 0.32;
  }

  function dragonAtk(lv) { return 10 * Math.pow(1.5, lv - 1); }
  function totalAtk() {
    var s = 0;
    for (var i = 0; i < S.dragons.length; i++) s += dragonAtk(S.dragons[i].level);
    var mult = 1 + S.flameBoost;
    if (performance.now() < S.kingUntil) mult *= 2;
    return s * mult;
  }
  function recalc() {
    S.totalPower = 0;
    for (var i = 0; i < S.dragons.length; i++) S.totalPower += dragonAtk(S.dragons[i].level);
    S.totalPower = Math.round(S.totalPower * (1 + S.flameBoost));
  }

  function freeSlot() {
    var used = {};
    for (var i = 0; i < S.dragons.length; i++) used[S.dragons[i].slot] = 1;
    for (var k = 0; k < GRID * GRID; k++) if (!used[k]) return k;
    return -1;
  }
  function addDragon(level, slot) {
    var s = slot;
    if (s == null) s = freeSlot();
    if (s < 0) return false;
    S.dragons.push({ id: Date.now() + Math.random(), level: level, slot: s, born: performance.now() });
    recalc(); return true;
  }

  function spawnEgg(level) {
    level = level || (1 + Math.floor(Math.random() * 2));
    if (addDragon(level)) {
      SDK.sfx.tile();
      var s = S.dragons[S.dragons.length - 1].slot;
      burst(gx + (s % GRID) * cell + cell / 2, gy + Math.floor(s / GRID) * cell + cell / 2, "#ffd76a", 10);
      return true;
    }
    return false;
  }

  // Guarantee a mergeable pair exists so the loop never dead-ends
  function ensurePair() {
    var counts = {};
    for (var i = 0; i < S.dragons.length; i++) {
      var lv = S.dragons[i].level;
      if (lv >= 30) continue;
      counts[lv] = (counts[lv] || 0) + 1;
      if (counts[lv] >= 2) return;
    }
    // find lowest level present, spawn a matching partner
    var lowest = 99;
    for (var j = 0; j < S.dragons.length; j++) if (S.dragons[j].level < lowest) lowest = S.dragons[j].level;
    if (lowest === 99) lowest = 1;
    if (lowest >= 30) lowest = 29;
    spawnEgg(lowest);
  }

  function burst(x, y, col, n) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, sp = 1 + Math.random() * 3;
      particles.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 1, life: 1, col: col, r: 2 + Math.random() * 3 });
    }
  }
  function popup(x, y, txt, col) { popups.push({ x: x, y: y, txt: txt, col: col || "#ffe27a", life: 1 }); }

  function persist() {
    SDK.save({
      dragons: S.dragons.map(function (d) { return { id: d.id, level: d.level, slot: d.slot }; }),
      coins: S.coins, totalPower: S.totalPower, bossLevel: S.bossLevel, bossHp: S.bossHp,
      flameBoost: S.flameBoost, lifetimeClears: S.lifetimeClears, best: S.best, lastSummon: S.lastSummon
    });
  }

  function tryMerge(a, b) {
    if (a === b) return;
    if (a.level !== b.level || a.level >= 30) return;
    var idx = S.dragons.indexOf(b);
    if (idx < 0) return;
    S.dragons.splice(idx, 1);
    a.level += 1;
    a.born = performance.now();
    hitstop = 0.1;
    var cx = gx + (a.slot % GRID) * cell + cell / 2, cy = gy + Math.floor(a.slot / GRID) * cell + cell / 2;
    burst(cx, cy, "#ffcf4d", 24); burst(cx, cy, "#ff5a7a", 12);
    popup(cx, cy - 10, "Lv" + a.level + "!", "#ffe27a");
    shake = Math.min(10, 3 + a.level * 0.4);
    if (a.level >= 10) SDK.sfx.jackpot(); else SDK.sfx.combo(a.level);
    recalc(); persist();
    ensurePair();
  }

  function bossMaxHp(lv) { return Math.round(1000 * Math.pow(1.8, lv - 1)); }
  function attackBoss() {
    var dmg = totalAtk();
    if (dmg <= 0) return;
    S.bossHp -= dmg;
    bossFlash = 1; shake = Math.min(8, 2 + Math.log10(dmg + 1));
    var bx = W * 0.78, by = H * 0.14;
    popup(bx + (Math.random() - 0.5) * 30, by + 20, "-" + fmt(dmg), "#ff8a5c");
    burst(bx, by, "#ffb347", 6);
    if (S.bossHp <= 0) {
      S.coins += S.bossLevel * 10;
      S.lifetimeClears += 1;
      S.bossLevel += 1;
      S.bossMax = bossMaxHp(S.bossLevel);
      S.bossHp = S.bossMax;
      SDK.sfx.clear(); SDK.sfx.jackpot();
      shake = 14;
      burst(W / 2, H * 0.16, "#ffd76a", 40);
      popup(W / 2, H * 0.22, "+" + (S.bossLevel - 1) * 10 + "c", "#ffe27a");
      spawnEgg(1 + Math.floor(Math.random() * 3));
      if (S.bossLevel > S.best) { S.best = S.bossLevel; SDK.score(S.best, false); }
      overlayShown = false;
      persist();
    } else if (!overlayShown && S.bossHp / S.bossMax < 0.1 && S.coins < 25) {
      overlayShown = true;
      showOverlay();
    }
  }

  function fmt(n) {
    if (n >= 1e6) return (n / 1e6).toFixed(1) + "M";
    if (n >= 1e3) return (n / 1e3).toFixed(1) + "K";
    return Math.round(n) + "";
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  function drawDragon(x, y, r, level, t) {
    var hue = (level * 26) % 360;
    var bob = Math.sin(t * 0.004 + level) * 2;
    y += bob;
    var flame = S.flameBoost > 0;
    // aura glow intensifies with level + flame
    var auraR = r * (1.3 + Math.min(level, 20) * 0.03 + S.flameBoost * 0.15);
    var ag = ctx.createRadialGradient(x, y, r * 0.4, x, y, auraR);
    var auraCol = flame ? "rgba(255,140,40," : "rgba(255,220,120,";
    ag.addColorStop(0, auraCol + (0.35 + Math.min(level, 20) * 0.02) + ")");
    ag.addColorStop(1, auraCol + "0)");
    ctx.fillStyle = ag; ctx.beginPath(); ctx.arc(x, y, auraR, 0, 7); ctx.fill();
    // shadow
    ctx.save(); ctx.globalAlpha = 0.35; ctx.fillStyle = "#000";
    ctx.beginPath(); ctx.ellipse(x, y + r * 0.95, r * 0.7, r * 0.22, 0, 0, 7); ctx.fill(); ctx.restore();
    // animated wings (flap)
    var flap = Math.sin(t * 0.008 + level) * 0.25;
    ctx.fillStyle = "hsla(" + hue + ",80%,58%,0.85)";
    ctx.beginPath();
    ctx.moveTo(x - r * 0.85, y - r * 0.15);
    ctx.quadraticCurveTo(x - r * (1.7 + flap), y - r * (0.9 + flap), x - r * 0.35, y - r * 0.7);
    ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x + r * 0.85, y - r * 0.15);
    ctx.quadraticCurveTo(x + r * (1.7 + flap), y - r * (0.9 + flap), x + r * 0.35, y - r * 0.7);
    ctx.closePath(); ctx.fill();
    // body
    var g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.4, r * 0.1, x, y, r);
    g.addColorStop(0, "hsl(" + hue + ",95%,80%)");
    g.addColorStop(0.55, "hsl(" + hue + ",85%,55%)");
    g.addColorStop(1, "hsl(" + hue + ",80%,30%)");
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
    // scale texture (layered arcs)
    ctx.save(); ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.clip();
    ctx.strokeStyle = "hsla(" + hue + ",70%,25%,0.35)"; ctx.lineWidth = 1;
    for (var sy = -r; sy < r; sy += r * 0.35) {
      ctx.beginPath();
      for (var sx = -r; sx <= r; sx += 4) {
        var yy = y + sy + Math.sin((sx + x) * 0.4) * 1.5;
        if (sx === -r) ctx.moveTo(x + sx, yy); else ctx.lineTo(x + sx, yy);
      }
      ctx.stroke();
    }
    ctx.restore();
    // beveled rim highlight
    ctx.strokeStyle = "rgba(255,255,255,0.55)"; ctx.lineWidth = r * 0.12;
    ctx.beginPath(); ctx.arc(x, y, r * 0.92, Math.PI * 1.05, Math.PI * 1.85); ctx.stroke();
    // specular
    ctx.fillStyle = "rgba(255,255,255,0.6)";
    ctx.beginPath(); ctx.ellipse(x - r * 0.35, y - r * 0.42, r * 0.26, r * 0.16, -0.5, 0, 7); ctx.fill();
    // eyes
    ctx.fillStyle = "#1a1030";
    ctx.beginPath(); ctx.arc(x - r * 0.28, y - r * 0.05, r * 0.11, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(x + r * 0.28, y - r * 0.05, r * 0.11, 0, 7); ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.beginPath(); ctx.arc(x - r * 0.25, y - r * 0.09, r * 0.04, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(x + r * 0.31, y - r * 0.09, r * 0.04, 0, 7); ctx.fill();
    // flame aura wisps
    if (flame) {
      ctx.globalAlpha = 0.6;
      for (var f = 0; f < 3; f++) {
        var fa = t * 0.006 + f * 2.1;
        var fx = x + Math.cos(fa) * r * 0.9, fy = y + Math.sin(fa) * r * 0.9 - r * 0.3;
        ctx.fillStyle = "#ff8a2a";
        ctx.beginPath(); ctx.arc(fx, fy, r * 0.12, 0, 7); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    // level badge
    ctx.fillStyle = "rgba(20,10,40,0.78)";
    roundRect(x - r * 0.5, y + r * 0.55, r, r * 0.42, r * 0.2); ctx.fill();
    ctx.fillStyle = "#ffe27a";
    ctx.font = "bold " + Math.round(r * 0.42) + "px system-ui,sans-serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(level, x, y + r * 0.77);
  }

  function drawBoss(t) {
    var bx = W * 0.78, by = H * 0.14, r = Math.min(W, H) * 0.075;
    var pulse = 1 + Math.sin(t * 0.005) * 0.05 + bossFlash * 0.15;
    ctx.save(); ctx.globalAlpha = 0.4;
    var gg = ctx.createRadialGradient(bx, by, 0, bx, by, r * 2.2);
    gg.addColorStop(0, "rgba(255,90,120,0.7)"); gg.addColorStop(1, "rgba(255,90,120,0)");
    ctx.fillStyle = gg; ctx.beginPath(); ctx.arc(bx, by, r * 2.2, 0, 7); ctx.fill(); ctx.restore();
    // beveled body
    var g = ctx.createRadialGradient(bx - r * 0.3, by - r * 0.4, r * 0.1, bx, by, r * pulse);
    g.addColorStop(0, "#ff8a9a"); g.addColorStop(0.5, "#c02040"); g.addColorStop(1, "#4a0018");
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(bx, by, r * pulse, 0, 7); ctx.fill();
    // beveled rim
    ctx.strokeStyle = "rgba(255,200,200,0.5)"; ctx.lineWidth = r * 0.1;
    ctx.beginPath(); ctx.arc(bx, by, r * pulse * 0.9, Math.PI * 1.05, Math.PI * 1.85); ctx.stroke();
    // horns
    ctx.fillStyle = "#2a0010";
    ctx.beginPath(); ctx.moveTo(bx - r * 0.6, by - r * 0.7); ctx.lineTo(bx - r * 0.9, by - r * 1.4); ctx.lineTo(bx - r * 0.3, by - r * 0.9); ctx.fill();
    ctx.beginPath(); ctx.moveTo(bx + r * 0.6, by - r * 0.7); ctx.lineTo(bx + r * 0.9, by - r * 1.4); ctx.lineTo(bx + r * 0.3, by - r * 0.9); ctx.fill();
    // animated jaw
    var jaw = Math.sin(t * 0.006) * r * 0.08;
    ctx.fillStyle = "#1a0008";
    ctx.beginPath(); ctx.ellipse(bx, by + r * 0.45, r * 0.4, r * 0.18 + jaw, 0, 0, 7); ctx.fill();
    // glowing eyes
    var eyeGlow = 0.7 + Math.sin(t * 0.01) * 0.3;
    ctx.fillStyle = "rgba(255,226,122," + eyeGlow + ")";
    ctx.beginPath(); ctx.arc(bx - r * 0.3, by - r * 0.1, r * 0.14, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(bx + r * 0.3, by - r * 0.1, r * 0.14, 0, 7); ctx.fill();
    // hit flash
    if (bossFlash > 0) {
      ctx.globalAlpha = bossFlash * 0.7; ctx.fillStyle = "#fff";
      ctx.beginPath(); ctx.arc(bx, by, r * pulse, 0, 7); ctx.fill(); ctx.globalAlpha = 1;
    }
    // hp bar
    var bw = W * 0.42, bh = 8, bxx = W * 0.5 - bw / 2, byy = H * 0.245;
    ctx.fillStyle = "rgba(0,0,0,0.5)"; roundRect(bxx, byy, bw, bh, 4); ctx.fill();
    var pct = Math.max(0, S.bossHp / S.bossMax);
    var hg = ctx.createLinearGradient(bxx, 0, bxx + bw, 0);
    hg.addColorStop(0, "#ff5a7a"); hg.addColorStop(1, "#ffb347");
    ctx.fillStyle = hg; roundRect(bxx, byy, bw * pct, bh, 4); ctx.fill();
    ctx.fillStyle = "#fff"; ctx.font = "bold 10px system-ui,sans-serif"; ctx.textAlign = "center";
    ctx.fillText("BOSS " + S.bossLevel + "  " + fmt(Math.max(0, S.bossHp)) + "/" + fmt(S.bossMax), W / 2, byy - 4);
  }

  function drawSummonButton(t) {
    var bx = W / 2, by = H * 0.90, r = 26;
    var now = performance.now();
    var cd = Math.max(0, summonReadyAt - now);
    var ready = cd <= 0;
    ctx.save();
    var g = ctx.createRadialGradient(bx - r * 0.3, by - r * 0.3, r * 0.1, bx, by, r);
    if (ready) { g.addColorStop(0, "#ffe27a"); g.addColorStop(0.6, "#ffb347"); g.addColorStop(1, "#c07020"); }
    else { g.addColorStop(0, "#888"); g.addColorStop(1, "#444"); }
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(bx, by, r, 0, 7); ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.6)"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(bx, by, r * 0.85, Math.PI * 1.05, Math.PI * 1.85); ctx.stroke();
    // cooldown ring
    if (!ready) {
      ctx.strokeStyle = "rgba(255,220,120,0.9)"; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(bx, by, r + 3, -Math.PI / 2, -Math.PI / 2 + (1 - cd / summonCd) * Math.PI * 2); ctx.stroke();
    }
    ctx.fillStyle = ready ? "#3a1a00" : "#ddd";
    ctx.font = "bold 11px system-ui,sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(ready ? "SUMMON" : Math.ceil(cd / 1000) + "s", bx, by);
    ctx.restore();
  }

  function frame(now) {
    var dt = Math.min(0.05, (now - t0) / 1000); t0 = now;
    if (hitstop > 0) { hitstop -= dt; }
    else if (now - lastAtk > 1000) { lastAtk = now; attackBoss(); }
    if (shake > 0) shake = Math.max(0, shake - dt * 30);
    if (bossFlash > 0) bossFlash = Math.max(0, bossFlash - dt * 4);

    ctx.clearRect(0, 0, W, H);
    ctx.save();
    if (shake > 0) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);

    var gw = cell * GRID, gh = cell * GRID;
    ctx.fillStyle = "rgba(20,15,45,0.28)";
    roundRect(gx - 8, gy - 8, gw + 16, gh + 16, 16); ctx.fill();
    ctx.strokeStyle = "rgba(255,220,140,0.35)"; ctx.lineWidth = 1.5;
    roundRect(gx - 8, gy - 8, gw + 16, gh + 16, 16); ctx.stroke();

    for (var i = 0; i < GRID * GRID; i++) {
      var cx = gx + (i % GRID) * cell + gap / 2, cy = gy + Math.floor(i / GRID) * cell + gap / 2;
      var cw = cell - gap;
      ctx.fillStyle = "rgba(255,255,255,0.06)";
      roundRect(cx, cy, cw, cw, 8); ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.12)"; ctx.lineWidth = 1;
      roundRect(cx, cy, cw, cw, 8); ctx.stroke();
    }

    drawBoss(now);

    for (var d = 0; d < S.dragons.length; d++) {
      var dr = S.dragons[d];
      var dx = gx + (dr.slot % GRID) * cell + cell / 2;
      var dy = gy + Math.floor(dr.slot / GRID) * cell + cell / 2;
      var rr = cell * 0.34;
      if (drag && drag.d === dr) { dx = drag.x; dy = drag.y; }
      drawDragon(dx, dy, rr, dr.level, now);
    }

    for (var p = particles.length - 1; p >= 0; p--) {
      var pt = particles[p];
      pt.x += pt.vx; pt.y += pt.vy; pt.vy += 0.15; pt.life -= dt * 1.6;
      if (pt.life <= 0) { particles.splice(p, 1); continue; }
      ctx.globalAlpha = pt.life; ctx.fillStyle = pt.col;
      ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.r * pt.life, 0, 7); ctx.fill();
    }
    ctx.globalAlpha = 1;

    for (var q = popups.length - 1; q >= 0; q--) {
      var pp = popups[q];
      pp.y -= dt * 40; pp.life -= dt * 1.2;
      if (pp.life <= 0) { popups.splice(q, 1); continue; }
      ctx.globalAlpha = Math.min(1, pp.life * 1.5);
      ctx.fillStyle = pp.col; ctx.font = "bold 14px system-ui,sans-serif"; ctx.textAlign = "center";
      ctx.fillText(pp.txt, pp.x, pp.y);
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    drawSummonButton(now);

    var sc = document.getElementById("val-sc"), wv = document.getElementById("val-wave"), bv = document.getElementById("val-best");
    if (sc) sc.textContent = fmt(S.coins);
    if (wv) wv.textContent = S.bossLevel;
    if (bv) bv.textContent = S.best;

    requestAnimationFrame(frame);
  }

  function pos(e) {
    var r = cv.getBoundingClientRect();
    var t = e.touches ? e.touches[0] : e;
    return { x: (t.clientX - r.left), y: (t.clientY - r.top) };
  }
  function slotAt(x, y) {
    var c = Math.floor((x - gx) / cell), r = Math.floor((y - gy) / cell);
    if (c < 0 || c >= GRID || r < 0 || r >= GRID) return -1;
    return r * GRID + c;
  }
  function dragonInSlot(s) {
    for (var i = 0; i < S.dragons.length; i++) if (S.dragons[i].slot === s) return S.dragons[i];
    return null;
  }
  function down(e) {
    e.preventDefault();
    var p = pos(e);
    // summon button hit
    var bx = W / 2, by = H * 0.90;
    if ((p.x - bx) * (p.x - bx) + (p.y - by) * (p.y - by) < 30 * 30) {
      if (performance.now() >= summonReadyAt) {
        summonReadyAt = performance.now() + summonCd;
        S.lastSummon = Date.now();
        spawnEgg(); ensurePair();
        SDK.sfx.powerup(); persist();
      }
      return;
    }
    var s = slotAt(p.x, p.y);
    if (s < 0) return;
    var d = dragonInSlot(s);
    if (d) { drag = { d: d, x: p.x, y: p.y }; SDK.sfx.tile(); }
  }
  function move(e) {
    if (!drag) return;
    e.preventDefault();
    var p = pos(e); drag.x = p.x; drag.y = p.y;
  }
  function up(e) {
    if (!drag) return;
    e.preventDefault();
    var p = pos(e), s = slotAt(p.x, p.y);
    var target = s >= 0 ? dragonInSlot(s) : null;
    if (target && target !== drag.d) tryMerge(drag.d, target);
    drag = null;
  }
  cv.addEventListener("mousedown", down);
  cv.addEventListener("mousemove", move);
  window.addEventListener("mouseup", up);
  cv.addEventListener("touchstart", down, { passive: false });
  cv.addEventListener("touchmove", move, { passive: false });
  cv.addEventListener("touchend", up, { passive: false });

  function buy(idx, cost, name) {
    SDK.buyItem("item" + (idx + 1), cost, name).then(function (ok) {
      if (!ok) return;
      if (idx === 0) {
        for (var i = 0; i < 8; i++) spawnEgg(3 + Math.floor(Math.random() * 3));
        SDK.sfx.powerup(); shake = 6;
      } else if (idx === 1) {
        addDragon(10); S.kingUntil = performance.now() + 60000;
        SDK.sfx.jackpot(); shake = 10;
        burst(W / 2, H / 2, "#ffd76a", 30);
      } else if (idx === 2) {
        S.flameBoost += 0.5;
        recalc(); SDK.sfx.shield();
        popup(W / 2, H * 0.5, "FLAME +50%", "#ff8a5c");
        burst(W / 2, H * 0.5, "#ff8a2a", 20);
      }
      ensurePair(); persist();
    });
  }
  var NAMES = [
    { zh: "瞬间孵化8枚高阶龙蛋", hant: "瞬間孵化8枚高階龍蛋", en: "Instant Hatch 8 High Eggs", ko: "8개의 고급 알 즉시 부화", hi: "तुरंत 8 उच्च अंडे सेते हैं" },
    { zh: "召唤传说黄金龙王", hant: "召喚傳說黃金龍王", en: "Summon Legendary Golden Dragon King", ko: "전설의 황금 드래곤 킹 소환", hi: "पौराणिक गोल्डन ड्रैगन किंग को बुलाएं" },
    { zh: "永久龙焰战力+50%", hant: "永久龍焰戰力+50%", en: "Permanent Dragon Flame Power +50%", ko: "영구 드래곤 플레임 파워 +50%", hi: "स्थायी ड्रैगन फ्लेम पावर +50%" }
  ];
  var COSTS = [15, 25, 40];
  for (var bi = 0; bi < 3; bi++) {
    (function (i) {
      var el = document.getElementById("it-" + i);
      if (el) el.addEventListener("click", function () { buy(i, COSTS[i], NAMES[i]); });
    })(bi);
  }

  var ov = document.getElementById("ov"), ovT = document.getElementById("ov-t"), ovSc = document.getElementById("ov-sc"),
    ovSub = document.getElementById("ov-sub"), btnRev = document.getElementById("btn-rev"), btnAgain = document.getElementById("btn-again");
  function showOverlay() {
    if (!ov) return;
    ov.hidden = false;
    if (ovT) ovT.textContent = "Almost had it!";
    if (ovSc) ovSc.textContent = "Boss " + S.bossLevel + " · " + fmt(S.bossHp) + " HP left";
    if (ovSub) ovSub.textContent = "Buy 25 coins to summon Golden Dragon King and finish the boss!";
    SDK.sfx.heartbeat();
  }
  if (btnRev) btnRev.addEventListener("click", function () {
    SDK.buyItem("item2", 25, NAMES[1]).then(function (ok) {
      if (ok) { addDragon(10); S.kingUntil = performance.now() + 60000; SDK.sfx.jackpot(); if (ov) ov.hidden = true; overlayShown = false; persist(); }
    });
  });
  if (btnAgain) btnAgain.addEventListener("click", function () { if (ov) ov.hidden = true; overlayShown = false; });

  function applyLang(l) {
    var t = {
      zh: { sc: "金币", wave: "Boss", best: "最佳" },
      hant: { sc: "金幣", wave: "Boss", best: "最佳" },
      en: { sc: "Coins", wave: "Boss", best: "Best" },
      ko: { sc: "코인", wave: "보스", best: "최고" },
      hi: { sc: "सिक्के", wave: "बॉस", best: "सर्वश्रेष्ठ" }
    }[l] || { sc: "Coins", wave: "Boss", best: "Best" };
    var a = document.getElementById("lbl-sc"), b = document.getElementById("lbl-wave"), c = document.getElementById("lbl-best");
    if (a) a.textContent = t.sc; if (b) b.textContent = t.wave; if (c) c.textContent = t.best;
  }
  SDK.onLang(applyLang);

  SDK.onSave(function (data) {
    if (!data) return;
    if (data.dragons) S.dragons = data.dragons.map(function (d) { return { id: d.id || Math.random(), level: d.level || 1, slot: d.slot || 0, born: performance.now() }; });
    S.coins = data.coins || 0; S.bossLevel = data.bossLevel || 1;
    S.bossMax = bossMaxHp(S.bossLevel); S.bossHp = data.bossHp || S.bossMax;
       S.flameBoost = data.flameBoost || 0; S.lifetimeClears = data.lifetimeClears || 0;
    S.best = data.best || 0; S.lastSummon = data.lastSummon || 0;
    recalc();
  });

  resize();
  if (S.dragons.length === 0) { addDragon(1); addDragon(1); addDragon(2); }
  ensurePair();
  summonReadyAt = performance.now();
  SDK.ready({ slug: SLUG });
  applyLang("en");
  requestAnimationFrame(frame);
})();
