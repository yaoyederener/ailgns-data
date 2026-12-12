(function () {
  "use strict";
  var SDK = window.AIL_GAME || {
    onLang: function () {}, onSave: function () {}, save: function () {},
    ready: function () {}, score: function () {}, buyItem: function () { return Promise.resolve(false); },
    sfx: { tile: function () {}, combo: function () {}, jackpot: function () {}, heartbeat: function () {},
      shield: function () {}, boom: function () {}, powerup: function () {}, clear: function () {}, gameover: function () {} }
  };
  var SLUG = "vault-of-the-titan-forge";
  var cv = document.getElementById("cv"), ctx = cv.getContext("2d");
  var W = 360, H = 500, dpr = Math.min(window.devicePixelRatio || 1, 2);
  var elSc = document.getElementById("val-sc"), elWave = document.getElementById("val-wave"), elBest = document.getElementById("val-best");
  var elOv = document.getElementById("ov"), elOvT = document.getElementById("ov-t"), elOvSc = document.getElementById("ov-sc"),
      elOvSub = document.getElementById("ov-sub"), btnRev = document.getElementById("btn-rev"), btnAgain = document.getElementById("btn-again");
  var btnRst = document.getElementById("btn-rst");
  var ITEMS = [
    { id: "item1", cost: 15, name: { zh: "装备宝箱", hant: "裝備寶箱", en: "Gear Chest", ko: "장비 상자", hi: "गियर चेस्ट" } },
    { id: "item2", cost: 25, name: { zh: "觉醒火花", hant: "覺醒火花", en: "Awakening Spark", ko: "각성 스파크", hi: "अवेकनिंग स्पार्क" } },
    { id: "item3", cost: 40, name: { zh: "泰坦熔炉", hant: "泰坦熔爐", en: "Titan Forge", ko: "타이탄 대장간", hi: "टाइटन फोर्ज" } }
  ];
  var LANG = {
    zh: { rev: "觉醒炮塔 · 40 金币", again: "再战一次", over: "熔炉崩塌！", sub: "你的熔炉几乎守住了！觉醒炮塔以清除本波并保留所有奖励！", win: "波次清除！", winSub: "泰坦之力在你手中！" },
    hant: { rev: "覺醒炮塔 · 40 金幣", again: "再戰一次", over: "熔爐崩塌！", sub: "你的熔爐幾乎守住了！覺醒炮塔以清除本波並保留所有獎勵！", win: "波次清除！", winSub: "泰坦之力在你手中！" },
    en: { rev: "Awaken Turret · 40 Coins", again: "Play Again", over: "Forge Collapsed!", sub: "Your forge almost held! Awaken your turret to clear this wave and keep all rewards!", win: "Wave Cleared!", winSub: "Titan power is yours!" },
    ko: { rev: "포탑 각성 · 40 코인", again: "다시 도전", over: "대장간 붕괴!", sub: "대장간이 거의 버텼습니다! 포탑을 각성시켜 이번 웨이브를 클리어하고 모든 보상을 유지하세요!", win: "웨이브 클리어!", winSub: "타이탄의 힘이 당신의 것입니다!" },
    hi: { rev: "टरेट जगाएं · 40 सिक्के", again: "फिर खेलें", over: "फोर्ज ढह गया!", sub: "आपका फोर्ज लगभग टिक गया! इस वेव को साफ करने और सभी पुरस्कार रखने के लिए टरेट जगाएं!", win: "वेव साफ!", winSub: "टाइटन की शक्ति आपकी है!" }
  };
  var L = LANG.en;
  var S = { bankroll: 60, turretLevels: [1, 1, 1], gearTiers: [0, 0, 0], awakeningPoints: 0, lifetimeClears: 0, stage: 1, best: 0, shield: 0 };
  var state = {
    wave: 1, enemyHP: 20, enemyMax: 20, enemyX: 0, enemyY: 0, enemyAlive: false, enemyType: 0,
    spawnT: 0, attackT: 0, forgeHP: 100, forgeMax: 100, running: true, over: false,
    shake: 0, hitstop: 0, t: 0, surge: 0, muzzle: [0, 0, 0], ring: [0, 0, 0]
  };
  var parts = [], pops = [], grid = [null, null, null, null, null], drag = null, dragPos = { x: 0, y: 0 };
  var pedestals = [], gridRects = [], revT = 0, revActive = false, embers = [];

  function resize() {
    var r = cv.getBoundingClientRect();
    W = r.width || 360; H = r.height || 500;
    cv.width = W * dpr; cv.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    layout();
  }
  function layout() {
    var cx = W / 2, py = H * 0.44, gap = Math.min(W * 0.28, 110);
    pedestals = [{ x: cx - gap, y: py }, { x: cx, y: py - 16 }, { x: cx + gap, y: py }];
    var gw = Math.min(W * 0.16, 62), gh = gw, gx = cx - (gw * 5 + 8 * 4) / 2, gy = H - gh - 18;
    gridRects = [];
    for (var i = 0; i < 5; i++) gridRects.push({ x: gx + i * (gw + 8), y: gy, w: gw, h: gh });
    embers = [];
    for (var e = 0; e < 26; e++) embers.push({ x: Math.random() * W, y: Math.random() * H, s: 0.4 + Math.random() * 1.4, sp: 0.3 + Math.random() * 0.9 });
  }
  function turretDmg() {
    var lv = (S.turretLevels[0] + S.turretLevels[1] + S.turretLevels[2]) / 3;
    var gearMult = 1 + S.gearTiers.reduce(function (a, b) { return a + b; }, 0) * 0.35;
    var d = 10 * Math.pow(1.25, lv - 1) * gearMult * (1 + S.awakeningPoints * 0.05);
    if (state.surge > 0) d *= 3;
    return d;
  }
  function critChance() { return 0.08 + S.awakeningPoints * 0.02; }
  function spawnEnemy() {
    state.enemyMax = 20 * Math.pow(1.5, state.wave - 1);
    state.enemyHP = state.enemyMax;
    state.enemyX = W / 2; state.enemyY = H * 0.15;
    state.enemyAlive = true;
    state.enemyType = state.wave % 5 === 0 ? 2 : (state.wave % 3 === 0 ? 1 : 0);
    state.attackT = 3.2;
  }
  function burst(x, y, n, col) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, sp = 1 + Math.random() * 4;
      parts.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 1, life: 1, col: col || "#ffd166", sz: 2 + Math.random() * 3 });
    }
  }
  function popup(x, y, txt, col) { pops.push({ x: x, y: y, txt: txt, col: col || "#fff", life: 1 }); }
  function fire(idx) {
    if (!state.enemyAlive || state.over) return;
    var p = pedestals[idx];
    state.muzzle[idx] = 0.18; state.ring[idx] = 1;
    var crit = Math.random() < critChance();
    var dmg = turretDmg() * (crit ? 2 : 1);
    state.enemyHP -= dmg;
    burst(p.x, p.y - 22, crit ? 14 : 6, crit ? "#ffe066" : "#7fe7ff");
    popup(state.enemyX + (Math.random() - 0.5) * 30, state.enemyY + 20, (crit ? "★" : "") + Math.round(dmg), crit ? "#ffd166" : "#ffffff");
    if (crit) { state.hitstop = 0.1; state.shake = 6; SDK.sfx.combo(2); } else SDK.sfx.tile();
    if (state.enemyHP <= 0) {
      state.enemyAlive = false; state.shake = 10; SDK.sfx.boom();
      burst(state.enemyX, state.enemyY, 26, "#ffb347");
      S.bankroll += 5 + state.wave * 2;
      state.wave++;
      if (state.wave > S.stage) { S.stage = state.wave; S.lifetimeClears++; }
      SDK.sfx.clear();
      persist();
      setTimeout(function () { if (!state.over) spawnEnemy(); }, 500);
    }
    updateHUD();
  }
  function persist() {
    S.best = Math.max(S.best, S.stage);
    SDK.save({ bankroll: S.bankroll, turretLevels: S.turretLevels, gearTiers: S.gearTiers, awakeningPoints: S.awakeningPoints, lifetimeClears: S.lifetimeClears, stage: S.stage, best: S.best, shield: S.shield });
    SDK.score(S.stage * 100 + S.lifetimeClears * 10, false);
  }
  function updateHUD() {
    if (elSc) elSc.textContent = Math.floor(S.bankroll);
    if (elWave) elWave.textContent = state.wave;
    if (elBest) elBest.textContent = S.best;
  }
  function applyLang(lang) {
    L = LANG[lang] || LANG.en;
    if (elOvT) elOvT.textContent = L.over;
    if (elOvSub) elOvSub.textContent = L.sub;
    if (btnRev) btnRev.textContent = L.rev;
    if (btnAgain) btnAgain.textContent = L.again;
    updateHUD();
  }
  function showOverlay(win) {
    if (!elOv) return;
    elOv.hidden = false;
    if (elOvT) elOvT.textContent = win ? L.win : L.over;
    if (elOvSub) elOvSub.textContent = win ? L.winSub : L.sub;
    if (elOvSc) elOvSc.textContent = "Stage " + S.stage + " · " + S.lifetimeClears + " clears";
    if (btnRev) btnRev.style.display = win ? "none" : "inline-block";
    revActive = !win; revT = 10;
  }
  function hideOverlay() { if (elOv) elOv.hidden = true; revActive = false; }
  function gameOver() {
    state.over = true; state.running = false;
    SDK.sfx.gameover();
    showOverlay(false);
  }
  function revive() {
    if (!revActive) return;
    SDK.buyItem("item3", 40, ITEMS[2].name).then(function (ok) {
      if (ok) {
        S.bankroll = Math.max(0, S.bankroll - 40);
        S.shield = 1;
        state.over = false; state.running = true; state.enemyAlive = false;
        state.forgeHP = state.forgeMax;
        hideOverlay(); SDK.sfx.shield(); SDK.sfx.jackpot();
        burst(W / 2, H / 2, 40, "#7fe7ff");
        persist(); updateHUD();
        setTimeout(spawnEnemy, 300);
      }
    });
  }
  function buy(idx) {
    var it = ITEMS[idx];
    SDK.buyItem(it.id, it.cost, it.name).then(function (ok) {
      if (!ok) return;
      S.bankroll = Math.max(0, S.bankroll - it.cost);
      SDK.sfx.powerup();
      if (idx === 0) {
        var slot = grid.indexOf(null);
        if (slot < 0) slot = Math.floor(Math.random() * 5);
        grid[slot] = 2 + Math.floor(Math.random() * 2);
        burst(gridRects[slot].x + gridRects[slot].w / 2, gridRects[slot].y, 14, "#ffd166");
      } else if (idx === 1) {
        state.surge = 10;
        burst(W / 2, H * 0.44, 30, "#7fe7ff");
        SDK.sfx.jackpot();
      } else if (idx === 2) {
        for (var i = 0; i < 3; i++) S.turretLevels[i]++;
        S.shield = 1;
        burst(W / 2, H * 0.44, 36, "#ffb347");
        SDK.sfx.jackpot();
      }
      persist(); updateHUD();
    });
  }
  function pointer(e) {
    var r = cv.getBoundingClientRect();
    var x = (e.touches ? e.touches[0].clientX : e.clientX) - r.left;
    var y = (e.touches ? e.touches[0].clientY : e.clientY) - r.top;
    return { x: x, y: y };
  }
  function down(e) {
    e.preventDefault();
    var p = pointer(e);
    for (var i = 0; i < 3; i++) {
      var d = pedestals[i];
      if (Math.hypot(p.x - d.x, p.y - d.y) < 42) { fire(i); return; }
    }
    for (var k = 0; k < 5; k++) {
      var g = gridRects[k];
      if (p.x >= g.x && p.x <= g.x + g.w && p.y >= g.y && p.y <= g.y + g.h && grid[k] != null) {
        drag = k; dragPos = p; return;
      }
    }
  }
  function move(e) { if (drag != null) { e.preventDefault(); dragPos = pointer(e); } }
  function up(e) {
    if (drag == null) return;
    var p = pointer(e);
    for (var k = 0; k < 5; k++) {
      var g = gridRects[k];
      if (p.x >= g.x && p.x <= g.x + g.w && p.y >= g.y && p.y <= g.y + g.h) {
        if (k !== drag) {
          if (grid[k] == null) { grid[k] = grid[drag]; grid[drag] = null; }
          else if (grid[k] === grid[drag]) {
            grid[k]++; grid[drag] = null;
            S.gearTiers[Math.floor(Math.random() * 3)]++;
            S.turretLevels[Math.floor(Math.random() * 3)]++;
            SDK.sfx.combo(grid[k]);
            burst(g.x + g.w / 2, g.y, 18, "#ffe066");
            persist(); updateHUD();
          }
        }
        break;
      }
    }
    drag = null;
  }
  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
  }
  function drawTile(x, y, w, h, hue, glow) {
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.5)"; ctx.shadowBlur = 12; ctx.shadowOffsetY = 4;
    var g = ctx.createLinearGradient(x, y, x, y + h);
    g.addColorStop(0, "hsl(" + hue + ",80%,70%)");
    g.addColorStop(0.5, "hsl(" + hue + ",70%,50%)");
    g.addColorStop(1, "hsl(" + hue + ",75%,32%)");
    ctx.fillStyle = g;
    roundRect(x, y, w, h, 10); ctx.fill();
    ctx.shadowBlur = 0;
    var hg = ctx.createLinearGradient(x, y, x, y + h * 0.5);
    hg.addColorStop(0, "rgba(255,255,255,0.7)"); hg.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = hg; roundRect(x + 3, y + 3, w - 6, h * 0.45, 8); ctx.fill();
    if (glow) { ctx.strokeStyle = "rgba(255,230,150," + glow + ")"; ctx.lineWidth = 2; roundRect(x, y, w, h, 10); ctx.stroke(); }
    ctx.restore();
  }
  function drawForge() {
    var cx = W / 2, ay = H * 0.62;
    ctx.save();
    var ag = ctx.createRadialGradient(cx, ay, 10, cx, ay, W * 0.55);
    ag.addColorStop(0, "rgba(255,140,40,0.28)"); ag.addColorStop(0.5, "rgba(255,80,20,0.10)"); ag.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = ag; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "rgba(30,20,15,0.55)";
    roundRect(cx - W * 0.32, ay, W * 0.64, 26, 8); ctx.fill();
    ctx.fillStyle = "rgba(255,180,80,0.9)";
    roundRect(cx - W * 0.28, ay + 4, W * 0.56, 4, 2); ctx.fill();
    ctx.fillStyle = "rgba(60,40,30,0.7)";
    roundRect(cx - W * 0.18, ay + 26, W * 0.36, 14, 4); ctx.fill();
    for (var i = 0; i < embers.length; i++) {
      var e = embers[i];
      e.y -= e.sp; if (e.y < -10) { e.y = H + 10; e.x = Math.random() * W; }
      ctx.globalAlpha = 0.5 + 0.4 * Math.sin(state.t * 3 + i);
      ctx.fillStyle = "#ffb347";
      ctx.beginPath(); ctx.arc(e.x, e.y, e.s, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }
  function drawTurret(p, lv, idx) {
    ctx.save();
    ctx.translate(p.x, p.y);
    var hue = [30, 190, 280][idx];
    ctx.shadowColor = "rgba(0,0,0,0.6)"; ctx.shadowBlur = 16; ctx.shadowOffsetY = 8;
    var g = ctx.createRadialGradient(-8, -14, 4, 0, 0, 34);
    g.addColorStop(0, "hsl(" + hue + ",90%,80%)");
    g.addColorStop(0.45, "hsl(" + hue + ",80%,55%)");
    g.addColorStop(1, "hsl(" + hue + ",70%,25%)");
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, 30, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.save();
    ctx.rotate(state.ring[idx] * Math.PI * 2);
    ctx.strokeStyle = "rgba(255,255,255,0.55)"; ctx.lineWidth = 2;
    for (var r = 0; r < 4; r++) {
      var a = r * Math.PI / 2;
      ctx.beginPath(); ctx.arc(0, 0, 24, a, a + 0.5); ctx.stroke();
    }
    ctx.restore();
    ctx.fillStyle = "rgba(255,255,255,0.55)";
    ctx.beginPath(); ctx.ellipse(-9, -12, 9, 5, -0.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#1a0f08";
    roundRect(-6, -34, 12, 20, 4); ctx.fill();
    ctx.fillStyle = "hsl(" + hue + ",80%,60%)";
    roundRect(-4, -32, 8, 16, 3); ctx.fill();
    if (state.muzzle[idx] > 0) {
      ctx.globalAlpha = state.muzzle[idx] / 0.18;
      ctx.fillStyle = "#fff2b0";
      ctx.beginPath(); ctx.arc(0, -36, 10, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = "#fff"; ctx.font = "bold 11px system-ui"; ctx.textAlign = "center";
    ctx.fillText("L" + lv, 0, 4);
    ctx.restore();
  }
  function drawEnemy() {
    if (!state.enemyAlive) return;
    var x = state.enemyX, y = state.enemyY + Math.sin(state.t * 3) * 4;
    var t = state.enemyType;
    ctx.save();
    ctx.shadowColor = t === 2 ? "rgba(255,80,255,0.8)" : t === 1 ? "rgba(255,180,60,0.8)" : "rgba(255,60,60,0.7)";
    ctx.shadowBlur = 20;
    var g = ctx.createRadialGradient(x - 6, y - 8, 4, x, y, 26);
    if (t === 2) { g.addColorStop(0, "#ffb0ff"); g.addColorStop(0.5, "#a020a0"); g.addColorStop(1, "#3a0a3a"); }
    else if (t === 1) { g.addColorStop(0, "#ffe0a0"); g.addColorStop(0.5, "#c08020"); g.addColorStop(1, "#4a2a08"); }
    else { g.addColorStop(0, "#ff8a8a"); g.addColorStop(0.5, "#c0392b"); g.addColorStop(1, "#4a0d0d"); }
    ctx.fillStyle = g;
    if (t === 2) {
      ctx.beginPath();
      for (var i = 0; i < 6; i++) { var a = i * Math.PI / 3 - Math.PI / 2; var px = x + Math.cos(a) * 26, py = y + Math.sin(a) * 26; if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); }
      ctx.closePath(); ctx.fill();
    } else if (t === 1) {
      roundRect(x - 22, y - 22, 44, 44, 8); ctx.fill();
    } else {
      ctx.beginPath(); ctx.arc(x, y, 24, 0, Math.PI * 2); ctx.fill();
    }
    ctx.shadowBlur = 0;
    ctx.fillStyle = "rgba(255,255,255,0.5)";
    ctx.beginPath(); ctx.ellipse(x - 7, y - 9, 7, 4, -0.5, 0, Math.PI * 2); ctx.fill();
    var pct = Math.max(0, state.enemyHP / state.enemyMax);
    ctx.fillStyle = "rgba(0,0,0,0.5)"; roundRect(x - 30, y - 40, 60, 8, 4); ctx.fill();
    ctx.fillStyle = pct > 0.5 ? "#7fe7ff" : pct > 0.2 ? "#ffd166" : "#ff5c5c";
    roundRect(x - 30, y - 40, 60 * pct, 8, 4); ctx.fill();
    ctx.restore();
  }
  function drawForgeHP() {
    var w = W * 0.6, x = (W - w) / 2, y = H * 0.30;
    var pct = Math.max(0, state.forgeHP / state.forgeMax);
    ctx.save();
    ctx.fillStyle = "rgba(0,0,0,0.5)"; roundRect(x, y, w, 10, 5); ctx.fill();
    var g = ctx.createLinearGradient(x, y, x + w, y);
    g.addColorStop(0, "#ff5c5c"); g.addColorStop(0.5, "#ffd166"); g.addColorStop(1, "#7fe7ff");
    ctx.fillStyle = g; roundRect(x, y, w * pct, 10, 5); ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.4)"; ctx.lineWidth = 1; roundRect(x, y, w, 10, 5); ctx.stroke();
    ctx.restore();
  }
  function draw() {
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    if (state.shake > 0) ctx.translate((Math.random() - 0.5) * state.shake, (Math.random() - 0.5) * state.shake);
    drawForge();
    drawForgeHP();
    for (var i = 0; i < 3; i++) drawTurret(pedestals[i], S.turretLevels[i], i);
    drawEnemy();
    for (var k = 0; k < 5; k++) {
      var g = gridRects[k];
      ctx.save();
      ctx.globalAlpha = 0.35; ctx.fillStyle = "rgba(20,30,50,0.6)";
      roundRect(g.x, g.y, g.w, g.h, 10); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = "rgba(127,231,255,0.4)"; ctx.lineWidth = 1.5;
      roundRect(g.x, g.y, g.w, g.h, 10); ctx.stroke();
      ctx.restore();
      if (grid[k] != null && drag !== k) drawTile(g.x, g.y, g.w, g.h, 30 + grid[k] * 40, 0.6);
    }
    if (drag != null) drawTile(dragPos.x - 28, dragPos.y - 28, 56, 56, 30 + grid[drag] * 40, 1);
    for (var p = parts.length - 1; p >= 0; p--) {
      var pt = parts[p];
      pt.x += pt.vx; pt.y += pt.vy; pt.vy += 0.15; pt.life -= 0.02;
      if (pt.life <= 0) { parts.splice(p, 1); continue; }
      ctx.globalAlpha = pt.life; ctx.fillStyle = pt.col;
      ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.sz, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (var q = pops.length - 1; q >= 0; q--) {
      var po = pops[q]; po.y -= 1.2; po.life -= 0.02;
      if (po.life <= 0) { pops.splice(q, 1); continue; }
      ctx.globalAlpha = po.life; ctx.fillStyle = po.col;
      ctx.font = "bold 18px system-ui"; ctx.textAlign = "center";
      ctx.fillText(po.txt, po.x, po.y);
    }
    ctx.globalAlpha = 1;
    if (state.surge > 0) {
      ctx.save();
      ctx.globalAlpha = 0.25 + 0.15 * Math.sin(state.t * 8);
      var sg = ctx.createRadialGradient(W / 2, H * 0.44, 20, W / 2, H * 0.44, W * 0.5);
      sg.addColorStop(0, "rgba(127,231,255,0.8)"); sg.addColorStop(1, "rgba(127,231,255,0)");
      ctx.fillStyle = sg; ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
      ctx.fillStyle = "#7fe7ff"; ctx.font = "bold 14px system-ui"; ctx.textAlign = "center";
      ctx.fillText("⚡ " + state.surge.toFixed(1) + "s", W / 2, H * 0.36);
      ctx.restore();
    }
    ctx.restore();
  }
  function loop(ts) {
    var dt = Math.min(0.05, (ts - (loop.last || ts)) / 1000); loop.last = ts;
    state.t += dt;
    if (state.hitstop > 0) state.hitstop -= dt;
    if (state.shake > 0) state.shake = Math.max(0, state.shake - dt * 30);
    for (var m = 0; m < 3; m++) { if (state.muzzle[m] > 0) state.muzzle[m] -= dt; if (state.ring[m] > 0) state.ring[m] = Math.max(0, state.ring[m] - dt * 3); }
    if (state.surge > 0) state.surge = Math.max(0, state.surge - dt);
    if (state.running && !state.over) {
      if (!state.enemyAlive) {
        state.spawnT += dt;
        if (state.spawnT > 0.8) { state.spawnT = 0; spawnEnemy(); }
      } else {
        state.attackT -= dt;
        if (state.attackT <= 0) {
          state.attackT = 3.2;
          var dmg = 8 + state.wave * 2;
          if (S.shield > 0) { S.shield = 0; SDK.sfx.shield(); popup(W / 2, H * 0.34, "SHIELD", "#7fe7ff"); persist(); }
          else { state.forgeHP -= dmg; state.shake = 8; SDK.sfx.heartbeat(); popup(W / 2, H * 0.34, "-" + dmg, "#ff5c5c"); }
          if (state.forgeHP <= 0) { state.forgeHP = 0; gameOver(); }
        }
      }
    }
    if (revActive) {
      revT -= dt;
      if (btnRev) btnRev.style.opacity = 0.6 + 0.4 * Math.abs(Math.sin(state.t * 4));
      if (revT <= 0) { revActive = false; if (btnRev) btnRev.style.opacity = 1; }
    }
    draw();
    requestAnimationFrame(loop);
  }
  function reset() {
    state.wave = 1; state.over = false; state.running = true; state.enemyAlive = false; state.spawnT = 0;
    state.forgeHP = state.forgeMax; state.surge = 0;
    hideOverlay(); spawnEnemy(); updateHUD();
  }
  cv.addEventListener("pointerdown", down);
  cv.addEventListener("pointermove", move);
  cv.addEventListener("pointerup", up);
  cv.addEventListener("pointercancel", up);
  window.addEventListener("resize", resize);
  if (btnRst) btnRst.addEventListener("click", function () { reset(); SDK.sfx.tile(); });
  if (btnAgain) btnAgain.addEventListener("click", function () { reset(); SDK.sfx.tile(); });
  if (btnRev) btnRev.addEventListener("click", revive);
  for (var i = 0; i < 3; i++) {
    (function (idx) {
      var el = document.getElementById("it-" + idx);
      if (el) el.addEventListener("click", function () { buy(idx); });
    })(i);
  }
  SDK.onLang(applyLang);
  SDK.onSave(function (data) {
    if (!data) return;
    if (typeof data.bankroll === "number") S.bankroll = data.bankroll;
    if (Array.isArray(data.turretLevels)) S.turretLevels = data.turretLevels;
    if (Array.isArray(data.gearTiers)) S.gearTiers = data.gearTiers;
    if (typeof data.awakeningPoints === "number") S.awakeningPoints = data.awakeningPoints;
    if (typeof data.lifetimeClears === "number") S.lifetimeClears = data.lifetimeClears;
    if (typeof data.stage === "number") S.stage = data.stage;
    if (typeof data.best === "number") S.best = data.best;
    if (typeof data.shield === "number") S.shield = data.shield;
    state.wave = S.stage;
    updateHUD();
  });
  SDK.ready({ slug: SLUG });
  resize();
  spawnEnemy();
  updateHUD();
  requestAnimationFrame(loop);
})();
