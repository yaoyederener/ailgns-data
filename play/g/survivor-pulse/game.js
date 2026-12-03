(function () {
  "use strict";
  var SDK = window.AIL_GAME || {
    ready: function () {}, score: function () {},
    buyItem: function () { return Promise.resolve(false); },
    onLang: function (fn) { fn("zh"); },
    sfx: { click: function () {}, drop: function () {}, pop: function () {}, combo: function () {}, clear: function () {}, powerup: function () {}, gameover: function () {} }
  };

  var I18N = {
    zh: {
      lv: "等级", kl: "击杀", sc: "得分", rst: "↻ 重玩",
      lvlH: "⚡ 升级！选一项神装进化", lvlSub: "滑动摇杆 / WASD 走位 · 武器全自动扫射",
      over: "防线被突破！", rev: "⚡ 满血复活 + 8秒无敌 (40 🪙)", again: "重新挑战",
      mag: "🧲 全屏吸晶", nuke: "☢️ 核爆清屏", shld: "🛡️ 满血+护盾",
      boss: "⚠️ BOSS 来袭 · 终极霓虹核心", hint: "按住屏幕任意位置拖动走位",
      statFmt: function (w, k) { return "存活波次 " + w + " · 击杀 " + k; },
      upg: {
        bolt: ["🔫 等离子脉冲", "增加齐射弹道与射速，穿透敌群"],
        blade: ["🌀 环绕光刃", "召唤旋转光刃贴身切割所有靠近敌怪"],
        zap: ["⚡ 连锁雷电", "高伤闪电在密集敌群间连续弹射"],
        nova: ["💥 脉冲冲击波", "周期释放全向震荡环击退并秒杀怪潮"],
        missile: ["🚀 追踪导弹", "发射爆裂追踪弹轰炸高血量精英与 Boss"],
        heal: ["❤️ 战地修复", "立即恢复 45% 生命并提升最大血量 +25"],
        haste: ["👟 极速超频", "移速 +16% · 拾取磁力范围大幅扩张"]
      }
    },
    hant: {
      lv: "等級", kl: "擊殺", sc: "得分", rst: "↻ 重玩",
      lvlH: "⚡ 升級！選一項神裝進化", lvlSub: "滑動搖桿 / WASD 走位 · 武器全自動掃射",
      over: "防線被突破！", rev: "⚡ 滿血復活 + 8秒無敵 (40 🪙)", again: "重新挑戰",
      mag: "🧲 全屏吸晶", nuke: "☢️ 核爆清屏", shld: "🛡️ 滿血+護盾",
      boss: "⚠️ BOSS 來襲 · 終極霓虹核心", hint: "按住螢幕任意位置拖動走位",
      statFmt: function (w, k) { return "存活波次 " + w + " · 擊殺 " + k; },
      upg: {
        bolt: ["🔫 電漿脈衝", "增加齊射彈道與射速，穿透敵群"],
        blade: ["🌀 環繞光刃", "召喚旋轉光刃貼身切割靠近敵怪"],
        zap: ["⚡ 連鎖雷電", "高傷閃電在密集敵群間連續彈射"],
        nova: ["💥 脈衝衝擊波", "週期釋放全向震盪環擊退並秒殺怪潮"],
        missile: ["🚀 追蹤飛彈", "發射爆裂追蹤彈轟炸菁英與 Boss"],
        heal: ["❤️ 戰地修復", "立即恢復 45% 生命並提升最大血量 +25"],
        haste: ["👟 極速超頻", "移速 +16% · 拾取磁力範圍大幅擴張"]
      }
    },
    en: {
      lv: "LEVEL", kl: "KILLS", sc: "SCORE", rst: "↻ Reset",
      lvlH: "⚡ LEVEL UP! Pick an Evolution", lvlSub: "Drag joystick / WASD to dodge · Auto-fire active",
      over: "SWARM OVERRUN!", rev: "⚡ Full Revive + 8s Shield (40 🪙)", again: "Play Again",
      mag: "🧲 Mega Magnet", nuke: "☢️ Screen Nuke", shld: "🛡️ Heal+Shield",
      boss: "⚠️ BOSS INCOMING · CYBER OVERLORD", hint: "Drag anywhere to move",
      statFmt: function (w, k) { return "Wave " + w + " · " + k + " Kills"; },
      upg: {
        bolt: ["🔫 Plasma Pulse", "Extra volley shots + faster fire rate"],
        blade: ["🌀 Orbit Blades", "Spinning laser blades shred nearby swarms"],
        zap: ["⚡ Chain Lightning", "High-volt arcs jump across enemy packs"],
        nova: ["💥 Nova Shockwave", "Periodic 360° blast knocks back & clears"],
        missile: ["🚀 Homing Missiles", "Explosive seekers lock onto Elites & Boss"],
        heal: ["❤️ Nano Repair", "Restore 45% HP and gain +25 Max HP"],
        haste: ["👟 Overdrive", "+16% move speed & bigger XP magnet radius"]
      }
    },
    ko: {
      lv: "레벨", kl: "처치", sc: "점수", rst: "↻ 다시",
      lvlH: "⚡ 레벨 업! 무기 진화 선택", lvlSub: "드래그 조이스틱 / WASD 이동 · 자동 사격",
      over: "방어선 돌파!", rev: "⚡ 풀피 부활 + 8초 무적 (40 🪙)", again: "다시 도전",
      mag: "🧲 전체 자석", nuke: "☢️ 화면 핵폭발", shld: "🛡️ 회복+무적",
      boss: "⚠️ 보스 출현 · 사이버 오버로드", hint: "화면을 드래그해 이동하세요",
      statFmt: function (w, k) { return "웨이브 " + w + " · 처치 " + k; },
      upg: {
        bolt: ["🔫 플라즈마 펄스", "발사 탄환 수 증가 및 연사 속도 강화"],
        blade: ["🌀 회전 광검", "주변 적을 베어내는 회전 블레이드 추가"],
        zap: ["⚡ 체인 라이트닝", "밀집된 적 사이를 연쇄 감전시키는 번개"],
        nova: ["💥 노바 충격파", "주기적 360도 폭발로 적을 밀어내고 섬멸"],
        missile: ["🚀 유도 미사일", "엘리트와 보스를 추격하는 폭발 미사일"],
        heal: ["❤️ 나노 수리", "HP 45% 즉시 회복 + 최대 체력 +25"],
        haste: ["👟 오버드라이브", "이동속도 +16% · 경험치 자석 범위 확대"]
      }
    },
    hi: {
      lv: "लेवल", kl: "किल", sc: "स्कोर", rst: "↻ रीस्टार्ट",
      lvlH: "⚡ लेवल अप! सुपर हथियार चुनें", lvlSub: "जॉयस्टिक ड्रैग / WASD से बचें · ऑटो-फायर चालू",
      over: "झुंड ने घेर लिया!", rev: "⚡ फुल रिवाइव + 8s शील्ड (40 🪙)", again: "फिर खेलें",
      mag: "🧲 मेगा मैग्नेट", nuke: "☢️ न्यूक ब्लास्ट", shld: "🛡️ हील+शील्ड",
      boss: "⚠️ बॉस आ गया · साइबर ओवरलॉर्ड", hint: "कहीं भी ड्रैग करके चलें",
      statFmt: function (w, k) { return "वेव " + w + " · " + k + " किल"; },
      upg: {
        bolt: ["🔫 प्लाज़्मा पल्स", "तेज़ फायर और ज़्यादा गोलियां"],
        blade: ["🌀 ऑर्बिट ब्लेड", "चारों ओर घूमते लेज़र ब्लेड"],
        zap: ["⚡ चेन लाइटनिंग", "दुश्मनों के बीच कूदती बिजली"],
        nova: ["💥 नोवा शॉकवेव", "360° धमाका जो भीड़ साफ करे"],
        missile: ["🚀 होमिंग मिसाइल", "बॉस और एलीट को खोजती विस्फोटक मिसाइल"],
        heal: ["❤️ नैनो रिपेयर", "45% HP रिकवर + 25 मैक्स HP"],
        haste: ["👟 ओवरड्राइव", "+16% स्पीड और बड़ा XP मैग्नेट"]
      }
    }
  };

  var lang = "zh";
  var cv = document.getElementById("cv");
  var ctx = cv.getContext("2d");
  var W = 380, H = 560, DPR = 1;

  var $ = function (id) { return document.getElementById(id); };
  var elLv = $("v-lv"), elKl = $("v-kl"), elSc = $("v-sc"), elXp = $("xp-fill");
  var lvlOv = $("lvl-ov"), lvlCards = $("lvl-cards"), ov = $("ov"), ovSc = $("ov-sc"), ovStat = $("ov-stat");

  function applyLang(l) {
    lang = I18N[l] ? l : "zh";
    var t = I18N[lang];
    $("l-lv").textContent = t.lv;
    $("l-kl").textContent = t.kl;
    $("l-tm").textContent = t.sc;
    $("btn-rst").textContent = t.rst;
    $("lvl-h").textContent = t.lvlH;
    $("lvl-sub").textContent = t.lvlSub;
    $("ov-t").textContent = t.over;
    $("btn-rev").textContent = t.rev;
    $("btn-again").textContent = t.again;
    $("t-mag").textContent = t.mag;
    $("t-nuke").textContent = t.nuke;
    $("t-shld").textContent = t.shld;
  }

  function resize() {
    var r = cv.getBoundingClientRect();
    W = Math.max(240, Math.round(r.width || 380));
    H = Math.max(300, Math.round(r.height || 540));
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = Math.round(W * DPR);
    cv.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  }
  window.addEventListener("resize", resize);

  var S = null;
  var keys = {};
  var joy = { active: false, id: null, sx: 0, sy: 0, cx: 0, cy: 0, dx: 0, dy: 0 };

  function initGame() {
    S = {
      time: 0, score: 0, lastSent: 0, kills: 0, wave: 1,
      paused: false, over: false, shake: 0, flash: 0, hintAlpha: 1,
      p: {
        x: 0, y: 0, vx: 0, vy: 0, r: 15, hp: 100, maxHp: 100,
        speed: 175, magR: 78, xp: 0, nextXp: 16, lv: 1,
        invuln: 0, shield: 1.5, face: 0, crit: 0.14
      },
      wp: { bolt: 1, blade: 1, zap: 0, nova: 0, missile: 0 },
      cd: { bolt: 0.2, zap: 1.2, nova: 2.8, missile: 1.8, spawn: 0.1, boss: 34 },
      enemies: [], bullets: [], gems: [], parts: [], texts: [], bolts: [], rings: [],
      bladeAng: 0, bossBanner: 0
    };
    // Seed lively initial swarm around player so frame 1 is instantly action-packed
    for (var i = 0; i < 9; i++) {
      var a = (i / 9) * Math.PI * 2 + 0.3;
      var dist = 130 + (i % 3) * 38;
      spawnEnemyAt(Math.cos(a) * dist, Math.sin(a) * dist, i % 4 === 0 ? "fast" : "drone");
    }
    for (var g = 0; g < 6; g++) {
      var ga = g * 1.05;
      S.gems.push({ x: Math.cos(ga) * 68, y: Math.sin(ga) * 68, v: 4, col: "#38bdf8", heal: false, pull: false });
    }
    lvlOv.hidden = true;
    ov.hidden = true;
    syncHud();
  }

  function syncHud() {
    elLv.textContent = "Lv." + S.p.lv;
    elKl.textContent = String(S.kills);
    elSc.textContent = String(S.score);
    elXp.style.width = Math.min(100, (S.p.xp / S.p.nextXp) * 100).toFixed(1) + "%";
  }

  function addScore(pts) {
    S.score += Math.round(pts);
    elSc.textContent = String(S.score);
    if (S.score - S.lastSent >= 100) {
      S.lastSent = S.score;
      SDK.score(S.score, false);
    }
  }

  function spawnEnemyAt(x, y, kind) {
    var scale = 1 + S.time / 52;
    var cfg = {
      drone:  { r: 12, hp: 18 * scale, sp: 64 + S.wave * 3, col: "#f43f5e", dmg: 12, xp: 5, sc: 15 },
      fast:   { r: 9,  hp: 12 * scale, sp: 108 + S.wave * 4, col: "#fb923c", dmg: 10, xp: 6, sc: 20 },
      tank:   { r: 18, hp: 62 * scale, sp: 44 + S.wave * 2, col: "#a855f7", dmg: 18, xp: 14, sc: 45 },
      elite:  { r: 22, hp: 145 * scale, sp: 62 + S.wave * 2, col: "#eab308", dmg: 22, xp: 28, sc: 120 },
      boss:   { r: 34, hp: 540 * scale, sp: 58, col: "#ef4444", dmg: 28, xp: 95, sc: 600 }
    }[kind] || { r: 12, hp: 18 * scale, sp: 68, col: "#f43f5e", dmg: 12, xp: 5, sc: 15 };
    S.enemies.push({
      x: x, y: y, r: cfg.r, hp: cfg.hp, maxHp: cfg.hp, sp: cfg.sp,
      col: cfg.col, dmg: cfg.dmg, xp: cfg.xp, sc: cfg.sc, kind: kind,
      hit: 0, kbX: 0, kbY: 0, bladeCd: 0
    });
  }

  function spawnWaveEnemy() {
    var ang = Math.random() * Math.PI * 2;
    var rad = Math.hypot(W, H) * 0.55 + 36;
    var x = S.p.x + Math.cos(ang) * rad;
    var y = S.p.y + Math.sin(ang) * rad;
    var roll = Math.random();
    var kind = "drone";
    if (S.wave >= 3 && roll < 0.08) kind = "elite";
    else if (S.wave >= 2 && roll < 0.25) kind = "tank";
    else if (roll < 0.55) kind = "fast";
    spawnEnemyAt(x, y, kind);
  }

  function burst(x, y, col, n, spd) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2;
      var s = (0.35 + Math.random() * 0.85) * (spd || 110);
      S.parts.push({ x: x, y: y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, r: 2 + Math.random() * 3, col: col, life: 0.35 + Math.random() * 0.25, max: 0.6 });
    }
  }

  function popText(x, y, txt, col, big) {
    S.texts.push({ x: x, y: y, txt: txt, col: col || "#fff", big: !!big, life: 0.62 });
  }

  function damageEnemy(e, dmg, kx, ky) {
    var crit = Math.random() < S.p.crit;
    var finalDmg = crit ? dmg * 1.85 : dmg;
    e.hp -= finalDmg;
    e.hit = 0.11;
    if (kx || ky) {
      var res = e.kind === "boss" ? 0.15 : (e.kind === "tank" ? 0.45 : 1);
      e.kbX += (kx || 0) * res;
      e.kbY += (ky || 0) * res;
    }
    popText(e.x + (Math.random() - 0.5) * 14, e.y - e.r, (crit ? "💥" : "") + Math.round(finalDmg), crit ? "#fde047" : "#f8fafc", crit);
    if (e.hp <= 0) {
      S.kills++;
      addScore(e.sc);
      burst(e.x, e.y, e.col, e.kind === "boss" ? 28 : 9, e.kind === "boss" ? 210 : 120);
      if (e.kind === "boss" || e.kind === "elite") {
        S.shake = Math.max(S.shake, e.kind === "boss" ? 12 : 6);
        SDK.sfx.clear();
        for (var k = 0; k < (e.kind === "boss" ? 7 : 3); k++) {
          S.gems.push({ x: e.x + (Math.random() - 0.5) * 44, y: e.y + (Math.random() - 0.5) * 44, v: Math.ceil(e.xp / 5), col: "#fde047", heal: k === 0, pull: false });
        }
      } else {
        SDK.sfx.pop();
        var isHeal = Math.random() < 0.035;
        S.gems.push({ x: e.x, y: e.y, v: e.xp, col: isHeal ? "#4ade80" : (e.xp >= 12 ? "#c084fc" : "#38bdf8"), heal: isHeal, pull: false });
      }
      elKl.textContent = String(S.kills);
      return true;
    }
    return false;
  }

  function nearestEnemies(x, y, maxN) {
    var list = [];
    for (var i = 0; i < S.enemies.length; i++) {
      var e = S.enemies[i];
      if (e.hp <= 0) continue;
      var d2 = (e.x - x) * (e.x - x) + (e.y - y) * (e.y - y);
      if (d2 < 460 * 460) list.push({ e: e, d2: d2 });
    }
    list.sort(function (a, b) { return a.d2 - b.d2; });
    return list.slice(0, maxN).map(function (o) { return o.e; });
  }

  function openLevelUp() {
    S.paused = true;
    SDK.sfx.combo();
    var pool = ["bolt", "blade", "zap", "nova", "missile", "heal", "haste"];
    // Shuffle & pick 3 distinct upgrades
    for (var i = pool.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
    }
    var picks = pool.slice(0, 3);
    var t = I18N[lang].upg;
    lvlCards.innerHTML = "";
    picks.forEach(function (key) {
      var info = t[key];
      var parts = info[0].split(" ");
      var icon = parts[0];
      var name = parts.slice(1).join(" ");
      var curLv = S.wp[key] !== undefined ? ("Lv." + (S.wp[key] + 1)) : "BOOST";
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "scard";
      btn.innerHTML = '<div class="ic"></div><div class="meta"><b></b><span></span></div><div class="tag"></div>';
      btn.querySelector(".ic").textContent = icon;
      btn.querySelector("b").textContent = name;
      btn.querySelector("span").textContent = info[1];
      btn.querySelector(".tag").textContent = curLv;
      btn.addEventListener("click", function () {
        applyUpgrade(key);
        lvlOv.hidden = true;
        S.paused = false;
        SDK.sfx.powerup();
      });
      lvlCards.appendChild(btn);
    });
    lvlOv.hidden = false;
  }

  function applyUpgrade(key) {
    if (key === "heal") {
      S.p.maxHp += 25;
      S.p.hp = Math.min(S.p.maxHp, S.p.hp + S.p.maxHp * 0.45);
    } else if (key === "haste") {
      S.p.speed = Math.min(310, S.p.speed * 1.15);
      S.p.magR = Math.min(220, S.p.magR + 34);
      S.p.crit = Math.min(0.55, S.p.crit + 0.04);
    } else if (S.wp[key] !== undefined) {
      S.wp[key]++;
    }
    S.rings.push({ x: S.p.x, y: S.p.y, r: 10, maxR: 130, col: "#38bdf8", life: 0.35 });
  }

  function triggerGameOver() {
    S.over = true;
    SDK.sfx.gameover();
    SDK.score(S.score, true);
    ovSc.textContent = String(S.score);
    ovStat.textContent = I18N[lang].statFmt(S.wave, S.kills);
    ov.hidden = false;
  }

  function doMagnet() {
    for (var i = 0; i < S.gems.length; i++) S.gems[i].pull = true;
    S.rings.push({ x: S.p.x, y: S.p.y, r: 16, maxR: 260, col: "#38bdf8", life: 0.48 });
    SDK.sfx.powerup();
  }

  function doNuke() {
    S.flash = 0.75;
    S.shake = 16;
    S.rings.push({ x: S.p.x, y: S.p.y, r: 20, maxR: 380, col: "#f43f5e", life: 0.55 });
    for (var i = S.enemies.length - 1; i >= 0; i--) {
      var e = S.enemies[i];
      var dmg = e.kind === "boss" ? e.maxHp * 0.45 : e.maxHp + 999;
      if (damageEnemy(e, dmg, 0, 0)) S.enemies.splice(i, 1);
    }
    SDK.sfx.clear();
  }

  function doShieldRevive() {
    S.over = false;
    S.paused = false;
    ov.hidden = true;
    S.p.hp = S.p.maxHp;
    S.p.shield = 8.0;
    S.p.invuln = 1.5;
    S.rings.push({ x: S.p.x, y: S.p.y, r: 15, maxR: 200, col: "#fde047", life: 0.45 });
    for (var i = 0; i < S.enemies.length; i++) {
      var e = S.enemies[i];
      var dx = e.x - S.p.x, dy = e.y - S.p.y, d = Math.hypot(dx, dy) || 1;
      if (d < 220) { e.kbX += (dx / d) * 320; e.kbY += (dy / d) * 320; }
    }
    SDK.sfx.powerup();
  }

  function wireBuy(btnId, itemId, cost, names, fn) {
    $(btnId).addEventListener("click", function () {
      SDK.buyItem(itemId, cost, names).then(function (ok) { if (ok) fn(); });
    });
  }
  wireBuy("it-mag", "magnet", 15, { zh: "全屏吸晶", hant: "全屏吸晶", en: "Mega Magnet", ko: "전체 자석", hi: "मेगा मैग्नेट" }, doMagnet);
  wireBuy("it-nuke", "nuke", 25, { zh: "核爆清屏", hant: "核爆清屏", en: "Screen Nuke", ko: "화면 핵폭발", hi: "न्यूक ब्लास्ट" }, doNuke);
  wireBuy("it-shld", "shield", 40, { zh: "满血+8秒无敌护盾", hant: "滿血+8秒無敵護盾", en: "Full Heal + 8s Shield", ko: "풀피+8초 무적", hi: "फुल हील + 8s शील्ड" }, doShieldRevive);
  wireBuy("btn-rev", "revive", 40, { zh: "满血复活+8秒无敌", hant: "滿血復活+8秒無敵", en: "Revive + 8s Shield", ko: "풀피 부활+8초 무적", hi: "फुल रिवाइव + 8s शील्ड" }, doShieldRevive);

  $("btn-rst").addEventListener("click", function () { SDK.sfx.click(); initGame(); });
  $("btn-again").addEventListener("click", function () { SDK.sfx.click(); initGame(); });

  // Input: touch/mouse virtual joystick + keyboard WASD/arrows
  function ptPos(ev) {
    var r = cv.getBoundingClientRect();
    return { x: ev.clientX - r.left, y: ev.clientY - r.top };
  }
  cv.addEventListener("pointerdown", function (ev) {
    var p = ptPos(ev);
    joy.active = true; joy.id = ev.pointerId;
    joy.sx = p.x; joy.sy = p.y; joy.cx = p.x; joy.cy = p.y;
    // Also give an immediate gentle nudge toward tapped point relative to center
    var dx = p.x - W / 2, dy = p.y - H / 2, d = Math.hypot(dx, dy);
    if (d > 14) { joy.dx = dx / d; joy.dy = dy / d; }
    S.hintAlpha = 0;
    try { cv.setPointerCapture(ev.pointerId); } catch (_) {}
  });
  cv.addEventListener("pointermove", function (ev) {
    if (!joy.active || ev.pointerId !== joy.id) return;
    var p = ptPos(ev);
    var dx = p.x - joy.sx, dy = p.y - joy.sy;
    var d = Math.hypot(dx, dy);
    var maxR = 46;
    if (d > 4) {
      var cl = Math.min(d, maxR);
      joy.cx = joy.sx + (dx / d) * cl;
      joy.cy = joy.sy + (dy / d) * cl;
      joy.dx = dx / d;
      joy.dy = dy / d;
    }
  });
  function endJoy(ev) {
    if (joy.active && ev.pointerId === joy.id) {
      joy.active = false; joy.dx = 0; joy.dy = 0;
    }
  }
  cv.addEventListener("pointerup", endJoy);
  cv.addEventListener("pointercancel", endJoy);

  window.addEventListener("keydown", function (e) { keys[e.code] = true; S.hintAlpha = 0; });
  window.addEventListener("keyup", function (e) { keys[e.code] = false; });

  function update(dt) {
    if (S.paused || S.over) return;
    S.time += dt;
    S.wave = 1 + Math.floor(S.time / 22);
    if (S.shake > 0) S.shake = Math.max(0, S.shake - dt * 32);
    if (S.flash > 0) S.flash = Math.max(0, S.flash - dt * 2.2);
    if (S.bossBanner > 0) S.bossBanner = Math.max(0, S.bossBanner - dt);
    if (S.p.invuln > 0) S.p.invuln = Math.max(0, S.p.invuln - dt);
    if (S.p.shield > 0) S.p.shield = Math.max(0, S.p.shield - dt);

    // Movement vector
    var mx = 0, my = 0;
    if (keys.KeyW || keys.ArrowUp) my -= 1;
    if (keys.KeyS || keys.ArrowDown) my += 1;
    if (keys.KeyA || keys.ArrowLeft) mx -= 1;
    if (keys.KeyD || keys.ArrowRight) mx += 1;
    if (joy.active) { mx = joy.dx; my = joy.dy; }
    var ml = Math.hypot(mx, my);
    if (ml > 0.05) {
      mx /= ml; my /= ml;
      S.p.vx = mx * S.p.speed;
      S.p.vy = my * S.p.speed;
      S.p.face = Math.atan2(my, mx);
    } else {
      S.p.vx *= 0.78; S.p.vy *= 0.78;
    }
    S.p.x += S.p.vx * dt;
    S.p.y += S.p.vy * dt;

    // Spawner
    S.cd.spawn -= dt;
    var cap = Math.min(85, 22 + S.wave * 7);
    if (S.cd.spawn <= 0 && S.enemies.length < cap) {
      var batch = Math.min(4, 1 + Math.floor(S.wave / 2));
      for (var b = 0; b < batch; b++) spawnWaveEnemy();
      S.cd.spawn = Math.max(0.24, 1.05 - S.wave * 0.08);
    }
    S.cd.boss -= dt;
    if (S.cd.boss <= 0) {
      var ba = Math.random() * Math.PI * 2;
      spawnEnemyAt(S.p.x + Math.cos(ba) * 280, S.p.y + Math.sin(ba) * 280, "boss");
      S.bossBanner = 3.2;
      S.cd.boss = 42;
      SDK.sfx.combo();
    }

    // Weapon 1: Plasma Pulse Bolts
    S.cd.bolt -= dt;
    if (S.cd.bolt <= 0 && S.enemies.length) {
      var cnt = Math.min(5, S.wp.bolt);
      var targets = nearestEnemies(S.p.x, S.p.y, cnt);
      if (targets.length) {
        for (var bi = 0; bi < cnt; bi++) {
          var tg = targets[bi % targets.length];
          var ang = Math.atan2(tg.y - S.p.y, tg.x - S.p.x) + (bi - (cnt - 1) / 2) * 0.14;
          S.bullets.push({
            x: S.p.x, y: S.p.y, vx: Math.cos(ang) * 440, vy: Math.sin(ang) * 440,
            r: 5, dmg: 14 + S.wp.bolt * 5, pierce: S.wp.bolt >= 3 ? 2 : 1,
            col: "#38bdf8", life: 1.2, homing: false, hitSet: []
          });
        }
        S.cd.bolt = Math.max(0.22, 0.56 - S.wp.bolt * 0.055);
      }
    }

    // Weapon 2: Orbiting Blades
    S.bladeAng += dt * (2.9 + S.wp.blade * 0.45);
    var nBlades = Math.min(6, S.wp.blade + 1);
    var bRad = 54 + Math.min(28, S.wp.blade * 5);

    // Weapon 3: Chain Lightning
    if (S.wp.zap > 0) {
      S.cd.zap -= dt;
      if (S.cd.zap <= 0) {
        var zt = nearestEnemies(S.p.x, S.p.y, 2 + S.wp.zap);
        if (zt.length) {
          var pts = [{ x: S.p.x, y: S.p.y }];
          for (var zi = 0; zi < zt.length; zi++) {
            pts.push({ x: zt[zi].x, y: zt[zi].y });
            damageEnemy(zt[zi], 20 + S.wp.zap * 9, 0, 0);
          }
          S.bolts.push({ pts: pts, life: 0.24 });
          S.cd.zap = Math.max(0.75, 1.85 - S.wp.zap * 0.16);
        }
      }
    }

    // Weapon 4: Nova Pulse
    if (S.wp.nova > 0) {
      S.cd.nova -= dt;
      if (S.cd.nova <= 0) {
        var nr = 105 + S.wp.nova * 22;
        S.rings.push({ x: S.p.x, y: S.p.y, r: 12, maxR: nr, col: "#c084fc", life: 0.38 });
        for (var ni = S.enemies.length - 1; ni >= 0; ni--) {
          var ne = S.enemies[ni];
          var ndx = ne.x - S.p.x, ndy = ne.y - S.p.y, nd = Math.hypot(ndx, ndy) || 1;
          if (nd <= nr + ne.r) {
            if (damageEnemy(ne, 22 + S.wp.nova * 11, (ndx / nd) * 210, (ndy / nd) * 210)) {
              S.enemies.splice(ni, 1);
            }
          }
        }
        S.cd.nova = Math.max(1.4, 3.0 - S.wp.nova * 0.22);
      }
    }

    // Weapon 5: Homing Missiles
    if (S.wp.missile > 0) {
      S.cd.missile -= dt;
      if (S.cd.missile <= 0 && S.enemies.length) {
        var mcnt = Math.min(4, S.wp.missile);
        for (var mi = 0; mi < mcnt; mi++) {
          var ma = S.p.face + (mi - (mcnt - 1) / 2) * 0.6;
          S.bullets.push({
            x: S.p.x, y: S.p.y, vx: Math.cos(ma) * 260, vy: Math.sin(ma) * 260,
            r: 6, dmg: 32 + S.wp.missile * 14, pierce: 1,
            col: "#f472b6", life: 2.2, homing: true, hitSet: []
          });
        }
        S.cd.missile = Math.max(0.85, 2.1 - S.wp.missile * 0.18);
      }
    }

    // Update bullets
    for (var i = S.bullets.length - 1; i >= 0; i--) {
      var b = S.bullets[i];
      b.life -= dt;
      if (b.homing && S.enemies.length) {
        var ht = nearestEnemies(b.x, b.y, 1)[0];
        if (ht) {
          var ta = Math.atan2(ht.y - b.y, ht.x - b.x);
          b.vx += (Math.cos(ta) * 340 - b.vx) * Math.min(1, dt * 6);
          b.vy += (Math.sin(ta) * 340 - b.vy) * Math.min(1, dt * 6);
        }
      }
      b.x += b.vx * dt; b.y += b.vy * dt;
      var dead = b.life <= 0;
      for (var ei = S.enemies.length - 1; ei >= 0 && !dead; ei--) {
        var e = S.enemies[ei];
        if (b.hitSet.indexOf(e) !== -1) continue;
        var d = Math.hypot(e.x - b.x, e.y - b.y);
        if (d < e.r + b.r) {
          b.hitSet.push(e);
          if (b.homing) {
            S.rings.push({ x: b.x, y: b.y, r: 8, maxR: 62, col: "#f472b6", life: 0.25 });
            for (var ai = S.enemies.length - 1; ai >= 0; ai--) {
              var ae = S.enemies[ai];
              if (Math.hypot(ae.x - b.x, ae.y - b.y) < 62 + ae.r) {
                if (damageEnemy(ae, b.dmg, 0, 0)) S.enemies.splice(ai, 1);
              }
            }
            dead = true;
          } else {
            var sp = Math.hypot(b.vx, b.vy) || 1;
            if (damageEnemy(e, b.dmg, (b.vx / sp) * 85, (b.vy / sp) * 85)) S.enemies.splice(ei, 1);
            b.pierce--;
            if (b.pierce <= 0) dead = true;
          }
        }
      }
      if (dead) S.bullets.splice(i, 1);
    }

    // Update enemies + blade collision + player contact
    for (var ei2 = S.enemies.length - 1; ei2 >= 0; ei2--) {
      var e2 = S.enemies[ei2];
      if (e2.hp <= 0) { S.enemies.splice(ei2, 1); continue; }
      if (e2.hit > 0) e2.hit -= dt;
      if (e2.bladeCd > 0) e2.bladeCd -= dt;
      var dx = S.p.x - e2.x, dy = S.p.y - e2.y, dist = Math.hypot(dx, dy) || 1;
      e2.x += ((dx / dist) * e2.sp + e2.kbX) * dt;
      e2.y += ((dy / dist) * e2.sp + e2.kbY) * dt;
      e2.kbX *= 0.85; e2.kbY *= 0.85;

      // Orbit blades hit check
      if (e2.bladeCd <= 0 && dist < bRad + e2.r + 14) {
        for (var bi2 = 0; bi2 < nBlades; bi2++) {
          var ba2 = S.bladeAng + (bi2 / nBlades) * Math.PI * 2;
          var bx = S.p.x + Math.cos(ba2) * bRad;
          var by = S.p.y + Math.sin(ba2) * bRad;
          if (Math.hypot(e2.x - bx, e2.y - by) < e2.r + 13) {
            e2.bladeCd = 0.28;
            if (damageEnemy(e2, 15 + S.wp.blade * 7, (-dx / dist) * 140, (-dy / dist) * 140)) {
              S.enemies.splice(ei2, 1);
            }
            break;
          }
        }
        if (e2.hp <= 0) continue;
      }

      // Contact with player
      if (dist < e2.r + S.p.r - 2) {
        if (S.p.shield > 0) {
          e2.kbX = (-dx / dist) * 260; e2.kbY = (-dy / dist) * 260;
          if (damageEnemy(e2, 24, 0, 0)) S.enemies.splice(ei2, 1);
        } else if (S.p.invuln <= 0) {
          S.p.hp -= e2.dmg;
          S.p.invuln = 0.45;
          S.shake = 9;
          burst(S.p.x, S.p.y, "#ef4444", 10, 140);
          if (S.p.hp <= 0) { S.p.hp = 0; triggerGameOver(); return; }
        }
      }
    }

    // Gems magnet + pickup
    for (var gi = S.gems.length - 1; gi >= 0; gi--) {
      var gm = S.gems[gi];
      var gdx = S.p.x - gm.x, gdy = S.p.y - gm.y, gd = Math.hypot(gdx, gdy) || 1;
      if (gd < S.p.magR) gm.pull = true;
      if (gm.pull) {
        var spd = 420;
        gm.x += (gdx / gd) * spd * dt;
        gm.y += (gdy / gd) * spd * dt;
      }
      if (gd < S.p.r + 10) {
        if (gm.heal) {
          S.p.hp = Math.min(S.p.maxHp, S.p.hp + 26);
          popText(S.p.x, S.p.y - 20, "+26 HP", "#4ade80", true);
        } else {
          S.p.xp += gm.v;
          addScore(gm.v * 2);
        }
        S.gems.splice(gi, 1);
        if (S.p.xp >= S.p.nextXp) {
          S.p.xp -= S.p.nextXp;
          S.p.lv++;
          S.p.nextXp = Math.round(S.p.nextXp * 1.32 + 8);
          syncHud();
          openLevelUp();
          return;
        }
        syncHud();
      }
    }

    // FX decay
    for (var pi = S.parts.length - 1; pi >= 0; pi--) {
      var pt = S.parts[pi];
      pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vx *= 0.94; pt.vy *= 0.94; pt.life -= dt;
      if (pt.life <= 0) S.parts.splice(pi, 1);
    }
    for (var ti = S.texts.length - 1; ti >= 0; ti--) {
      var tx = S.texts[ti]; tx.y -= 36 * dt; tx.life -= dt;
      if (tx.life <= 0) S.texts.splice(ti, 1);
    }
    for (var li = S.bolts.length - 1; li >= 0; li--) {
      S.bolts[li].life -= dt; if (S.bolts[li].life <= 0) S.bolts.splice(li, 1);
    }
    for (var ri = S.rings.length - 1; ri >= 0; ri--) {
      var rg = S.rings[ri]; rg.life -= dt; rg.r += (rg.maxR - rg.r) * Math.min(1, dt * 11);
      if (rg.life <= 0) S.rings.splice(ri, 1);
    }
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    // Deep cyber background
    var bg = ctx.createRadialGradient(W * 0.5, H * 0.4, 20, W * 0.5, H * 0.5, Math.max(W, H) * 0.8);
    bg.addColorStop(0, "#1d1144");
    bg.addColorStop(1, "#080414");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    var sx = S.shake ? (Math.random() - 0.5) * S.shake : 0;
    var sy = S.shake ? (Math.random() - 0.5) * S.shake : 0;
    var camX = S.p.x - W / 2 + sx;
    var camY = S.p.y - H / 2 + sy;

    // Scrolling neon cyber grid
    var gs = 48;
    var ox = ((-camX % gs) + gs) % gs;
    var oy = ((-camY % gs) + gs) % gs;
    ctx.strokeStyle = "rgba(139,92,246,0.14)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (var gx = ox; gx < W; gx += gs) { ctx.moveTo(gx, 0); ctx.lineTo(gx, H); }
    for (var gy = oy; gy < H; gy += gs) { ctx.moveTo(0, gy); ctx.lineTo(W, gy); }
    ctx.stroke();

    ctx.save();
    ctx.translate(-camX, -camY);

    // Shockwave rings
    for (var ri = 0; ri < S.rings.length; ri++) {
      var rg = S.rings[ri];
      ctx.globalAlpha = Math.max(0, rg.life * 2.2);
      ctx.strokeStyle = rg.col;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(rg.x, rg.y, rg.r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // XP Gems
    for (var gi = 0; gi < S.gems.length; gi++) {
      var gm = S.gems[gi];
      ctx.fillStyle = gm.col;
      ctx.beginPath();
      ctx.moveTo(gm.x, gm.y - 6);
      ctx.lineTo(gm.x + 5, gm.y);
      ctx.lineTo(gm.x, gm.y + 6);
      ctx.lineTo(gm.x - 5, gm.y);
      ctx.closePath();
      ctx.fill();
    }

    // Enemies
    for (var ei = 0; ei < S.enemies.length; ei++) {
      var e = S.enemies[ei];
      if (Math.abs(e.x - S.p.x) > W * 0.7 || Math.abs(e.y - S.p.y) > H * 0.7) continue;
      ctx.fillStyle = e.hit > 0 ? "#ffffff" : e.col;
      ctx.beginPath();
      if (e.kind === "tank" || e.kind === "boss") {
        // Hexagon heavy mech
        for (var s = 0; s < 6; s++) {
          var a = (s / 6) * Math.PI * 2 + S.time;
          var px = e.x + Math.cos(a) * e.r, py = e.y + Math.sin(a) * e.r;
          if (s === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath();
      } else {
        ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.45)";
      ctx.lineWidth = e.kind === "boss" ? 3 : 1.5;
      ctx.stroke();
      // HP bar for elite / boss / damaged tank
      if (e.kind === "boss" || e.kind === "elite" || (e.kind === "tank" && e.hp < e.maxHp)) {
        var bw = e.r * 2.1;
        ctx.fillStyle = "rgba(0,0,0,0.6)";
        ctx.fillRect(e.x - bw / 2, e.y - e.r - 10, bw, 5);
        ctx.fillStyle = e.kind === "boss" ? "#ef4444" : "#fde047";
        ctx.fillRect(e.x - bw / 2, e.y - e.r - 10, bw * Math.max(0, e.hp / e.maxHp), 5);
      }
    }

    // Orbit blades
    var nBlades = Math.min(6, S.wp.blade + 1);
    var bRad = 54 + Math.min(28, S.wp.blade * 5);
    for (var bi = 0; bi < nBlades; bi++) {
      var ba = S.bladeAng + (bi / nBlades) * Math.PI * 2;
      var bx = S.p.x + Math.cos(ba) * bRad;
      var by = S.p.y + Math.sin(ba) * bRad;
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(ba + Math.PI / 2);
      ctx.fillStyle = "#22d3ee";
      ctx.shadowColor = "#22d3ee";
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.ellipse(0, 0, 14, 4.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Chain lightning arcs
    for (var li = 0; li < S.bolts.length; li++) {
      var bl = S.bolts[li];
      ctx.strokeStyle = "#fde047";
      ctx.lineWidth = 3;
      ctx.beginPath();
      for (var k = 0; k < bl.pts.length; k++) {
        var p = bl.pts[k];
        if (k === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x + (Math.random() - 0.5) * 8, p.y + (Math.random() - 0.5) * 8);
      }
      ctx.stroke();
    }

    // Bullets
    for (var ui = 0; ui < S.bullets.length; ui++) {
      var b = S.bullets[ui];
      ctx.fillStyle = b.col;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Player Neon Mech
    ctx.save();
    ctx.translate(S.p.x, S.p.y);
    if (S.p.shield > 0) {
      ctx.strokeStyle = "#fde047";
      ctx.lineWidth = 3;
      ctx.globalAlpha = 0.7 + 0.3 * Math.sin(S.time * 12);
      ctx.beginPath();
      ctx.arc(0, 0, S.p.r + 10, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    var grd = ctx.createRadialGradient(-4, -4, 2, 0, 0, S.p.r + 2);
    grd.addColorStop(0, "#ffffff");
    grd.addColorStop(0.4, "#38bdf8");
    grd.addColorStop(1, "#7c3aed");
    ctx.fillStyle = S.p.invuln > 0 && Math.floor(S.time * 20) % 2 ? "#f43f5e" : grd;
    ctx.beginPath();
    ctx.arc(0, 0, S.p.r, 0, Math.PI * 2);
    ctx.fill();
    // Directional visor
    ctx.fillStyle = "#fde047";
    ctx.beginPath();
    ctx.arc(Math.cos(S.p.face) * 7, Math.sin(S.p.face) * 7, 4.2, 0, Math.PI * 2);
    ctx.fill();
    // Player HP bar below feet
    ctx.fillStyle = "rgba(0,0,0,0.65)";
    ctx.fillRect(-20, S.p.r + 6, 40, 5);
    ctx.fillStyle = S.p.hp / S.p.maxHp > 0.35 ? "#4ade80" : "#ef4444";
    ctx.fillRect(-20, S.p.r + 6, 40 * (S.p.hp / S.p.maxHp), 5);
    ctx.restore();

    // Particles
    for (var pi = 0; pi < S.parts.length; pi++) {
      var pt = S.parts[pi];
      ctx.globalAlpha = Math.max(0, pt.life / pt.max);
      ctx.fillStyle = pt.col;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Floating Damage Popups
    ctx.textAlign = "center";
    for (var ti = 0; ti < S.texts.length; ti++) {
      var tx = S.texts[ti];
      ctx.globalAlpha = Math.min(1, tx.life * 2);
      ctx.font = (tx.big ? "900 15px " : "800 12px ") + "system-ui,sans-serif";
      ctx.fillStyle = tx.col;
      ctx.fillText(tx.txt, tx.x, tx.y);
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    // Screen Nuke Flash
    if (S.flash > 0) {
      ctx.fillStyle = "rgba(255,255,255," + (S.flash * 0.65) + ")";
      ctx.fillRect(0, 0, W, H);
    }

    // Virtual Joystick overlay
    if (joy.active) {
      ctx.strokeStyle = "rgba(196,181,253,0.45)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(joy.sx, joy.sy, 46, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = "rgba(56,189,248,0.65)";
      ctx.beginPath();
      ctx.arc(joy.cx, joy.cy, 20, 0, Math.PI * 2);
      ctx.fill();
    }

    // Boss warning banner
    if (S.bossBanner > 0) {
      ctx.fillStyle = "rgba(239,68,68,0.88)";
      ctx.fillRect(0, 14, W, 30);
      ctx.fillStyle = "#fff";
      ctx.font = "900 13px system-ui,sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(I18N[lang].boss, W / 2, 34);
    } else if (S.hintAlpha > 0 && S.time < 6) {
      ctx.fillStyle = "rgba(15,10,36,0.72)";
      ctx.fillRect(W / 2 - 115, H - 42, 230, 26);
      ctx.fillStyle = "#e9d5ff";
      ctx.font = "700 12px system-ui,sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(I18N[lang].hint, W / 2, H - 25);
    }
  }

  var last = performance.now();
  function loop(now) {
    var dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    update(dt);
    draw();
    requestAnimationFrame(loop);
  }

  resize();
  initGame();
  SDK.onLang(applyLang);
  SDK.ready({ slug: "survivor-pulse" });
  requestAnimationFrame(loop);
})();
