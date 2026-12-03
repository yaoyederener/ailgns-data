(function () {
  "use strict";
  var SDK = window.AIL_GAME || {
    ready: function () {}, score: function () {}, save: function () {}, onSave: function () {},
    buyItem: function () { return Promise.resolve(false); },
    onLang: function (fn) { fn("zh"); },
    sfx: { click: function () {}, tile: function () {}, drop: function () {}, pop: function () {}, combo: function () {}, clear: function () {}, jackpot: function () {}, powerup: function () {}, shield: function () {}, boom: function () {}, gameover: function () {} }
  };

  var I18N = {
    zh: {
      pw: "永久总战力", ch: "章节 Boss", bx: "宝箱 / 阶位", auto: "🤖 自动开", autoOn: "⚡ 自动中",
      pack: "📦 +35 神装箱", myth: "👑 必出金/红装", awak: "🔥 永久觉醒+45%",
      tapChest: "点宝箱狂爆神装！", openBtn: "⚡ 开启宝箱", eq: "⚡ 装备", sl: "🔥 熔炼",
      noChest: "宝箱用完啦！击杀 Boss 或 15🪙 领 35 箱",
      awkBadge: function (lv) { return "神格觉醒 Lv." + lv; },
      slots: ["武器", "铠甲", "头盔", "战靴", "戒指", "圣徽"],
      rarities: ["普通", "精良", "稀有", "史诗", "金色传说", "🔴 神话红装"],
      bosses: ["熔岩巨魔", "暗影魔龙", "虚空泰坦", "雷霆战神", "星渊魔皇", "创世神王"]
    },
    hant: {
      pw: "永久總戰力", ch: "章節 Boss", bx: "寶箱 / 階位", auto: "🤖 自動開", autoOn: "⚡ 自動中",
      pack: "📦 +35 神裝箱", myth: "👑 必出金/紅裝", awak: "🔥 永久覺醒+45%",
      tapChest: "點寶箱狂爆神裝！", openBtn: "⚡ 開啟寶箱", eq: "⚡ 裝備", sl: "🔥 熔煉",
      noChest: "寶箱用完啦！擊殺 Boss 或 15🪙 領 35 箱",
      awkBadge: function (lv) { return "神格覺醒 Lv." + lv; },
      slots: ["武器", "鎧甲", "頭盔", "戰靴", "戒指", "聖徽"],
      rarities: ["普通", "精良", "稀有", "史詩", "金色傳說", "🔴 神話紅裝"],
      bosses: ["熔岩巨魔", "暗影魔龍", "虛空泰坦", "雷霆戰神", "星淵魔皇", "創世神王"]
    },
    en: {
      pw: "PERM POWER", ch: "BOSS STAGE", bx: "CHESTS / TIER", auto: "🤖 Auto", autoOn: "⚡ Auto ON",
      pack: "📦 +35 Chests", myth: "👑 Mythic/Red", awak: "🔥 Perm +45% PWR",
      tapChest: "TAP CHEST FOR MYTHIC LOOT!", openBtn: "⚡ Open Chest", eq: "⚡ Equip", sl: "🔥 Salvage",
      noChest: "Out of chests! Slay Boss or grab 35 chests!",
      awkBadge: function (lv) { return "Awakened Lv." + lv; },
      slots: ["Weapon", "Armor", "Helm", "Boots", "Ring", "Relic"],
      rarities: ["Common", "Uncommon", "Rare", "Epic", "Gold Mythic", "🔴 RED SUPREME"],
      bosses: ["Magma Troll", "Shadow Dragon", "Void Titan", "Thunder Lord", "Abyss Emperor", "Genesis God"]
    },
    ko: {
      pw: "영구 전투력", ch: "보스 챕터", bx: "상자 / 등급", auto: "🤖 자동", autoOn: "⚡ 자동중",
      pack: "📦 +35 상자", myth: "👑 신화 확정", awak: "🔥 영구 각성+45%",
      tapChest: "상자를 탭해 신화 장비 획득!", openBtn: "⚡ 상자 열기", eq: "⚡ 장착", sl: "🔥 분해",
      noChest: "상자 소진! 보스 처치 또는 35상자 충전!",
      awkBadge: function (lv) { return "영구 각성 Lv." + lv; },
      slots: ["무기", "갑옷", "투구", "부츠", "반지", "성물"],
      rarities: ["일반", "고급", "희귀", "영웅", "골드 전설", "🔴 레드 신화"],
      bosses: ["마그마 트롤", "어둠 드래곤", "공허 타이탄", "번개 군주", "심연 황제", "창세 신왕"]
    },
    hi: {
      pw: "स्थायी शक्ति", ch: "बॉस अध्याय", bx: "चेस्ट / टियर", auto: "🤖 ऑटो", autoOn: "⚡ ऑटो चालू",
      pack: "📦 +35 चेस्ट", myth: "👑 मिथिक गारंटी", awak: "🔥 स्थायी +45%",
      tapChest: "महान हथियार पाने के लिए चेस्ट खोलें!", openBtn: "⚡ चेस्ट खोलें", eq: "⚡ पहनें", sl: "🔥 पिघलाएं",
      noChest: "चेस्ट खत्म! बॉस हराएं या +35 चेस्ट लें!",
      awkBadge: function (lv) { return "अवेकनिंग Lv." + lv; },
      slots: ["हथियार", "कवच", "हेल्मेट", "जूते", "अंगूठी", "ताबीज"],
      rarities: ["सामान्य", "अच्छा", "दुर्लभ", "एपिक", "गोल्ड मिथिक", "🔴 रेड सुप्रीम"],
      bosses: ["लावा दानव", "शैडो ड्रैगन", "वॉइड टाइटन", "थंडर लॉर्ड", "एबिस सम्राट", "सृजन देव"]
    }
  };

  var SLOT_ICONS = ["⚔️", "🛡️", "🪖", "👢", "💍", "🔮"];
  var RAR_COLORS = ["#cbd5e1", "#4ade80", "#38bdf8", "#c084fc", "#facc15", "#ef4444"];
  var RAR_MULT = [1.0, 1.45, 2.2, 3.6, 6.2, 11.5];

  var lang = "zh";
  var cv = document.getElementById("cv");
  var ctx = cv.getContext("2d");
  var W = 380, H = 260, DPR = 1;
  var $ = function (id) { return document.getElementById(id); };

  // Permanent wallet-backed state!
  var P = {
    lv: 1, exp: 0, tier: 1, tierExp: 0,
    chapter: 1, chests: 28, awaken: 0,
    gear: [
      { slot: 0, r: 1, lv: 1, atk: 18, hp: 20, crit: 3, pwr: 42 },
      { slot: 1, r: 1, lv: 1, atk: 4,  hp: 65, crit: 1, pwr: 38 },
      null, null, null, null
    ]
  };

  var S = {
    time: 0, auto: false, autoCd: 0,
    pending: null,
    heroHp: 200, heroMaxHp: 200, heroAtk: 30, heroCrit: 0.12, power: 120,
    bossHp: 320, bossMaxHp: 320, bossHit: 0, heroLunge: 0, bossLunge: 0,
    atkCd: 0.4, bossCd: 1.4,
    chestPulse: 0, beamCol: "", beamAlpha: 0,
    shake: 0, parts: [], floats: [], slashes: []
  };

  function calcStats() {
    var atk = 18 + P.lv * 5;
    var hp = 140 + P.lv * 32;
    var crit = 0.08 + P.awaken * 0.07;
    for (var i = 0; i < 6; i++) {
      var g = P.gear[i];
      if (!g) continue;
      atk += g.atk;
      hp += g.hp;
      crit += (g.crit || 0) / 100;
    }
    var awkMult = 1 + P.awaken * 0.45;
    S.heroAtk = Math.round(atk * awkMult);
    S.heroMaxHp = Math.round(hp * awkMult);
    S.heroCrit = Math.min(0.85, crit);
    S.power = Math.round((S.heroAtk * 4.5 + S.heroMaxHp * 0.85) * (1 + S.heroCrit));
    if (S.heroHp > S.heroMaxHp) S.heroHp = S.heroMaxHp;
  }

  function spawnBoss() {
    S.bossMaxHp = Math.round(240 * Math.pow(1.62, P.chapter - 1));
    S.bossHp = S.bossMaxHp;
    S.heroHp = S.heroMaxHp;
  }

  function persistSave() {
    calcStats();
    SDK.save(P);
    SDK.score(S.power, false);
  }

  function rollLoot(minRarity) {
    var slot = Math.floor(Math.random() * 6);
    var roll = Math.random();
    var tBonus = Math.min(0.45, (P.tier - 1) * 0.055);
    var r = 1;
    if (roll < 0.015 + tBonus * 0.12) r = 6;
    else if (roll < 0.065 + tBonus * 0.35) r = 5;
    else if (roll < 0.19 + tBonus * 0.6) r = 4;
    else if (roll < 0.42 + tBonus * 0.5) r = 3;
    else if (roll < 0.72) r = 2;
    if (minRarity && r < minRarity) r = minRarity;

    var lv = Math.max(1, P.lv + Math.floor(Math.random() * 3) - 1);
    var base = (12 + lv * 7.5 + P.chapter * 6) * RAR_MULT[r - 1];
    var isOff = (slot === 0 || slot === 4 || slot === 5);
    var atk = Math.round(base * (isOff ? 0.95 : 0.35) * (0.9 + Math.random() * 0.22));
    var hp = Math.round(base * (isOff ? 1.1 : 3.2) * (0.9 + Math.random() * 0.22));
    var crit = r >= 3 ? Math.round((r - 1) * 2 + Math.random() * 3) : 1;
    var pwr = Math.round(atk * 4.5 + hp * 0.85 + crit * 18);
    return { slot: slot, r: r, lv: lv, atk: atk, hp: hp, crit: crit, pwr: pwr };
  }

  function openChest(forceMinRarity, free) {
    if (!free && P.chests <= 0) {
      SDK.sfx.drop();
      renderLootBar();
      return;
    }
    if (!free) P.chests--;
    // Auto-salvage previous pending item if lower power so tapping feels lightning-fast!
    if (S.pending) salvagePending(true);

    var item = rollLoot(forceMinRarity);
    S.pending = item;
    S.chestPulse = 1;
    S.beamCol = RAR_COLORS[item.r - 1];
    S.beamAlpha = item.r >= 5 ? 1.0 : 0.65;
    S.shake = item.r >= 5 ? 13 : (item.r >= 4 ? 7 : 3);
    burst(W * 0.5, H * 0.72, S.beamCol, item.r >= 5 ? 34 : 14);
    if (item.r >= 5) {
      SDK.sfx.jackpot();
      S.floats.push({ x: W * 0.5, y: H * 0.42, txt: I18N[lang].rarities[item.r - 1] + "!", col: S.beamCol, big: true, life: 1.25 });
    } else if (item.r >= 3) {
      SDK.sfx.combo(item.r);
    } else {
      SDK.sfx.pop(item.r);
    }
    P.exp += 12 + item.r * 5;
    if (P.exp >= P.lv * 45) { P.exp = 0; P.lv++; }
    persistSave();
    renderAllUI();
  }

  function equipPending() {
    if (!S.pending) return;
    var prev = P.gear[S.pending.slot];
    P.gear[S.pending.slot] = S.pending;
    S.pending = null;
    if (prev) {
      P.tierExp += prev.r * 10;
      checkTierUp();
    }
    calcStats();
    S.heroHp = S.heroMaxHp;
    burst(W * 0.24, H * 0.44, "#fde047", 18);
    SDK.sfx.powerup();
    persistSave();
    renderAllUI();
  }

  function salvagePending(silent) {
    if (!S.pending) return;
    P.tierExp += S.pending.r * 14 + 8;
    checkTierUp();
    S.pending = null;
    if (!silent) {
      SDK.sfx.click();
      persistSave();
      renderAllUI();
    }
  }

  function checkTierUp() {
    var need = P.tier * 80;
    if (P.tierExp >= need && P.tier < 12) {
      P.tierExp -= need;
      P.tier++;
      S.floats.push({ x: W * 0.5, y: H * 0.3, txt: "CHEST TIER T" + P.tier + " ▲!", col: "#38bdf8", big: true, life: 1.1 });
      SDK.sfx.clear();
    }
  }

  function renderSlots() {
    var box = $("slots");
    box.innerHTML = "";
    var names = I18N[lang].slots;
    for (var i = 0; i < 6; i++) {
      var g = P.gear[i];
      var d = document.createElement("div");
      d.className = "slot" + (g ? (" r" + g.r) : "");
      d.innerHTML = '<span class="ic"></span><b></b>';
      d.querySelector(".ic").textContent = SLOT_ICONS[i];
      d.querySelector("b").textContent = g ? ("Lv." + g.lv) : names[i];
      box.appendChild(d);
    }
  }

  function renderLootBar() {
    var bar = $("loot-bar");
    var t = I18N[lang];
    if (!S.pending) {
      bar.innerHTML = '<div class="loot-meta"><b>' + (P.chests > 0 ? t.tapChest : t.noChest) + '</b><span>' + t.awkBadge(P.awaken) + ' · Chest Tier T' + P.tier + '</span></div><button type="button" class="lbtn open" id="btn-open-now">' + t.openBtn + ' (' + P.chests + ')</button>';
      $("btn-open-now").onclick = function () { openChest(0, false); };
      return;
    }
    var g = S.pending;
    var cur = P.gear[g.slot];
    var diff = g.pwr - (cur ? cur.pwr : 0);
    var col = RAR_COLORS[g.r - 1];
    bar.innerHTML =
      '<div class="loot-ic" style="border-color:' + col + ';box-shadow:0 0 12px ' + col + '55">' + SLOT_ICONS[g.slot] + '</div>' +
      '<div class="loot-meta">' +
        '<b style="color:' + col + '">' + t.rarities[g.r - 1] + ' · ' + t.slots[g.slot] + ' Lv.' + g.lv + '</b>' +
        '<span>ATK +' + g.atk + ' · HP +' + g.hp + ' · <em class="delta ' + (diff >= 0 ? "up" : "dn") + '">' + (diff >= 0 ? ("+" + diff + " ▲") : (diff + " ▼")) + '</em></span>' +
      '</div>' +
      '<div class="loot-acts">' +
        '<button type="button" class="lbtn eq" id="btn-eq">' + t.eq + '</button>' +
        '<button type="button" class="lbtn sl" id="btn-sl">' + t.sl + '</button>' +
      '</div>';
    $("btn-eq").onclick = equipPending;
    $("btn-sl").onclick = function () { salvagePending(false); };
  }

  function renderAllUI() {
    var t = I18N[lang];
    $("l-pw").textContent = t.pw;
    $("l-ch").textContent = t.ch;
    $("l-bx").textContent = t.bx;
    $("v-pw").textContent = S.power.toLocaleString();
    $("v-ch").textContent = "Ch." + P.chapter;
    $("v-bx").textContent = P.chests + " · T" + P.tier;
    $("btn-auto").textContent = S.auto ? t.autoOn : t.auto;
    $("btn-auto").classList.toggle("on", S.auto);
    $("t-pack").textContent = t.pack;
    $("t-myth").textContent = t.myth;
    $("t-awak").textContent = t.awak;
    renderSlots();
    renderLootBar();
  }

  function applyLang(l) {
    lang = I18N[l] ? l : "zh";
    renderAllUI();
  }

  function burst(x, y, col, n) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, sp = 55 + Math.random() * 190;
      S.parts.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 30, r: 2.5 + Math.random() * 3.5, col: col, life: 0.45 + Math.random() * 0.35 });
    }
  }

  function resize() {
    var r = cv.getBoundingClientRect();
    W = Math.max(240, Math.round(r.width || 380));
    H = Math.max(175, Math.round(r.height || 260));
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = Math.round(W * DPR);
    cv.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  }
  window.addEventListener("resize", resize);

  $("btn-auto").addEventListener("click", function () {
    S.auto = !S.auto;
    SDK.sfx.click();
    renderAllUI();
  });

  cv.addEventListener("pointerdown", function (ev) {
    var r = cv.getBoundingClientRect();
    var px = ev.clientX - r.left, py = ev.clientY - r.top;
    // Tapping anywhere on lower chest zone opens chest; upper zone unleashes bonus Hero Slash!
    if (py > H * 0.52) {
      openChest(0, false);
    } else {
      heroStrike(true);
    }
  });

  function heroStrike(tapBoost) {
    var crit = Math.random() < S.heroCrit;
    var dmg = Math.round(S.heroAtk * (crit ? 2.2 : 1) * (tapBoost ? 1.25 : 1) * (0.92 + Math.random() * 0.16));
    S.bossHp -= dmg;
    S.bossHit = 0.14;
    S.heroLunge = 1;
    S.slashes.push({ x: W * 0.74, y: H * 0.36, life: 0.24, crit: crit });
    S.floats.push({ x: W * 0.74 + (Math.random() - 0.5) * 26, y: H * 0.24, txt: (crit ? "💥" : "") + dmg.toLocaleString(), col: crit ? "#fde047" : "#f8fafc", big: crit, life: 0.75 });
    if (crit) S.shake = Math.max(S.shake, 5);
    if (tapBoost) SDK.sfx.click();

    if (S.bossHp <= 0) {
      P.chapter++;
      var reward = 6 + Math.min(8, Math.floor(P.chapter / 2));
      P.chests += reward;
      burst(W * 0.74, H * 0.38, "#fde047", 28);
      burst(W * 0.74, H * 0.38, "#ef4444", 16);
      S.floats.push({ x: W * 0.5, y: H * 0.22, txt: "🏆 BOSS CLEAR! +" + reward + " 📦", col: "#4ade80", big: true, life: 1.3 });
      SDK.sfx.clear();
      spawnBoss();
      persistSave();
      renderAllUI();
    }
  }

  // Permanent-value High-Conversion Arcade Coin Items!
  function wireBuy(btnId, itemId, cost, names, fn) {
    $(btnId).addEventListener("click", function () {
      SDK.buyItem(itemId, cost, names).then(function (ok) { if (ok) fn(); });
    });
  }
  wireBuy("it-pack", "chest_pack_35", 15, { zh: "+35 个神装宝箱", hant: "+35 個神裝寶箱", en: "+35 Mythic Chests", ko: "+35 신화 상자", hi: "+35 मिथिक चेस्ट" }, function () {
    P.chests += 35;
    burst(W * 0.5, H * 0.72, "#fb923c", 28);
    S.floats.push({ x: W * 0.5, y: H * 0.52, txt: "+35 📦!", col: "#fde047", big: true, life: 1.2 });
    SDK.sfx.powerup();
    persistSave();
    renderAllUI();
  });
  wireBuy("it-myth", "guaranteed_mythic", 25, { zh: "必出传说/红装神话箱", hant: "必出傳說/紅裝神話箱", en: "Guaranteed Gold/Red Supreme", ko: "전설/신화 확정 상자", hi: "मिथिक/रेड सुप्रीम गारंटी" }, function () {
    var minR = Math.random() < 0.38 ? 6 : 5;
    openChest(minR, true);
  });
  wireBuy("it-awak", "perm_awaken", 40, { zh: "永久神格觉醒 (+45%战力)", hant: "永久神格覺醒 (+45%戰力)", en: "Permanent Awakening (+45% PWR)", ko: "영구 신격 각성 (+45% 전투력)", hi: "स्थायी अवेकनिंग (+45% शक्ति)" }, function () {
    P.awaken++;
    P.chests += 10;
    calcStats();
    S.heroHp = S.heroMaxHp;
    S.beamCol = "#fde047";
    S.beamAlpha = 1.0;
    S.shake = 14;
    burst(W * 0.24, H * 0.38, "#fde047", 36);
    S.floats.push({ x: W * 0.5, y: H * 0.28, txt: "🔥 AWAKEN Lv." + P.awaken + " (+45%)!", col: "#fde047", big: true, life: 1.5 });
    SDK.sfx.jackpot();
    persistSave();
    renderAllUI();
  });

  function update(dt) {
    S.time += dt;
    if (S.shake > 0) S.shake = Math.max(0, S.shake - dt * 28);
    if (S.beamAlpha > 0) S.beamAlpha = Math.max(0, S.beamAlpha - dt * 1.4);
    if (S.chestPulse > 0) S.chestPulse = Math.max(0, S.chestPulse - dt * 4);
    if (S.bossHit > 0) S.bossHit = Math.max(0, S.bossHit - dt);
    if (S.heroLunge > 0) S.heroLunge = Math.max(0, S.heroLunge - dt * 5);
    if (S.bossLunge > 0) S.bossLunge = Math.max(0, S.bossLunge - dt * 5);

    // Auto-battle ticks
    S.atkCd -= dt;
    if (S.atkCd <= 0) {
      S.atkCd = 0.72;
      heroStrike(false);
    }
    S.bossCd -= dt;
    if (S.bossCd <= 0) {
      S.bossCd = 1.65;
      S.bossLunge = 1;
      var bdmg = Math.round(S.bossMaxHp * 0.08);
      S.heroHp -= bdmg;
      if (S.heroHp <= 0) {
        // Boss knocks hero back, reset current Boss HP so player upgrades gear & crushes it!
        S.heroHp = S.heroMaxHp;
        S.bossHp = S.bossMaxHp;
        S.floats.push({ x: W * 0.24, y: H * 0.25, txt: "⚡ UPGRADE GEAR!", col: "#fb923c", big: false, life: 1.0 });
      }
    }

    // Auto-open chest loop (auto-equips upgrades & salvages downgrades!)
    if (S.auto && P.chests > 0) {
      S.autoCd -= dt;
      if (S.autoCd <= 0) {
        S.autoCd = 0.85;
        if (S.pending) {
          var cur = P.gear[S.pending.slot];
          if (!cur || S.pending.pwr > cur.pwr) equipPending();
          else salvagePending(false);
        } else {
          openChest(0, false);
        }
      }
    }

    for (var i = S.parts.length - 1; i >= 0; i--) {
      var pt = S.parts[i];
      pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vy += 260 * dt; pt.life -= dt;
      if (pt.life <= 0) S.parts.splice(i, 1);
    }
    for (var j = S.floats.length - 1; j >= 0; j--) {
      S.floats[j].y -= 34 * dt; S.floats[j].life -= dt;
      if (S.floats[j].life <= 0) S.floats.splice(j, 1);
    }
    for (var k = S.slashes.length - 1; k >= 0; k--) {
      S.slashes[k].life -= dt; if (S.slashes[k].life <= 0) S.slashes.splice(k, 1);
    }
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    if (S.shake) ctx.translate((Math.random() - 0.5) * S.shake, (Math.random() - 0.5) * S.shake);

    // Radiant Rarity Loot Pillar behind chest
    if (S.beamAlpha > 0) {
      var bg = ctx.createLinearGradient(W * 0.5, H, W * 0.5, 0);
      bg.addColorStop(0, S.beamCol);
      bg.addColorStop(1, "rgba(255,255,255,0)");
      ctx.globalAlpha = S.beamAlpha * 0.55;
      ctx.fillStyle = bg;
      ctx.fillRect(W * 0.5 - 68, 0, 136, H);
      ctx.globalAlpha = 1;
    }

    // Arena floor glow
    var flr = ctx.createRadialGradient(W * 0.5, H * 0.56, 10, W * 0.5, H * 0.56, W * 0.55);
    flr.addColorStop(0, "rgba(168,85,247,0.3)");
    flr.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = flr;
    ctx.fillRect(0, H * 0.32, W, H * 0.45);

    // Left: Cyber Paladin Hero (evolves golden wings with Awakening!)
    var hx = W * 0.24 + S.heroLunge * 26;
    var hy = H * 0.36 + Math.sin(S.time * 4) * 3;
    if (P.awaken > 0) {
      // Golden divine wings aura
      ctx.save();
      ctx.globalAlpha = 0.72;
      ctx.fillStyle = "#fde047";
      ctx.beginPath();
      ctx.ellipse(hx - 20, hy - 6, 18, 9, -0.5, 0, Math.PI * 2);
      ctx.ellipse(hx + 20, hy - 6, 18, 9, 0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    var hg = ctx.createRadialGradient(hx - 4, hy - 6, 3, hx, hy, 26);
    hg.addColorStop(0, "#fef08a");
    hg.addColorStop(0.5, "#38bdf8");
    hg.addColorStop(1, "#4f46e5");
    ctx.fillStyle = hg;
    ctx.beginPath();
    ctx.arc(hx, hy, 23, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = P.awaken > 0 ? "#fde047" : "#93c5fd";
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.font = "24px system-ui,sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("⚔️", hx + 18, hy - 6);
    // Hero HP bar
    ctx.fillStyle = "rgba(0,0,0,0.65)";
    ctx.fillRect(hx - 28, hy + 28, 56, 6);
    ctx.fillStyle = "#4ade80";
    ctx.fillRect(hx - 28, hy + 28, 56 * Math.max(0, S.heroHp / S.heroMaxHp), 6);

    // Right: Chapter Boss
    var bx = W * 0.75 - S.bossLunge * 22;
    var by = H * 0.36 + Math.sin(S.time * 3.2 + 1) * 4;
    var bg2 = ctx.createRadialGradient(bx, by - 6, 4, bx, by, 32);
    bg2.addColorStop(0, S.bossHit > 0 ? "#ffffff" : "#fb7185");
    bg2.addColorStop(0.55, S.bossHit > 0 ? "#fde047" : "#dc2626");
    bg2.addColorStop(1, "#450a0a");
    ctx.fillStyle = bg2;
    ctx.beginPath();
    ctx.arc(bx, by, 28, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#fde047";
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.font = "28px system-ui,sans-serif";
    ctx.fillText("👹", bx, by + 2);
    // Boss Name + HP Bar
    var bNames = I18N[lang].bosses;
    ctx.font = "900 11.5px system-ui,sans-serif";
    ctx.fillStyle = "#fecaca";
    ctx.fillText("Ch." + P.chapter + " " + bNames[(P.chapter - 1) % bNames.length], bx, by - 38);
    ctx.fillStyle = "rgba(0,0,0,0.7)";
    ctx.fillRect(bx - 38, by + 32, 76, 7);
    ctx.fillStyle = "#ef4444";
    ctx.fillRect(bx - 38, by + 32, 76 * Math.max(0, S.bossHp / S.bossMaxHp), 7);

    // Slash arcs
    for (var si = 0; si < S.slashes.length; si++) {
      var sl = S.slashes[si];
      ctx.strokeStyle = sl.crit ? "#fde047" : "#38bdf8";
      ctx.lineWidth = sl.crit ? 5 : 3;
      ctx.globalAlpha = sl.life * 4;
      ctx.beginPath();
      ctx.arc(sl.x, sl.y, 32, -0.8, 1.1);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Bottom Center: Giant Pulsing 3D Ornate Mythic Forge Chest!
    var cx = W * 0.5, cy = H * 0.77;
    var sc = 1 + S.chestPulse * 0.22 + Math.sin(S.time * 4.5) * 0.035;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(sc, sc);
    // Golden aura behind chest
    var cg = ctx.createRadialGradient(0, 0, 8, 0, 0, 56);
    cg.addColorStop(0, "rgba(250,204,21,0.58)");
    cg.addColorStop(1, "rgba(250,204,21,0)");
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.arc(0, 0, 56, 0, Math.PI * 2);
    ctx.fill();
    // Chest body
    ctx.fillStyle = "#92400e";
    ctx.strokeStyle = "#facc15";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(-34, -18, 68, 42, 10);
    ctx.fill();
    ctx.stroke();
    // Lid
    ctx.fillStyle = "#b45309";
    ctx.beginPath();
    ctx.roundRect(-36, -28 - S.chestPulse * 8, 72, 18, 8);
    ctx.fill();
    ctx.stroke();
    // Gold lock emblem
    ctx.fillStyle = "#fde047";
    ctx.beginPath();
    ctx.roundRect(-7, -12, 14, 16, 4);
    ctx.fill();
    ctx.restore();

    // Chest count badge
    ctx.font = "900 12px system-ui,sans-serif";
    ctx.fillStyle = "#fde047";
    ctx.textAlign = "center";
    ctx.fillText("📦 ×" + P.chests, cx, H - 10);

    // Particles & Floating Numbers
    for (var pi = 0; pi < S.parts.length; pi++) {
      var pt = S.parts[pi];
      ctx.globalAlpha = Math.max(0, pt.life * 1.5);
      ctx.fillStyle = pt.col;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (var fi = 0; fi < S.floats.length; fi++) {
      var fl = S.floats[fi];
      ctx.globalAlpha = Math.min(1, fl.life * 1.4);
      ctx.font = (fl.big ? "900 17px " : "800 13px ") + "system-ui,sans-serif";
      ctx.fillStyle = fl.col;
      ctx.fillText(fl.txt, fl.x, fl.y);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  var last = performance.now();
  function loop(now) {
    var dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    update(dt);
    draw();
    requestAnimationFrame(loop);
  }

  SDK.onSave(function (data) {
    if (!data || typeof data !== "object") return;
    if (Number(data.chapter) >= 1) P.chapter = Number(data.chapter);
    if (Number(data.lv) >= 1) P.lv = Number(data.lv);
    if (Number(data.tier) >= 1) P.tier = Number(data.tier);
    if (Number(data.chests) >= 0) P.chests = Number(data.chests);
    if (Number(data.awaken) >= 0) P.awaken = Number(data.awaken);
    if (Array.isArray(data.gear) && data.gear.length === 6) P.gear = data.gear;
    calcStats();
    spawnBoss();
    renderAllUI();
  });

  resize();
  calcStats();
  spawnBoss();
  SDK.onLang(applyLang);
  SDK.ready({ slug: "loot-forge-rpg" });
  renderAllUI();
  requestAnimationFrame(loop);
})();
