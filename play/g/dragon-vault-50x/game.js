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
  var W = 360, H = 500, dpr = 1;
  var $ = function (id) { return document.getElementById(id); };

  var LANG = "en";
  var I18N = {
    zh: { fire: "喷火", cash: "提现", bet: "下注", mult: "倍数", coins: "金币", bust: "爆仓!", win: "提现成功!", shield: "护盾", lvl: "龙等级", ovT: "差一点!", ovSub: "你的龙可以救你!", rev: "用护盾拯救", again: "再来一局", noShield: "没有护盾", best: "最佳", wave: "倍数", sc: "金币" },
    hant: { fire: "噴火", cash: "提現", bet: "下注", mult: "倍數", coins: "金幣", bust: "爆倉!", win: "提現成功!", shield: "護盾", lvl: "龍等級", ovT: "差一點!", ovSub: "你的龍可以救你!", rev: "用護盾拯救", again: "再來一局", noShield: "沒有護盾", best: "最佳", wave: "倍數", sc: "金幣" },
    en: { fire: "BREATHE FIRE", cash: "CASH OUT", bet: "BET", mult: "MULT", coins: "COINS", bust: "BUST!", win: "CASHED OUT!", shield: "SHIELDS", lvl: "DRAGON LV", ovT: "ALMOST HAD IT!", ovSub: "Your dragon can save you!", rev: "RESCUE WITH SHIELD", again: "PLAY AGAIN", noShield: "NO SHIELDS", best: "BEST", wave: "MULT", sc: "COINS" },
    ko: { fire: "불 뿜기", cash: "현금화", bet: "베팅", mult: "배수", coins: "코인", bust: "폭발!", win: "현금화!", shield: "방패", lvl: "드래곤 레벨", ovT: "아깝다!", ovSub: "드래곤이 구해줄 수 있어요!", rev: "방패로 구하기", again: "다시 하기", noShield: "방패 없음", best: "최고", wave: "배수", sc: "코인" },
    hi: { fire: "आग उगलें", cash: "कैश आउट", bet: "दांव", mult: "गुणक", coins: "सिक्के", bust: "फट गया!", win: "कैश आउट!", shield: "ढालें", lvl: "ड्रैगन लेवल", ovT: "बस थोड़ा और!", ovSub: "आपका ड्रैगन बचा सकता है!", rev: "ढाल से बचाएं", again: "फिर खेलें", noShield: "ढाल नहीं", best: "सर्वश्रेष्ठ", wave: "गुणक", sc: "सिक्के" }
  };
  function T(k) { return (I18N[LANG] && I18N[LANG][k]) || I18N.en[k]; }

  var P = {
    playerLevel: 1, dragonLevel: 1, vaultKeys: 0, totalCoins: 0, lifetimeClears: 0,
    bestMultiplier: 1, shieldCount: 1, fireBreathLevel: 1, hoardBonus: 0, bestScore: 0
  };
  var run = { mult: 1, bet: 10, active: false, busted: false, streak: 0 };
  var shake = 0, hitstop = 0, particles = [], popups = [], orbs = [], t = 0;
  var dragonPulse = 0, fireGlow = 0, nearMiss = 0;

  function bustChance() {
    var base = 0.05 + (run.mult - 1) * 0.009;
    if (base > 0.5) base = 0.5;
    var red = Math.min(P.dragonLevel * 0.005, 0.2);
    return Math.max(0.02, base - red);
  }
  function gainMult() {
    var g = 0.2 + Math.random() * 1.3;
    g *= 1 + P.fireBreathLevel * 0.02;
    return g;
  }

  function resize() {
    var r = cv.getBoundingClientRect();
    W = r.width || 360; H = r.height || 500;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = W * dpr; cv.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener("resize", resize);

  function spawnBurst(x, y, n, col) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, s = 1 + Math.random() * 4;
      particles.push({ x: x, y: y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 1, life: 1, col: col || "#ffd54a", r: 2 + Math.random() * 3 });
    }
  }
  function popup(x, y, txt, col) { popups.push({ x: x, y: y, txt: txt, col: col || "#ffe27a", life: 1 }); }

  function fire() {
    if (!run.active) { run.active = true; run.mult = 1; run.busted = false; }
    if (run.busted) return;
    fireGlow = 1; dragonPulse = 1;
    var ch = bustChance();
    if (Math.random() < ch) {
      if (P.shieldCount > 0) {
        P.shieldCount--; SDK.sfx.shield();
        popup(W * 0.5, H * 0.4, "SHIELD!", "#7ad7ff");
        spawnBurst(W * 0.5, H * 0.45, 24, "#7ad7ff");
        shake = 8; save();
      } else {
        bust();
      }
      return;
    }
    var g = gainMult();
    run.mult += g;
    run.streak++;
    SDK.sfx.tile();
    if (run.streak % 3 === 0) SDK.sfx.combo(run.streak);
    if (run.mult > 10) SDK.sfx.jackpot();
    if (ch > 0.3) { nearMiss = 1; SDK.sfx.heartbeat(); }
    hitstop = 0.08; shake = Math.min(14, 3 + run.mult * 0.4);
    spawnBurst(W * 0.5, H * 0.45, 18, "#ffb347");
    popup(W * 0.5 + (Math.random() - 0.5) * 60, H * 0.4, "+" + g.toFixed(2) + "x", "#ffe27a");
    if (run.mult > P.bestMultiplier) P.bestMultiplier = run.mult;
    updateHUD();
  }

  function bust() {
    run.busted = true;
    SDK.sfx.boom(); SDK.sfx.gameover();
    shake = 20;
    spawnBurst(W * 0.5, H * 0.45, 40, "#ff5a5a");
    popup(W * 0.5, H * 0.4, T("bust"), "#ff6b6b");
    showOverlay(true);
    updateHUD();
  }

  function cashOut() {
    if (!run.active || run.busted) return;
    var win = Math.floor(run.bet * run.mult);
    P.totalCoins += win;
    P.lifetimeClears++;
    if (run.mult > P.bestMultiplier) P.bestMultiplier = run.mult;
    var sc = Math.floor(run.mult * 100);
    if (sc > P.bestScore) P.bestScore = sc;
    SDK.score(sc, false);
    SDK.sfx.clear(); SDK.sfx.jackpot();
    spawnBurst(W * 0.5, H * 0.45, 50, "#ffd54a");
    popup(W * 0.5, H * 0.4, "+" + win, "#ffe27a");
    shake = 12;
    run.active = false; run.mult = 1; run.streak = 0;
    save(); updateHUD();
  }

  function showOverlay(on) {
    var ov = $("ov");
    if (!ov) return;
    if (on) {
      ov.classList.remove("hidden"); ov.removeAttribute("hidden");
      if ($("ov-t")) $("ov-t").textContent = T("ovT");
      if ($("ov-sub")) $("ov-sub").textContent = T("ovSub");
      if ($("ov-sc")) $("ov-sc").textContent = "x" + run.mult.toFixed(2);
      if ($("btn-rev")) $("btn-rev").textContent = P.shieldCount > 0 ? T("rev") + " (" + P.shieldCount + ")" : T("noShield");
      if ($("btn-again")) $("btn-again").textContent = T("again");
    } else {
      ov.classList.add("hidden"); ov.setAttribute("hidden", "");
    }
  }

  function rescue() {
    if (P.shieldCount > 0) {
      P.shieldCount--; run.busted = false; SDK.sfx.shield();
      showOverlay(false); save(); updateHUD();
      popup(W * 0.5, H * 0.4, "SAVED!", "#7ad7ff");
      spawnBurst(W * 0.5, H * 0.45, 30, "#7ad7ff");
    } else {
      SDK.buyItem("item1", 15, { zh: "龙鳞护盾", hant: "龍鱗護盾", en: "Shield of Scales", ko: "비늘 방패", hi: "शल्कों की ढाल" }).then(function (ok) {
        if (ok) { P.shieldCount++; run.busted = false; showOverlay(false); save(); updateHUD(); SDK.sfx.shield(); }
      });
    }
  }

  function reset() {
    run.active = false; run.mult = 1; run.busted = false; run.streak = 0;
    showOverlay(false); updateHUD();
  }

  function updateHUD() {
    if ($("val-sc")) $("val-sc").textContent = P.totalCoins;
    if ($("val-wave")) $("val-wave").textContent = "x" + run.mult.toFixed(2);
    if ($("val-best")) $("val-best").textContent = "x" + P.bestMultiplier.toFixed(2);
    if ($("lbl-sc")) $("lbl-sc").textContent = T("sc");
    if ($("lbl-wave")) $("lbl-wave").textContent = T("wave");
    if ($("lbl-best")) $("lbl-best").textContent = T("best");
    if ($("t-0")) $("t-0").textContent = T("shield") + " " + P.shieldCount;
    if ($("t-1")) $("t-1").textContent = T("fire");
    if ($("t-2")) $("t-2").textContent = T("lvl") + " " + P.dragonLevel;
  }

  function save() {
    SDK.save({
      playerLevel: P.playerLevel, dragonLevel: P.dragonLevel, vaultKeys: P.vaultKeys,
      totalCoins: P.totalCoins, lifetimeClears: P.lifetimeClears, bestMultiplier: P.bestMultiplier,
      shieldCount: P.shieldCount, fireBreathLevel: P.fireBreathLevel, hoardBonus: P.hoardBonus, bestScore: P.bestScore
    });
  }

  function drawTile(x, y, w, h, r, base, hi) {
    var g = ctx.createLinearGradient(x, y, x, y + h);
    g.addColorStop(0, hi); g.addColorStop(0.5, base); g.addColorStop(1, "#1a0f2e");
    ctx.fillStyle = g;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,220,120,0.6)"; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,0.25)";
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x + 3, y + 3, w - 6, h * 0.35, r * 0.6); else ctx.rect(x + 3, y + 3, w - 6, h * 0.35);
    ctx.fill();
  }

  function drawDragon(cx, cy, s) {
    ctx.save(); ctx.translate(cx, cy); ctx.scale(s, s);
    var p = 1 + dragonPulse * 0.15;
    ctx.scale(p, p);
    var g = ctx.createRadialGradient(0, 0, 4, 0, 0, 40);
    g.addColorStop(0, "#7affc8"); g.addColorStop(0.6, "#2e9e6b"); g.addColorStop(1, "#0d3d28");
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.ellipse(0, 0, 30, 26, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#ffd54a";
    ctx.beginPath(); ctx.arc(-9, -6, 4, 0, Math.PI * 2); ctx.arc(9, -6, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#111";
    ctx.beginPath(); ctx.arc(-9, -6, 2, 0, Math.PI * 2); ctx.arc(9, -6, 2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.4)";
    ctx.beginPath(); ctx.ellipse(-6, -12, 6, 3, -0.4, 0, Math.PI * 2); ctx.fill();
    if (fireGlow > 0) {
      ctx.globalAlpha = fireGlow;
      var fg = ctx.createRadialGradient(0, 20, 2, 0, 20, 40);
      fg.addColorStop(0, "#fff3a0"); fg.addColorStop(0.5, "#ff8a3d"); fg.addColorStop(1, "rgba(255,60,0,0)");
      ctx.fillStyle = fg;
      ctx.beginPath(); ctx.ellipse(0, 22, 18 * fireGlow, 26 * fireGlow, 0, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  function drawOrbs() {
    for (var i = 0; i < orbs.length; i++) {
      var o = orbs[i];
      o.a += 0.02; o.y += Math.sin(t * 2 + i) * 0.3;
      var x = W * 0.5 + Math.cos(o.a) * o.r, y = H * 0.45 + Math.sin(o.a) * o.r * 0.6;
      var g = ctx.createRadialGradient(x, y, 1, x, y, 10);
      g.addColorStop(0, "#fff6c0"); g.addColorStop(0.5, "#ffb347"); g.addColorStop(1, "rgba(255,120,0,0)");
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, 10, 0, Math.PI * 2); ctx.fill();
    }
  }

  function loop() {
    requestAnimationFrame(loop);
    t += 0.016;
    if (hitstop > 0) { hitstop -= 0.016; }
    if (shake > 0) shake *= 0.88;
    if (dragonPulse > 0) dragonPulse *= 0.9;
    if (fireGlow > 0) fireGlow *= 0.94;
    if (nearMiss > 0) nearMiss *= 0.97;

    ctx.clearRect(0, 0, W, H);
    ctx.save();
    if (shake > 0.5) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);

    var cx = W * 0.5, cy = H * 0.45;
    var glow = ctx.createRadialGradient(cx, cy, 10, cx, cy, W * 0.6);
    glow.addColorStop(0, "rgba(255,200,80," + (0.12 + Math.min(run.mult, 20) * 0.01) + ")");
    glow.addColorStop(1, "rgba(120,60,200,0)");
    ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);

    drawOrbs();
    drawDragon(W * 0.22, H * 0.55, 1 + Math.min(run.mult, 10) * 0.02);

    var mw = Math.min(W * 0.5, 220), mh = 90;
    drawTile(cx - mw / 2, cy - mh / 2, mw, mh, 16, "#3a1d6e", "#6a3fb0");
    ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.font = "bold 12px system-ui,sans-serif";
    ctx.fillStyle = "rgba(255,255,255,0.7)";
    ctx.fillText(T("mult"), cx, cy - 26);
    ctx.font = "bold 40px system-ui,sans-serif";
    ctx.fillStyle = "#ffe27a";
    ctx.shadowColor = "#ffb347"; ctx.shadowBlur = 18;
    ctx.fillText("x" + run.mult.toFixed(2), cx, cy + 6);
    ctx.shadowBlur = 0;

    var ch = bustChance();
    var bw = mw * 0.9, bx = cx - bw / 2, by = cy + mh / 2 + 10;
    ctx.fillStyle = "rgba(0,0,0,0.4)";
    ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(bx, by, bw, 8, 4); else ctx.rect(bx, by, bw, 8); ctx.fill();
    var bg = ctx.createLinearGradient(bx, 0, bx + bw, 0);
    bg.addColorStop(0, "#5aff9e"); bg.addColorStop(0.5, "#ffd54a"); bg.addColorStop(1, "#ff4d4d");
    ctx.fillStyle = bg;
    ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(bx, by, bw * Math.min(1, ch * 2), 8, 4); else ctx.rect(bx, by, bw * Math.min(1, ch * 2), 8); ctx.fill();
    ctx.font = "bold 10px system-ui,sans-serif"; ctx.fillStyle = "rgba(255,255,255,0.8)";
    ctx.fillText("RISK " + Math.round(ch * 100) + "%", cx, by + 20);

    for (var i = particles.length - 1; i >= 0; i--) {
      var p = particles[i];
      p.x += p.vx; p.y += p.vy; p.vy += 0.15; p.life -= 0.02;
      if (p.life <= 0) { particles.splice(i, 1); continue; }
      ctx.globalAlpha = p.life;
      ctx.fillStyle = p.col;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r * p.life, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;

    for (var j = popups.length - 1; j >= 0; j--) {
      var pp = popups[j];
      pp.y -= 1.2; pp.life -= 0.015;
      if (pp.life <= 0) { popups.splice(j, 1); continue; }
      ctx.globalAlpha = pp.life;
      ctx.font = "bold 20px system-ui,sans-serif"; ctx.fillStyle = pp.col;
      ctx.shadowColor = pp.col; ctx.shadowBlur = 12;
      ctx.fillText(pp.txt, pp.x, pp.y);
      ctx.shadowBlur = 0;
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  // ---- Power-up purchase handlers: ALL 3 buttons ALWAYS fire SDK.buyItem ----
  var ITEMS = {
    "it-0": { id: "item1", cost: 15, name: { zh: "龙鳞护盾", hant: "龍鱗護盾", en: "Shield of Scales", ko: "비늘 방패", hi: "शल्कों की ढाल" } },
    "it-1": { id: "item2", cost: 25, name: { zh: "龙之吐息", hant: "龍之吐息", en: "Dragon's Breath", ko: "드래곤의 숨결", hi: "ड्रैगन की सांस" } },
    "it-2": { id: "item3", cost: 40, name: { zh: "黄金宝藏", hant: "黃金寶藏", en: "Golden Hoard", ko: "황금 보물", hi: "स्वर्ण खजाना" } }
  };

  function grantItem(id) {
    if (id === "item1") {
      P.shieldCount += 1;
      SDK.sfx.shield();
      popup(W * 0.5, H * 0.4, "+1 SHIELD", "#7ad7ff");
      spawnBurst(W * 0.5, H * 0.45, 24, "#7ad7ff");
    } else if (id === "item2") {
      if (!run.active) { run.active = true; run.mult = 1; run.busted = false; }
      run.mult += 2.0;
      if (run.mult > P.bestMultiplier) P.bestMultiplier = run.mult;
      SDK.sfx.powerup();
      popup(W * 0.5, H * 0.4, "+2.00x", "#ffe27a");
      spawnBurst(W * 0.5, H * 0.45, 30, "#ffb347");
      shake = 10;
    } else if (id === "item3") {
      P.dragonLevel += 1;
      P.shieldCount += 3;
      SDK.sfx.powerup();
      popup(W * 0.5, H * 0.4, "DRAGON LV UP!", "#ffd54a");
      spawnBurst(W * 0.5, H * 0.45, 40, "#ffd54a");
      shake = 12;
    }
    save(); updateHUD();
  }

  function buyPowerUp(btnId) {
    var it = ITEMS[btnId];
    if (!it) return;
    // ALWAYS call SDK.buyItem unconditionally on click
    SDK.buyItem(it.id, it.cost, it.name).then(function (ok) {
      if (ok) grantItem(it.id);
    });
  }

  function bind() {
    ["it-0", "it-1", "it-2"].forEach(function (bid) {
      var el = $(bid);
      if (el) el.addEventListener("click", function (e) { e.preventDefault(); buyPowerUp(bid); });
    });

    var rst = $("btn-rst");
    if (rst) rst.addEventListener("click", function (e) { e.preventDefault(); reset(); });
    var rev = $("btn-rev");
    if (rev) rev.addEventListener("click", function (e) { e.preventDefault(); rescue(); });
    var again = $("btn-again");
    if (again) again.addEventListener("click", function (e) { e.preventDefault(); reset(); });

    cv.addEventListener("pointerdown", function (e) {
      e.preventDefault();
      var r = cv.getBoundingClientRect();
      var y = e.clientY - r.top;
      if (y < H * 0.5) fire(); else cashOut();
    });

    window.addEventListener("keydown", function (e) {
      if (e.code === "Space" || e.code === "ArrowUp") { e.preventDefault(); fire(); }
      else if (e.code === "Enter" || e.code === "ArrowDown") { e.preventDefault(); cashOut(); }
    });
  }

  function applyLang(l) { LANG = l || "en"; updateHUD(); }

  function init() {
    resize();
    for (var i = 0; i < 6; i++) orbs.push({ a: i * 1.05, r: 60 + i * 8, y: 0 });
    bind();
    SDK.ready({ slug: "dragon-vault-50x" });
    SDK.onLang(applyLang);
    SDK.onSave(function (data) {
      if (data && typeof data === "object") {
        for (var k in P) if (data[k] !== undefined) P[k] = data[k];
      }
      updateHUD();
    });
    updateHUD();
    loop();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
