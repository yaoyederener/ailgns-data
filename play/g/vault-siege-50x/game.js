(function () {
  "use strict";
  var SDK = window.AIL_GAME || {
    onLang: function () {}, onSave: function () {}, save: function () {},
    ready: function () {}, score: function () {}, buyItem: function () { return Promise.resolve(false); },
    sfx: { tile: function () {}, combo: function () {}, jackpot: function () {}, heartbeat: function () {},
      shield: function () {}, boom: function () {}, powerup: function () {}, clear: function () {}, gameover: function () {} }
  };
  var SLUG = "vault-siege-50x";
  var cv = document.getElementById("cv"), ctx = cv.getContext("2d");
  var W = 360, H = 500, dpr = Math.min(window.devicePixelRatio || 1, 2);
  function resize() {
    var r = cv.getBoundingClientRect();
    W = Math.max(1, Math.floor(r.width || 360)); H = Math.max(1, Math.floor(r.height || 500));
    cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener("resize", resize);

  var PROB = [0.95, 0.85, 0.70, 0.55, 0.40];
  var MULT = [1.2, 1.5, 2.0, 3.0, 5.0];
  var BET = 10;

  var S = { bankroll: 100, lifetimeEarnings: 0, shieldCount: 0, multiplierBoost: 0, awakeningLevel: 0, best: 0, clears: 0 };
  var g = {
    phase: "idle", stage: 0, curMult: 1, bet: BET, lucky: false,
    shake: 0, hitstop: 0, t: 0, particles: [], pops: [], flash: 0, doorGlow: 0, ring: 0
  };

  function persist() { SDK.save({ bankroll: S.bankroll, lifetimeEarnings: S.lifetimeEarnings, shieldCount: S.shieldCount, multiplierBoost: S.multiplierBoost, awakeningLevel: S.awakeningLevel, best: S.best, clears: S.clears }); }
  SDK.onSave(function (d) {
    if (!d) return;
    ["bankroll","lifetimeEarnings","shieldCount","multiplierBoost","awakeningLevel","best","clears"].forEach(function (k) { if (typeof d[k] === "number") S[k] = d[k]; });
    syncHUD();
  });

  var L = {};
  var I18N = {
    zh: { sc: "余额", wave: "倍数", best: "最佳", rst: "重置", start: "开始抢劫", cash: "提现", next: "下一层", ovT: "差一点就成功了！", ovSub: "使用护盾拯救你的赌注，从失败层继续！", rev: "购买护盾 (25)", again: "再来一次", lucky: "幸运符", shield: "护盾", boost: "倍数提升" },
    hant: { sc: "餘額", wave: "倍數", best: "最佳", rst: "重置", start: "開始搶劫", cash: "提現", next: "下一層", ovT: "差一點就成功了！", ovSub: "使用護盾拯救你的賭注，從失敗層繼續！", rev: "購買護盾 (25)", again: "再來一次", lucky: "幸運符", shield: "護盾", boost: "倍數提升" },
    en: { sc: "Balance", wave: "Mult", best: "Best", rst: "Reset", start: "Start Heist", cash: "Cash Out", next: "Next Stage", ovT: "So close!", ovSub: "Use a Shield to save your bet and continue from the failed stage!", rev: "Buy Shield (25)", again: "Play Again", lucky: "Lucky Charm", shield: "Shield", boost: "Mult Boost" },
    ko: { sc: "잔액", wave: "배수", best: "최고", rst: "리셋", start: "습격 시작", cash: "현금화", next: "다음 단계", ovT: "거의 다 왔어요!", ovSub: "방패로 베팅을 구하고 실패한 단계부터 계속하세요!", rev: "방패 구매 (25)", again: "다시 하기", lucky: "행운 부적", shield: "방패", boost: "배수 부스트" },
    hi: { sc: "बैलेंस", wave: "गुणक", best: "सर्वश्रेष्ठ", rst: "रीसेट", start: "हीस्ट शुरू", cash: "कैश आउट", next: "अगला चरण", ovT: "बहुत करीब!", ovSub: "शील्ड से अपनी बाजी बचाएं और विफल चरण से जारी रखें!", rev: "शील्ड खरीदें (25)", again: "फिर खेलें", lucky: "लकी चार्म", shield: "शील्ड", boost: "मल्ट बूस्ट" }
  };
  function applyLang(lang) {
    L = I18N[lang] || I18N.en;
    var set = function (id, v) { var e = document.getElementById(id); if (e) e.textContent = v; };
    set("lbl-sc", L.sc); set("lbl-wave", L.wave); set("lbl-best", L.best); set("btn-rst", L.rst);
    set("t-0", L.lucky); set("t-1", L.shield); set("t-2", L.boost);
    set("ov-t", L.ovT); set("ov-sub", L.ovSub); set("btn-rev", L.rev); set("btn-again", L.again);
    syncHUD();
  }
  SDK.onLang(applyLang);

  function syncHUD() {
    var set = function (id, v) { var e = document.getElementById(id); if (e) e.textContent = v; };
    set("val-sc", Math.floor(S.bankroll));
    set("val-wave", g.curMult.toFixed(1) + "x");
    set("val-best", Math.floor(S.best));
  }

  function baseMult() { return 1 + S.awakeningLevel * 0.1 + S.multiplierBoost; }
  function stageMult(i) { return MULT[i] * (1 + S.awakeningLevel * 0.1 + S.multiplierBoost * 0.5); }

  function pop(x, y, txt, col) { g.pops.push({ x: x, y: y, txt: txt, col: col || "#ffe27a", life: 1, vy: -1.2 }); }
  function burst(x, y, n, col) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, sp = 1 + Math.random() * 4;
      g.particles.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 1, life: 1, col: col || "#ffd24a", r: 1 + Math.random() * 2.5 });
    }
  }

  function startHeist() {
    if (g.phase === "run") return;
    if (S.bankroll < BET) { S.bankroll += 50; persist(); }
    S.bankroll -= BET; g.bet = BET; g.stage = 0; g.curMult = 1; g.phase = "run"; g.lucky = false;
    g.doorGlow = 1; SDK.sfx.tile(); syncHUD();
  }

  function attemptStage() {
    if (g.phase !== "run") return;
    var i = g.stage;
    var p = PROB[i] + (g.lucky ? 0.10 : 0);
    g.lucky = false;
    if (Math.random() < p) {
      g.stage++; g.curMult *= stageMult(i);
      g.hitstop = 0.08; g.shake = 6; g.flash = 0.5; g.doorGlow = 1;
      SDK.sfx.combo(g.stage);
      pop(W / 2, H * 0.42, "+" + stageMult(i).toFixed(1) + "x", "#7dffb0");
      burst(W / 2, H * 0.5, 18, "#7dffb0");
      if (g.stage >= 5) cashOut(true);
      syncHUD();
    } else {
      fail();
    }
  }

  function cashOut(auto) {
    if (g.phase !== "run") return;
    var win = Math.round(g.bet * g.curMult);
    S.bankroll += win; S.lifetimeEarnings += win; S.clears++;
    if (g.curMult > S.best) S.best = g.curMult;
    S.awakeningLevel = Math.min(20, Math.floor(S.clears / 3));
    g.phase = "idle"; g.flash = 1; g.shake = 10;
    SDK.sfx.jackpot(); SDK.score(Math.round(g.curMult * 100), false);
    pop(W / 2, H * 0.4, "+" + win, "#ffe27a");
    burst(W / 2, H * 0.5, 40, "#ffd24a");
    persist(); syncHUD();
  }

  function fail() {
    g.phase = "fail"; g.shake = 14; SDK.sfx.boom();
    burst(W / 2, H * 0.5, 26, "#ff5a6e");
    if (S.shieldCount > 0) { showOverlay(); } else { showOverlay(); }
  }

  function showOverlay() {
    var ov = document.getElementById("ov");
    if (ov) ov.hidden = false;
    var sc = document.getElementById("ov-sc");
    if (sc) sc.textContent = Math.floor(S.bankroll) + " · " + g.curMult.toFixed(1) + "x";
    SDK.sfx.heartbeat();
  }
  function hideOverlay() { var ov = document.getElementById("ov"); if (ov) ov.hidden = true; }

  function useShield() {
    if (S.shieldCount > 0) {
      S.shieldCount--; g.phase = "run"; hideOverlay(); SDK.sfx.shield();
      pop(W / 2, H * 0.45, "SHIELD!", "#7dd3ff"); persist(); syncHUD();
    } else {
      SDK.buyItem("item2", 25, { zh: "护盾", hant: "護盾", en: "Shield", ko: "방패", hi: "शील्ड" }).then(function (ok) {
        if (ok) { S.shieldCount++; g.phase = "run"; hideOverlay(); SDK.sfx.shield(); pop(W / 2, H * 0.45, "SHIELD!", "#7dd3ff"); persist(); syncHUD(); }
      });
    }
  }

  function reset() {
    S = { bankroll: 100, lifetimeEarnings: 0, shieldCount: 0, multiplierBoost: 0, awakeningLevel: 0, best: 0, clears: 0 };
    g.phase = "idle"; g.curMult = 1; g.stage = 0; hideOverlay(); persist(); syncHUD();
  }

  function buy(id, cost, name) {
    SDK.buyItem(id, cost, name).then(function (ok) {
      if (!ok) return;
      SDK.sfx.powerup();
      if (id === "item1") { g.lucky = true; pop(W / 2, H * 0.55, "LUCKY +10%", "#ffe27a"); }
      else if (id === "item2") { S.shieldCount++; pop(W / 2, H * 0.55, "SHIELD +1", "#7dd3ff"); }
      else if (id === "item3") { S.multiplierBoost = Math.min(5, S.multiplierBoost + 0.5); pop(W / 2, H * 0.55, "MULT +0.5x", "#c78bff"); }
      persist(); syncHUD();
    });
  }

  function wire() {
    var b0 = document.getElementById("it-0"), b1 = document.getElementById("it-1"), b2 = document.getElementById("it-2");
    if (b0) b0.addEventListener("click", function () { buy("item1", 15, { zh: "幸运符", hant: "幸運符", en: "Lucky Charm", ko: "행운의 부적", hi: "लकी चार्म" }); });
    if (b1) b1.addEventListener("click", function () { buy("item2", 25, { zh: "护盾", hant: "護盾", en: "Shield", ko: "방패", hi: "शील्ड" }); });
    if (b2) b2.addEventListener("click", function () { buy("item3", 40, { zh: "倍数提升", hant: "倍數提升", en: "Multiplier Boost", ko: "배수 부스트", hi: "मल्टीप्लायर बूस्ट" }); });
    var rev = document.getElementById("btn-rev"); if (rev) rev.addEventListener("click", useShield);
    var ag = document.getElementById("btn-again"); if (ag) ag.addEventListener("click", function () { hideOverlay(); g.phase = "idle"; g.curMult = 1; g.stage = 0; syncHUD(); });
    var rst = document.getElementById("btn-rst"); if (rst) rst.addEventListener("click", reset);
  }

  cv.addEventListener("pointerdown", function (e) {
    var r = cv.getBoundingClientRect();
    var x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    if (g.phase === "idle") { startHeist(); return; }
    if (g.phase === "run") {
      if (y > 0.78) cashOut(false); else attemptStage();
    }
  });
  window.addEventListener("keydown", function (e) {
    if (e.key === " " || e.key === "Enter") { e.preventDefault(); if (g.phase === "idle") startHeist(); else if (g.phase === "run") attemptStage(); }
    if (e.key === "c" || e.key === "C") cashOut(false);
  });

  function roundRect(x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  function drawDoor(cx, cy, rad) {
    var glow = g.doorGlow;
    ctx.save();
    var grd = ctx.createRadialGradient(cx, cy, rad * 0.2, cx, cy, rad * 1.6);
    grd.addColorStop(0, "rgba(120,180,255," + (0.35 + glow * 0.4) + ")");
    grd.addColorStop(1, "rgba(80,60,200,0)");
    ctx.fillStyle = grd; ctx.beginPath(); ctx.arc(cx, cy, rad * 1.6, 0, Math.PI * 2); ctx.fill();
    var ring = ctx.createLinearGradient(cx - rad, cy - rad, cx + rad, cy + rad);
    ring.addColorStop(0, "#e8eef8"); ring.addColorStop(0.5, "#8fa3c4"); ring.addColorStop(1, "#4a5a78");
    ctx.fillStyle = ring; ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.fill();
    var inner = ctx.createRadialGradient(cx - rad * 0.3, cy - rad * 0.3, rad * 0.1, cx, cy, rad * 0.85);
    inner.addColorStop(0, "#3a4a68"); inner.addColorStop(1, "#141c2e");
    ctx.fillStyle = inner; ctx.beginPath(); ctx.arc(cx, cy, rad * 0.82, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "rgba(160,200,255," + (0.5 + glow * 0.5) + ")"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(cx, cy, rad * 0.82, 0, Math.PI * 2); ctx.stroke();
    var n = 5;
    for (var i = 0; i < n; i++) {
      var a = -Math.PI / 2 + i * (Math.PI * 2 / n);
      var px = cx + Math.cos(a) * rad * 0.55, py = cy + Math.sin(a) * rad * 0.55;
      var done = i < g.stage;
      ctx.fillStyle = done ? "#7dffb0" : "rgba(120,150,200,0.5)";
      ctx.beginPath(); ctx.arc(px, py, rad * 0.11, 0, Math.PI * 2); ctx.fill();
      if (done) { ctx.fillStyle = "rgba(125,255,176,0.4)"; ctx.beginPath(); ctx.arc(px, py, rad * 0.18, 0, Math.PI * 2); ctx.fill(); }
    }
    ctx.fillStyle = "#c9d6ee"; ctx.beginPath(); ctx.arc(cx, cy, rad * 0.16, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#5a6a88"; ctx.beginPath(); ctx.arc(cx, cy, rad * 0.09, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  function drawButton(x, y, w, h, label, col, active) {
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.5)"; ctx.shadowBlur = 12; ctx.shadowOffsetY = 4;
    var grd = ctx.createLinearGradient(x, y, x, y + h);
    grd.addColorStop(0, col[0]); grd.addColorStop(1, col[1]);
    ctx.fillStyle = grd; roundRect(x, y, w, h, 14); ctx.fill();
    ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    ctx.strokeStyle = "rgba(255,255,255,0.35)"; ctx.lineWidth = 1.5; roundRect(x + 1, y + 1, w - 2, h - 2, 13); ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,0.18)"; roundRect(x + 6, y + 4, w - 12, h * 0.4, 10); ctx.fill();
    ctx.fillStyle = "#fff"; ctx.font = "bold 16px system-ui,sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(label, x + w / 2, y + h / 2 + 1);
    ctx.restore();
  }

  function render() {
    ctx.clearRect(0, 0, W, H);
    var cx = W / 2, cy = H * 0.42, rad = Math.min(W, H) * 0.26;
    ctx.save();
    if (g.shake > 0) { ctx.translate((Math.random() - 0.5) * g.shake, (Math.random() - 0.5) * g.shake); }
    drawDoor(cx, cy, rad);
    if (g.phase === "run") {
      var bw = W * 0.7, bh = 54, bx = (W - bw) / 2, by = H * 0.8;
      drawButton(bx, by, bw, bh, L.cash + " " + Math.round(g.bet * g.curMult), ["#3ddc84", "#1a9e5a"], true);
      ctx.fillStyle = "rgba(255,255,255,0.85)"; ctx.font = "bold 13px system-ui,sans-serif"; ctx.textAlign = "center";
      ctx.fillText("TAP VAULT · " + L.next, cx, H * 0.74);
    } else if (g.phase === "idle") {
      var bw2 = W * 0.7, bh2 = 54, bx2 = (W - bw2) / 2, by2 = H * 0.8;
      drawButton(bx2, by2, bw2, bh2, L.start, ["#ffb347", "#e07b1a"], true);
    }
    g.particles.forEach(function (p) {
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.col; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
    });
    ctx.globalAlpha = 1;
    g.pops.forEach(function (p) {
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.col; ctx.font = "bold 22px system-ui,sans-serif"; ctx.textAlign = "center";
      ctx.fillText(p.txt, p.x, p.y);
    });
    ctx.globalAlpha = 1;
    if (g.flash > 0) { ctx.fillStyle = "rgba(255,255,255," + (g.flash * 0.3) + ")"; ctx.fillRect(0, 0, W, H); }
    ctx.restore();
  }

  var last = 0;
  function loop(ts) {
    var dt = Math.min(0.05, (ts - last) / 1000 || 0.016); last = ts;
    if (g.hitstop > 0) { g.hitstop -= dt; } else { g.t += dt; }
    g.shake *= 0.88; g.flash *= 0.9; g.doorGlow *= 0.94;
    g.particles.forEach(function (p) { p.x += p.vx; p.y += p.vy; p.vy += 0.15; p.life -= dt * 1.6; });
    g.particles = g.particles.filter(function (p) { return p.life > 0; });
    g.pops.forEach(function (p) { p.y += p.vy; p.life -= dt * 1.1; });
    g.pops = g.pops.filter(function (p) { return p.life > 0; });
    render();
    requestAnimationFrame(loop);
  }

  resize(); wire(); applyLang("en"); syncHUD();
  SDK.ready({ slug: SLUG });
  requestAnimationFrame(loop);
})();
