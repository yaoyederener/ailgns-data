(function () {
  "use strict";
  var SDK = window.AIL_GAME || {
    ready: function () {}, onLang: function () {}, onSave: function () {}, save: function () {},
    score: function () {}, buyItem: function () { return Promise.resolve(false); },
    sfx: { tile: function () {}, combo: function () {}, jackpot: function () {}, heartbeat: function () {},
      shield: function () {}, boom: function () {}, powerup: function () {}, clear: function () {}, gameover: function () {} }
  };

  var cv = document.getElementById("cv");
  var ctx = cv.getContext("2d");
  var W = 360, H = 500, dpr = Math.min(window.devicePixelRatio || 1, 2);

  function resize() {
    var r = cv.getBoundingClientRect();
    W = Math.max(240, r.width || 360);
    H = Math.max(320, r.height || 500);
    cv.width = Math.floor(W * dpr);
    cv.height = Math.floor(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener("resize", resize);

  // ---- State ----
  var SEGS = [
    { m: 1.2, c: "#39d0ff" }, { m: 1.5, c: "#4be0a0" }, { m: 2, c: "#7cf05a" },
    { m: 3, c: "#ffd23f" }, { m: 5, c: "#ff9a3c" }, { m: 10, c: "#ff5fa2" },
    { m: 25, c: "#c46bff" }, { m: 50, c: "#ff4d6d" }, { m: 0, c: "#5a2a3a", bust: true }
  ];
  var N = SEGS.length;
  var state = {
    bankroll: 100, lifetime: 0, shields: 0, multLevel: 0, totalSpins: 0, best: 0,
    stake: 10, pot: 0, chain: 0, angle: 0, vel: 0, spinning: false, landed: false,
    lucky: false, boost: 0, shake: 0, hitstop: 0, t: 0, pointer: -1, bustFlash: 0
  };
  var parts = [], pops = [];
  var lang = "en";
  var L = {};

  var I18N = {
    zh: { sc: "金币", wave: "倍数", best: "最佳", spin: "旋转", cash: "兑现", bust: "爆仓！", almost: "差一点！用护盾保住你的金币？", revive: "购买护盾", again: "再来一局", saved: "已保存", stake: "下注", lucky: "幸运", boost: "加成", shield: "护盾" },
    hant: { sc: "金幣", wave: "倍數", best: "最佳", spin: "旋轉", cash: "兌現", bust: "爆倉！", almost: "差一點！用護盾保住你的金幣？", revive: "購買護盾", again: "再來一局", saved: "已保存", stake: "下注", lucky: "幸運", boost: "加成", shield: "護盾" },
    en: { sc: "Coins", wave: "Mult", best: "Best", spin: "SPIN", cash: "CASH OUT", bust: "BUST!", almost: "Almost had it! Use a Shield to save your winnings?", revive: "Buy Shield", again: "Play Again", saved: "Saved", stake: "Stake", lucky: "Lucky", boost: "Boost", shield: "Shield" },
    ko: { sc: "코인", wave: "배수", best: "최고", spin: "스핀", cash: "현금화", bust: "파산!", almost: "아깝다! 보호막으로 상금을 지키세요?", revive: "보호막 구매", again: "다시 하기", saved: "저장됨", stake: "베팅", lucky: "행운", boost: "부스트", shield: "보호막" },
    hi: { sc: "सिक्के", wave: "गुणक", best: "सर्वश्रेष्ठ", spin: "स्पिन", cash: "कैश आउट", bust: "दिवालिया!", almost: "लगभग हो गया! शील्ड से जीत बचाएं?", revive: "शील्ड खरीदें", again: "फिर खेलें", saved: "सहेजा", stake: "दांव", lucky: "लकी", boost: "बूस्ट", shield: "शील्ड" }
  };

  function applyLang(l) {
    lang = I18N[l] ? l : "en";
    L = I18N[lang];
    setText("lbl-sc", L.sc); setText("lbl-wave", L.wave); setText("lbl-best", L.best);
    setText("t-0", L.lucky); setText("t-1", L.boost); setText("t-2", L.shield);
    setText("ov-t", L.bust); setText("btn-rev", L.revive); setText("btn-again", L.again);
    setText("ov-sub", L.almost);
    render();
  }
  function setText(id, v) { var e = document.getElementById(id); if (e) e.textContent = v; }

  function persist() {
    SDK.save({
      bankroll: Math.round(state.bankroll), lifetimeEarnings: Math.round(state.lifetime),
      shieldCount: state.shields, multiplierLevel: state.multLevel, totalSpins: state.totalSpins,
      best: state.best
    });
  }

  function loadSave(d) {
    if (!d) return;
    if (typeof d.bankroll === "number") state.bankroll = d.bankroll;
    if (typeof d.lifetimeEarnings === "number") state.lifetime = d.lifetimeEarnings;
    if (typeof d.shieldCount === "number") state.shields = Math.min(3, d.shieldCount);
    if (typeof d.multiplierLevel === "number") state.multLevel = d.multiplierLevel;
    if (typeof d.totalSpins === "number") state.totalSpins = d.totalSpins;
    if (typeof d.best === "number") state.best = d.best;
  }

  // ---- HUD ----
  function render() {
    setText("val-sc", Math.round(state.bankroll));
    setText("val-wave", (state.pot > 0 ? state.pot.toFixed(1) : (1 + state.multLevel).toFixed(1)) + "x");
    setText("val-best", Math.round(state.best));
    var b0 = document.getElementById("it-0"), b1 = document.getElementById("it-1"), b2 = document.getElementById("it-2");
    if (b2) b2.setAttribute("data-badge", state.shields);
  }

  // ---- Particles ----
  function burst(x, y, color, n, spd) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, s = (0.5 + Math.random()) * (spd || 4);
      parts.push({ x: x, y: y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 1, life: 1, c: color, r: 1.5 + Math.random() * 3 });
    }
  }
  function popup(x, y, txt, color) { pops.push({ x: x, y: y, txt: txt, c: color, life: 1 }); }

  // ---- Spin logic ----
  function segAngle(i) { return (i / N) * Math.PI * 2; }
  function currentSeg() {
    var a = ((-Math.PI / 2 - state.angle) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
    return Math.floor(a / (Math.PI * 2) * N) % N;
  }

  function startSpin() {
    if (state.spinning) return;
    if (state.pot <= 0) {
      if (state.bankroll < state.stake) { state.stake = Math.max(1, Math.floor(state.bankroll)); }
      if (state.bankroll < 1) { gameOver(); return; }
      state.bankroll -= state.stake;
      state.pot = state.stake;
      state.chain = 0;
    }
    state.spinning = true; state.landed = false;
    state.vel = 0.42 + Math.random() * 0.12;
    state.totalSpins++;
    if (state.totalSpins % 10 === 0) { state.multLevel += 0.1; popup(W / 2, H * 0.3, "+0.1x BASE", "#7cf05a"); }
    SDK.sfx.tile();
    render();
  }

  function land() {
    state.spinning = false; state.landed = true;
    var idx = currentSeg();
    state.pointer = idx;
    var seg = SEGS[idx];
    var cx = W / 2, cy = H * 0.46;
    if (seg.bust) {
      if (state.lucky) {
        state.lucky = false;
        popup(cx, cy, "LUCKY!", "#39d0ff");
        SDK.sfx.shield();
        state.hitstop = 8; state.shake = 6;
        burst(cx, cy, "#39d0ff", 30, 6);
        // treat as safe: keep pot, allow respin
        state.landed = false;
        return;
      }
      if (state.shields > 0) {
        state.shields--; state.bustFlash = 1; state.shake = 14; state.hitstop = 10;
        SDK.sfx.shield(); SDK.sfx.boom();
        popup(cx, cy, "SHIELD!", "#39d0ff");
        burst(cx, cy, "#39d0ff", 40, 7);
        // save pot, allow continue
        state.landed = false;
        persist(); render();
        return;
      }
      // BUST
      state.shake = 20; state.hitstop = 12; state.bustFlash = 1;
      SDK.sfx.boom(); SDK.sfx.gameover();
      burst(cx, cy, "#ff4d6d", 50, 8);
      state.pot = 0; state.chain = 0;
      gameOver();
      return;
    }
    // win segment
    var mult = seg.m + state.multLevel + state.boost;
    state.boost = 0;
    state.pot = state.pot * (mult / (state.chain > 0 ? 1 : 1));
    // Actually: pot grows by multiplier relative to stake chain
    state.pot = (state.pot / (state.chain > 0 ? 1 : 1));
    // simpler: pot = stake * product of multipliers
    state.chain++;
    state.pot = state.stake * Math.pow(mult, 1) * (state.chain > 1 ? 1 : 1);
    // recompute cleanly:
    if (!state._acc) state._acc = 1;
    state._acc *= mult;
    state.pot = state.stake * state._acc;
    state.hitstop = 6; state.shake = 5;
    SDK.sfx.combo(state.chain);
    if (mult >= 10) SDK.sfx.jackpot();
    burst(cx, cy, seg.c, 24 + Math.min(30, mult * 2), 5);
    popup(cx, cy - 20, mult.toFixed(1) + "x", seg.c);
    if (state.pot > state.best) state.best = state.pot;
    render();
  }

  function cashOut() {
    if (state.pot <= 0 || state.spinning) return;
    state.bankroll += state.pot;
    state.lifetime += state.pot;
    if (state.pot > state.best) state.best = state.pot;
    SDK.score(Math.round(state.pot), false);
    SDK.sfx.clear();
    burst(W / 2, H * 0.46, "#ffd23f", 40, 7);
    popup(W / 2, H * 0.4, "+" + Math.round(state.pot), "#ffd23f");
    state.pot = 0; state.chain = 0; state._acc = 1; state.landed = false;
    persist(); render();
  }

  function gameOver() {
    var ov = document.getElementById("ov");
    if (ov) ov.hidden = false;
    setText("ov-sc", Math.round(state.bankroll));
    SDK.score(Math.round(state.bankroll), true);
    persist();
  }

  function revive() {
    SDK.buyItem("item3", 40, {
      zh: "护盾", hant: "護盾", en: "Shield", ko: "보호막", hi: "शील्ड"
    }).then(function (ok) {
      if (ok) {
        state.shields = Math.min(3, state.shields + 1);
        state.bankroll += 50;
        SDK.sfx.powerup();
        var ov = document.getElementById("ov"); if (ov) ov.hidden = true;
        persist(); render();
      }
    });
  }

  function reset() {
    state.bankroll = 100; state.pot = 0; state.chain = 0; state._acc = 1;
    state.landed = false; state.spinning = false; state.boost = 0; state.lucky = false;
    var ov = document.getElementById("ov"); if (ov) ov.hidden = true;
    persist(); render();
  }

  // ---- Power-ups ----
  function buyPower(id, cost, key) {
    SDK.buyItem(id, cost, {
      zh: I18N.zh[key], hant: I18N.hant[key], en: I18N.en[key], ko: I18N.ko[key], hi: I18N.hi[key]
    }).then(function (ok) {
      if (!ok) return;
      if (id === "item1") { state.lucky = true; popup(W / 2, H * 0.3, "LUCKY SPIN", "#39d0ff"); }
      if (id === "item2") { state.boost += 1; popup(W / 2, H * 0.3, "+1x BOOST", "#ffd23f"); }
      if (id === "item3") { state.shields = Math.min(3, state.shields + 1); popup(W / 2, H * 0.3, "SHIELD +1", "#39d0ff"); }
      SDK.sfx.powerup();
      burst(W / 2, H * 0.3, "#7cf05a", 20, 5);
      persist(); render();
    });
  }

  // ---- Input ----
  function onTap(e) {
    if (e) e.preventDefault();
    if (state.spinning) return;
    var cx = W / 2, cy = H * 0.46;
    var rect = cv.getBoundingClientRect();
    var px = (e && e.clientX != null) ? e.clientX - rect.left : cx;
    var py = (e && e.clientY != null) ? e.clientY - rect.top : cy;
    var d = Math.hypot(px - cx, py - cy);
    if (state.pot > 0 && state.landed) {
      // tap lower area = cash out, upper = spin
      if (py > H * 0.72) { cashOut(); return; }
      startSpin(); return;
    }
    if (d < Math.min(W, H) * 0.42) startSpin();
    else if (state.pot > 0) cashOut();
  }
  cv.addEventListener("pointerdown", onTap);
  window.addEventListener("keydown", function (e) {
    if (e.key === " " || e.key === "Enter") { e.preventDefault(); if (state.pot > 0 && state.landed) cashOut(); else startSpin(); }
    if (e.key === "c" || e.key === "C") cashOut();
  });

  // ---- Draw helpers ----
  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawDial(cx, cy, R) {
    // outer glow ring
    var g = ctx.createRadialGradient(cx, cy, R * 0.7, cx, cy, R * 1.25);
    g.addColorStop(0, "rgba(120,80,255,0.35)");
    g.addColorStop(1, "rgba(120,80,255,0)");
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(cx, cy, R * 1.25, 0, Math.PI * 2); ctx.fill();

    // segments
    for (var i = 0; i < N; i++) {
      var a0 = state.angle + segAngle(i), a1 = state.angle + segAngle(i + 1);
      var seg = SEGS[i];
      var mid = (a0 + a1) / 2;
      var grad = ctx.createRadialGradient(cx + Math.cos(mid) * R * 0.3, cy + Math.sin(mid) * R * 0.3, R * 0.1, cx, cy, R);
      grad.addColorStop(0, seg.c);
      grad.addColorStop(1, shade(seg.c, -0.45));
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, R, a0, a1);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.strokeStyle = "rgba(0,0,0,0.35)";
      ctx.lineWidth = 2;
      ctx.stroke();
      // label
      ctx.save();
      ctx.translate(cx + Math.cos(mid) * R * 0.72, cy + Math.sin(mid) * R * 0.72);
      ctx.rotate(mid + Math.PI / 2);
      ctx.fillStyle = seg.bust ? "#ffb0c0" : "#0a0a14";
      ctx.font = "bold " + Math.max(10, R * 0.13) + "px system-ui,sans-serif";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(seg.bust ? "BUST" : seg.m + "x", 0, 0);
      ctx.restore();
    }
    // bevel ring
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.lineWidth = 8; ctx.strokeStyle = "rgba(255,255,255,0.18)"; ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, R + 4, 0, Math.PI * 2);
    ctx.lineWidth = 3; ctx.strokeStyle = "rgba(120,220,255,0.5)"; ctx.stroke();

    // hub
    var hg = ctx.createRadialGradient(cx - R * 0.1, cy - R * 0.1, 2, cx, cy, R * 0.28);
    hg.addColorStop(0, "#e8f6ff"); hg.addColorStop(0.5, "#7aa8d8"); hg.addColorStop(1, "#1a2a44");
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.28, 0, Math.PI * 2); ctx.fillStyle = hg; ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.6)"; ctx.lineWidth = 2; ctx.stroke();
    // core glow
    var cg = ctx.createRadialGradient(cx, cy, 1, cx, cy, R * 0.18);
    cg.addColorStop(0, "rgba(120,255,180,0.9)"); cg.addColorStop(1, "rgba(120,255,180,0)");
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.18, 0, Math.PI * 2); ctx.fillStyle = cg; ctx.fill();

    // pointer
    var pa = -Math.PI / 2;
    ctx.save();
    ctx.translate(cx + Math.cos(pa) * (R + 2), cy + Math.sin(pa) * (R + 2));
    ctx.rotate(pa + Math.PI / 2);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-10, -18); ctx.lineTo(10, -18); ctx.closePath();
    ctx.fillStyle = "#ffd23f"; ctx.shadowColor = "#ffd23f"; ctx.shadowBlur = 12; ctx.fill();
    ctx.shadowBlur = 0;
    ctx.restore();
  }

  function shade(hex, amt) {
    var n = parseInt(hex.slice(1), 16);
    var r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    r = Math.max(0, Math.min(255, r + amt * 255));
    g = Math.max(0, Math.min(255, g + amt * 255));
    b = Math.max(0, Math.min(255, b + amt * 255));
    return "rgb(" + (r | 0) + "," + (g | 0) + "," + (b | 0) + ")";
  }

  function drawPot(cx, cy) {
    if (state.pot <= 0) return;
    ctx.save();
    ctx.textAlign = "center";
    ctx.font = "bold 26px system-ui,sans-serif";
    ctx.fillStyle = "#ffd23f";
    ctx.shadowColor = "#ffd23f"; ctx.shadowBlur = 16;
    ctx.fillText(Math.round(state.pot) + " " + L.sc, cx, cy + 8);
    ctx.shadowBlur = 0;
    ctx.font = "bold 13px system-ui,sans-serif";
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.fillText(state.landed ? L.cash : L.spin, cx, cy + 30);
    ctx.restore();
  }

  // ---- Loop ----
  var last = 0;
  function loop(ts) {
    var dt = Math.min(32, ts - last || 16); last = ts;
    state.t += dt;
    if (state.hitstop > 0) { state.hitstop -= dt / 16; }
    else {
      if (state.spinning) {
        state.angle += state.vel * (dt / 16);
        state.vel *= 0.985;
        if (state.vel < 0.02) { state.vel = 0; land(); }
      }
    }
    if (state.shake > 0) state.shake *= 0.9;
    if (state.bustFlash > 0) state.bustFlash -= dt / 400;

    // particles
    for (var i = parts.length - 1; i >= 0; i--) {
      var p = parts[i];
      p.x += p.vx; p.y += p.vy; p.vy += 0.15; p.vx *= 0.98; p.life -= 0.02;
      if (p.life <= 0) parts.splice(i, 1);
    }
    for (var j = pops.length - 1; j >= 0; j--) {
      var q = pops[j]; q.y -= 0.8; q.life -= 0.015;
      if (q.life <= 0) pops.splice(j, 1);
    }

    ctx.clearRect(0, 0, W, H);
    var sx = (Math.random() - 0.5) * state.shake, sy = (Math.random() - 0.5) * state.shake;
    ctx.save(); ctx.translate(sx, sy);

    var cx = W / 2, cy = H * 0.46, R = Math.min(W, H) * 0.34;
    drawDial(cx, cy, R);
    drawPot(cx, cy);

    // particles
    for (var k = 0; k < parts.length; k++) {
      var pp = parts[k];
      ctx.globalAlpha = Math.max(0, pp.life);
      ctx.fillStyle = pp.c;
      ctx.beginPath(); ctx.arc(pp.x, pp.y, pp.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;

    // popups
    for (var m = 0; m < pops.length; m++) {
      var po = pops[m];
      ctx.globalAlpha = Math.max(0, po.life);
      ctx.fillStyle = po.c;
      ctx.font = "bold 20px system-ui,sans-serif";
      ctx.textAlign = "center";
      ctx.shadowColor = po.c; ctx.shadowBlur = 12;
      ctx.fillText(po.txt, po.x, po.y);
      ctx.shadowBlur = 0;
    }
    ctx.globalAlpha = 1;

    // bust flash
    if (state.bustFlash > 0) {
      ctx.fillStyle = "rgba(255,60,90," + (state.bustFlash * 0.25) + ")";
      ctx.fillRect(0, 0, W, H);
    }

    // shield indicator
    if (state.shields > 0) {
      ctx.save();
      ctx.font = "bold 14px system-ui,sans-serif";
      ctx.fillStyle = "#39d0ff";
      ctx.textAlign = "left";
      ctx.fillText("🛡 " + state.shields, 14, H - 16);
      ctx.restore();
    }

    ctx.restore();
    requestAnimationFrame(loop);
  }

  // ---- Wire buttons ----
  function wire() {
    var b0 = document.getElementById("it-0"), b1 = document.getElementById("it-1"), b2 = document.getElementById("it-2");
    if (b0) b0.addEventListener("click", function () { buyPower("item1", 15, "lucky"); });
    if (b1) b1.addEventListener("click", function () { buyPower("item2", 25, "boost"); });
    if (b2) b2.addEventListener("click", function () { buyPower("item3", 40, "shield"); });
    var br = document.getElementById("btn-rev"); if (br) br.addEventListener("click", revive);
    var ba = document.getElementById("btn-again"); if (ba) ba.addEventListener("click", reset);
    var rst = document.getElementById("btn-rst"); if (rst) rst.addEventListener("click", reset);
  }

  // ---- Init ----
  function init() {
    resize();
    wire();
    SDK.onLang(applyLang);
    SDK.onSave(function (d) { loadSave(d); render(); });
    SDK.ready({ slug: "neon-vault-heist" });
    applyLang("en");
    render();
    requestAnimationFrame(loop);
  }
  init();
})();
