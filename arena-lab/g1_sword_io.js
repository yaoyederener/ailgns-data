// 原型 1：《巨刃大乱斗 · 吞噬进化》— Swordbattle.io × 肉鸽三选一 × 缩圈吃鸡
(function () {
  "use strict";
  var AR = window.ARENA;

  var PERKS = [
    { id: "len", icon: "🗡️", tag: "巨刃", rarity: "gold", name: "巨刃暴涨 +35%", desc: "武器长度与挥砍覆盖面积大幅增加，手长就是王道", apply: function (p) { p.swordLen *= 1.32; p.atkDmg *= 1.12; } },
    { id: "orbs", icon: "🌀", tag: "弹幕", rarity: "purple", name: "护体飞剑 ×2", desc: "召唤 2 把高速旋转飞剑自动斩杀贴脸敌人并破盾", apply: function (p) { p.orbs += 2; } },
    { id: "crit", icon: "⚡", tag: "爆发", rarity: "gold", name: "天雷暴击", desc: "暴击率 +28%，暴击时引落连锁闪电劈向周围敌人", apply: function (p) { p.crit += 0.28; p.lightning = true; } },
    { id: "vamp", icon: "🩸", tag: "续航", rarity: "red", name: "嗜血狂战", desc: "攻击命中回复 18% 生命，击杀瞬间回满 35% 血", apply: function (p) { p.vamp += 0.18; p.killHeal += 0.35; } },
    { id: "cd", icon: "💨", tag: "机动", rarity: "purple", name: "鬼步连闪", desc: "冲刺冷却减半，每次击杀立刻刷新冲刺并提速 2 秒", apply: function (p) { p.dashMaxCd *= 0.55; p.killDash = true; } },
    { id: "spin", icon: "🌪️", tag: "范围", rarity: "gold", name: "360° 旋风重斩", desc: "重击变为全周旋风斩，附带强击退与双倍伤害", apply: function (p) { p.whirl = true; p.atkDmg *= 1.15; } },
    { id: "tank", icon: "🛡️", tag: "霸体", rarity: "", name: "金甲反伤", desc: "最大生命 +45% 并立刻回满，反弹 30% 近战伤害", apply: function (p) { p.maxHp = Math.round(p.maxHp * 1.45); p.hp = p.maxHp; p.thorns += 0.3; } }
  ];

  AR.GAMES.sword = function (host) {
    var fx = AR.createFX();
    var WORLD = 1280;
    var fighters = [], gems = [], bolts = [];
    var player = null, playing = false, time = 0, zoneR = 620, minZoneR = 135;
    var cam = { x: WORLD * 0.5, y: WORLD * 0.5 }, hudTick = 0, ended = false;
    var totalKills = 0, maxLevel = 1;

    function makeFighter(prof, isPlayer, x, y) {
      var hp = isPlayer ? 210 : 120;
      return {
        id: Math.random().toString(36).slice(2, 8),
        name: prof.name, tier: prof.tier, num: prof.num, color: prof.color, cape: prof.cape,
        isPlayer: !!isPlayer,
        x: x, y: y, vx: 0, vy: 0, face: Math.random() * Math.PI * 2,
        r: isPlayer ? 21 : 19, hp: hp, maxHp: hp, xp: 0, nextXp: 24, lv: 1, kills: 0,
        swordLen: isPlayer ? 62 : 48, atkDmg: isPlayer ? 36 : 19, crit: isPlayer ? 0.22 : 0.08,
        vamp: isPlayer ? 0.08 : 0, killHeal: 0.25, thorns: 0,
        orbs: 0, lightning: false, whirl: false, killDash: false,
        atkCd: 0, heavyCd: 0, swing: 0, swingKind: "light", swingHit: {},
        dashCd: 0, dashMaxCd: 1.5, dashT: 0, ult: isPlayer ? 30 : 0, hurt: 0, invul: isPlayer ? 2.4 : 0.4, speedBoost: 0,
        alive: true, aiTimer: 0, aiTarget: null, aiStrafe: Math.random() < 0.5 ? 1 : -1
      };
    }

    function spawnGems(n, cx, cy, spread, big) {
      for (var i = 0; i < n; i++) {
        var a = Math.random() * Math.PI * 2, d = Math.random() * (spread || 520);
        var gx = cx !== undefined ? cx + Math.cos(a) * d : WORLD * 0.5 + Math.cos(a) * d;
        var gy = cy !== undefined ? cy + Math.sin(a) * d : WORLD * 0.5 + Math.sin(a) * d;
        gx = Math.max(80, Math.min(WORLD - 80, gx));
        gy = Math.max(80, Math.min(WORLD - 80, gy));
        gems.push({ x: gx, y: gy, v: big ? 18 : 9, c: big ? "#fde047" : (Math.random() < 0.5 ? "#38bdf8" : "#c084fc"), r: big ? 9 : 6 });
      }
    }

    function initArena(asPlay) {
      playing = !!asPlay; ended = false; time = 0; zoneR = 620; totalKills = 0; maxLevel = 1;
      fighters.length = 0; gems.length = 0; bolts.length = 0; fx.reset();

      var prof = host.getProfile();
      var pAng = Math.random() * Math.PI * 2;
      player = makeFighter(prof, true, WORLD * 0.5 + Math.cos(pAng) * 160, WORLD * 0.5 + Math.sin(pAng) * 160);
      fighters.push(player);

      for (var i = 0; i < 8; i++) {
        var bp = AR.pickBotProfile(i + 1);
        if (bp.name === prof.name) bp = AR.pickBotProfile(i + 4, "genesis");
        var ang = (i / 8) * Math.PI * 2 + 0.3, dist = 220 + (i % 3) * 110;
        var b = makeFighter(bp, false, WORLD * 0.5 + Math.cos(ang) * dist, WORLD * 0.5 + Math.sin(ang) * dist);
        // 给观战/初期的几个高阶创世对手轻微初始体型，更有压迫感
        if (i === 0) { b.lv = 2; b.r = 22; b.swordLen = 60; b.maxHp = 165; b.hp = 165; }
        fighters.push(b);
      }
      spawnGems(52);
      cam.x = player.x; cam.y = player.y;
      if (playing && prof.tier === "vip") {
        fx.banner("⚡ 专属创世空降战场！", AR.formatBadge(prof), "#fde047");
        fx.ring(player.x, player.y, 12, 110, "#fde047", 0.45);
      }
      syncHud();
    }

    function doSwing(f, kind) {
      if (kind === "heavy") {
        if (f.heavyCd > 0) return;
        f.heavyCd = 2.1; f.atkCd = 0.34; f.swing = 1; f.swingKind = "heavy"; f.swingHit = {};
        AR.SFX.heavy();
        fx.slashArc(f.x, f.y, f.swordLen + f.r * 0.4, f.face, f.whirl ? Math.PI * 2 : 2.3, f.tier === "vip" ? "#fde047" : "#fb7185", 18);
      } else if (kind === "ult") {
        if (f.ult < 100) return;
        f.ult = 0; f.atkCd = 0.35; f.swing = 1; f.swingKind = "ult"; f.swingHit = {};
        AR.SFX.ko();
        fx.shake(12); fx.flash("#fde047", 0.25); fx.hitStop(0.055);
        fx.ring(f.x, f.y, f.r, f.swordLen * 2.1, "#fde047", 0.35);
        fx.slashArc(f.x, f.y, f.swordLen * 1.65, f.face, Math.PI * 2, "#fde047", 26);
        fx.popText(f.x, f.y - f.r - 24, "🌪 裂空剑阵!!", "#fde047", 1.35);
      } else {
        if (f.atkCd > 0) return;
        f.atkCd = 0.28; f.swing = 1; f.swingKind = "light"; f.swingHit = {};
        AR.SFX.slash();
        fx.slashArc(f.x, f.y, f.swordLen + f.r * 0.25, f.face, 1.75, f.tier === "vip" ? "#fde047" : (f.isPlayer ? "#38bdf8" : "#f43f5e"), 12);
      }
    }

    function doDash(f) {
      if (f.dashCd > 0) return;
      f.dashCd = f.dashMaxCd; f.dashT = 0.17;
      f.vx = Math.cos(f.face) * 690; f.vy = Math.sin(f.face) * 690;
      AR.SFX.dash();
      fx.spark(f.x, f.y, f.tier === "vip" ? "#fde047" : "#38bdf8", 8, 160, 4);
    }

    function dealDamage(atk, vic, rawDmg, kb, isUlt) {
      if (!vic.alive || vic.dashT > 0.05 || vic.invul > 0) return;
      var isCrit = Math.random() < atk.crit || isUlt;
      var dmg = Math.round(rawDmg * (isCrit ? 1.65 : 1));
      vic.hp -= dmg; vic.hurt = 0.14;
      var ang = Math.atan2(vic.y - atk.y, vic.x - atk.x);
      vic.vx += Math.cos(ang) * kb; vic.vy += Math.sin(ang) * kb;
      atk.ult = Math.min(100, atk.ult + (isUlt ? 0 : 18));
      if (atk.vamp > 0) atk.hp = Math.min(atk.maxHp, atk.hp + dmg * atk.vamp);
      if (vic.thorns > 0 && atk.alive) atk.hp = Math.max(1, atk.hp - Math.round(dmg * vic.thorns));

      if (atk.isPlayer || vic.isPlayer) {
        if (isCrit) { AR.SFX.crit(); fx.hitStop(0.045); fx.shake(9); }
        else { AR.SFX.hit(); fx.shake(4); }
      }
      fx.spark(vic.x, vic.y, isCrit ? "#fde047" : "#fb7185", isCrit ? 16 : 9, isCrit ? 320 : 210, isCrit ? 4.5 : 3);
      fx.popText(vic.x, vic.y - vic.r - 12, (isCrit ? "💥" : "") + dmg, isCrit ? "#fde047" : "#ffffff", isCrit ? 1.25 : 0.95);

      if (isCrit && atk.lightning) {
        for (var i = 0; i < fighters.length; i++) {
          var o = fighters[i];
          if (!o.alive || o === atk || o === vic) continue;
          if (Math.hypot(o.x - vic.x, o.y - vic.y) < 190) {
            o.hp -= Math.round(dmg * 0.45); o.hurt = 0.1;
            bolts.push({ x1: vic.x, y1: vic.y, x2: o.x, y2: o.y, life: 0.18 });
          }
        }
      }

      if (vic.hp <= 0) onKill(atk, vic);
    }

    function gainXp(f, amount) {
      f.xp += amount;
      while (f.xp >= f.nextXp) {
        f.xp -= f.nextXp; f.lv++; f.nextXp = Math.round(f.nextXp * 1.45);
        f.r = Math.min(34, f.r + 1.8);
        f.swordLen = Math.min(115, f.swordLen + 6);
        f.maxHp += 26; f.hp = Math.min(f.maxHp, f.hp + 45);
        f.atkDmg += 5;
        if (f.isPlayer && playing) {
          maxLevel = Math.max(maxLevel, f.lv);
          AR.SFX.levelup();
          fx.ring(f.x, f.y, f.r, f.r * 3.4, "#38bdf8", 0.35);
          openPerkPick();
          break;
        } else {
          // AI 自动挑一个随机强化
          PERKS[Math.floor(Math.random() * PERKS.length)].apply(f);
        }
      }
    }

    function openPerkPick() {
      var pool = PERKS.slice().sort(function () { return Math.random() - 0.5; }).slice(0, 3);
      host.showPick({
        title: "⚡ 升至 Lv." + player.lv + "！三选一肉鸽神技",
        sub: "体型与巨刃已同步暴涨，挑一张神卡直接统治战场",
        items: pool,
        onPick: function (it) {
          it.apply(player);
          fx.popText(player.x, player.y - player.r - 30, it.icon + " " + it.name, "#fde047", 1.15);
          host.hidePick();
        }
      });
    }

    function onKill(atk, vic) {
      if (!vic.alive) return;
      vic.alive = false;
      atk.kills++;
      atk.hp = Math.min(atk.maxHp, atk.hp + Math.round(atk.maxHp * atk.killHeal));
      if (atk.killDash) { atk.dashCd = 0; atk.speedBoost = 2.0; }
      spawnGems(7 + vic.lv * 2, vic.x, vic.y, 48, true);
      fx.spark(vic.x, vic.y, vic.color, 26, 360, 5);
      fx.ring(vic.x, vic.y, 10, 88, "#f43f5e", 0.35);

      if (atk.isPlayer) {
        totalKills = atk.kills;
        AR.SFX.kill(); fx.shake(10); fx.hitStop(0.06);
        fx.banner("⚔️ 击杀 " + vic.name + "！", atk.kills >= 3 ? "🔥 " + atk.kills + " 连杀势不可挡！" : "爆出海量经验金球，快吞噬进化！", "#fde047");
      }
      var aliveAfter = fighters.filter(function (x) { return x.alive; });
      if (playing && aliveAfter.length === 1 && aliveAfter[0].isPlayer && !ended) {
        ended = true; AR.SFX.win();
        host.showResult({
          win: true, badge: "👑 吃鸡大满贯",
          title: "全服唯一巨刃霸主！",
          note: "连斩 " + player.kills + " 位域名战士",
          stats: [["本局排名", "🏆 #1"], ["总击杀", player.kills], ["巨刃长度", Math.round(player.swordLen) + "px"]]
        });
        return;
      }

      if (playing && vic.isPlayer) {
        ended = true; AR.SFX.ko();
        var aliveLeft = aliveAfter.length + 1;
        host.showResult({
          win: false, badge: "💀 战死第 " + aliveLeft + " 名",
          title: "被 " + atk.name + " 终结！",
          note: "击杀 " + player.kills + " 人 · Lv." + player.lv,
          stats: [["本局排名", "#" + aliveLeft], ["总击杀", player.kills], ["最高等级", "Lv." + maxLevel]]
        });
        return;
      }

      gainXp(atk, 32 + vic.lv * 16);
    }

    function updateAI(f, dt) {
      f.aiTimer -= dt;
      var cx = WORLD * 0.5, cy = WORLD * 0.5;
      var dCenter = Math.hypot(f.x - cx, f.y - cy);
      if (dCenter > zoneR - 60) {
        var toC = Math.atan2(cy - f.y, cx - f.x);
        f.face = toC; f.vx += Math.cos(toC) * 760 * dt; f.vy += Math.sin(toC) * 760 * dt;
        return;
      }
      if (f.aiTimer <= 0 || !f.aiTarget || !f.aiTarget.alive) {
        f.aiTimer = 0.45 + Math.random() * 0.4;
        f.aiStrafe = Math.random() < 0.5 ? 1 : -1;
        var best = null, bestD = 99999;
        for (var i = 0; i < fighters.length; i++) {
          var o = fighters[i];
          if (!o.alive || o === f) continue;
          var d = Math.hypot(o.x - f.x, o.y - f.y);
          if (d < bestD) { bestD = d; best = o; }
        }
        f.aiTarget = best;
      }
      var t = f.aiTarget;
      if (!t) return;
      var ang = Math.atan2(t.y - f.y, t.x - f.x);
      var dist = Math.hypot(t.x - f.x, t.y - f.y);
      f.face = ang;
      var reach = f.swordLen + f.r + t.r;
      var moveAng = dist > reach * 0.85 ? ang : ang + f.aiStrafe * 1.25;
      if (f.hp < f.maxHp * 0.28 && dist < 140) moveAng = ang + Math.PI;
      var spd = 760;
      f.vx += Math.cos(moveAng) * spd * dt;
      f.vy += Math.sin(moveAng) * spd * dt;
      if (dist < reach * 1.05) {
        if (f.ult >= 100 && Math.random() < 0.18) doSwing(f, "ult");
        else if (f.heavyCd <= 0 && Math.random() < 0.12) doSwing(f, "heavy");
        else if (f.atkCd <= 0 && Math.random() < 0.42) doSwing(f, "light");
      } else if (dist < 240 && f.dashCd <= 0 && Math.random() < 0.018) {
        doDash(f);
      }
    }

    function syncHud() {
      var alive = fighters.filter(function (x) { return x.alive; }).sort(function (a, b) { return b.kills - a.kills || b.lv - a.lv; });
      var lb = alive.slice(0, 5).map(function (f, i) {
        var crown = i === 0 ? "👑" : (i + 1) + ".";
        return '<div class="hud-lb-row' + (f.isPlayer ? " me" : "") + '"><span>' + crown + ' ' + f.name + '</span><b>' + f.kills + '杀 Lv' + f.lv + '</b></div>';
      }).join("");
      host.setHud(
        '<div class="hud-pill">存活 <b>' + alive.length + '</b> · 毒圈 <b>' + Math.round(zoneR) + '</b>' +
        (playing && player ? ' · Lv.<b>' + player.lv + '</b> · 怒气 <b>' + Math.round(player.ult) + '%</b>' : ' · 观战中') +
        '</div><div class="hud-lb">' + lb + '</div>'
      );
      host.setUltReady(playing && player && player.ult >= 100);
    }

    return {
      title: "1. 巨刃大乱斗 · 吞噬进化",
      desc: "一进场 9 人混战砍杀 · 剑越砍越长 · 升级肉鸽三选一 · 毒圈缩圈吃鸡",
      keysHint: "WASD 移动 · 鼠标/自动瞄准 · J/左键 挥砍 · K/右键 重击 · Space 冲刺 · Q 裂空剑阵",
      touchLabels: { atk: "挥砍", alt: "重斩", dash: "冲刺", ult: "剑阵" },
      start: function (asPlay) { initArena(asPlay); },
      onProfile: function (prof) {
        if (!player) return;
        player.name = prof.name; player.tier = prof.tier; player.num = prof.num;
        player.color = prof.color; player.cape = prof.cape;
      },
      update: function (dt) {
        time += dt;
        fx.update(dt);
        if (fx.consumeHitStop(dt)) return;
        if (ended) return;

        // 观战模式下死光了自动重启新乱斗保持画面永远激烈
        var alive = fighters.filter(function (x) { return x.alive; });
        if (!playing && alive.length <= 2) { initArena(false); return; }

        zoneR = Math.max(minZoneR, zoneR - dt * 5.2);
        if (gems.length < 36 && Math.random() < 0.08) spawnGems(1, WORLD * 0.5, WORLD * 0.5, zoneR * 0.85, false);

        for (var bi = bolts.length - 1; bi >= 0; bi--) {
          bolts[bi].life -= dt; if (bolts[bi].life <= 0) bolts.splice(bi, 1);
        }

        for (var i = 0; i < fighters.length; i++) {
          var f = fighters[i]; if (!f.alive) continue;
          f.atkCd = Math.max(0, f.atkCd - dt);
          f.heavyCd = Math.max(0, f.heavyCd - dt);
          f.dashCd = Math.max(0, f.dashCd - dt);
          f.dashT = Math.max(0, f.dashT - dt);
          f.hurt = Math.max(0, f.hurt - dt);
          f.invul = Math.max(0, f.invul - dt);
          f.speedBoost = Math.max(0, f.speedBoost - dt);

          if (f.isPlayer && playing) {
            var ax = host.input.axis();
            var spd = (f.speedBoost > 0 ? 1150 : 920);
            if (f.dashT <= 0) { f.vx += ax.x * spd * dt; f.vy += ax.y * spd * dt; }
            // 自动锁定最近敌人方向（如果移动且无鼠标，优先朝最近敌）
            var near = null, nd = 280;
            for (var j = 0; j < fighters.length; j++) {
              var o = fighters[j]; if (!o.alive || o === f) continue;
              var dd = Math.hypot(o.x - f.x, o.y - f.y);
              if (dd < nd) { nd = dd; near = o; }
            }
            if (host.input.mouse.active && window.innerWidth > 900) {
              var sz = host.getSize();
              f.face = Math.atan2((host.input.mouse.y - sz.h * 0.5) + cam.y - f.y, (host.input.mouse.x - sz.w * 0.5) + cam.x - f.x);
            } else if (near) {
              f.face = Math.atan2(near.y - f.y, near.x - f.x);
            } else if (Math.abs(ax.x) > 0.1 || Math.abs(ax.y) > 0.1) {
              f.face = Math.atan2(ax.y, ax.x);
            }
            if (host.input.consume("ult")) doSwing(f, "ult");
            if (host.input.consume("dash")) doDash(f);
            if (host.input.consume("alt")) doSwing(f, "heavy");
            if (host.input.isDown("atk") || host.input.consume("atk")) doSwing(f, "light");
          } else {
            updateAI(f, dt);
          }

          f.x += f.vx * dt; f.y += f.vy * dt;
          f.vx *= 0.85; f.vy *= 0.85;
          f.x = Math.max(f.r, Math.min(WORLD - f.r, f.x));
          f.y = Math.max(f.r, Math.min(WORLD - f.r, f.y));

          // 毒圈掉血
          var dC = Math.hypot(f.x - WORLD * 0.5, f.y - WORLD * 0.5);
          if (dC > zoneR) {
            f.hp -= dt * 16;
            if (f.hp <= 0) onKill(fighters.find(function (x) { return x.alive && x !== f; }) || f, f);
          }

          // 挥砍判定
          if (f.swing > 0) {
            f.swing = Math.max(0, f.swing - dt * 5.8);
            var isUlt = f.swingKind === "ult";
            var isHeavy = f.swingKind === "heavy";
            var reach = isUlt ? f.swordLen * 1.75 : (f.swordLen + f.r * 0.65);
            var maxAng = (isUlt || (isHeavy && f.whirl)) ? Math.PI : (isHeavy ? 1.25 : 0.98);
            for (var k = 0; k < fighters.length; k++) {
              var v = fighters[k];
              if (!v.alive || v === f || f.swingHit[v.id]) continue;
              var dv = Math.hypot(v.x - f.x, v.y - f.y);
              if (dv > reach + v.r) continue;
              var aDiff = Math.abs(Math.atan2(Math.sin(Math.atan2(v.y - f.y, v.x - f.x) - f.face), Math.cos(Math.atan2(v.y - f.y, v.x - f.x) - f.face)));
              if (aDiff <= maxAng) {
                f.swingHit[v.id] = 1;
                var dmg = f.atkDmg * (isUlt ? 2.2 : (isHeavy ? 1.55 : 1));
                dealDamage(f, v, dmg, isUlt ? 640 : (isHeavy ? 460 : 250), isUlt);
              }
            }
          }

          // 护体飞剑碰撞
          if (f.orbs > 0) {
            for (var oi = 0; oi < f.orbs; oi++) {
              var oa = time * 4.5 + (oi / f.orbs) * Math.PI * 2;
              var ox = f.x + Math.cos(oa) * (f.r + 36), oy = f.y + Math.sin(oa) * (f.r + 36);
              for (var m = 0; m < fighters.length; m++) {
                var vo = fighters[m];
                if (!vo.alive || vo === f || vo.hurt > 0) continue;
                if (Math.hypot(vo.x - ox, vo.y - oy) < vo.r + 12) {
                  dealDamage(f, vo, f.atkDmg * 0.55, 160, false);
                }
              }
            }
          }

          // 吃经验球
          for (var g = gems.length - 1; g >= 0; g--) {
            var gm = gems[g], dg = Math.hypot(gm.x - f.x, gm.y - f.y);
            if (dg < f.r + 55) { gm.x += (f.x - gm.x) * dt * 8; gm.y += (f.y - gm.y) * dt * 8; }
            if (dg < f.r + gm.r + 6) {
              gainXp(f, gm.v);
              f.hp = Math.min(f.maxHp, f.hp + 3);
              gems.splice(g, 1);
            }
          }
        }

        // 镜头跟随玩家（或观战追榜一）
        var focus = (playing && player && player.alive) ? player : (alive[0] || player);
        if (focus) {
          cam.x += (focus.x - cam.x) * Math.min(1, dt * 8);
          cam.y += (focus.y - cam.y) * Math.min(1, dt * 8);
        }

        hudTick += dt;
        if (hudTick > 0.16) { hudTick = 0; syncHud(); }
      },
      draw: function (ctx, w, h) {
        ctx.fillStyle = "#0e0b1f";
        ctx.fillRect(0, 0, w, h);

        ctx.save();
        fx.applyShake(ctx);
        ctx.translate(w * 0.5 - cam.x, h * 0.5 - cam.y);

        // 霓虹竞技场地板网格
        ctx.strokeStyle = "rgba(139, 92, 246, 0.12)";
        ctx.lineWidth = 1;
        var step = 64;
        for (var gx = 0; gx <= WORLD; gx += step) {
          ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, WORLD); ctx.stroke();
        }
        for (var gy = 0; gy <= WORLD; gy += step) {
          ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(WORLD, gy); ctx.stroke();
        }

        // 中心决战神印
        ctx.save();
        ctx.strokeStyle = "rgba(251, 191, 36, 0.2)"; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(WORLD * 0.5, WORLD * 0.5, 130, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();

        // 紫电缩圈边界
        ctx.save();
        ctx.strokeStyle = "#f43f5e"; ctx.lineWidth = 5;
        ctx.shadowColor = "#f43f5e"; ctx.shadowBlur = 18;
        ctx.beginPath(); ctx.arc(WORLD * 0.5, WORLD * 0.5, zoneR, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();

        // 经验晶石
        for (var i = 0; i < gems.length; i++) {
          var gm = gems[i];
          ctx.save();
          ctx.fillStyle = gm.c; ctx.shadowColor = gm.c; ctx.shadowBlur = 8;
          ctx.translate(gm.x, gm.y); ctx.rotate(time * 2 + i);
          ctx.fillRect(-gm.r * 0.7, -gm.r * 0.7, gm.r * 1.4, gm.r * 1.4);
          ctx.restore();
        }

        // 连锁闪电
        for (var bi = 0; bi < bolts.length; bi++) {
          var bt = bolts[bi];
          ctx.save(); ctx.strokeStyle = "#fde047"; ctx.lineWidth = 3; ctx.shadowColor = "#fde047"; ctx.shadowBlur = 12;
          ctx.beginPath(); ctx.moveTo(bt.x1, bt.y1);
          ctx.lineTo((bt.x1 + bt.x2) * 0.5 + (Math.random() - 0.5) * 24, (bt.y1 + bt.y2) * 0.5 + (Math.random() - 0.5) * 24);
          ctx.lineTo(bt.x2, bt.y2); ctx.stroke(); ctx.restore();
        }

        // 按 Y 排序画战士
        var drawList = fighters.filter(function (x) { return x.alive; }).sort(function (a, b) { return a.y - b.y; });
        for (var fi = 0; fi < drawList.length; fi++) {
          var f = drawList[fi];
          var mv = Math.min(1, Math.hypot(f.vx, f.vy) / 140);
          AR.drawHero(ctx, f.x, f.y, {
            radius: f.r, face: f.face, time: time, move: mv, swing: f.swing, hurt: f.hurt,
            tier: f.tier, color: f.color, cape: f.cape, isPlayer: f.isPlayer, weapon: "sword", weaponLen: f.swordLen
          });
          // 护体飞剑
          for (var oi = 0; oi < f.orbs; oi++) {
            var oa = time * 4.5 + (oi / f.orbs) * Math.PI * 2;
            var ox = f.x + Math.cos(oa) * (f.r + 36), oy = f.y + Math.sin(oa) * (f.r + 36);
            ctx.save(); ctx.translate(ox, oy); ctx.rotate(oa + Math.PI * 0.5);
            ctx.fillStyle = "#38bdf8"; ctx.shadowColor = "#38bdf8"; ctx.shadowBlur = 10;
            ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(4, 6); ctx.lineTo(-4, 6); ctx.closePath(); ctx.fill();
            ctx.restore();
          }
          AR.drawNameplate(ctx, f.x, f.y - f.r * 1.55, {
            name: f.name, tier: f.tier, num: f.num, isPlayer: f.isPlayer, hpPct: f.hp / f.maxHp
          });
        }

        fx.drawWorld(ctx);
        ctx.restore();
        fx.drawScreen(ctx, w, h);
      },
      debug: function () {
        var alive = fighters.filter(function (x) { return x.alive; });
        return {
          alive: alive.length, zoneR: Math.round(zoneR),
          player: player ? { x: Math.round(player.x), y: Math.round(player.y), hp: Math.round(player.hp), lv: player.lv, kills: player.kills, ult: Math.round(player.ult), alive: player.alive } : null,
          nearestBot: (function () {
            if (!player) return null;
            var b = null, bd = 99999;
            alive.forEach(function (o) { if (o !== player) { var d = Math.hypot(o.x - player.x, o.y - player.y); if (d < bd) { bd = d; b = o; } } });
            return b ? { dx: Math.round(b.x - player.x), dy: Math.round(b.y - player.y), d: Math.round(bd), name: b.name } : null;
          })()
        };
      }
    };
  };
})();
