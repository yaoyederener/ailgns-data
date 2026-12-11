(function () {
  "use strict";
  var SDK = window.AIL_GAME || {
    onLang: function(){}, onSave: function(){}, save: function(){}, ready: function(){},
    score: function(){}, buyItem: function(){ return Promise.resolve(false); },
    sfx: { tile:function(){}, combo:function(){}, jackpot:function(){}, heartbeat:function(){},
      shield:function(){}, boom:function(){}, powerup:function(){}, clear:function(){}, gameover:function(){} }
  };

  var cv = document.getElementById("cv");
  var ctx = cv.getContext("2d");
  var W = 360, H = 500, dpr = Math.min(window.devicePixelRatio || 1, 2);

  function resize() {
    var r = cv.getBoundingClientRect();
    W = Math.max(240, Math.floor(r.width || 360));
    H = Math.max(320, Math.floor(r.height || 500));
    cv.width = Math.floor(W * dpr); cv.height = Math.floor(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener("resize", resize);

  // ---------- i18n ----------
  var L = {
    zh: { roll:"掷骰", bank:"结束回合", lvl:"等级", gold:"金币", gem:"宝石", best:"最佳",
      hp:"生命", boss:"首领", doom:"末日", stage:"阶段", reroll:"重掷", keep:"保留",
      revive:"复活", again:"再来一次", almost:"差一点！", dead:"你倒下了！",
      revT:"你差点就赢了！", revS:"复活并保留你的战利品？", revBtn:"用10宝石复活",
      adBtn:"看广告复活", buyGems:"40金币买50宝石", upg:"升级", close:"关闭" },
    hant: { roll:"擲骰", bank:"結束回合", lvl:"等級", gold:"金幣", gem:"寶石", best:"最佳",
      hp:"生命", boss:"首領", doom:"末日", stage:"階段", reroll:"重擲", keep:"保留",
      revive:"復活", again:"再來一次", almost:"差一點！", dead:"你倒下了！",
      revT:"你差點就贏了！", revS:"復活並保留你的戰利品？", revBtn:"用10寶石復活",
      adBtn:"看廣告復活", buyGems:"40金幣買50寶石", upg:"升級", close:"關閉" },
    en: { roll:"ROLL", bank:"BANK", lvl:"LVL", gold:"GOLD", gem:"GEMS", best:"BEST",
      hp:"HP", boss:"BOSS", doom:"DOOM", stage:"STAGE", reroll:"REROLL", keep:"KEEP",
      revive:"REVIVE", again:"PLAY AGAIN", almost:"SO CLOSE!", dead:"YOU FELL!",
      revT:"You were so close!", revS:"Revive now and keep your loot?", revBtn:"Revive for 10 Gems",
      adBtn:"Watch Ad to Revive", buyGems:"Buy 50 Gems for 40 Gold", upg:"UPGRADE", close:"CLOSE" },
    ko: { roll:"굴리기", bank:"턴 종료", lvl:"레벨", gold:"골드", gem:"보석", best:"최고",
      hp:"체력", boss:"보스", doom:"파멸", stage:"스테이지", reroll:"리롤", keep:"유지",
      revive:"부활", again:"다시 하기", almost:"아깝다!", dead:"쓰러졌다!",
      revT:"정말 아까웠어요!", revS:"부활하고 전리품을 지키세요?", revBtn:"보석 10개로 부활",
      adBtn:"광고 보고 부활", buyGems:"골드 40으로 보석 50 구매", upg:"업그레이드", close:"닫기" },
    hi: { roll:"रोल", bank:"बैंक", lvl:"लेवल", gold:"सोना", gem:"रत्न", best:"सर्वश्रेष्ठ",
      hp:"एचपी", boss:"बॉस", doom:"कयामत", stage:"चरण", reroll:"रीरोल", keep:"रखें",
      revive:"पुनर्जीवित", again:"फिर खेलें", almost:"बहुत करीब!", dead:"तुम गिर गए!",
      revT:"तुम बहुत करीब थे!", revS:"अभी पुनर्जीवित हों और लूट बचाएं?", revBtn:"10 रत्न से पुनर्जीवित",
      adBtn:"विज्ञापन देखकर पुनर्जीवित", buyGems:"40 सोने से 50 रत्न खरीदें", upg:"अपग्रेड", close:"बंद" }
  };
  var T = L.en;
  function applyLang(lang) { T = L[lang] || L.en; paintHUD(); }

  // ---------- persistent state ----------
  var P = { level:1, gold:0, gems:0, diceUpgrades:{ baseDamage:0, critChance:0, extraRoll:0 },
    permanentBonuses:{ startHP:0, goldFind:0 }, lifetimeClears:0, bestStage:0, bestScore:0 };

  // ---------- run state ----------
  var R = null;
  function newRun() {
    R = {
      stage: 1, hp: 30 + P.permanentBonuses.startHP * 5, maxHP: 30 + P.permanentBonuses.startHP * 5,
      enemies: [], target: 0, dice: [], kept: [false,false,false,false,false],
      rerolls: 2 + P.diceUpgrades.extraRoll, rolled: false, turn: 0, doom: 0,
      lucky: false, score: 0, over: false, shake: 0, hitstop: 0
    };
    spawnStage(1);
  }
  function spawnStage(s) {
    R.stage = s;
    if (s === 1) R.enemies = [{hp:10,max:10,shield:0},{hp:10,max:10,shield:0},{hp:10,max:10,shield:0}];
    else if (s === 2) R.enemies = [{hp:25,max:25,shield:2},{hp:25,max:25,shield:2}];
    else R.enemies = [{hp:60,max:60,shield:0,boss:true}];
    R.target = 0; R.doom = 0;
  }

  // ---------- particles & popups ----------
  var parts = [], pops = [];
  function burst(x, y, color, n) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, sp = 1 + Math.random() * 4;
      parts.push({ x:x, y:y, vx:Math.cos(a)*sp, vy:Math.sin(a)*sp - 1, life:1, color:color, r:2+Math.random()*3 });
    }
  }
  function popup(x, y, text, color) { pops.push({ x:x, y:y, text:text, color:color, life:1, vy:-1.2 }); }

  // ---------- dice logic ----------
  function rollDice() {
    if (R.over) return;
    if (!R.rolled) { R.dice = []; R.kept = [false,false,false,false,false]; }
    for (var i = 0; i < 5; i++) {
      if (!R.kept[i] || R.dice.length < 5) R.dice[i] = 1 + Math.floor(Math.random() * 6);
    }
    if (R.lucky) {
      // force at least a triple
      var v = 1 + Math.floor(Math.random() * 6);
      R.dice[0] = R.dice[1] = R.dice[2] = v;
      R.lucky = false;
    }
    R.rolled = true;
    SDK.sfx.tile();
    computeAndAttack();
  }
  function rerollOne(i) {
    if (R.over || !R.rolled || R.rerolls <= 0) return;
    R.kept[i] = !R.kept[i];
    if (!R.kept[i]) { R.dice[i] = 1 + Math.floor(Math.random() * 6); R.rerolls--; SDK.sfx.tile(); computeAndAttack(); }
  }

  function computeAndAttack() {
    var d = R.dice.slice().sort(function(a,b){return a-b;});
    var counts = {}; d.forEach(function(v){ counts[v] = (counts[v]||0)+1; });
    var sum = d.reduce(function(a,b){return a+b;},0);
    var mult = 1, label = "";
    var vals = Object.keys(counts).map(Number);
    var hasTriple = vals.some(function(v){ return counts[v] >= 3; });
    var hasPair = vals.some(function(v){ return counts[v] >= 2; });
    var straight = d[0]+1===d[1] && d[1]+1===d[2] && d[2]+1===d[3] && d[3]+1===d[4];
    if (straight) { mult = 3; label = "STRAIGHT!"; }
    else if (hasTriple) { mult = 2.5; label = "TRIPLE!"; }
    else if (hasPair) { mult = 1.6; label = "PAIR"; }
    var base = sum + P.diceUpgrades.baseDamage;
    var dmg = Math.round(base * mult);
    var crit = Math.random() < (0.05 + P.diceUpgrades.critChance * 0.05);
    if (crit) { dmg = Math.round(dmg * 2); R.hitstop = 0.2; }
    var enemy = R.enemies[R.target];
    if (enemy) {
      var eff = Math.max(1, dmg - enemy.shield);
      enemy.hp -= eff;
      R.score += eff;
      var ex = W * 0.5, ey = H * 0.28;
      popup(ex, ey, "-" + eff + (crit ? " CRIT!" : ""), crit ? "#ffd23f" : "#ff5e7a");
      burst(ex, ey, crit ? "#ffd23f" : "#ff5e7a", crit ? 26 : 14);
      if (crit) { SDK.sfx.combo(3); R.shake = 8; } else SDK.sfx.boom();
      if (enemy.hp <= 0) {
        enemy.hp = 0;
        burst(ex, ey, "#9b6bff", 30);
        SDK.sfx.jackpot();
        R.shake = 10;
        if (R.target < R.enemies.length - 1) R.target++;
        else {
          // stage clear
          var goldGain = Math.round((20 + R.stage * 15) * (1 + P.permanentBonuses.goldFind * 0.1));
          P.gold += goldGain; P.level += 1;
          popup(W*0.5, H*0.4, "+" + goldGain + " GOLD", "#ffd23f");
          SDK.sfx.clear();
          if (R.stage < 3) { spawnStage(R.stage + 1); }
          else { R.over = true; P.lifetimeClears++; P.bestStage = 3; winRun(); }
        }
      }
      if (label) popup(W*0.5, H*0.42, label, "#7cf0ff");
    }
    R.rolled = false; R.kept = [false,false,false,false,false];
    R.turn++;
    if (R.stage === 3 && R.enemies[0] && R.enemies[0].hp > 0) {
      R.doom++;
      if (R.doom % 3 === 0) {
        R.hp -= 10; R.shake = 14; SDK.sfx.heartbeat();
        popup(W*0.5, H*0.6, "-10 DOOM", "#ff3b5c");
        if (R.hp <= 0) die();
      }
    }
    paintHUD();
  }

  function die() {
    R.hp = 0; R.over = true;
    SDK.sfx.gameover();
    SDK.score(R.score, false);
    P.bestScore = Math.max(P.bestScore, R.score);
    P.bestStage = Math.max(P.bestStage, R.stage);
    persist();
    showOverlay(false);
  }
  function winRun() {
    SDK.score(R.score, true);
    P.bestScore = Math.max(P.bestScore, R.score);
    persist();
    showOverlay(true);
  }

  // ---------- overlay ----------
  var ov = document.getElementById("ov"), ovT = document.getElementById("ov-t"),
      ovSc = document.getElementById("ov-sc"), ovSub = document.getElementById("ov-sub"),
      btnRev = document.getElementById("btn-rev"), btnAgain = document.getElementById("btn-again");
  function showOverlay(win) {
    ov.hidden = false;
    ovT.textContent = win ? "VICTORY!" : T.dead;
    ovSc.textContent = "SCORE " + R.score;
    ovSub.textContent = win ? "Dungeon cleared!" : (R.stage === 3 ? T.almost + " " + T.revS : T.revS);
    btnRev.textContent = T.revBtn;
    btnAgain.textContent = T.again;
  }
  function hideOverlay() { ov.hidden = true; }

  btnRev.addEventListener("click", function () {
    SDK.buyItem("item3", 40, { zh:"宝石宝箱", hant:"寶石寶箱", en:"Gem Chest", ko:"보석 상자", hi:"जेम चेस्ट" })
      .then(function (ok) {
        if (ok) {
          P.gems += 50;
          if (P.gems >= 10) { P.gems -= 10; revive(); }
          persist();
        }
      });
  });
  btnAgain.addEventListener("click", function () { hideOverlay(); newRun(); paintHUD(); });

  function revive() {
    R.hp = Math.round(R.maxHP * 0.6); R.over = false;
    hideOverlay(); SDK.sfx.shield(); paintHUD();
  }

  // ---------- power-ups ----------
  function wireItem(idx, id, cost, names, effect) {
    var btn = document.getElementById("it-" + idx);
    if (!btn) return;
    btn.addEventListener("click", function () {
      SDK.buyItem(id, cost, names).then(function (ok) {
        if (ok) { effect(); persist(); paintHUD(); }
      });
    });
  }
  wireItem(0, "item1", 15, { zh:"幸运骰子", hant:"幸運骰子", en:"Lucky Dice", ko:"행운의 주사위", hi:"लकी डाइस" },
    function () { R.lucky = true; SDK.sfx.powerup(); popup(W*0.5, H*0.5, "LUCKY!", "#7cf0ff"); });
  wireItem(1, "item2", 25, { zh:"治疗药水", hant:"治療藥水", en:"Healing Potion", ko:"치유 물약", hi:"हीलिंग पोशन" },
    function () { R.hp = Math.min(R.maxHP, R.hp + 15); SDK.sfx.powerup(); popup(W*0.5, H*0.5, "+15 HP", "#5eff9b"); });
  wireItem(2, "item3", 40, { zh:"宝石宝箱", hant:"寶石寶箱", en:"Gem Chest", ko:"보석 상자", hi:"जेम चेस्ट" },
    function () { P.gems += 50; SDK.sfx.jackpot(); popup(W*0.5, H*0.5, "+50 GEMS", "#c77dff"); });

  // ---------- HUD ----------
  function paintHUD() {
    var sc = document.getElementById("val-sc"), wv = document.getElementById("val-wave"),
        bv = document.getElementById("val-best");
    if (sc) sc.textContent = R ? R.score : 0;
    if (wv) wv.textContent = R ? R.stage : 1;
    if (bv) bv.textContent = P.bestScore;
    var lbls = document.querySelectorAll("#lbl-sc,#lbl-wave,#lbl-best");
    if (lbls[0]) lbls[0].textContent = "SCORE";
    if (lbls[1]) lbls[1].textContent = T.stage;
    if (lbls[2]) lbls[2].textContent = T.best;
  }

  // ---------- rendering ----------
  function drawDie(x, y, s, v, kept) {
    ctx.save();
    ctx.translate(x, y);
    var g = ctx.createLinearGradient(-s/2, -s/2, s/2, s/2);
    g.addColorStop(0, kept ? "#ffe27a" : "#f4f6ff");
    g.addColorStop(0.5, kept ? "#ffc93c" : "#c9d2e8");
    g.addColorStop(1, kept ? "#c98a00" : "#8a94b0");
    ctx.shadowColor = "rgba(0,0,0,0.5)"; ctx.shadowBlur = 10; ctx.shadowOffsetY = 4;
    ctx.fillStyle = g;
    roundRect(-s/2, -s/2, s, s, s*0.18); ctx.fill();
    ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    // bevel highlight
    ctx.strokeStyle = "rgba(255,255,255,0.7)"; ctx.lineWidth = 2;
    roundRect(-s/2+2, -s/2+2, s-4, s-4, s*0.16); ctx.stroke();
    // pips
    ctx.fillStyle = kept ? "#5a2d00" : "#2a2f45";
    var p = s * 0.22;
    var dots = { 1:[[0,0]], 2:[[-p,-p],[p,p]], 3:[[-p,-p],[0,0],[p,p]],
      4:[[-p,-p],[p,-p],[-p,p],[p,p]], 5:[[-p,-p],[p,-p],[0,0],[-p,p],[p,p]],
      6:[[-p,-p],[p,-p],[-p,0],[p,0],[-p,p],[p,p]] };
    (dots[v] || []).forEach(function (d) {
      ctx.beginPath(); ctx.arc(d[0], d[1], s*0.09, 0, Math.PI*2); ctx.fill();
    });
    ctx.restore();
  }
  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x+r, y); ctx.arcTo(x+w, y, x+w, y+h, r);
    ctx.arcTo(x+w, y+h, x, y+h, r); ctx.arcTo(x, y+h, x, y, r);
    ctx.arcTo(x, y, x+w, y, r); ctx.closePath();
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    if (!R) return;
    var shake = R.shake;
    ctx.save();
    if (shake > 0) ctx.translate((Math.random()-0.5)*shake, (Math.random()-0.5)*shake);

    // enemy panel
    var enemy = R.enemies[R.target];
    if (enemy) {
      var ex = W*0.5, ey = H*0.24;
      // enemy body
      var eg = ctx.createRadialGradient(ex, ey, 5, ex, ey, 60);
      eg.addColorStop(0, enemy.boss ? "#ff5e7a" : "#9b6bff");
      eg.addColorStop(1, "rgba(40,20,60,0.2)");
      ctx.fillStyle = eg;
      ctx.beginPath(); ctx.arc(ex, ey, 52, 0, Math.PI*2); ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.4)"; ctx.lineWidth = 3; ctx.stroke();
      // eyes
      ctx.fillStyle = "#fff";
      ctx.beginPath(); ctx.arc(ex-16, ey-8, 8, 0, Math.PI*2); ctx.arc(ex+16, ey-8, 8, 0, Math.PI*2); ctx.fill();
      ctx.fillStyle = "#1a0a2a";
      ctx.beginPath(); ctx.arc(ex-16, ey-8, 4, 0, Math.PI*2); ctx.arc(ex+16, ey-8, 4, 0, Math.PI*2); ctx.fill();
      // hp bar
      var bw = W*0.6, bx = (W-bw)/2, by = ey + 62;
      ctx.fillStyle = "rgba(0,0,0,0.4)"; roundRect(bx, by, bw, 14, 7); ctx.fill();
      var hpw = Math.max(0, enemy.hp/enemy.max) * bw;
      var hg = ctx.createLinearGradient(bx, 0, bx+bw, 0);
      hg.addColorStop(0, "#ff3b5c"); hg.addColorStop(1, "#ff8a5c");
      ctx.fillStyle = hg; roundRect(bx, by, hpw, 14, 7); ctx.fill();
      ctx.fillStyle = "#fff"; ctx.font = "bold 11px system-ui"; ctx.textAlign = "center";
      ctx.fillText(enemy.hp + "/" + enemy.max, W/2, by+11);
      if (enemy.boss) {
        ctx.fillStyle = "#ffd23f"; ctx.font = "bold 12px system-ui";
        ctx.fillText(T.boss + "  " + T.doom + " " + (3 - (R.doom%3)), W/2, by+30);
      }
    }

    // player HP
    var py = H*0.52;
    ctx.fillStyle = "rgba(0,0,0,0.35)"; roundRect(W*0.1, py, W*0.8, 16, 8); ctx.fill();
    var phw = Math.max(0, R.hp/R.maxHP) * W*0.8;
    var pg = ctx.createLinearGradient(W*0.1, 0, W*0.9, 0);
    pg.addColorStop(0, "#5eff9b"); pg.addColorStop(1, "#2bd67b");
    ctx.fillStyle = pg; roundRect(W*0.1, py, phw, 16, 8); ctx.fill();
    ctx.fillStyle = "#fff"; ctx.font = "bold 11px system-ui"; ctx.textAlign = "center";
    ctx.fillText(T.hp + " " + R.hp + "/" + R.maxHP, W/2, py+12);

    // dice tray
    var dy = H*0.68, ds = Math.min(52, W*0.14), gap = ds + 8;
    var startX = W/2 - gap*2;
    for (var i = 0; i < 5; i++) {
      var v = R.dice[i] || 1;
      drawDie(startX + i*gap, dy, ds, v, R.kept[i]);
    }

    // roll button
    var rb = { x: W*0.5 - 70, y: H*0.86, w: 140, h: 44 };
    var rg = ctx.createLinearGradient(rb.x, rb.y, rb.x, rb.y+rb.h);
    rg.addColorStop(0, "#ffd23f"); rg.addColorStop(1, "#ff8a00");
    ctx.fillStyle = rg; roundRect(rb.x, rb.y, rb.w, rb.h, 12); ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.6)"; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = "#3a1a00"; ctx.font = "bold 18px system-ui"; ctx.textAlign = "center";
    ctx.fillText(T.roll + (R.rerolls > 0 ? " (" + R.rerolls + ")" : ""), W/2, rb.y+29);

    // particles
    for (var j = parts.length-1; j >= 0; j--) {
      var p = parts[j];
      p.x += p.vx; p.y += p.vy; p.vy += 0.15; p.life -= 0.02;
      if (p.life <= 0) { parts.splice(j,1); continue; }
      ctx.globalAlpha = p.life; ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI*2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    // popups
    for (var k = pops.length-1; k >= 0; k--) {
      var q = pops[k];
      q.y += q.vy; q.life -= 0.015;
      if (q.life <= 0) { pops.splice(k,1); continue; }
      ctx.globalAlpha = q.life; ctx.fillStyle = q.color;
      ctx.font = "bold 20px system-ui"; ctx.textAlign = "center";
      ctx.fillText(q.text, q.x, q.y);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
    if (R.shake > 0) R.shake *= 0.85;
  }

  // ---------- input ----------
  cv.addEventListener("pointerdown", function (e) {
    if (!R || R.over) return;
    var r = cv.getBoundingClientRect();
    var x = e.clientX - r.left, y = e.clientY - r.top;
    // roll button
    if (y > H*0.84 && y < H*0.92 && x > W*0.5-80 && x < W*0.5+80) { rollDice(); return; }
    // dice
    var dy = H*0.68, ds = Math.min(52, W*0.14), gap = ds + 8;
    var startX = W/2 - gap*2;
    for (var i = 0; i < 5; i++) {
      var cx = startX + i*gap;
      if (Math.abs(x-cx) < ds/2 && Math.abs(y-dy) < ds/2) { rerollOne(i); return; }
    }
  });
  window.addEventListener("keydown", function (e) {
    if (e.key === " " || e.key === "Enter") { e.preventDefault(); rollDice(); }
    if (e.key >= "1" && e.key <= "5") rerollOne(parseInt(e.key,10)-1);
  });

  // ---------- persistence ----------
  function persist() { SDK.save(P); }
  SDK.onSave(function (data) {
    if (data && typeof data === "object") {
      if (data.level) P.level = data.level;
      if (typeof data.gold === "number") P.gold = data.gold;
      if (typeof data.gems === "number") P.gems = data.gems;
      if (data.diceUpgrades) P.diceUpgrades = data.diceUpgrades;
      if (data.permanentBonuses) P.permanentBonuses = data.permanentBonuses;
      if (typeof data.lifetimeClears === "number") P.lifetimeClears = data.lifetimeClears;
      if (typeof data.bestStage === "number") P.bestStage = data.bestStage;
      if (typeof data.bestScore === "number") P.bestScore = data.bestScore;
    }
    paintHUD();
  });
  SDK.onLang(applyLang);

  // ---------- boot ----------
  resize();
  newRun();
  paintHUD();
  SDK.ready({ slug: "dungeon-dice-rogue" });

  var last = performance.now();
  function loop(now) {
    var dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (R && R.hitstop > 0) { R.hitstop -= dt; }
    else draw();
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
})();
