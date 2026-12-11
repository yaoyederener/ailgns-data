(function () {
  "use strict";
  var SDK = window.AIL_GAME || {
    ready: function () {}, onLang: function () {}, onSave: function () {},
    save: function () {}, score: function () {}, buyItem: function () { return Promise.resolve(false); },
    sfx: { tile: function () {}, combo: function () {}, jackpot: function () {}, heartbeat: function () {},
      shield: function () {}, boom: function () {}, powerup: function () {}, clear: function () {}, gameover: function () {} }
  };
  var SLUG = "neon-nexus-50x";
  var cv = document.getElementById("cv"), ctx = cv.getContext("2d");
  var W = 360, H = 500, dpr = Math.min(window.devicePixelRatio || 1, 2);
  var elSc = document.getElementById("val-sc"), elWave = document.getElementById("val-wave"),
      elBest = document.getElementById("val-best"), elRst = document.getElementById("btn-rst");
  var ov = document.getElementById("ov"), ovT = document.getElementById("ov-t"), ovSc = document.getElementById("ov-sc"),
      ovSub = document.getElementById("ov-sub"), btnRev = document.getElementById("btn-rev"), btnAgain = document.getElementById("btn-again");
  var itBtns = [document.getElementById("it-0"), document.getElementById("it-1"), document.getElementById("it-2")];
  var itTxt = [document.getElementById("t-0"), document.getElementById("t-1"), document.getElementById("t-2")];

  var L = {
    zh: { sc: "余额", wave: "倍数", best: "最佳", cash: "兑现", bet: "下注", start: "开始", bust: "爆炸！", rescued: "护盾救援！", ovT: "差一点！", ovSub: "用护盾救回50%的奖金！", rev: "救援", again: "再来", items: ["幸运芯片", "护盾", "倍数提升"], lucky: "幸运", shield: "护盾", boost: "提升", coins: "金币", auto: "自动兑现", risk: "风险", betLbl: "下注" },
    hant: { sc: "餘額", wave: "倍數", best: "最佳", cash: "兌現", bet: "下注", start: "開始", bust: "爆炸！", rescued: "護盾救援！", ovT: "差一點！", ovSub: "用護盾救回50%的獎金！", rev: "救援", again: "再來", items: ["幸運晶片", "護盾", "倍數提升"], lucky: "幸運", shield: "護盾", boost: "提升", coins: "金幣", auto: "自動兌現", risk: "風險", betLbl: "下注" },
    en: { sc: "Balance", wave: "Mult", best: "Best", cash: "CASH OUT", bet: "BET", start: "START", bust: "BUST!", rescued: "SHIELD SAVE!", ovT: "Almost had it!", ovSub: "Use a Shield to save 50% of your winnings!", rev: "RESCUE", again: "PLAY AGAIN", items: ["Lucky Chip", "Shield", "Mult Boost"], lucky: "Lucky", shield: "Shield", boost: "Boost", coins: "Coins", auto: "Auto-Cashout", risk: "Risk", betLbl: "Bet" },
    ko: { sc: "잔액", wave: "배수", best: "최고", cash: "현금화", bet: "베팅", start: "시작", bust: "폭발!", rescued: "방패 구출!", ovT: "아깝다!", ovSub: "방패로 상금의 50%를 구하세요!", rev: "구출", again: "다시", items: ["행운 칩", "방패", "배수 부스트"], lucky: "행운", shield: "방패", boost: "부스트", coins: "코인", auto: "자동 현금화", risk: "위험", betLbl: "베팅" },
    hi: { sc: "बैलेंस", wave: "मल्ट", best: "सर्वश्रेष्ठ", cash: "कैश आउट", bet: "बेट", start: "शुरू", bust: "बस्ट!", rescued: "शील्ड सेव!", ovT: "लगभग हो गया!", ovSub: "शील्ड से 50% जीत बचाएं!", rev: "बचाएं", again: "फिर खेलें", items: ["लकी चिप", "शील्ड", "मल्ट बूस्ट"], lucky: "लकी", shield: "शील्ड", boost: "बूस्ट", coins: "सिक्के", auto: "ऑटो कैश आउट", risk: "जोखिम", betLbl: "बेट" }
  };
  var lang = "en";
  function T() { return L[lang] || L.en; }

  var P = { bankroll: 100, coins: 0, vaultLevel: 1, shieldCount: 0, lifetimeClears: 0, bestMultiplier: 1.0, bestScore: 0 };
  var state = "idle", mult = 1.0, bet = 10, roundActive = false, luckyNext = false, boostNext = false;
  var bustChance = 0, shake = 0, hitstop = 0, dialAngle = 0, dialSpin = 0, glow = 0;
  var particles = [], popups = [], t = 0, last = 0, bustFlash = 0, cashFlash = 0;
  var pendingRescue = 0, autoTarget = 0, graceTimer = 0, luckyBadge = 0, boostBadge = 0;
  var betBtns = [], autoBtns = [];

  function applyLang(l) { lang = l; var x = T();
    document.getElementById("lbl-sc").textContent = x.sc;
    document.getElementById("lbl-wave").textContent = x.wave;
    document.getElementById("lbl-best").textContent = x.best;
    for (var i = 0; i < 3; i++) if (itTxt[i]) itTxt[i].textContent = x.items[i];
    if (ovT) ovT.textContent = x.ovT;
    if (ovSub) ovSub.textContent = x.ovSub;
    if (btnRev) btnRev.textContent = x.rev;
    if (btnAgain) btnAgain.textContent = x.again;
    updateHUD();
  }
  SDK.onLang(applyLang);

  function persist() { SDK.save({ bankroll: P.bankroll, coins: P.coins, vaultLevel: P.vaultLevel, shieldCount: P.shieldCount, lifetimeClears: P.lifetimeClears, bestMultiplier: P.bestMultiplier, bestScore: P.bestScore }); }
  SDK.onSave(function (d) { if (d && typeof d === "object") { for (var k in P) if (d[k] != null) P[k] = d[k]; } updateHUD(); });

  function resize() {
    var r = cv.getBoundingClientRect();
    W = Math.max(200, Math.floor(r.width || 360)); H = Math.max(300, Math.floor(r.height || 500));
    cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener("resize", resize);

  function updateHUD() {
    if (elSc) elSc.textContent = Math.floor(P.bankroll) + " · " + P.coins + "c";
    if (elWave) elWave.textContent = "x" + mult.toFixed(2);
    if (elBest) elBest.textContent = "x" + P.bestMultiplier.toFixed(2);
  }

  function spawnBurst(x, y, n, col) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, s = 1 + Math.random() * 5;
      particles.push({ x: x, y: y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 1, life: 1, col: col, r: 1.5 + Math.random() * 3 });
    }
  }
  function popup(x, y, txt, col) { popups.push({ x: x, y: y, txt: txt, col: col, life: 1 }); }

  function startRound() {
    if (roundActive) return;
    if (P.bankroll < bet) bet = Math.max(10, Math.min(100, Math.floor(P.bankroll / 10) * 10));
    if (P.bankroll < 10) { P.bankroll = 100; }
    P.bankroll -= bet;
    roundActive = true; state = "running";
    mult = boostNext ? 3.0 : 1.0; boostNext = false;
    graceTimer = boostBadge > 0 ? 10 : 0;
    bustChance = 0; dialSpin = 8; glow = 1;
    SDK.sfx.tile(); updateHUD();
  }

  function cashOut() {
    if (!roundActive) return;
    roundActive = false; state = "idle";
    var win = bet * mult;
    P.bankroll += win; P.lifetimeClears++;
    var earnedCoins = Math.floor(win / 10);
    P.coins += earnedCoins;
    if (mult > P.bestMultiplier) P.bestMultiplier = mult;
    var sc = Math.floor(P.bankroll);
    if (sc > P.bestScore) P.bestScore = sc;
    SDK.score(sc, false);
    hitstop = 0.12; cashFlash = 1; shake = 8;
    spawnBurst(W / 2, H * 0.42, 40, "#ffd24a");
    popup(W / 2, H * 0.36, "+" + Math.floor(win) + " DAI", "#ffe066");
    if (earnedCoins > 0) popup(W / 2, H * 0.30, "+" + earnedCoins + " " + T().coins, "#4ad6ff");
    SDK.sfx.jackpot(); SDK.sfx.combo(Math.min(8, Math.floor(mult)));
    persist(); updateHUD();
  }

  function bust() {
    roundActive = false; state = "bust";
    bustFlash = 1; shake = 16;
    spawnBurst(W / 2, H * 0.42, 60, "#ff3b6b");
    SDK.sfx.boom();
    if (P.shieldCount > 0) {
      pendingRescue = bet * mult * 0.5;
      showOverlay();
    } else {
      SDK.sfx.gameover();
      pendingRescue = 0;
      showOverlay();
    }
    updateHUD();
  }

  function showOverlay() {
    if (!ov) return;
    ov.hidden = false;
    if (ovSc) ovSc.textContent = "x" + mult.toFixed(2) + " · " + Math.floor(pendingRescue) + " DAI";
    if (btnRev) btnRev.style.display = P.shieldCount > 0 ? "" : "none";
  }
  function hideOverlay() { if (ov) ov.hidden = true; }

  function rescue() {
    if (P.shieldCount <= 0) return;
    P.shieldCount--;
    P.bankroll += pendingRescue;
    SDK.sfx.shield(); SDK.sfx.clear();
    spawnBurst(W / 2, H * 0.42, 30, "#4ad6ff");
    popup(W / 2, H * 0.36, "+" + Math.floor(pendingRescue) + " DAI", "#4ad6ff");
    pendingRescue = 0; hideOverlay(); state = "idle"; persist(); updateHUD();
  }

  function buy(idx) {
    var costs = [15, 25, 40];
    var names = T().items;
    var meta = { zh: names[idx], hant: names[idx], en: names[idx], ko: names[idx], hi: names[idx] };
    SDK.buyItem("item" + (idx + 1), costs[idx], meta).then(function (ok) {
      if (!ok) return;
      SDK.sfx.powerup();
      if (idx === 0) { luckyNext = true; luckyBadge = 1; popup(W / 2, H * 0.5, T().lucky + "!", "#ffd24a"); }
      if (idx === 1) { P.shieldCount = Math.min(3, P.shieldCount + 1); popup(W / 2, H * 0.5, T().shield + " +1", "#4ad6ff"); }
      if (idx === 2) { boostNext = true; boostBadge = 1; popup(W / 2, H * 0.5, T().boost + " x3", "#ff6bd6"); }
      persist(); updateHUD();
    });
  }

  for (var i = 0; i < 3; i++) (function (idx) {
    if (itBtns[idx]) itBtns[idx].addEventListener("click", function (e) { e.preventDefault(); buy(idx); });
  })(i);

  if (btnRev) btnRev.addEventListener("click", function (e) { e.preventDefault(); rescue(); });
  if (btnAgain) btnAgain.addEventListener("click", function (e) { e.preventDefault(); hideOverlay(); state = "idle"; mult = 1.0; updateHUD(); });
  if (elRst) elRst.addEventListener("click", function (e) { e.preventDefault(); hideOverlay(); roundActive = false; state = "idle"; mult = 1.0; updateHUD(); });

  cv.addEventListener("pointerdown", function (e) {
    e.preventDefault();
    if (state === "running") cashOut();
    else if (state === "idle") startRound();
  });
  window.addEventListener("keydown", function (e) {
    if (e.code === "Space" || e.code === "Enter") { e.preventDefault(); if (state === "running") cashOut(); else if (state === "idle") startRound(); }
    if (e.code === "ArrowUp") { bet = Math.min(100, bet + 10); updateHUD(); }
    if (e.code === "ArrowDown") { bet = Math.max(10, bet - 10); updateHUD(); }
  });

  function drawDoor(cx, cy, r) {
    var pulse = 0.5 + 0.5 * Math.sin(t * 3);
    ctx.save();
    ctx.shadowColor = "rgba(255,60,180," + (0.4 + glow * 0.5) + ")"; ctx.shadowBlur = 30 + glow * 40;
    var g = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.1, cx, cy, r);
    g.addColorStop(0, "rgba(90,120,180,0.55)"); g.addColorStop(0.6, "rgba(30,45,80,0.5)"); g.addColorStop(1, "rgba(10,15,30,0.6)");
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fillStyle = g; ctx.fill();
    ctx.restore();
    for (var ring = 0; ring < 3; ring++) {
      var rr = r * (1 - ring * 0.12);
      ctx.lineWidth = 5 - ring; ctx.strokeStyle = ring % 2 ? "rgba(255,80,200,0.6)" : "rgba(120,200,255,0.7)";
      ctx.beginPath(); ctx.arc(cx, cy, rr, 0, Math.PI * 2); ctx.stroke();
      ctx.lineWidth = 1; ctx.strokeStyle = "rgba(255,255,255,0.35)";
      ctx.beginPath(); ctx.arc(cx - 1, cy - 1, rr, 0, Math.PI * 2); ctx.stroke();
    }
    for (var k = 0; k < 12; k++) {
      var a = (k / 12) * Math.PI * 2 + dialAngle * 0.15;
      ctx.beginPath(); ctx.arc(cx + Math.cos(a) * r * 0.94, cy + Math.sin(a) * r * 0.94, 2.5, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255,220,120," + (0.6 + pulse * 0.4) + ")"; ctx.fill();
    }
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(dialAngle);
    var dg = ctx.createLinearGradient(-r * 0.5, -r * 0.5, r * 0.5, r * 0.5);
    dg.addColorStop(0, "#e8f4ff"); dg.addColorStop(0.5, "#7fb0e0"); dg.addColorStop(1, "#2a4a7a");
    ctx.beginPath(); ctx.arc(0, 0, r * 0.5, 0, Math.PI * 2); ctx.fillStyle = dg; ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.8)"; ctx.lineWidth = 2; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, -r * 0.42); ctx.lineTo(0, r * 0.1); ctx.lineWidth = 4; ctx.strokeStyle = "#ff3b6b"; ctx.stroke();
    ctx.restore();
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.14, 0, Math.PI * 2);
    var cg = ctx.createRadialGradient(cx - 4, cy - 4, 1, cx, cy, r * 0.14);
    cg.addColorStop(0, "#fff"); cg.addColorStop(1, "#ff6bd6"); ctx.fillStyle = cg; ctx.fill();
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    var cx = W / 2, cy = H * 0.42, r = Math.min(W, H) * 0.28;
    ctx.save();
    if (shake > 0.1) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    drawDoor(cx, cy, r);
    if (state === "running") {
      ctx.font = "bold " + Math.floor(r * 0.7) + "px system-ui,sans-serif";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.shadowColor = "rgba(255,80,200,0.9)"; ctx.shadowBlur = 24;
      ctx.fillStyle = "#fff"; ctx.fillText("x" + mult.toFixed(2), cx, cy);
      ctx.shadowBlur = 0;
      ctx.font = "600 13px system-ui,sans-serif"; ctx.fillStyle = "rgba(180,220,255,0.9)";
      ctx.fillText(T().cash + "  ·  " + Math.floor(bet * mult) + " DAI", cx, cy + r * 0.75);
    } else if (state === "idle") {
      ctx.font = "bold 18px system-ui,sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillStyle = "rgba(255,255,255,0.95)"; ctx.shadowColor = "rgba(74,214,255,0.9)"; ctx.shadowBlur = 18;
      ctx.fillText(T().start + "  ·  " + bet + " DAI", cx, cy); ctx.shadowBlur = 0;
    }
    for (var i = particles.length - 1; i >= 0; i--) {
      var p = particles[i]; p.x += p.vx; p.y += p.vy; p.vy += 0.15; p.life -= 0.02;
      if (p.life <= 0) { particles.splice(i, 1); continue; }
      ctx.globalAlpha = p.life; ctx.fillStyle = p.col;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r * p.life, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (var j = popups.length - 1; j >= 0; j--) {
      var q = popups[j]; q.y -= 0.8; q.life -= 0.015;
      if (q.life <= 0) { popups.splice(j, 1); continue; }
      ctx.globalAlpha = q.life; ctx.font = "bold 20px system-ui,sans-serif"; ctx.textAlign = "center";
      ctx.fillStyle = q.col; ctx.shadowColor = q.col; ctx.shadowBlur = 16;
      ctx.fillText(q.txt, q.x, q.y); ctx.shadowBlur = 0;
    }
    ctx.globalAlpha = 1;
    if (bustFlash > 0) { ctx.fillStyle = "rgba(255,40,90," + (bustFlash * 0.35) + ")"; ctx.fillRect(0, 0, W, H); }
    if (cashFlash > 0) { ctx.fillStyle = "rgba(255,220,80," + (cashFlash * 0.25) + ")"; ctx.fillRect(0, 0, W, H); }
    ctx.restore();
  }

  function loop(now) {
    var dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now; t += dt;
    if (hitstop > 0) { hitstop -= dt; } else {
      if (state === "running") {
        if (graceTimer > 0) graceTimer -= dt;
        mult += 0.2 * dt;
        if (mult > 50) mult = 50;
        bustChance = 1 - (1 / (1 + 0.05 * Math.pow(mult, 1.5)));
        if (luckyNext) bustChance *= 0.7;
        if (graceTimer > 0) bustChance = 0;
        if (Math.random() < bustChance * dt * 1.6) { luckyNext = false; luckyBadge = 0; bust(); }
        if (autoTarget > 0 && mult >= autoTarget) { cashOut(); }
        dialAngle += dialSpin * dt; dialSpin *= 0.98;
        if (mult > P.bestMultiplier) P.bestMultiplier = mult;
        updateHUD();
      }
    }
    shake *= 0.9; bustFlash *= 0.94; cashFlash *= 0.94; glow *= 0.97;
    draw();
    requestAnimationFrame(loop);
  }

  resize();
  SDK.ready({ slug: SLUG });
  applyLang(lang);
  updateHUD();
  requestAnimationFrame(loop);
})();
