(function () {
  "use strict";
  var SDK = window.AIL_GAME || {
    onLang: function () {}, onSave: function () {}, save: function () {},
    ready: function () {}, score: function () {},
    buyItem: function () { return Promise.resolve(false); },
    sfx: { tile: function () {}, combo: function () {}, jackpot: function () {},
      heartbeat: function () {}, shield: function () {}, boom: function () {},
      powerup: function () {}, clear: function () {}, gameover: function () {} }
  };
  var SLUG = "emberforge-vault-50x";
  var cv = document.getElementById("cv"), ctx = cv.getContext("2d");
  var W = 360, H = 500, dpr = 1;
  var $ = function (id) { return document.getElementById(id); };
  var elSc = $("val-sc"), elWave = $("val-wave"), elBest = $("val-best");
  var elLblSc = $("lbl-sc"), elLblWave = $("lbl-wave"), elLblBest = $("lbl-best");
  var btnRst = $("btn-rst"), ov = $("ov"), ovT = $("ov-t"), ovSc = $("ov-sc"),
    ovSub = $("ov-sub"), btnRev = $("btn-rev"), btnAgain = $("btn-again");
  var itBtns = [$("it-0"), $("it-1"), $("it-2")], itTxt = [$("t-0"), $("t-1"), $("t-2")];

  var LANG = "en";
  var I18N = {
    zh: { sc: "余额", wave: "锻造", best: "最佳", rst: "重置", heat: "点火", cash: "兑现",
      bust: "核心过热！", near: "你的 {x} 倍差一点就成功了！", rev: "护盾救援", again: "再来一局",
      sub: "花费 1 护盾以 90% 倍率复活", noShield: "购买护盾救援", heatOn: "熔炉燃烧中…",
      items: ["余烬护盾", "热能涌动", "凤凰核心"], cleared: "已兑现 {x} 倍！", forgeUp: "锻造升级！",
      danger: "危险", immune: "免疫", phoenixUsed: "凤凰已用", soClose: "就差一点！",
      preview: "兑现可得", idle: "点火开始", needRun: "需先点火" },
    hant: { sc: "餘額", wave: "鍛造", best: "最佳", rst: "重置", heat: "點火", cash: "兌現",
      bust: "核心過熱！", near: "你的 {x} 倍差一點就成功了！", rev: "護盾救援", again: "再來一局",
      sub: "花費 1 護盾以 90% 倍率復活", noShield: "購買護盾救援", heatOn: "熔爐燃燒中…",
      items: ["餘燼護盾", "熱能湧動", "鳳凰核心"], cleared: "已兌現 {x} 倍！", forgeUp: "鍛造升級！",
      danger: "危險", immune: "免疫", phoenixUsed: "鳳凰已用", soClose: "就差一點！",
      preview: "兌現可得", idle: "點火開始", needRun: "需先點火" },
    en: { sc: "BANKROLL", wave: "FORGE", best: "BEST", rst: "RESET", heat: "HEAT", cash: "CASH OUT",
      bust: "CORE OVERHEATED", near: "Your {x}x was SO close!", rev: "SHIELD RESCUE", again: "PLAY AGAIN",
      sub: "Spend 1 shield to revive at 90% value", noShield: "BUY SHIELD RESCUE", heatOn: "FORGE BURNING…",
      items: ["Ember Shield", "Heat Surge", "Phoenix Core"], cleared: "CASHED {x}x!", forgeUp: "FORGE UP!",
      danger: "DANGER", immune: "IMMUNE", phoenixUsed: "PHOENIX USED", soClose: "SO CLOSE!",
      preview: "CASH OUT FOR", idle: "IGNITE TO START", needRun: "IGNITE FIRST" },
    ko: { sc: "잔고", wave: "포지", best: "최고", rst: "리셋", heat: "점화", cash: "캐시아웃",
      bust: "코어 과열!", near: "{x}배에서 아까웠어요!", rev: "실드 구조", again: "다시 하기",
      sub: "실드 1개로 90% 배수 부활", noShield: "실드 구조 구매", heatOn: "용광로 연소 중…",
      items: ["엠버 실드", "히트 서지", "피닉스 코어"], cleared: "{x}배 캐시아웃!", forgeUp: "포지 업!",
      danger: "위험", immune: "면역", phoenixUsed: "피닉스 사용됨", soClose: "아까워!",
      preview: "캐시아웃 금액", idle: "점화로 시작", needRun: "먼저 점화" },
    hi: { sc: "बैंकरोल", wave: "फोर्ज", best: "सर्वश्रेष्ठ", rst: "रीसेट", heat: "हीट", cash: "कैश आउट",
      bust: "कोर ओवरहीट!", near: "आपका {x}x बहुत करीब था!", rev: "शील्ड रेस्क्यू", again: "फिर खेलें",
      sub: "90% मूल्य पर जीवित करने के लिए 1 शील्ड खर्च करें", noShield: "शील्ड रेस्क्यू खरीदें", heatOn: "भट्टी जल रही है…",
      items: ["एम्बर शील्ड", "हीट सर्ज", "फीनिक्स कोर"], cleared: "{x}x कैश!", forgeUp: "फोर्ज अप!",
      danger: "खतरा", immune: "इम्यून", phoenixUsed: "फीनिक्स उपयोग", soClose: "बहुत करीब!",
      preview: "कैश आउट राशि", idle: "शुरू करने के लिए जलाएं", needRun: "पहले जलाएं" }
  };
  function T() { return I18N[LANG] || I18N.en; }

  var S = { bankroll: 100, lifetimeClears: 0, forgeLevel: 0, heatBonus: 1, shieldCount: 1,
    bestMultiplier: 1, totalWagered: 0, awakeningTier: 0 };
  var STAKE = 10;
  var st = { phase: "idle", mult: 1, heat: 0, bustP: 0.006, shake: 0, hitstop: 0,
    surgeT: 0, immuneT: 0, bustedMult: 0, t: 0, flash: 0, beat: 0, beatRate: 1,
    pressHeat: 0, pressCash: 0, slowmo: 0, needle: 0, runeRot: 0 };
  var parts = [], pops = [], embers = [], coins = [];

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function fmt(n) { return n >= 1000 ? (n / 1000).toFixed(1) + "k" : Math.floor(n).toString(); }
  function forgeBonus() { return 1 + 0.04 * Math.min(S.forgeLevel, 25); }
  function awakenBonus() { return 1 + 0.05 * S.awakeningTier; }
  function cashPreview() { return Math.floor(STAKE * st.mult * awakenBonus()); }

  function resize() {
    var r = cv.getBoundingClientRect();
    W = Math.max(240, r.width || 360); H = Math.max(320, r.height || 500);
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener("resize", resize);

  function persist() {
    S.heatBonus = forgeBonus();
    S.awakeningTier = S.lifetimeClears >= 50 ? 3 : S.lifetimeClears >= 25 ? 2 : S.lifetimeClears >= 10 ? 1 : 0;
    SDK.save({ bankroll: S.bankroll, lifetimeClears: S.lifetimeClears, forgeLevel: S.forgeLevel,
      heatBonus: S.heatBonus, shieldCount: S.shieldCount, bestMultiplier: S.bestMultiplier,
      totalWagered: S.totalWagered, awakeningTier: S.awakeningTier });
    syncHUD();
  }
  function syncHUD() {
    elSc.textContent = fmt(S.bankroll);
    elWave.textContent = "L" + S.forgeLevel + " · " + S.shieldCount + "🛡";
    elBest.textContent = S.bestMultiplier.toFixed(2) + "x";
    elLblSc.textContent = T().sc; elLblWave.textContent = T().wave; elLblBest.textContent = T().best;
    btnRst.textContent = T().rst;
    for (var i = 0; i < 3; i++) if (itTxt[i]) itTxt[i].textContent = T().items[i];
  }

  function spawnBurst(x, y, n, hue) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, sp = 1 + Math.random() * 4;
      parts.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 1,
        life: 1, hue: hue, r: 1.5 + Math.random() * 3 });
    }
  }
  function popup(x, y, txt, col) { pops.push({ x: x, y: y, txt: txt, col: col, life: 1 }); }
  function spawnEmber() {
    embers.push({ x: Math.random() * W, y: H + 6, vy: -(0.4 + Math.random() * 1.2),
      vx: (Math.random() - 0.5) * 0.4, r: 1 + Math.random() * 2.2, life: 1,
      hue: 20 + Math.random() * 30 });
  }
  function flyCoins(n, fromX, fromY) {
    for (var i = 0; i < n; i++) {
      coins.push({ x: fromX + (Math.random() - 0.5) * 40, y: fromY + (Math.random() - 0.5) * 40,
        tx: W * 0.5, ty: 24, t: 0, dur: 0.5 + Math.random() * 0.35, r: 4 + Math.random() * 3 });
    }
  }

  function startRound() {
    if (st.phase === "run") return;
    if (S.bankroll < STAKE) S.bankroll += 20;
    S.bankroll -= STAKE; S.totalWagered += STAKE;
    st.phase = "run"; st.mult = 1; st.heat = 0; st.bustP = 0.006; st.surgeT = 0; st.immuneT = 0;
    st.flash = 1; st.beat = 0; st.beatRate = 1; st.slowmo = 0;
    SDK.sfx.tile(); persist();
  }
  function cashOut() {
    if (st.phase !== "run") return;
    var val = st.mult * awakenBonus();
    var win = Math.floor(STAKE * val);
    S.bankroll += win;
    if (val > S.bestMultiplier) S.bestMultiplier = val;
    S.lifetimeClears++;
    var newL = Math.floor(S.lifetimeClears / 5);
    if (newL > S.forgeLevel) { S.forgeLevel = Math.min(newL, 25); popup(W / 2, H * 0.32, T().forgeUp, "#ffd24a"); }
    st.phase = "idle"; st.hitstop = 0.08; st.shake = 6; st.flash = 1;
    popup(W / 2, H * 0.4, "+" + win, "#7dffb0");
    spawnBurst(W / 2, H * 0.5, 40, 45);
    flyCoins(10, W / 2, H * 0.5);
    SDK.sfx.clear(); SDK.sfx.jackpot();
    SDK.score(Math.floor(val * 100), false);
    persist();
  }
  function bust() {
    st.bustedMult = st.mult;
    if (st.immuneT > 0) {
      st.immuneT = 0; st.shake = 10; st.flash = 1;
      popup(W / 2, H * 0.4, T().immune, "#5fe0ff");
      spawnBurst(W / 2, H * 0.5, 30, 190); SDK.sfx.shield(); return;
    }
    if (S.shieldCount > 0) {
      S.shieldCount--; st.phase = "idle"; st.shake = 14; st.flash = 1;
      popup(W / 2, H * 0.4, "SHIELD!", "#5fe0ff");
      spawnBurst(W / 2, H * 0.5, 30, 190); SDK.sfx.shield(); persist(); return;
    }
    st.phase = "bust"; st.shake = 20; st.flash = 1; st.slowmo = 0.9;
    spawnBurst(W / 2, H * 0.5, 60, 15); SDK.sfx.boom(); SDK.sfx.gameover();
    showOverlay();
  }
  function showOverlay() {
    ovT.textContent = T().soClose;
    ovSc.textContent = st.bustedMult.toFixed(2) + "x";
    ovSub.textContent = T().near.replace("{x}", st.bustedMult.toFixed(2));
    btnRev.textContent = S.shieldCount > 0 ? T().rev : T().noShield;
    btnAgain.textContent = T().again;
    ov.hidden = false;
  }
  function rescue() {
    var m = st.bustedMult * 0.9;
    S.bankroll += Math.floor(STAKE * m * awakenBonus());
    if (m > S.bestMultiplier) S.bestMultiplier = m;
    S.lifetimeClears++;
    st.phase = "idle"; ov.hidden = true; st.flash = 1; st.slowmo = 0;
    popup(W / 2, H * 0.4, "+" + Math.floor(STAKE * m), "#7dffb0");
    spawnBurst(W / 2, H * 0.5, 40, 190); flyCoins(8, W / 2, H * 0.5); SDK.sfx.shield(); persist();
  }

  function buy(id, cost, apply) {
    var idx = id === "item1" ? 0 : id === "item2" ? 1 : 2;
    var nm = { zh: I18N.zh.items[idx], hant: I18N.hant.items[idx], en: I18N.en.items[idx], ko: I18N.ko.items[idx], hi: I18N.hi.items[idx] };
    SDK.buyItem(id, cost, nm).then(function (ok) { if (ok) { apply(); SDK.sfx.powerup(); persist(); } });
  }
  function wireItems() {
    if (itBtns[0]) itBtns[0].addEventListener("click", function () {
      buy("item1", 15, function () { S.shieldCount++; popup(W / 2, H * 0.4, "+1 SHIELD", "#5fe0ff"); });
    });
    if (itBtns[1]) itBtns[1].addEventListener("click", function () {
      if (st.phase !== "run") { popup(W / 2, H * 0.4, T().needRun, "#888"); return; }
      buy("item2", 25, function () {
        st.immuneT = 5; st.surgeT = 5; st.mult += 0.5;
        popup(W / 2, H * 0.4, "IMMUNE 5s", "#ffb347"); spawnBurst(W / 2, H * 0.5, 25, 30);
      });
    });
    if (itBtns[2]) itBtns[2].addEventListener("click", function () {
      buy("item3", 60, function () {
        if (st.phase === "run") { st.mult += 3; st.immuneT = 3; }
        else { S.forgeLevel = Math.min(S.forgeLevel + 1, 25); }
        S.shieldCount = Math.max(S.shieldCount, 2);
        popup(W / 2, H * 0.4, "PHOENIX!", "#ff7a3d"); spawnBurst(W / 2, H * 0.5, 50, 20);
      });
    });
  }

  function update(dt) {
    st.t += dt;
    st.runeRot += dt * 0.6;
    if (st.slowmo > 0) { st.slowmo -= dt; dt *= 0.25; }
    if (st.hitstop > 0) { st.hitstop -= dt; return; }
    if (st.phase === "run") {
      var rate = 0.03 * forgeBonus() * (1 + 0.5 * st.heat);
      if (st.surgeT > 0) { st.surgeT -= dt; rate *= 1.6; }
      st.mult += rate * dt;
      st.heat = clamp(st.heat + dt * 0.15, 0, 1);
      st.bustP = clamp(0.006 * Math.pow(st.mult, 1.15), 0.006, 0.85);
      st.beatRate = 1 + st.bustP * 8;
      st.beat += dt * st.beatRate;
      if (st.beat >= 1) { st.beat -= 1; SDK.sfx.heartbeat(); }
      if (st.immuneT > 0) st.immuneT -= dt;
      if (Math.random() < st.bustP * dt * 3) bust();
    }
    st.needle += (clamp((st.mult - 1) / 49, 0, 1) - st.needle) * Math.min(1, dt * 8);
    st.shake *= Math.pow(0.001, dt);
    st.flash *= Math.pow(0.02, dt);
    st.pressHeat *= Math.pow(0.001, dt);
    st.pressCash *= Math.pow(0.001, dt);
    if (Math.random() < dt * 22) spawnEmber();
    for (var i = parts.length - 1; i >= 0; i--) {
      var p = parts[i]; p.x += p.vx; p.y += p.vy; p.vy += 0.15; p.life -= dt * 1.4;
      if (p.life <= 0) parts.splice(i, 1);
    }
    for (var j = pops.length - 1; j >= 0; j--) {
      var q = pops[j]; q.y -= dt * 40; q.life -= dt * 0.9;
      if (q.life <= 0) pops.splice(j, 1);
    }
    for (var e = embers.length - 1; e >= 0; e--) {
      var em = embers[e]; em.y += em.vy; em.x += em.vx; em.life -= dt * 0.35;
      if (em.y < -10 || em.life <= 0) embers.splice(e, 1);
    }
    for (var c = coins.length - 1; c >= 0; c--) {
      var co = coins[c]; co.t += dt / co.dur;
      if (co.t >= 1) coins.splice(c, 1);
    }
  }

  function bevel(x, y, w, h, r, c1, c2, glow, press) {
    var sc = 1 - press * 0.06;
    ctx.save();
    ctx.translate(x + w / 2, y + h / 2); ctx.scale(sc, sc); ctx.translate(-(x + w / 2), -(y + h / 2));
    var g = ctx.createLinearGradient(x, y, x, y + h);
    g.addColorStop(0, c1); g.addColorStop(1, c2);
    if (glow) { ctx.shadowColor = glow; ctx.shadowBlur = 18; }
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); ctx.fill();
    ctx.shadowBlur = 0;
    var hg = ctx.createLinearGradient(x, y, x, y + h * 0.4);
    hg.addColorStop(0, "rgba(255,255,255,0.55)"); hg.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = hg; ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.lineTo(x + w, y + h * 0.4); ctx.lineTo(x, y + h * 0.4); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  function coreColors() {
    var tier = S.awakeningTier;
    if (tier >= 3) return ["#ffffff", "#dff6ff", "#7dd3fc", "#0c4a6e"];
    if (tier >= 2) return ["#e0f7ff", "#7dd3fc", "#0ea5e9", "#082f49"];
    if (tier >= 1) return ["#fff3c4", "#ffd24a", "#c2410c", "#3b1206"];
    return ["#fff3c4", "#ffb347", "#c2410c", "#3b1206"];
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    var cx = W / 2, cy = H * 0.46, R = Math.min(W, H) * 0.28;
    var heat = st.phase === "run" ? st.heat : 0.15;
    var cols = coreColors();
    var dp = st.phase === "run" ? clamp(st.bustP / 0.85, 0, 1) : 0;
    ctx.save();
    if (st.shake > 0.3) ctx.translate((Math.random() - 0.5) * st.shake, (Math.random() - 0.5) * st.shake);

    // rising embers
    for (var e = 0; e < embers.length; e++) {
      var em = embers[e];
      ctx.globalAlpha = clamp(em.life, 0, 1) * 0.8;
      ctx.fillStyle = "hsl(" + em.hue + ",100%,60%)";
      ctx.beginPath(); ctx.arc(em.x, em.y, em.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;

    // molten glow
    var glow = ctx.createRadialGradient(cx, cy, R * 0.2, cx, cy, R * 1.9);
    glow.addColorStop(0, "rgba(255," + Math.floor(120 + heat * 100) + ",40," + (0.35 + heat * 0.4) + ")");
    glow.addColorStop(0.5, "rgba(255,90,20,0.12)");
    glow.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);

    // danger vignette
    if (dp > 0.35) {
      var vg = ctx.createRadialGradient(cx, cy, R * 1.1, cx, cy, Math.max(W, H) * 0.7);
      vg.addColorStop(0, "rgba(0,0,0,0)");
      vg.addColorStop(1, "rgba(180,20,20," + (dp * 0.45) + ")");
      ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
    }

    // danger ring
    if (st.phase === "run") {
      ctx.save();
      ctx.lineWidth = 6;
      ctx.strokeStyle = "rgba(255,40,40," + (0.25 + dp * 0.6) + ")";
      ctx.shadowColor = "#ff2020"; ctx.shadowBlur = 12 + dp * 20;
      ctx.beginPath(); ctx.arc(cx, cy, R * 1.22, -Math.PI / 2, -Math.PI / 2 + dp * Math.PI * 2); ctx.stroke();
      ctx.restore();
      if (dp > 0.5) {
        var pulse = 0.5 + 0.5 * Math.sin(st.t * (6 + dp * 10));
        ctx.strokeStyle = "rgba(255,60,60," + (pulse * dp * 0.5) + ")";
        ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(cx, cy, R * 1.32, 0, Math.PI * 2); ctx.stroke();
      }
    }

    // rotating rune segments
    ctx.save();
    ctx.translate(cx, cy); ctx.rotate(st.runeRot);
    for (var rn = 0; rn < 8; rn++) {
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = "rgba(255,200,120," + (0.25 + dp * 0.4) + ")";
      ctx.fillRect(R * 1.05, -2, R * 0.14, 4);
    }
    ctx.restore();

    // dial ring
    ctx.save();
    ctx.lineWidth = R * 0.16;
    ctx.strokeStyle = "rgba(20,30,40,0.55)";
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
    var ag = ctx.createLinearGradient(cx - R, cy - R, cx + R, cy + R);
    ag.addColorStop(0, cols[1]); ag.addColorStop(0.5, cols[2]); ag.addColorStop(1, "#5fe0ff");
    ctx.strokeStyle = ag; ctx.shadowColor = cols[1]; ctx.shadowBlur = 20;
    ctx.beginPath(); ctx.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + st.needle * Math.PI * 2); ctx.stroke();
    ctx.restore();

    // needle pointer
    var na = -Math.PI / 2 + st.needle * Math.PI * 2;
    ctx.save();
    ctx.translate(cx, cy); ctx.rotate(na);
    ctx.fillStyle = "#fff"; ctx.shadowColor = "#fff"; ctx.shadowBlur = 10;
    ctx.beginPath(); ctx.moveTo(R * 0.95, 0); ctx.lineTo(R * 1.12, -5); ctx.lineTo(R * 1.12, 5); ctx.closePath(); ctx.fill();
    ctx.restore();

    // core disc
    var cg = ctx.createRadialGradient(cx - R * 0.3, cy - R * 0.3, R * 0.1, cx, cy, R * 0.82);
    cg.addColorStop(0, cols[0]); cg.addColorStop(0.4, cols[1]);
    cg.addColorStop(0.75, cols[2]); cg.addColorStop(1, cols[3]);
    ctx.fillStyle = cg; ctx.beginPath(); ctx.arc(cx, cy, R * 0.82, 0, Math.PI * 2); ctx.fill();
    // cracks when danger
    if (dp > 0.5) {
      ctx.strokeStyle = "rgba(255,255,255," + (dp * 0.6) + ")"; ctx.lineWidth = 1.5;
      for (var cr = 0; cr < 5; cr++) {
        var a0 = cr * 1.3 + st.t * 0.2;
        ctx.beginPath(); ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(a0) * R * 0.7, cy + Math.sin(a0) * R * 0.7); ctx.stroke();
      }
    }
    ctx.strokeStyle = "rgba(255,255,255,0.35)"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.82, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();

    // multiplier text
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillStyle = "#fff"; ctx.shadowColor = cols[1]; ctx.shadowBlur = 16;
    ctx.font = "700 " + Math.floor(R * 0.5) + "px system-ui,sans-serif";
    ctx.fillText(st.mult.toFixed(2) + "x", cx, cy - R * 0.05);
    ctx.shadowBlur = 0;
    ctx.font = "600 " + Math.floor(R * 0.16) + "px system-ui,sans-serif";
    ctx.fillStyle = "rgba(255,255,255,0.75)";
    ctx.fillText(st.phase === "run" ? (st.immuneT > 0 ? T().immune : T().heatOn) : "STAKE " + STAKE, cx, cy + R * 0.35);

    // cash preview
    if (st.phase === "run") {
      ctx.font = "700 14px system-ui,sans-serif";
      ctx.fillStyle = "#7dffb0"; ctx.shadowColor = "#7dffb0"; ctx.shadowBlur = 8;
      ctx.fillText(T().preview + " " + cashPreview(), cx, cy + R * 1.55);
      ctx.shadowBlur = 0;
    }

    // forge badge
    var bx = W - 44, by = 44, br = 16;
    var bp = 0.5 + 0.5 * Math.sin(st.t * 3);
    ctx.save();
    ctx.shadowColor = cols[1]; ctx.shadowBlur = 8 + bp * 8;
    ctx.fillStyle = "rgba(20,30,40,0.7)";
    ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = cols[1]; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
    ctx.fillStyle = "#fff"; ctx.font = "800 12px system-ui,sans-serif";
    ctx.fillText("L" + S.forgeLevel, bx, by);

    // particles
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      ctx.globalAlpha = clamp(p.life, 0, 1);
      ctx.fillStyle = "hsl(" + p.hue + ",100%," + (55 + p.life * 20) + "%)";
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;

    // buttons
    var bw = W * 0.4, bh = 58, byy = H - 92;
    bevel(W * 0.06, byy, bw, bh, 14, "#ffd24a", "#c2410c", "#ff8a3d", st.pressHeat);
    bevel(W * 0.54, byy, bw, bh, 14, "#5fe0ff", "#0e7490", "#5fe0ff", st.pressCash);
    ctx.fillStyle = "#1a0a02"; ctx.font = "800 18px system-ui,sans-serif";
    ctx.fillText(T().heat, W * 0.06 + bw / 2, byy + bh / 2);
    ctx.fillStyle = "#04222b"; ctx.fillText(T().cash, W * 0.54 + bw / 2, byy + bh / 2);

    // coins flying
    for (var c = 0; c < coins.length; c++) {
      var co = coins[c];
      var ex = co.x + (co.tx - co.x) * co.t, ey = co.y + (co.ty - co.y) * co.t - Math.sin(co.t * Math.PI) * 40;
      ctx.fillStyle = "#ffd24a"; ctx.shadowColor = "#ffd24a"; ctx.shadowBlur = 8;
      ctx.beginPath(); ctx.arc(ex, ey, co.r, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
    }

    // popups
    for (var k = 0; k < pops.length; k++) {
      var q = pops[k];
      ctx.globalAlpha = clamp(q.life, 0, 1);
      ctx.fillStyle = q.col; ctx.font = "800 22px system-ui,sans-serif";
      ctx.shadowColor = q.col; ctx.shadowBlur = 12;
      ctx.fillText(q.txt, q.x, q.y);ctx.shadowBlur = 0;
    }
    ctx.globalAlpha = 1;
    if (st.flash > 0.02) {
      ctx.fillStyle = "rgba(255,200,120," + (st.flash * 0.25) + ")";
      ctx.fillRect(0, 0, W, H);
    }
    ctx.restore();
  }

  var last = 0;
  function loop(ts) {
    var dt = Math.min((ts - last) / 1000 || 0.016, 0.05); last = ts;
    update(dt); draw(); requestAnimationFrame(loop);
  }

  function pointer(e) {
    var r = cv.getBoundingClientRect();
    var x = (e.touches ? e.touches[0].clientX : e.clientX) - r.left;
    var y = (e.touches ? e.touches[0].clientY : e.clientY) - r.top;
    var by = H - 92, bh = 58;
    if (y >= by && y <= by + bh) {
      if (x < W * 0.5) { st.pressHeat = 1; startRound(); }
      else { st.pressCash = 1; cashOut(); }
    }
  }
  cv.addEventListener("pointerdown", function (e) { e.preventDefault(); pointer(e); });
  cv.addEventListener("touchstart", function (e) { e.preventDefault(); pointer(e); }, { passive: false });
  window.addEventListener("keydown", function (e) {
    if (e.key === " " || e.key === "ArrowUp") { e.preventDefault(); st.pressHeat = 1; startRound(); }
    else if (e.key === "Enter" || e.key === "ArrowDown") { e.preventDefault(); st.pressCash = 1; cashOut(); }
  });
  if (btnRst) btnRst.addEventListener("click", function () {
    S.bankroll = 100; S.lifetimeClears = 0; S.forgeLevel = 0; S.shieldCount = 1;
    S.bestMultiplier = 1; S.totalWagered = 0; st.phase = "idle"; st.mult = 1;
    ov.hidden = true; persist();
  });
  if (btnRev) btnRev.addEventListener("click", function () {
    var nm = { zh: I18N.zh.items[0], hant: I18N.hant.items[0], en: I18N.en.items[0], ko: I18N.ko.items[0], hi: I18N.hi.items[0] };
    SDK.buyItem("item1", 15, nm).then(function (ok) { if (ok) { S.shieldCount++; rescue(); } });
  });
  if (btnAgain) btnAgain.addEventListener("click", function () { ov.hidden = true; st.phase = "idle"; st.mult = 1; persist(); });

  SDK.onLang(function (l) { LANG = I18N[l] ? l : "en"; syncHUD(); });
  SDK.onSave(function (d) {
    if (d && typeof d === "object") {
      S.bankroll = d.bankroll != null ? d.bankroll : S.bankroll;
      S.lifetimeClears = d.lifetimeClears || 0; S.forgeLevel = d.forgeLevel || 0;
      S.shieldCount = d.shieldCount != null ? d.shieldCount : 1;
      S.bestMultiplier = d.bestMultiplier || 1; S.totalWagered = d.totalWagered || 0;
      S.awakeningTier = d.awakeningTier || 0;
    }
    syncHUD();
  });
  SDK.ready({ slug: SLUG });
  resize(); wireItems(); syncHUD();
  requestAnimationFrame(loop);
})();
