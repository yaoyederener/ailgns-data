// 模式 1：《巨刃无双 · 大乱斗吃鸡》— 12 人暗黑紫金机甲乱斗 × 神兵宝箱 × 狂暴祭坛 × 三流派觉醒羁绊
(function () {
  "use strict";
  var AR = window.ARENA;

  var WEAPON_SPECS = {
    katana:     { id: "katana",     name: "暗月太刀", icon: "🗡️", reach: 1.04, dmg: 1.00, cd: 0.25, crit: 0.10, kb: 260, trail: "#c084fc" },
    greatsword: { id: "greatsword", name: "紫金巨剑", icon: "🔥", reach: 1.24, dmg: 1.24, cd: 0.34, crit: 0.08, kb: 370, trail: "#fde047" },
    dual:       { id: "dual",       name: "疾风双匕", icon: "⚡", reach: 0.88, dmg: 0.84, cd: 0.18, crit: 0.24, kb: 200, trail: "#38bdf8" },
    axe:        { id: "axe",        name: "狂战巨斧", icon: "🪓", reach: 1.14, dmg: 1.20, cd: 0.32, crit: 0.16, kb: 350, trail: "#fb7185" },
    hammer:     { id: "hammer",     name: "雷神战锤", icon: "🔨", reach: 1.12, dmg: 1.28, cd: 0.36, crit: 0.12, kb: 430, trail: "#f59e0b" }
  };
  var W_KEYS = ["katana", "greatsword", "dual", "axe", "hammer"];

  var PERKS = [
    { id: "th_crit",  tag: "⚡雷霆", syn: "thunder", icon: "⚡", rarity: "gold",   name: "天雷暴击",   desc: "暴击率 +24%，暴击引落连锁天雷劈向周边敌人", apply: function (p) { p.crit += 0.24; p.lightning = true; } },
    { id: "th_dash",  tag: "⚡雷霆", syn: "thunder", icon: "💨", rarity: "purple", name: "雷光鬼步",   desc: "冲刺冷却 -40%，冲刺落点爆发雷环震退并伤害周边", apply: function (p) { p.dashMaxCd *= 0.6; p.dashBolt = true; } },
    { id: "th_spd",   tag: "⚡雷霆", syn: "thunder", icon: "🌩️", rarity: "",       name: "疾雷身法",   desc: "移速 +20%，攻速 +20%，大招怒气获取 +30%", apply: function (p) { p.spdMult *= 1.2; p.cdMult *= 0.82; p.ultGain *= 1.3; } },
    { id: "th_ult",   tag: "⚡雷霆", syn: "thunder", icon: "🔱", rarity: "gold",   name: "雷狱充能",   desc: "每次挥砍额外 +10 怒气，奥义伤害提升 +45%", apply: function (p) { p.ultGain *= 1.4; p.ultMult *= 1.45; } },

    { id: "sh_vamp",  tag: "🩸修罗", syn: "shura",   icon: "🩸", rarity: "red",    name: "嗜血魔刃",   desc: "命中吸血 +18%，击杀瞬间回复 35% 最大生命", apply: function (p) { p.vamp += 0.18; p.killHeal += 0.35; } },
    { id: "sh_tank",  tag: "🩸修罗", syn: "shura",   icon: "🛡️", rarity: "purple", name: "黑曜重甲",   desc: "最大生命 +45% 并回满，反弹 30% 近战伤害", apply: function (p) { p.maxHp = Math.round(p.maxHp * 1.45); p.hp = p.maxHp; p.thorns += 0.3; } },
    { id: "sh_whirl", tag: "🩸修罗", syn: "shura",   icon: "🌪️", rarity: "gold",   name: "修罗旋风斩", desc: "重击化作 360° 全周重旋风，附带强击退与双倍范围", apply: function (p) { p.whirl = true; p.atkDmg *= 1.15; } },
    { id: "sh_rage",  tag: "🩸修罗", syn: "shura",   icon: "🔥", rarity: "red",    name: "绝境战意",   desc: "血量越低伤害越高（最高 +60%），击杀刷新冲刺", apply: function (p) { p.berserkPassive = true; p.killDash = true; } },

    { id: "sw_len",   tag: "🗡️剑圣", syn: "blade",   icon: "🗡️", rarity: "gold",   name: "巨刃暴涨",   desc: "武器长度 +32%，攻击力 +18%，手长碾压全场", apply: function (p) { p.swordLen *= 1.32; p.atkDmg *= 1.18; } },
    { id: "sw_orbs",  tag: "🗡️剑圣", syn: "blade",   icon: "🌀", rarity: "purple", name: "护体飞剑 ×2", desc: "召唤 2 把高速环绕灵剑自动斩杀贴脸敌人", apply: function (p) { p.orbs += 2; } },
    { id: "sw_exec",  tag: "🗡️剑圣", syn: "blade",   icon: "⚔️", rarity: "gold",   name: "破甲重斩",   desc: "对 40% 血以下敌人必暴击且额外增伤 +35%", apply: function (p) { p.execBonus += 0.35; } },
    { id: "sw_wave",  tag: "🗡️剑圣", syn: "blade",   icon: "🌊", rarity: "purple", name: "裂空剑波",   desc: "三连击终结与重击额外斩出一道远程穿透剑气", apply: function (p) { p.swordWave = true; } }
  ];

  var SYN_META = {
    thunder: { name: "⚡ 雷神降世", desc: "周身每 1.4 秒自动引落天雷劈击最近 2 敌！" },
    shura:   { name: "🩸 血魔不灭", desc: "重击化作巨型吸魂旋风，持续回血且击杀回半血！" },
    blade:   { name: "🗡️ 万剑归宗", desc: "额外召唤 4 把紫金灵剑高速环绕护体！" }
  };

  AR.GAMES.sword = function (host) {
    var fx = AR.createFX();
    var WORLD = 1520;
    var fighters = [], gems = [], chests = [], bolts = [], waves = [];
    var shrine = null;
    var player = null, playing = false, ended = false, time = 0;
    var online = false, mpRoom = null, myPid = "", mpPhase = "waiting", mpSpecs = false;
    var remotes = Object.create(null);
    var zoneR = 730, minZoneR = 150, shrineCd = 8;
    var cam = { x: WORLD * 0.5, y: WORLD * 0.5 };
    var hudTick = 0, totalKills = 0, maxLevel = 1, killStreak = 0;
    var chestSeq = 0;

    function makeFighter(prof, isPlayer, x, y, wId, extra) {
      var hp = (online || isPlayer) ? 240 : 140;
      var ART = window.ARENA_ART;
      var ex = extra || {};
      return {
        id: ex.pid || Math.random().toString(36).slice(2, 8),
        pid: ex.pid || "",
        isRemote: !!ex.isRemote,
        isHuman: !!(isPlayer || ex.isRemote),
        name: prof.name, tier: prof.tier, num: prof.num, color: prof.color, cape: prof.cape,
        isPlayer: !!isPlayer,
        x: x, y: y, tx: x, ty: y, vx: 0, vy: 0, face: Math.random() * Math.PI * 2,
        r: (online || isPlayer) ? 22 : 20, hp: hp, maxHp: hp, trailHp: hp,
        xp: 0, nextXp: 48, lv: 1, kills: 0,
        weapon: wId || (prof.tier === "vip" ? "greatsword" : (prof.tier === "genesis" ? "katana" : "dual")),
        swordLen: (online || isPlayer) ? 62 : 52, atkDmg: (online || isPlayer) ? 34 : 20,
        crit: (online || isPlayer) ? 0.18 : 0.1, vamp: isPlayer ? 0.08 : 0.02, killHeal: 0.26, thorns: 0,
        spdMult: 1, cdMult: 1, ultGain: 1, ultMult: 1, execBonus: 0,
        orbs: 0, lightning: false, whirl: false, killDash: false, dashBolt: false,
        berserkPassive: false, swordWave: false,
        synCounts: { thunder: 0, shura: 0, blade: 0 },
        synActive: { thunder: false, shura: false, blade: false },
        thunderTick: 0, frenzyT: 0, comboStep: 0, comboResetT: 0,
        atkCd: 0, heavyCd: 0, heavyMaxCd: 2.0, swing: 0, swingKind: "light", swingHit: {},
        dashCd: 0, dashMaxCd: 1.45, dashT: 0, ult: isPlayer ? 25 : 0,
        hurt: 0, invul: isPlayer ? 1.8 : 0.4, speedBoost: 0,
        trail: ART && ART.createRibbonTrail ? ART.createRibbonTrail(14) : null,
        alive: true, aiTimer: 0, aiTarget: null, aiStrafe: Math.random() < 0.5 ? 1 : -1
      };
    }

    function spawnGems(n, cx, cy, spread, big) {
      for (var i = 0; i < n; i++) {
        var a = Math.random() * Math.PI * 2, d = Math.random() * (spread || 640);
        var gx = (cx !== undefined ? cx : WORLD * 0.5) + Math.cos(a) * d;
        var gy = (cy !== undefined ? cy : WORLD * 0.5) + Math.sin(a) * d;
        gx = Math.max(90, Math.min(WORLD - 90, gx));
        gy = Math.max(90, Math.min(WORLD - 90, gy));
        gems.push({
          x: gx, y: gy, v: big ? 20 : 10,
          c: big ? "#fde047" : (i % 2 === 0 ? "#38bdf8" : "#c084fc"),
          r: big ? 9 : 6
        });
      }
    }

    function spawnChest(forced) {
      var a = Math.random() * Math.PI * 2;
      var d = 110 + Math.random() * Math.max(120, zoneR - 180);
      var wId = (forced && forced.w) || W_KEYS[Math.floor(Math.random() * W_KEYS.length)];
      var ch = {
        cid: (forced && forced.cid) || ("c" + (++chestSeq)),
        x: forced ? forced.x : WORLD * 0.5 + Math.cos(a) * d,
        y: forced ? forced.y : WORLD * 0.5 + Math.sin(a) * d,
        hp: 70, maxHp: 70, hurt: 0, weapon: wId, r: 22
      };
      chests.push(ch);
      if (online && !forced && AR.MP && AR.MP.isHost()) {
        AR.MP.sendEvent("chest_spawn", { cid: ch.cid, x: Math.round(ch.x), y: Math.round(ch.y), w: ch.weapon });
      }
    }

    function spawnShrine(forced) {
      var a = Math.random() * Math.PI * 2;
      var d = Math.random() * Math.max(80, zoneR * 0.52);
      shrine = {
        x: forced ? forced.x : WORLD * 0.5 + Math.cos(a) * d,
        y: forced ? forced.y : WORLD * 0.5 + Math.sin(a) * d,
        r: 62, prog: 0, owner: null, life: 22
      };
      if (online && !forced && AR.MP && AR.MP.isHost()) {
        AR.MP.sendEvent("shrine_spawn", { x: Math.round(shrine.x), y: Math.round(shrine.y) });
      }
      fx.banner("🔮 狂暴祭坛降临安全区！", "占领 1.8 秒获得 8 秒紫金狂暴 + 回血", "#c084fc");
    }

    function spawnSlotPos(slot, total) {
      var n = Math.max(2, total || 2);
      var ang = (slot / n) * Math.PI * 2;
      var dist = n <= 2 ? 190 : 280;
      return { x: WORLD * 0.5 + Math.cos(ang) * dist, y: WORLD * 0.5 + Math.sin(ang) * dist, face: ang + Math.PI };
    }

    function initArena(asPlay) {
      online = false; mpRoom = null; myPid = ""; mpPhase = "waiting"; mpSpecs = false;
      remotes = Object.create(null);
      playing = !!asPlay; ended = false; time = 0; zoneR = 730; shrineCd = 12; shrine = null;
      totalKills = 0; maxLevel = 1; killStreak = 0;
      fighters.length = 0; gems.length = 0; chests.length = 0; bolts.length = 0; waves.length = 0;
      fx.reset();
      host.setWeaponBar(null);
      if (host.hideQuickPerk) host.hideQuickPerk();

      var prof = host.getProfile();
      if (!playing) {
        // 大厅预览：两尊顶级域名武士静雅对峙展示，绝不一通乱打！
        player = makeFighter(prof, true, WORLD * 0.5 - 120, WORLD * 0.5, prof.tier === "vip" ? "greatsword" : "katana");
        player.face = 0;
        var rivalP = AR.pickBotProfile(2, "vip");
        if (rivalP.name === prof.name) rivalP = AR.pickBotProfile(4, "genesis");
        var rv = makeFighter(rivalP, false, WORLD * 0.5 + 120, WORLD * 0.5, "katana");
        rv.face = Math.PI;
        fighters.push(player, rv);
        cam.x = WORLD * 0.5; cam.y = WORLD * 0.5;
        syncHud();
        return;
      }

      var pAng = Math.random() * Math.PI * 2;
      player = makeFighter(prof, true, WORLD * 0.5 + Math.cos(pAng) * 200, WORLD * 0.5 + Math.sin(pAng) * 200, prof.tier === "vip" ? "greatsword" : "katana");
      fighters.push(player);

      for (var i = 0; i < 7; i++) {
        var prefer = i < 2 ? "vip" : (i < 5 ? "genesis" : "normal");
        var bp = AR.pickBotProfile(i + 1, prefer);
        if (bp.name === prof.name) bp = AR.pickBotProfile(i + 5, prefer);
        var ang = (i / 7) * Math.PI * 2 + 0.25;
        var dist = 260 + (i % 2) * 140;
        var b = makeFighter(bp, false, WORLD * 0.5 + Math.cos(ang) * dist, WORLD * 0.5 + Math.sin(ang) * dist, W_KEYS[i % W_KEYS.length]);
        fighters.push(b);
      }
      spawnGems(48);
      for (var c = 0; c < 3; c++) spawnChest();
      cam.x = player.x; cam.y = player.y;

      if (prof.tier === "vip") {
        fx.banner("👑 专属创世降临斗兽场！", AR.formatBadge(prof), "#fde047");
        fx.ring(player.x, player.y, 14, 128, "#fde047", 0.45);
      }
      syncHud();
    }

    function syncOnlineRoom(room, pid, startNow) {
      online = true; mpRoom = room; myPid = pid || myPid;
      mpPhase = room ? room.phase : "waiting";
      var activeList = (room && room.players ? room.players : []).filter(function (p) { return !p.spectator; });
      mpSpecs = !activeList.some(function (p) { return p.pid === myPid; });

      if (startNow || fighters.length === 0) {
        playing = (mpPhase === "playing");
        ended = (mpPhase === "ended");
        time = 0; zoneR = 730; shrineCd = 14; shrine = null;
        totalKills = 0; maxLevel = 1; killStreak = 0;
        fighters.length = 0; gems.length = 0; chests.length = 0; bolts.length = 0; waves.length = 0;
        remotes = Object.create(null);
        fx.reset();
        host.setWeaponBar(null);
        if (host.hideQuickPerk) host.hideQuickPerk();

        var total = Math.max(2, activeList.length);
        for (var i = 0; i < activeList.length; i++) {
          var rp = activeList[i];
          var sp = spawnSlotPos(rp.slot >= 0 ? rp.slot : i, total);
          var isMe = rp.pid === myPid;
          var ft = makeFighter(rp, isMe, sp.x, sp.y, rp.weapon || (rp.tier === "vip" ? "greatsword" : "katana"), { pid: rp.pid, isRemote: !isMe });
          ft.face = sp.face;
          fighters.push(ft);
          if (isMe) player = ft;
          else remotes[rp.pid] = ft;
        }
        if (!player && fighters[0]) player = fighters[0];
        if (player) { cam.x = player.x; cam.y = player.y; }
        spawnGems(36);
        if (playing && AR.MP && AR.MP.isHost()) {
          for (var c = 0; c < 3; c++) spawnChest();
        }
        if (playing) fx.banner("⚔️ 真人联机大乱斗开战！", activeList.length + " 位真实玩家同台竞技 · 纯手动零弹窗", "#fde047");
        syncHud();
        return;
      }

      // 增量同步人员变动
      var seen = Object.create(null);
      for (var j = 0; j < activeList.length; j++) {
        var rp2 = activeList[j];
        seen[rp2.pid] = true;
        if (rp2.pid === myPid) {
          if (player) { player.name = rp2.name; player.tier = rp2.tier; player.num = rp2.num; player.color = rp2.color; player.cape = rp2.cape; }
          continue;
        }
        if (!remotes[rp2.pid]) {
          var sp2 = spawnSlotPos(rp2.slot >= 0 ? rp2.slot : j, Math.max(2, activeList.length));
          var nft = makeFighter(rp2, false, sp2.x, sp2.y, rp2.weapon || "katana", { pid: rp2.pid, isRemote: true });
          fighters.push(nft);
          remotes[rp2.pid] = nft;
        } else {
          var rf = remotes[rp2.pid];
          rf.name = rp2.name; rf.tier = rp2.tier; rf.num = rp2.num; rf.color = rp2.color; rf.cape = rp2.cape;
        }
      }
      for (var k = fighters.length - 1; k >= 0; k--) {
        if (fighters[k].isRemote && !seen[fighters[k].pid]) {
          delete remotes[fighters[k].pid];
          fighters.splice(k, 1);
        }
      }
      playing = (mpPhase === "playing");
      syncHud();
    }

    function getWSpec(f) { return WEAPON_SPECS[f.weapon] || WEAPON_SPECS.katana; }

    function doSwing(f, kind, fromNet) {
      var ws = getWSpec(f);
      var spdK = f.cdMult * (f.frenzyT > 0 ? 0.72 : 1);
      if (kind === "heavy") {
        if (!fromNet && f.heavyCd > 0) return;
        f.heavyCd = f.heavyMaxCd * spdK;
        f.atkCd = 0.32 * spdK;
        f.swing = 1; f.swingKind = "heavy"; f.swingHit = {};
        AR.SFX.heavy();
        var hr = f.swordLen * ws.reach + f.r * 0.55;
        fx.slashArc(f.x, f.y, hr, f.face, (f.whirl || f.synActive.shura) ? Math.PI * 2 : 2.35, f.synActive.shura ? "#f43f5e" : ws.trail, 18);
        fx.addDecal(f.x + Math.cos(f.face) * (hr * 0.65), f.y + Math.sin(f.face) * (hr * 0.65), 42, "crack", f.face, ws.trail, 0);
        if (f.swordWave) spawnWave(f, ws.trail, 1.15);
        if (online && f.isPlayer && !fromNet && AR.MP) AR.MP.sendEvent("atk", { kind: "heavy", f: Number(f.face.toFixed(2)), w: f.weapon });
      } else if (kind === "ult") {
        if (!fromNet && f.ult < 100) return;
        f.ult = 0; f.atkCd = 0.35; f.swing = 1; f.swingKind = "ult"; f.swingHit = {};
        AR.SFX.ko();
        fx.shake(13); fx.flash("#fde047", 0.25); fx.hitStop(0.06); fx.zoomPunch(0.065); fx.speedLines(0.75, "#fde047");
        fx.ring(f.x, f.y, f.r, f.swordLen * 2.2, "#fde047", 0.38);
        fx.slashArc(f.x, f.y, f.swordLen * 1.72, f.face, Math.PI * 2, "#fde047", 28);
        fx.addDecal(f.x, f.y, 76, "scorch", f.face, "#a855f7", 0);
        fx.popText(f.x, f.y - f.r * 2.1 - 48, "🌪 裂空剑阵!!", "#fde047", 1.32);
        if (online && f.isPlayer && !fromNet && AR.MP) AR.MP.sendEvent("atk", { kind: "ult", f: Number(f.face.toFixed(2)), w: f.weapon });
      } else {
        if (!fromNet && f.atkCd > 0) return;
        f.comboStep = f.comboResetT > 0 ? ((f.comboStep % 3) + 1) : 1;
        f.comboResetT = 0.68;
        f.atkCd = ws.cd * spdK;
        f.swing = 1; f.swingKind = f.comboStep === 3 ? "heavy" : "light"; f.swingHit = {};
        AR.SFX.slash();
        var lr = f.swordLen * ws.reach + f.r * 0.25;
        fx.slashArc(f.x, f.y, lr, f.face, f.comboStep === 3 ? 2.2 : 1.7, f.tier === "vip" ? "#fde047" : ws.trail, f.comboStep === 3 ? 16 : 12);
        if (f.comboStep === 3 && f.swordWave) spawnWave(f, ws.trail, 0.9);
        if (online && f.isPlayer && !fromNet && AR.MP) AR.MP.sendEvent("atk", { kind: "light", f: Number(f.face.toFixed(2)), w: f.weapon });
      }
    }

    function spawnWave(f, col, mult) {
      waves.push({
        owner: f, x: f.x + Math.cos(f.face) * 24, y: f.y + Math.sin(f.face) * 24,
        vx: Math.cos(f.face) * 560, vy: Math.sin(f.face) * 560,
        ang: f.face, dmg: Math.round(f.atkDmg * mult), c: col || "#38bdf8", life: 0.58, hit: {}
      });
    }

    function doDash(f) {
      if (f.dashCd > 0) return;
      f.dashCd = f.dashMaxCd * f.cdMult;
      f.dashT = 0.19;
      f.vx = Math.cos(f.face) * 720;
      f.vy = Math.sin(f.face) * 720;
      AR.SFX.dash();
      fx.spark(f.x, f.y, f.tier === "vip" ? "#fde047" : "#38bdf8", 9, 175, 4);
      if (f.dashBolt) {
        fx.ring(f.x, f.y, 16, 115, "#38bdf8", 0.24);
        for (var i = 0; i < fighters.length; i++) {
          var o = fighters[i];
          if (!o.alive || o === f) continue;
          if (Math.hypot(o.x - f.x, o.y - f.y) < 120) dealDamage(f, o, f.atkDmg * 0.65, 290, false);
        }
      }
    }

    function dealDamage(atk, vic, rawDmg, kb, isUlt) {
      if (!vic.alive || vic.dashT > 0.04 || vic.invul > 0) return;
      // 真人联机：本地攻击命中远端真人时，发给对方实时确认并回传伤害，避免幽灵扣血
      if (online && atk.isPlayer && vic.isRemote && AR.MP) {
        var wsN = getWSpec(atk);
        var isCritN = isUlt || Math.random() < (atk.crit + wsN.crit);
        var dmgN = Math.round(rawDmg * (isCritN ? 1.55 : 1));
        var angN = Math.atan2(vic.y - atk.y, vic.x - atk.x);
        atk.ult = Math.min(100, atk.ult + (isUlt ? 0 : Math.round(16 * atk.ultGain)));
        fx.addCombo(1);
        AR.SFX[isCritN ? "crit" : "hit"]();
        fx.shake(isCritN ? 8 : 4);
        fx.spark(vic.x, vic.y, isCritN ? "#fde047" : "#fb7185", isCritN ? 14 : 8, 260, 3.8);
        fx.popText(vic.x, vic.y - vic.r - 14, (isCritN ? "💥" : "") + dmgN, isCritN ? "#fde047" : "#ffffff", isCritN ? 1.2 : 0.95);
        AR.MP.sendEvent("hit", {
          target: vic.pid, dmg: dmgN, crit: isCritN ? 1 : 0, ult: isUlt ? 1 : 0,
          kbx: Math.round(Math.cos(angN) * kb), kby: Math.round(Math.sin(angN) * kb)
        });
        return;
      }
      if (online && atk.isRemote) return;
      var ws = getWSpec(atk);
      var lowBonus = (vic.hp / vic.maxHp < 0.4 && atk.execBonus > 0) ? (1 + atk.execBonus) : 1;
      var rageBonus = atk.berserkPassive ? (1 + (1 - atk.hp / atk.maxHp) * 0.6) : 1;
      var frenzyBonus = atk.frenzyT > 0 ? 1.25 : 1;
      var forceCrit = (vic.hp / vic.maxHp < 0.4 && atk.execBonus > 0);
      var isCrit = isUlt || forceCrit || Math.random() < (atk.crit + ws.crit);
      var dmg = Math.round(rawDmg * lowBonus * rageBonus * frenzyBonus * (isCrit ? 1.65 : 1));
      vic.hp -= dmg; vic.hurt = 0.16;
      var ang = Math.atan2(vic.y - atk.y, vic.x - atk.x);
      vic.vx += Math.cos(ang) * kb; vic.vy += Math.sin(ang) * kb;
      atk.ult = Math.min(100, atk.ult + (isUlt ? 0 : Math.round(16 * atk.ultGain)));
      if (atk.vamp > 0) atk.hp = Math.min(atk.maxHp, atk.hp + dmg * atk.vamp);
      if (vic.thorns > 0 && atk.alive) atk.hp = Math.max(1, atk.hp - Math.round(dmg * vic.thorns));

      if (atk.isPlayer && playing) fx.addCombo(1);
      if (atk.isPlayer || vic.isPlayer) {
        if (isCrit) { AR.SFX.crit(); fx.hitStop(0.048); fx.shake(9); if (isUlt) fx.zoomPunch(0.045); }
        else { AR.SFX.hit(); fx.shake(4); }
      }
      fx.spark(vic.x, vic.y, isCrit ? "#fde047" : "#fb7185", isCrit ? 16 : 9, isCrit ? 320 : 210, isCrit ? 4.4 : 3);
      fx.popText(vic.x, vic.y - vic.r - 14, (isCrit ? "💥" : "") + dmg, isCrit ? "#fde047" : "#ffffff", isCrit ? 1.25 : 0.96);

      if (isCrit && atk.lightning) {
        for (var i = 0; i < fighters.length; i++) {
          var o = fighters[i];
          if (!o.alive || o === atk || o === vic) continue;
          if (Math.hypot(o.x - vic.x, o.y - vic.y) < 210) {
            o.hp -= Math.round(dmg * 0.45); o.hurt = 0.12;
            bolts.push({ x1: vic.x, y1: vic.y, x2: o.x, y2: o.y, life: 0.2, c: "#fde047" });
            if (o.hp <= 0) onKill(atk, o);
          }
        }
      }

      if (vic.hp <= 0) onKill(atk, vic);
    }

    function applyPerk(f, pk) {
      pk.apply(f);
      if (pk.syn && f.synCounts[pk.syn] !== undefined) {
        f.synCounts[pk.syn] += 1;
        if (f.synCounts[pk.syn] >= 2 && !f.synActive[pk.syn]) {
          f.synActive[pk.syn] = true;
          if (pk.syn === "blade") { f.orbs += 4; f.swordLen *= 1.18; }
          if (pk.syn === "shura") { f.whirl = true; f.killHeal = Math.max(f.killHeal, 0.5); }
          if (f.isPlayer && playing) {
            var sm = SYN_META[pk.syn];
            AR.SFX.merge();
            fx.flash("#fde047", 0.26);
            fx.ring(f.x, f.y, f.r, f.r * 5, "#fde047", 0.45);
            fx.banner("✨ 羁绊觉醒 · " + sm.name + "！", sm.desc, "#fde047");
          }
        }
      }
    }

    function openPerkPick() {
      // 彻底移除全屏阻塞弹窗！联机模式静默自动成长，单人模式使用极轻量非阻塞底边快选胶囊
      var pool = PERKS.slice().sort(function () { return Math.random() - 0.5; }).slice(0, 3);
      if (online || !host.showQuickPerk) {
        var autoPk = pool[0];
        applyPerk(player, autoPk);
        fx.popText(player.x, player.y - player.r - 28, "Lv." + player.lv + " · " + autoPk.icon + " " + autoPk.name, "#fde047", 1.08);
        syncHud();
        return;
      }
      host.showQuickPerk({
        title: "Lv." + player.lv + " 强化",
        timeout: 6500,
        items: pool.map(function (pk) {
          var willAwake = !player.synActive[pk.syn] && player.synCounts[pk.syn] === 1;
          return {
            icon: pk.icon,
            name: pk.name,
            tag: willAwake ? "✨觉醒" : pk.tag,
            _pk: pk
          };
        }),
        onPick: function (it) {
          if (!player || !player.alive || ended) return;
          applyPerk(player, it._pk);
          fx.popText(player.x, player.y - player.r - 22, "✨ " + it._pk.name, "#fde047", 1.15);
          syncHud();
        }
      });
    }

    function gainXp(f, amount) {
      if (ended) return;
      f.xp += amount;
      while (f.xp >= f.nextXp) {
        f.xp -= f.nextXp; f.lv++; f.nextXp = Math.round(f.nextXp * 1.52);
        f.r = Math.min(34, f.r + 1.2);
        f.swordLen = Math.min(126, f.swordLen + 4.5);
        f.maxHp += 24; f.hp = Math.min(f.maxHp, f.hp + 42);
        f.atkDmg += 4;
        if (f.isPlayer && playing && !ended) {
          maxLevel = Math.max(maxLevel, f.lv);
          AR.SFX.levelup();
          fx.ring(f.x, f.y, f.r, f.r * 3.4, "#38bdf8", 0.34);
          openPerkPick();
          break;
        } else {
          applyPerk(f, PERKS[Math.floor(Math.random() * PERKS.length)]);
        }
      }
    }

    function onKill(atk, vic) {
      if (!vic.alive) return;
      vic.alive = false;
      fx.spark(vic.x, vic.y, vic.color || "#fde047", 24, 340, 4.8);
      fx.ring(vic.x, vic.y, vic.r, vic.r * 4.2, "#fb7185", 0.38);
      fx.addDecal(vic.x, vic.y, 52, "scorch", Math.random() * 6, "#f43f5e", 0);
      spawnGems(6 + vic.lv, vic.x, vic.y, 58, true);

      if (atk && atk.alive) {
        atk.kills++;
        atk.hp = Math.min(atk.maxHp, atk.hp + Math.round(atk.maxHp * atk.killHeal));
        atk.ult = Math.min(100, atk.ult + 28);
        if (atk.killDash) { atk.dashCd = 0; atk.speedBoost = 2.0; }
        fx.killFeed(atk.name, vic.name, getWSpec(atk).icon);
      }

      if (online) {
        var aliveRem = fighters.filter(function (x) { return x.alive; });
        if (vic.isPlayer && AR.MP) {
          var onlyOne = aliveRem.length <= 1;
          AR.MP.sendEvent("ko", {
            victim: myPid,
            killer: atk ? atk.pid : "",
            matchOver: onlyOne,
            reason: "sword_ko"
          });
        }
        return;
      }

      if (!playing) {
        // 观战无限自动续战
        var aliveN = fighters.filter(function (x) { return x.alive; }).length;
        if (aliveN <= 3) setTimeout(function () { if (!playing) initArena(false); }, 1100);
        return;
      }

      if (vic.isPlayer) {
        ended = true;
        AR.SFX.ko(); fx.shake(15); fx.flash("#ef4444", 0.35);
        var aliveLeft = fighters.filter(function (x) { return x.alive; }).length + 1;
        AR.STATS.recordRun("sword", { win: false, kills: totalKills, combo: fx.getCombo().maxCombo, lv: maxLevel });
        host.showResult({
          win: false, badge: "💀 第 " + aliveLeft + " 名",
          title: "被 " + (atk ? atk.name : "缩圈电网") + " 终结！",
          note: "最高连击 " + fx.getCombo().maxCombo,
          stats: [["击杀", totalKills], ["最高等级", "Lv." + maxLevel], ["存活时长", Math.round(time) + "s"]]
        });
        return;
      }

      if (atk && atk.isPlayer) {
        totalKills++; killStreak++;
        AR.SFX.streak(killStreak);
        fx.hitStop(0.06); fx.shake(10); fx.zoomPunch(0.055);
        var titles = ["", "🔥 首杀!", "⚡ 双杀!!", "💥 三连斩!!!", "👑 暴走四杀!", "🔱 创世无双!!"];
        fx.banner(titles[Math.min(titles.length - 1, killStreak)] + " 斩落 " + vic.name, "回复生命 · 经验晶石狂爆", "#fde047");
      }

      // 优先判夺冠，避免夺冠与升级三选一弹窗重叠！
      var rem = fighters.filter(function (x) { return x.alive; }).length;
      if (rem <= 1 && player.alive) {
        ended = true;
        AR.SFX.win(); fx.flash("#fde047", 0.32); fx.speedLines(0.9, "#fde047");
        AR.STATS.recordRun("sword", { win: true, kills: totalKills, combo: fx.getCombo().maxCombo, lv: maxLevel });
        host.showResult({
          win: true, badge: "👑 吃鸡冠军",
          title: "横扫斗兽场 · 全服登顶！",
          note: "神兵 " + getWSpec(player).name + " · 最高连击 " + fx.getCombo().maxCombo,
          stats: [["总击杀", totalKills], ["最终等级", "Lv." + player.lv], ["耗时", Math.round(time) + "s"]]
        });
        return;
      }

      if (atk && atk.alive) gainXp(atk, 18 + vic.lv * 9);
    }

    function updateAI(f, dt) {
      f.aiTimer -= dt;
      var cx = WORLD * 0.5, cy = WORLD * 0.5;
      var dCenter = Math.hypot(f.x - cx, f.y - cy);
      if (dCenter > zoneR - 75) {
        f.face = Math.atan2(cy - f.y, cx - f.x);
        f.vx += Math.cos(f.face) * 280 * dt * 6;
        f.vy += Math.sin(f.face) * 280 * dt * 6;
        if (f.dashCd <= 0 && dCenter > zoneR - 20) doDash(f);
        return;
      }
      if (f.aiTimer <= 0) {
        f.aiTimer = 0.25 + Math.random() * 0.25;
        if (Math.random() < 0.3) f.aiStrafe *= -1;
        var best = null, bd = 9999;
        for (var i = 0; i < fighters.length; i++) {
          var o = fighters[i];
          if (!o.alive || o === f) continue;
          var d = Math.hypot(o.x - f.x, o.y - f.y) - (o.hp < o.maxHp * 0.35 ? 120 : 0);
          if (d < bd) { bd = d; best = o; }
        }
        f.aiTarget = best;
      }
      var tgt = f.aiTarget;
      // 优先顺路抢祭坛或宝箱
      if (shrine && Math.hypot(shrine.x - f.x, shrine.y - f.y) < 230) {
        var sa = Math.atan2(shrine.y - f.y, shrine.x - f.x);
        f.vx += Math.cos(sa) * 210 * dt * 6; f.vy += Math.sin(sa) * 210 * dt * 6;
      } else if (chests.length && (!tgt || Math.hypot(tgt.x - f.x, tgt.y - f.y) > 260)) {
        var ch = chests[0];
        var ca = Math.atan2(ch.y - f.y, ch.x - f.x);
        var cd = Math.hypot(ch.x - f.x, ch.y - f.y);
        f.face = ca;
        if (cd > 66) { f.vx += Math.cos(ca) * 210 * dt * 6; f.vy += Math.sin(ca) * 210 * dt * 6; }
        else if (f.atkCd <= 0) doSwing(f, "light");
        return;
      }
      if (tgt && tgt.alive) {
        var dx = tgt.x - f.x, dy = tgt.y - f.y, d2 = Math.hypot(dx, dy);
        var ang = Math.atan2(dy, dx);
        f.face = ang;
        var ws = getWSpec(f);
        var reach = f.swordLen * ws.reach + f.r + tgt.r;
        var spd = (205 + f.lv * 3) * f.spdMult * (f.frenzyT > 0 ? 1.25 : 1);
        if (f.hp < f.maxHp * 0.28 && d2 < 200) {
          f.vx -= Math.cos(ang) * spd * dt * 6; f.vy -= Math.sin(ang) * spd * dt * 6;
          if (f.dashCd <= 0) { f.face = ang + Math.PI; doDash(f); }
        } else if (d2 > reach * 0.85) {
          f.vx += Math.cos(ang) * spd * dt * 6; f.vy += Math.sin(ang) * spd * dt * 6;
          if (d2 < 270 && d2 > 140 && f.dashCd <= 0 && Math.random() < 0.04) doDash(f);
        } else {
          var sa2 = ang + f.aiStrafe * Math.PI * 0.5;
          f.vx += Math.cos(sa2) * spd * 0.72 * dt * 6; f.vy += Math.sin(sa2) * spd * 0.72 * dt * 6;
          if (f.ult >= 100 && d2 < reach * 1.4) doSwing(f, "ult");
          else if (f.heavyCd <= 0 && Math.random() < 0.08) doSwing(f, "heavy");
          else if (f.atkCd <= 0) doSwing(f, "light");
        }
      }
    }

    function syncHud() {
      var aliveList = fighters.filter(function (f) { return f.alive; }).sort(function (a, b) { return b.kills - a.kills || b.lv - a.lv; });
      var myRank = aliveList.indexOf(player) + 1;
      var ws = getWSpec(player || { weapon: "katana" });
      var syns = player ? Object.keys(SYN_META).filter(function (k) { return player.synActive[k]; }).map(function (k) {
        return '<span class="syn-tag">' + SYN_META[k].name + '</span>';
      }).join("") : "";
      var totalCap = online ? fighters.length : fighters.length;
      var tag = online ? '🟢 真人 <b>' + aliveList.length + '/' + totalCap + '</b>' : (playing ? '👥 <b>' + aliveList.length + '/' + totalCap + '</b>' : '🗡️ 巨刃无双 · 实时真人联机');
      var left = '<div class="hud-pill">' + tag + (playing && myRank ? ' · 🏆 <b>#' + myRank + '</b>' : '') + ' · ' + ws.icon + ' <b>' + ws.name + '</b>' + (playing ? ' · ⚔️ <b>' + totalKills + '</b> · Lv.<b>' + (player ? player.lv : 1) + '</b>' : '') + syns + '</div>';
      var rows = playing ? aliveList.slice(0, 4).map(function (f, i) {
        return '<div class="hud-lb-row' + (f.isPlayer ? " me" : "") + '"><span>' + (i + 1) + ". " + f.name + '</span><span>Lv' + f.lv + ' · ' + f.kills + '杀</span></div>';
      }).join("") : "";
      host.setHud(left + (rows ? '<div class="hud-lb">' + rows + '</div>' : ''));
      if (player) {
        host.setUltReady(player.ult >= 100);
        host.setCooldowns({
          alt: player.heavyMaxCd > 0 ? player.heavyCd / player.heavyMaxCd : 0,
          dash: player.dashMaxCd > 0 ? player.dashCd / player.dashMaxCd : 0,
          ult: 1 - player.ult / 100
        });
      }
    }

    function update(dt) {
      fx.update(dt);
      if (fx.consumeHitStop(dt)) return;
      time += dt;

      // 大厅或真人候战阶段：安静展示双方对峙，绝不一通乱打！
      if (!playing) {
        for (var wi = 0; wi < fighters.length; wi++) {
          var wf = fighters[wi];
          wf.trailHp += (wf.hp - wf.trailHp) * Math.min(1, dt * 6);
        }
        cam.x += (WORLD * 0.5 - cam.x) * Math.min(1, dt * 5);
        cam.y += (WORLD * 0.5 - cam.y) * Math.min(1, dt * 5);
        hudTick += dt;
        if (hudTick >= 0.25) { hudTick = 0; syncHud(); }
        return;
      }

      if (playing && !ended) zoneR = Math.max(minZoneR, zoneR - dt * 6.4);

      // 狂暴祭坛周期刷新（联机模式由房主权威刷）
      var canSpawnEnv = !online || (AR.MP && AR.MP.isHost());
      if (!shrine) {
        if (canSpawnEnv) {
          shrineCd -= dt;
          if (shrineCd <= 0 && !ended) { spawnShrine(); shrineCd = 22; }
        }
      } else {
        shrine.life -= dt;
        if (shrine.life <= 0) { shrine = null; }
        else {
          var cap = null;
          for (var si = 0; si < fighters.length; si++) {
            var sf = fighters[si];
            if (sf.alive && Math.hypot(sf.x - shrine.x, sf.y - shrine.y) < shrine.r) { cap = sf; break; }
          }
          if (cap) {
            shrine.owner = cap;
            shrine.prog += dt / 1.8;
            if (shrine.prog >= 1) {
              cap.frenzyT = 8.0;
              cap.hp = Math.min(cap.maxHp, cap.hp + Math.round(cap.maxHp * 0.35));
              cap.ult = Math.min(100, cap.ult + 40);
              AR.SFX.levelup();
              fx.ring(shrine.x, shrine.y, 16, 150, "#c084fc", 0.42);
              fx.popText(cap.x, cap.y - 46, "🔥 狂暴觉醒!!", "#fde047", 1.3);
              shrine = null;
            }
          } else {
            shrine.prog = Math.max(0, shrine.prog - dt * 0.4);
          }
        }
      }

      if (canSpawnEnv && chests.length < 3 && Math.random() < dt * 0.22) spawnChest();
      if (gems.length < 36 && Math.random() < dt * 1.1) spawnGems(1, WORLD * 0.5, WORLD * 0.5, zoneR * 0.88, false);

      var i, j, f, ART = window.ARENA_ART;
      for (i = 0; i < fighters.length; i++) {
        f = fighters[i];
        if (!f.alive) continue;
        f.atkCd = Math.max(0, f.atkCd - dt);
        f.heavyCd = Math.max(0, f.heavyCd - dt);
        f.dashCd = Math.max(0, f.dashCd - dt);
        f.dashT = Math.max(0, f.dashT - dt);
        f.hurt = Math.max(0, f.hurt - dt);
        f.invul = Math.max(0, f.invul - dt);
        f.speedBoost = Math.max(0, f.speedBoost - dt);
        f.frenzyT = Math.max(0, f.frenzyT - dt);
        f.comboResetT = Math.max(0, f.comboResetT - dt);
        f.trailHp += (f.hp - f.trailHp) * Math.min(1, dt * 6);
        if (f.synActive.shura) f.hp = Math.min(f.maxHp, f.hp + dt * 4.5);

        // 雷神降世觉醒被动自动引雷
        if (f.synActive.thunder) {
          f.thunderTick -= dt;
          if (f.thunderTick <= 0) {
            f.thunderTick = 1.4;
            var hitN = 0;
            for (j = 0; j < fighters.length && hitN < 2; j++) {
              var tf = fighters[j];
              if (!tf.alive || tf === f) continue;
              if (Math.hypot(tf.x - f.x, tf.y - f.y) < 270) {
                bolts.push({ x1: f.x, y1: f.y - 16, x2: tf.x, y2: tf.y, life: 0.22, c: "#38bdf8" });
                dealDamage(f, tf, f.atkDmg * 0.6, 150, false);
                hitN++;
              }
            }
          }
        }

        if (f.swing > 0) {
          f.swing = Math.max(0, f.swing - dt * (f.swingKind === "ult" ? 3.2 : 5.0));
          var ws = getWSpec(f);
          var sweepSpan = f.swingKind === "ult" || (f.swingKind === "heavy" && (f.whirl || f.synActive.shura)) ? Math.PI * 2 : 1.9;
          var curAng = f.face - sweepSpan * 0.5 + (1 - f.swing) * sweepSpan;
          var tipR = f.swordLen * ws.reach * (f.swingKind === "ult" ? 1.55 : 1.05);
          if (f.trail && ART && ART.pushRibbonPoint) {
            ART.pushRibbonPoint(f.trail, f.x + Math.cos(curAng) * tipR, f.y + Math.sin(curAng) * tipR, 0.2);
          }
          // 命中敌人检测
          var range = tipR + f.r * 0.4;
          var isAll = sweepSpan > 5;
          for (j = 0; j < fighters.length; j++) {
            var o = fighters[j];
            if (!o.alive || o === f || f.swingHit[o.id]) continue;
            var dist = Math.hypot(o.x - f.x, o.y - f.y);
            if (dist > range + o.r) continue;
            var diff = Math.atan2(Math.sin(Math.atan2(o.y - f.y, o.x - f.x) - f.face), Math.cos(Math.atan2(o.y - f.y, o.x - f.x) - f.face));
            if (isAll || Math.abs(diff) < 1.25) {
              f.swingHit[o.id] = true;
              var mult = f.swingKind === "ult" ? (1.95 * f.ultMult) : (f.swingKind === "heavy" ? 1.48 : 1.0);
              dealDamage(f, o, f.atkDmg * ws.dmg * mult, ws.kb * (f.swingKind === "ult" ? 1.7 : (f.swingKind === "heavy" ? 1.35 : 0.9)), f.swingKind === "ult");
            }
          }
          // 劈砍黄金宝箱
          for (j = chests.length - 1; j >= 0; j--) {
            var ch = chests[j];
            if (f.swingHit["ch" + j]) continue;
            if (Math.hypot(ch.x - f.x, ch.y - f.y) < range + ch.r) {
              f.swingHit["ch" + j] = true;
              ch.hp -= f.atkDmg; ch.hurt = 0.14;
              fx.spark(ch.x, ch.y, "#fde047", 10, 220, 3.5);
              if (ch.hp <= 0) {
                var nw = WEAPON_SPECS[ch.weapon];
                f.weapon = nw.id;
                AR.SFX.levelup();
                fx.ring(ch.x, ch.y, 12, 85, "#fde047", 0.34);
                spawnGems(8, ch.x, ch.y, 48, true);
                fx.popText(ch.x, ch.y - 26, nw.icon + " 获得神兵：" + nw.name + "!", "#fde047", 1.2);
                chests.splice(j, 1);
              }
            }
          }
        }
        if (f.trail && ART && ART.updateRibbonTrail) ART.updateRibbonTrail(f.trail, dt);

        if (f.isRemote) {
          // 远端真人平滑插值同步
          var kLerp = Math.min(1, dt * 16);
          f.x += (f.tx - f.x) * kLerp;
          f.y += (f.ty - f.y) * kLerp;
          continue;
        }

        if (f.isPlayer && playing && !mpSpecs) {
          var mv = host.input.getMove();
          var spd = (240 + (f.speedBoost > 0 ? 90 : 0)) * f.spdMult * (f.frenzyT > 0 ? 1.25 : 1);
          if (f.dashT <= 0) {
            f.vx += (mv.x * spd - f.vx) * Math.min(1, dt * 13);
            f.vy += (mv.y * spd - f.vy) * Math.min(1, dt * 13);
          }
          if (Math.abs(mv.x) > 0.08 || Math.abs(mv.y) > 0.08) {
            f.face = Math.atan2(mv.y, mv.x);
          } else if (!host.input.touch.active) {
            var sz = host.getSize();
            f.face = Math.atan2(host.input.mouse.y - sz.h * 0.5, host.input.mouse.x - sz.w * 0.5);
          }
          if (host.input.consume("ult")) doSwing(f, "ult");
          if (host.input.consume("dash")) doDash(f);
          if (host.input.consume("alt")) doSwing(f, "heavy");
          if (host.input.consume("atk") || host.input.isDown("atk")) doSwing(f, "light");
          if (online && AR.MP && AR.MP.isConnected()) {
            AR.MP.sendState({
              x: Math.round(f.x), y: Math.round(f.y),
              vx: Math.round(f.vx), vy: Math.round(f.vy),
              f: Number(f.face.toFixed(2)), w: f.weapon,
              hp: Math.round(f.hp), mhp: f.maxHp,
              lv: f.lv, k: f.kills, sw: Number(f.swing.toFixed(2)),
              sk: f.swingKind, dt: Number(f.dashT.toFixed(2)),
              ft: Number(f.frenzyT.toFixed(1)), al: f.alive ? 1 : 0, zr: Math.round(zoneR)
            });
          }
        } else if (!online) {
          updateAI(f, dt);
        }

        f.x += f.vx * dt; f.y += f.vy * dt;
        f.vx *= 0.87; f.vy *= 0.87;
        f.x = Math.max(48, Math.min(WORLD - 48, f.x));
        f.y = Math.max(48, Math.min(WORLD - 48, f.y));

        // 护体灵剑（含万剑归宗）
        if (f.orbs > 0) {
          var orbR = f.r + 42;
          for (var oi = 0; oi < f.orbs; oi++) {
            var oa = time * 4.4 + (oi / f.orbs) * Math.PI * 2;
            var ox = f.x + Math.cos(oa) * orbR, oy = f.y + Math.sin(oa) * orbR;
            for (j = 0; j < fighters.length; j++) {
              var vo = fighters[j];
              if (!vo.alive || vo === f || vo.hurt > 0.05) continue;
              if (Math.hypot(vo.x - ox, vo.y - oy) < vo.r + 14) {
                dealDamage(f, vo, f.atkDmg * 0.42, 160, false);
              }
            }
          }
        }

        // 吃晶石
        for (j = gems.length - 1; j >= 0; j--) {
          var gm = gems[j], gd = Math.hypot(gm.x - f.x, gm.y - f.y);
          if (gd < f.r + 65) {
            gm.x += (f.x - gm.x) * Math.min(1, dt * 11);
            gm.y += (f.y - gm.y) * Math.min(1, dt * 11);
          }
          if (gd < f.r + gm.r + 4) {
            gainXp(f, gm.v);
            gems.splice(j, 1);
          }
        }

        // 圈外电网持续灼烧
        if (Math.hypot(f.x - WORLD * 0.5, f.y - WORLD * 0.5) > zoneR) {
          f.hp -= dt * 16;
          if (f.hp <= 0) onKill(null, f);
        }
      }

      // 远程剑波更新
      for (i = waves.length - 1; i >= 0; i--) {
        var wv = waves[i];
        wv.life -= dt;
        if (wv.life <= 0) { waves.splice(i, 1); continue; }
        wv.x += wv.vx * dt; wv.y += wv.vy * dt;
        for (j = 0; j < fighters.length; j++) {
          var ft = fighters[j];
          if (!ft.alive || ft === wv.owner || wv.hit[ft.id]) continue;
          if (Math.hypot(ft.x - wv.x, ft.y - wv.y) < ft.r + 24) {
            wv.hit[ft.id] = true;
            dealDamage(wv.owner, ft, wv.dmg, 240, false);
          }
        }
      }
      for (i = chests.length - 1; i >= 0; i--) chests[i].hurt = Math.max(0, chests[i].hurt - dt);
      for (i = bolts.length - 1; i >= 0; i--) {
        bolts[i].life -= dt; if (bolts[i].life <= 0) bolts.splice(i, 1);
      }

      // 镜头平滑跟随
      var focus = player.alive ? player : (fighters.filter(function (x) { return x.alive; })[0] || player);
      if (focus) {
        cam.x += (focus.x - cam.x) * Math.min(1, dt * 8);
        cam.y += (focus.y - cam.y) * Math.min(1, dt * 8);
      }

      hudTick += dt;
      if (hudTick >= 0.14) { hudTick = 0; syncHud(); }
    }

    function drawRadar(ctx, w, h) {
      var isMob = w < 640;
      var r = isMob ? 34 : 52;
      var cx = isMob ? (r + 12) : (w - r - 12);
      var cy = isMob ? (58 + r) : (h - r - 18);
      if (cy < 60) return;
      ctx.save();
      ctx.fillStyle = "rgba(8, 6, 20, 0.72)";
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "rgba(251, 191, 36, 0.45)"; ctx.lineWidth = 1.6; ctx.stroke();

      var sc = (r - 6) / (WORLD * 0.5);
      // 安全圈
      ctx.strokeStyle = "rgba(168, 85, 247, 0.85)"; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(cx, cy, zoneR * sc, 0, Math.PI * 2); ctx.stroke();

      // 宝箱与祭坛
      for (var i = 0; i < chests.length; i++) {
        ctx.fillStyle = "#fde047";
        ctx.fillRect(cx + (chests[i].x - WORLD * 0.5) * sc - 2, cy + (chests[i].y - WORLD * 0.5) * sc - 2, 4, 4);
      }
      if (shrine) {
        ctx.fillStyle = "#c084fc";
        ctx.beginPath(); ctx.arc(cx + (shrine.x - WORLD * 0.5) * sc, cy + (shrine.y - WORLD * 0.5) * sc, 3.6, 0, Math.PI * 2); ctx.fill();
      }
      // 战士点位
      var topF = fighters.filter(function (f) { return f.alive; }).sort(function (a, b) { return b.kills - a.kills; })[0];
      for (i = 0; i < fighters.length; i++) {
        var f = fighters[i];
        if (!f.alive) continue;
        var px = cx + (f.x - WORLD * 0.5) * sc;
        var py = cy + (f.y - WORLD * 0.5) * sc;
        ctx.fillStyle = f.isPlayer ? "#38bdf8" : (f === topF ? "#fde047" : "#f43f5e");
        ctx.beginPath(); ctx.arc(px, py, f.isPlayer ? 3.5 : (f === topF ? 3.2 : 2.2), 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }

    function draw(ctx, w, h) {
      var ART = window.ARENA_ART;
      var px = (WORLD * 0.5 - cam.x) * 0.05;
      var py = (WORLD * 0.5 - cam.y) * 0.05;
      if (ART && ART.drawBackdrop) {
        ART.drawBackdrop(ctx, w, h, "assets/bg_arena_topdown.jpg", { parallaxX: px, parallaxY: py, tint: "rgba(6,4,16,0.22)", vignette: 0.52 });
      } else {
        ctx.fillStyle = "#0b081a"; ctx.fillRect(0, 0, w, h);
      }

      var zoom = fx.getZoom();
      ctx.save();
      ctx.translate(w * 0.5, h * 0.5);
      ctx.scale(zoom, zoom);
      fx.applyShake(ctx);
      ctx.translate(-cam.x, -cam.y);

      // 地面裂纹与焦痕
      fx.drawDecals(ctx);

      // 狂暴祭坛
      if (shrine) {
        ctx.save();
        ctx.translate(shrine.x, shrine.y);
        ctx.fillStyle = "rgba(168, 85, 247, 0.16)";
        ctx.beginPath(); ctx.arc(0, 0, shrine.r, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "#c084fc"; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(0, 0, shrine.r, 0, Math.PI * 2); ctx.stroke();
        if (shrine.prog > 0) {
          ctx.strokeStyle = "#fde047"; ctx.lineWidth = 5;
          ctx.beginPath(); ctx.arc(0, 0, shrine.r + 5, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * shrine.prog); ctx.stroke();
        }
        ctx.fillStyle = "#fde68a"; ctx.font = "900 12px -apple-system,sans-serif"; ctx.textAlign = "center";
        ctx.fillText("🔥 狂暴祭坛", 0, 4);
        ctx.restore();
      }

      // 黄金神兵宝箱
      var i, j;
      for (i = 0; i < chests.length; i++) {
        var ch = chests[i];
        ctx.save(); ctx.translate(ch.x, ch.y);
        var bob = Math.sin(time * 5 + i) * 2.5;
        ctx.fillStyle = "rgba(253, 224, 71, 0.16)";
        ctx.beginPath(); ctx.arc(0, 0, 30, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = ch.hurt > 0 ? "#ffffff" : "#422006";
        ctx.strokeStyle = "#fde047"; ctx.lineWidth = 2.4;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(-18, -14 + bob, 36, 26, 6);
        else ctx.rect(-18, -14 + bob, 36, 26);
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = "#fbbf24"; ctx.fillRect(-18, -3 + bob, 36, 4);
        ctx.fillStyle = "#fef08a"; ctx.fillRect(-4, -7 + bob, 8, 10);
        ctx.restore();
      }

      // 经验晶石
      for (i = 0; i < gems.length; i++) {
        var g = gems[i], pulse = 1 + Math.sin(time * 6 + i) * 0.16;
        ctx.save(); ctx.translate(g.x, g.y); ctx.rotate(Math.PI * 0.25);
        ctx.globalAlpha = 0.28; ctx.fillStyle = g.c;
        ctx.fillRect(-g.r * 1.4, -g.r * 1.4, g.r * 2.8, g.r * 2.8);
        ctx.globalAlpha = 1;
        ctx.fillRect(-g.r * pulse * 0.72, -g.r * pulse * 0.72, g.r * pulse * 1.44, g.r * pulse * 1.44);
        ctx.restore();
      }

      // 缩圈阿努比斯紫金电网
      ctx.save();
      ctx.strokeStyle = "rgba(244, 63, 94, 0.26)"; ctx.lineWidth = 14;
      ctx.beginPath(); ctx.arc(WORLD * 0.5, WORLD * 0.5, zoneR, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = "#f43f5e"; ctx.lineWidth = 3.2; ctx.setLineDash([18, 10]); ctx.lineDashOffset = -time * 55;
      ctx.beginPath(); ctx.arc(WORLD * 0.5, WORLD * 0.5, zoneR, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // 剑气丝带（角色底层）
      if (ART && ART.drawRibbonTrail) {
        for (i = 0; i < fighters.length; i++) {
          var rf = fighters[i];
          if (!rf.alive || !rf.trail) continue;
          ART.drawRibbonTrail(ctx, rf.trail, rf.tier === "vip" ? "#a855f7" : getWSpec(rf).trail, "#fff7d6", rf.swingKind === "ult" ? 36 : 24);
        }
      }

      // 按 Y 排序绘战士（层次感逼真！）
      var drawList = fighters.filter(function (x) { return x.alive; }).sort(function (a, b) { return a.y - b.y; });
      for (i = 0; i < drawList.length; i++) {
        var f = drawList[i];
        var mvSpd = Math.min(1, Math.hypot(f.vx, f.vy) / 220);
        var pose = f.hurt > 0.04 ? "hurt" : (f.dashT > 0 ? "dash" : (f.swing > 0 ? (f.swingKind === "ult" ? "ult" : (f.swingKind === "heavy" ? "heavy" : "slash")) : (mvSpd > 0.15 ? "run" : "idle")));

        // 狂暴光环
        if (f.frenzyT > 0) {
          ctx.save(); ctx.strokeStyle = "#c084fc"; ctx.lineWidth = 3; ctx.globalAlpha = 0.65;
          ctx.beginPath(); ctx.arc(f.x, f.y, f.r * 1.65 + Math.sin(time * 14) * 3, 0, Math.PI * 2); ctx.stroke();
          ctx.restore();
        }

        // 护体灵剑
        if (f.orbs > 0) {
          for (j = 0; j < f.orbs; j++) {
            var oa = time * 4.4 + (j / f.orbs) * Math.PI * 2;
            var ox = f.x + Math.cos(oa) * (f.r + 42), oy = f.y + Math.sin(oa) * (f.r + 42);
            ctx.save(); ctx.translate(ox, oy); ctx.rotate(oa + Math.PI * 0.5);
            if (ART && ART.drawWeaponDetailed) ART.drawWeaponDetailed(ctx, "katana", 26, f.tier, 0.8, time);
            ctx.restore();
          }
        }

        AR.drawHero(ctx, f.x, f.y, {
          radius: f.r, face: f.face, sideView: false, time: time, move: mvSpd,
          pose: pose, swing: f.swing, swingKind: f.swingKind, hurt: f.hurt * 5,
          tier: f.tier, color: f.color, cape: f.cape, weapon: f.weapon,
          weaponLen: f.swordLen * getWSpec(f).reach, charge: f.frenzyT > 0 ? 0.9 : 0.25,
          isPlayer: f.isPlayer, ultReady: f.ult >= 100
        });
      }

      // 多轮完整矩形碰撞避让 + 顶栏与屏幕边界约束（本人永远最高优先级完整展示，绝不钻进顶部 HUD 栏）
      var viewHalfW = (w * 0.5) / zoom, viewHalfH = (h * 0.5) / zoom;
      var padX = w < 640 ? 84 : 104, minPlateY = cam.y - viewHalfH + 74;
      var plates = [];
      for (i = 0; i < drawList.length; i++) {
        var pf = drawList[i];
        if (Math.abs(pf.x - cam.x) > viewHalfW + 30 || Math.abs(pf.y - cam.y) > viewHalfH + 40) continue;
        var baseY = Math.max(minPlateY, pf.y - pf.r * 2.1 - 12);
        var clampedX = Math.max(cam.x - viewHalfW + padX, Math.min(cam.x + viewHalfW - padX, pf.x));
        plates.push({ f: pf, x: clampedX, y: baseY, origY: pf.y - pf.r * 2.1 - 12, crowded: false });
      }
      plates.sort(function (a, b) {
        if (a.f.isPlayer) return -1;
        if (b.f.isPlayer) return 1;
        return a.y - b.y;
      });
      var boxW = w < 640 ? 142 : 168, boxH = 44;
      for (var pass = 0; pass < 4; pass++) {
        for (i = 1; i < plates.length; i++) {
          var pi = plates[i];
          for (j = 0; j < i; j++) {
            var pj = plates[j];
            if (Math.abs(pi.x - pj.x) < boxW && Math.abs(pi.y - pj.y) < boxH) {
              pi.crowded = true;
              pi.y = Math.max(minPlateY, pj.y - boxH);
              var nudge = pi.x >= pj.x ? 22 : -22;
              pi.x = Math.max(cam.x - viewHalfW + padX, Math.min(cam.x + viewHalfW - padX, pi.x + nudge));
            }
          }
        }
      }
      var dense = plates.length >= 4;
      for (i = plates.length - 1; i >= 0; i--) {
        var pl = plates[i], lf = pl.f;
        if (pl.origY - pl.y > 14 || Math.abs(pl.x - lf.x) > 20) {
          ctx.save();
          ctx.strokeStyle = "rgba(253, 224, 71, 0.32)"; ctx.lineWidth = 1.2;
          ctx.beginPath(); ctx.moveTo(lf.x, pl.origY + 6); ctx.lineTo(pl.x, pl.y + 16); ctx.stroke();
          ctx.restore();
        }
        var compact = !lf.isPlayer && !lf.isHuman && (pl.crowded || dense || w < 640);
        AR.drawNameplate(ctx, pl.x, pl.y, {
          tier: lf.tier, name: lf.name, num: compact ? 0 : lf.num, isPlayer: lf.isPlayer,
          isHuman: online && lf.isHuman,
          hpPct: lf.hp / lf.maxHp, trailHpPct: lf.trailHp / lf.maxHp, time: time, lv: compact ? 0 : lf.lv
        });
      }

      // 穿透剑波与雷链
      for (i = 0; i < waves.length; i++) {
        var wv = waves[i];
        ctx.save(); ctx.translate(wv.x, wv.y); ctx.rotate(wv.ang);
        ctx.strokeStyle = wv.c; ctx.lineWidth = 6; ctx.globalAlpha = 0.85;
        ctx.beginPath(); ctx.arc(-10, 0, 26, -1.0, 1.0); ctx.stroke();
        ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(-10, 0, 26, -0.8, 0.8); ctx.stroke();
        ctx.restore();
      }
      for (i = 0; i < bolts.length; i++) {
        var bl = bolts[i];
        ctx.save();
        ctx.strokeStyle = bl.c || "#fde047"; ctx.lineWidth = 4; ctx.globalAlpha = bl.life / 0.22;
        ctx.beginPath(); ctx.moveTo(bl.x1, bl.y1);
        ctx.lineTo((bl.x1 + bl.x2) * 0.5 + (Math.random() - 0.5) * 26, (bl.y1 + bl.y2) * 0.5 + (Math.random() - 0.5) * 26);
        ctx.lineTo(bl.x2, bl.y2); ctx.stroke();
        ctx.restore();
      }

      fx.drawWorld(ctx);
      ctx.restore();

      // 氛围飘浮紫金火星
      if (ART && ART.drawAmbientDust) ART.drawAmbientDust(ctx, w, h, time, "arena");
      // 圈外安全区导引箭头
      if (player && player.alive && Math.hypot(player.x - WORLD * 0.5, player.y - WORLD * 0.5) > zoneR - 40) {
        var sa = Math.atan2(WORLD * 0.5 - player.y, WORLD * 0.5 - player.x);
        ctx.save();
        ctx.translate(w * 0.5 + Math.cos(sa) * 90, h * 0.5 + Math.sin(sa) * 90);
        ctx.rotate(sa);
        ctx.fillStyle = "#fde047";
        ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(-8, -9); ctx.lineTo(-8, 9); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
      drawRadar(ctx, w, h);
      fx.drawScreen(ctx, w, h);
    }

    function onNetState(msg) {
      if (!online || !msg || !msg.pid || msg.pid === myPid) return;
      var rf = remotes[msg.pid];
      if (!rf) return;
      if (typeof msg.x === "number") rf.tx = msg.x;
      if (typeof msg.y === "number") rf.ty = msg.y;
      if (typeof msg.vx === "number") rf.vx = msg.vx;
      if (typeof msg.vy === "number") rf.vy = msg.vy;
      if (typeof msg.f === "number") rf.face = msg.f;
      if (msg.w && WEAPON_SPECS[msg.w]) rf.weapon = msg.w;
      if (typeof msg.hp === "number") rf.hp = msg.hp;
      if (typeof msg.mhp === "number") rf.maxHp = Math.max(1, msg.mhp);
      if (typeof msg.lv === "number") rf.lv = msg.lv;
      if (typeof msg.k === "number") rf.kills = msg.k;
      if (typeof msg.dt === "number") rf.dashT = msg.dt;
      if (typeof msg.ft === "number") rf.frenzyT = msg.ft;
      if (typeof msg.al === "number") rf.alive = msg.al > 0;
      if (typeof msg.zr === "number" && mpRoom && msg.pid === mpRoom.hostPid) zoneR = msg.zr;
    }

    function onNetEvent(msg) {
      if (!online || !msg) return;
      var rf = remotes[msg.pid];
      if (msg.ev === "atk" && rf) {
        if (typeof msg.f === "number") rf.face = msg.f;
        if (msg.w && WEAPON_SPECS[msg.w]) rf.weapon = msg.w;
        doSwing(rf, msg.kind || "light", true);
      } else if (msg.ev === "hit" && msg.target === myPid && player && player.alive && playing) {
        if (player.dashT > 0.04 || player.invul > 0) {
          fx.popText(player.x, player.y - 34, "闪避", "#67e8f9", 1.1);
          return;
        }
        var dmg = Math.max(1, Math.min(200, Number(msg.dmg) || 20));
        player.hp = Math.max(0, player.hp - dmg);
        player.hurt = 0.18;
        player.vx += Number(msg.kbx) || 0;
        player.vy += Number(msg.kby) || 0;
        AR.SFX[msg.crit ? "crit" : "hit"]();
        fx.shake(msg.crit ? 9 : 5);
        fx.flash("#ef4444", 0.14);
        fx.spark(player.x, player.y, "#fb7185", 12, 240, 3.6);
        fx.popText(player.x, player.y - 36, "-" + dmg, "#fca5a5", msg.crit ? 1.25 : 1);
        if (player.hp <= 0) onKill(rf || null, player);
      } else if (msg.ev === "ko" && rf && msg.victim === rf.pid) {
        if (rf.alive) {
          rf.alive = false;
          fx.spark(rf.x, rf.y, rf.color || "#fde047", 24, 340, 4.8);
          fx.ring(rf.x, rf.y, rf.r, rf.r * 4.2, "#fb7185", 0.38);
          if (msg.killer === myPid && player && player.alive) {
            totalKills++; player.kills++; killStreak++;
            player.hp = Math.min(player.maxHp, player.hp + Math.round(player.maxHp * 0.3));
            AR.SFX.streak(killStreak);
            fx.killFeed(player.name, rf.name, getWSpec(player).icon);
            fx.banner("🔥 斩杀真人 " + rf.name + "!", "回复生命 · 经验飙升", "#fde047");
          }
        }
      } else if (msg.ev === "chest_spawn") {
        spawnChest({ cid: msg.cid, x: msg.x, y: msg.y, w: msg.w });
      } else if (msg.ev === "shrine_spawn") {
        spawnShrine({ x: msg.x, y: msg.y });
      }
    }

    function onNetMatchEnd(msg) {
      if (!online || ended) return;
      ended = true; playing = false;
      var iWon = msg && msg.winnerPid === myPid;
      if (iWon) { AR.SFX.win(); fx.flash("#fde047", 0.32); } else AR.SFX.ko();
      var winObj = (msg && msg.room && msg.room.players || []).filter(function (p) { return p.pid === msg.winnerPid; })[0];
      AR.STATS.recordRun("sword", { win: iWon, kills: totalKills, combo: fx.getCombo().maxCombo, lv: maxLevel });
      host.showResult({
        online: true,
        win: iWon,
        badge: iWon ? "👑 真人吃鸡冠军" : "⚔️ 激战落幕",
        title: iWon ? "横扫真人斗兽场！" : ((winObj ? winObj.name : "对手") + " 笑到最后！"),
        note: msg && msg.reason === "opponent_left" ? "对手已离场，直接判胜" : ("最高连击 " + fx.getCombo().maxCombo),
        stats: [["真人击杀", totalKills], ["最终等级", "Lv." + (player ? player.lv : 1)], ["对局时长", Math.round(time) + "s"]]
      });
    }

    return {
      title: "巨刃无双 · 真人大乱斗",
      desc: "2~8 位真人同台乱斗 · 零打断无弹窗 · 砍宝箱换神兵缩圈吃鸡",
      keysHint: "WASD 移动 · 左键/J 三连斩 · 右键/K 裂地重斩 · Space 冲刺 · Q 裂空剑阵",
      touchLabels: { atk: "斩击", alt: "重斩", dash: "冲刺", ult: "剑阵" },
      start: initArena,
      onNetRoom: syncOnlineRoom,
      onNetMatchStart: function (msg) { syncOnlineRoom(msg.room, myPid, true); },
      onNetState: onNetState,
      onNetEvent: onNetEvent,
      onNetMatchEnd: onNetMatchEnd,
      resize: function () {},
      onProfile: function (prof) {
        if (player) {
          player.name = prof.name; player.tier = prof.tier; player.num = prof.num;
          player.color = prof.color; player.cape = prof.cape;
        }
      },
      update: update,
      draw: draw,
      getState: function () {
        var aliveN = fighters.filter(function (x) { return x.alive; }).length;
        return {
          mode: "sword", online: online, playing: playing, alive: aliveN, kills: totalKills, lv: player ? player.lv : 1,
          hp: player ? Math.round(player.hp) : 0, maxHp: player ? player.maxHp : 0,
          weapon: player ? player.weapon : "katana",
          synergies: player ? Object.keys(player.synActive).filter(function (k) { return player.synActive[k]; }) : [],
          zoneR: Math.round(zoneR), time: Math.round(time * 10) / 10
        };
      }
    };
  };
})();
