// 原型 3：《孤影擂台 · 弹反连招死斗》— 只狼精准弹反 × 火柴人 1v1 无尽守擂爬塔
(function () {
  "use strict";
  var AR = window.ARENA;

  var DUEL_PERKS = [
    { id: "parryheal", icon: "✨", tag: "弹反流", rarity: "gold", name: "剑心回春", desc: "每次完美弹反回复 22% 血量并立刻多攒 30% 怒气", apply: function (p) { p.parryHeal += 0.22; p.parryUlt += 30; } },
    { id: "critwave", icon: "⚡", tag: "爆发流", rarity: "purple", name: "剑气雷刃", desc: "三连斩终结技附带穿透雷刃，暴击率 +25%", apply: function (p) { p.crit += 0.25; p.wave = true; } },
    { id: "vamp", icon: "🩸", tag: "狂战流", rarity: "red", name: "血怒霸体", desc: "普攻与重斩吸血 20%，攻击力 +25%", apply: function (p) { p.vamp += 0.2; p.dmgMult *= 1.25; } },
    { id: "dodgebolt", icon: "💨", tag: "刺客流", rarity: "gold", name: "雷光残影", desc: "闪避冷却 -40%，擦边闪避在原地劈落 35 伤天雷", apply: function (p) { p.dashMaxCd *= 0.6; p.dodgeBolt = true; } },
    { id: "hpup", icon: "🛡️", tag: "铁壁流", rarity: "", name: "金刚不坏", desc: "最大生命 +40% 并回满，普通格挡减伤 90%", apply: function (p) { p.maxHp = Math.round(p.maxHp * 1.4); p.hp = p.maxHp; } }
  ];

  AR.GAMES.duel = function (host) {
    var fx = AR.createFX();
    var SW = 960, SH = 540, FLOOR = 415;
    var p1 = null, p2 = null, playing = false, ended = false, time = 0, streak = 0, parryCount = 0;
    var afterimages = [], waves = [], hudTick = 0, slowMo = 0;

    function makeDuelist(prof, isPlayer, x, face, stage) {
      var hp = isPlayer ? 180 : 145 + stage * 32;
      return {
        name: prof.name, tier: prof.tier, num: prof.num, color: prof.color, cape: prof.cape,
        isPlayer: !!isPlayer,
        x: x, y: FLOOR, vx: 0, vy: 0, face: face, r: 22,
        hp: hp, maxHp: hp, ult: isPlayer ? 25 : 0,
        dmgMult: isPlayer ? 1 : 0.85 + stage * 0.11,
        crit: 0.15, vamp: 0, parryHeal: 0.08, parryUlt: 25, wave: false, dodgeBolt: false,
        state: "idle", stateT: 0, combo: 0, comboWin: 0,
        windup: 0, active: 0, atkType: "light", hitDone: false,
        parryWin: 0, blockT: 0, dashCd: 0, dashMaxCd: 1.05, dashT: 0,
        stunT: 0, hurt: 0, aiT: 0.2, stage: stage || 0
      };
    }

    function spawnOpponent(st) {
      var tier = st >= 3 ? "vip" : (st >= 1 ? "genesis" : "normal");
      var bp = AR.pickBotProfile(st + 2, tier);
      if (p1 && bp.name === p1.name) bp = AR.pickBotProfile(st + 3, tier);
      p2 = makeDuelist(bp, false, 700, -1, st);
      if (playing) {
        fx.banner("⚔️ 第 " + (st + 1) + " 战 · 迎战 " + bp.name, st >= 3 ? "🔥 创世宗师登场 · 小心红色破防重斩！" : "看准红光按 K 触发「叮！完美弹反」", bp.tier === "vip" ? "#fde047" : "#38bdf8");
      }
    }

    function initArena(asPlay) {
      playing = !!asPlay; ended = false; time = 0; streak = 0; parryCount = 0; slowMo = 0;
      afterimages.length = 0; waves.length = 0; fx.reset();
      var prof = host.getProfile();
      p1 = makeDuelist(prof, true, 260, 1, 0);
      spawnOpponent(0);
      syncHud();
    }

    function startAttack(f, kind) {
      if (f.stunT > 0 || f.windup > 0 || f.active > 0) return;
      if (kind === "ult") {
        if (f.ult < 100) return;
        f.ult = 0; f.atkType = "ult"; f.windup = 0.14; f.active = 0.22; f.hitDone = false;
        AR.SFX.ko(); fx.flash("#1e1b4b", 0.45); fx.shake(12);
        fx.popText(f.x, f.y - 68, "⚡ 居合 · 千刃绝斩!!", "#fde047", 1.35);
        return;
      }
      if (kind === "heavy") {
        f.atkType = "heavy"; f.windup = 0.34; f.active = 0.16; f.hitDone = false;
        f.vx = f.face * 240;
        fx.popText(f.x, f.y - 54, "⚠️ 破防重斩", "#c084fc", 0.9);
        return;
      }
      f.combo = f.comboWin > 0 ? ((f.combo % 3) + 1) : 1;
      f.comboWin = 0.62;
      f.atkType = f.combo === 3 ? "finisher" : "light";
      f.windup = f.combo === 3 ? 0.2 : 0.12;
      f.active = 0.13; f.hitDone = false;
      f.vx = f.face * (f.combo === 3 ? 280 : 140);
    }

    function startParry(f) {
      if (f.stunT > 0 || f.windup > 0) return;
      f.parryWin = 0.24; f.blockT = 0.42;
      fx.ring(f.x, f.y - 8, 12, 46, "#67e8f9", 0.18);
    }

    function startDash(f, opp) {
      if (f.stunT > 0 || f.dashCd > 0) return;
      f.dashCd = f.dashMaxCd; f.dashT = 0.22; f.windup = 0; f.active = 0;
      f.vx = f.face * 620;
      AR.SFX.dash();
      for (var k = 0; k < 3; k++) afterimages.push({ x: f.x - f.face * k * 14, y: f.y, face: f.face, c: f.color, life: 0.24 });
      // 擦边完美闪避判定！
      if (opp && (opp.windup > 0 || opp.active > 0) && Math.abs(opp.x - f.x) < 130) {
        slowMo = 0.28; f.ult = Math.min(100, f.ult + 22);
        fx.popText(f.x, f.y - 60, "💨 极限闪避!", "#38bdf8", 1.2);
        if (f.dodgeBolt) {
          opp.hp -= 35; opp.hurt = 0.15;
          fx.spark(opp.x, opp.y, "#fde047", 16, 300, 4);
          fx.popText(opp.x, opp.y - 44, "⚡35", "#fde047", 1.15);
        }
      }
    }

    function resolveHit(atk, def) {
      if (def.dashT > 0.04) return;
      var isHeavy = atk.atkType === "heavy";
      var isUlt = atk.atkType === "ult";

      // 完美弹反！
      if (!isUlt && def.parryWin > 0) {
        AR.SFX.parry(); fx.hitStop(0.11); fx.shake(11); fx.flash("#fde047", 0.24);
        fx.ring(def.x + def.face * 18, def.y - 10, 14, 110, "#fde047", 0.32);
        fx.spark(def.x + def.face * 18, def.y - 10, "#fde047", 24, 380, 4.5);
        fx.popText(def.x, def.y - 68, "✨ 叮!! 完美弹反!", "#fde047", 1.38);
        atk.stunT = 1.25; atk.vx = -atk.face * 360; atk.active = 0; atk.windup = 0;
        def.ult = Math.min(100, def.ult + def.parryUlt);
        def.hp = Math.min(def.maxHp, def.hp + Math.round(def.maxHp * def.parryHeal));
        if (def.isPlayer) parryCount++;
        return;
      }

      // 普通格挡（破防重斩会直接打碎普通格挡！）
      if (!isUlt && def.blockT > 0) {
        if (isHeavy) {
          AR.SFX.boom(); fx.hitStop(0.08); fx.shake(10);
          def.stunT = 0.9; def.blockT = 0;
          fx.popText(def.x, def.y - 62, "💥 破防!!", "#c084fc", 1.3);
        } else {
          AR.SFX.parry(); def.hp -= 4; def.vx = atk.face * 160;
          fx.spark(def.x, def.y - 8, "#67e8f9", 8, 180, 3);
          fx.popText(def.x, def.y - 44, "格挡 -4", "#67e8f9", 0.9);
          return;
        }
      }

      var base = isUlt ? 64 : (isHeavy ? 34 : (atk.atkType === "finisher" ? 26 : 16));
      var crit = isUlt || Math.random() < atk.crit || def.stunT > 0;
      var dmg = Math.round(base * atk.dmgMult * (crit ? 1.5 : 1));
      def.hp -= dmg; def.hurt = 0.16;
      def.vx = atk.face * (isUlt ? 520 : (isHeavy || atk.atkType === "finisher" ? 360 : 180));
      atk.ult = Math.min(100, atk.ult + (isUlt ? 0 : 16));
      def.ult = Math.min(100, def.ult + 10);
      if (atk.vamp > 0) atk.hp = Math.min(atk.maxHp, atk.hp + Math.round(dmg * atk.vamp));

      if (crit || isUlt) { AR.SFX.crit(); fx.hitStop(isUlt ? 0.1 : 0.055); fx.shake(isUlt ? 14 : 8); }
      else { AR.SFX.hit(); fx.shake(4); }
      fx.spark(def.x, def.y - 10, crit ? "#fde047" : "#fb7185", crit ? 18 : 10, 300, crit ? 4.2 : 3);
      fx.popText(def.x, def.y - 54, (crit ? "💥" : "") + dmg, crit ? "#fde047" : "#ffffff", crit ? 1.25 : 1);

      if (def.hp <= 0) onKO(atk, def);
    }

    function onKO(win, lose) {
      AR.SFX.ko(); fx.hitStop(0.12); fx.shake(16); fx.flash("#fde047", 0.3);
      if (!playing) { initArena(false); return; }
      if (win.isPlayer) {
        streak++;
        p1.hp = Math.min(p1.maxHp, p1.hp + Math.round(p1.maxHp * 0.45));
        p1.x = 260; p1.vx = 0; p1.stunT = 0;
        var pool = DUEL_PERKS.slice().sort(function () { return Math.random() - 0.5; }).slice(0, 3);
        host.showPick({
          title: "🏆 " + streak + " 连胜！斩落 " + lose.name,
          sub: "已自动回血 45%，三选一宗师秘籍迎接下一位守擂高手",
          items: pool,
          onPick: function (it) {
            it.apply(p1);
            host.hidePick();
            spawnOpponent(streak);
          }
        });
      } else {
        ended = true;
        host.showResult({
          win: streak >= 3, badge: streak >= 5 ? "⚡ 擂台传说" : "💀 惜败擂台",
          title: streak > 0 ? "止步 " + streak + " 连胜！" : "被 " + win.name + " 击倒！",
          note: "完美弹反 " + parryCount + " 次",
          stats: [["最高连胜", streak + " 胜"], ["完美弹反", parryCount + " 次"], ["对手", win.name]]
        });
      }
    }

    function updateDuelAI(f, opp, dt) {
      if (f.stunT > 0) return;
      f.aiT -= dt;
      var dx = opp.x - f.x, dist = Math.abs(dx);
      f.face = dx >= 0 ? 1 : -1;
      if (f.windup > 0 || f.active > 0) return;

      // 读招弹反或后跳（高阶阶段更聪明）
      if (opp.windup > 0 && opp.windup < 0.16 && dist < 115 && Math.random() < 0.08 + f.stage * 0.035) {
        startParry(f); return;
      }
      if (dist > 96) {
        f.vx += f.face * (1120 + f.stage * 90) * dt;
      } else if (dist < 56 && f.aiT < 0) {
        f.vx -= f.face * 600 * dt;
      }
      if (dist < 110 && f.aiT <= 0) {
        f.aiT = Math.max(0.28, 0.72 - f.stage * 0.08) + Math.random() * 0.25;
        if (f.ult >= 100 && Math.random() < 0.6) startAttack(f, "ult");
        else if (Math.random() < 0.26) startAttack(f, "heavy");
        else startAttack(f, "light");
      } else if (dist > 190 && f.dashCd <= 0 && Math.random() < 0.025) {
        startDash(f, opp);
      }
    }

    function stepFighter(f, opp, dt) {
      f.comboWin = Math.max(0, f.comboWin - dt);
      f.parryWin = Math.max(0, f.parryWin - dt);
      f.blockT = Math.max(0, f.blockT - dt);
      f.dashCd = Math.max(0, f.dashCd - dt);
      f.dashT = Math.max(0, f.dashT - dt);
      f.stunT = Math.max(0, f.stunT - dt);
      f.hurt = Math.max(0, f.hurt - dt);

      if (f.windup > 0) {
        f.windup -= dt;
        if (f.windup <= 0) {
          if (f.atkType === "ult") {
            // 瞬移穿刺
            var sx = f.x;
            f.x = Math.max(70, Math.min(SW - 70, opp.x + f.face * 75));
            for (var t = 0; t < 4; t++) afterimages.push({ x: sx + (f.x - sx) * (t / 4), y: f.y, face: f.face, c: "#fde047", life: 0.34 });
            fx.slashArc(opp.x, opp.y - 14, 88, 0, Math.PI * 2, "#fde047", 24);
          } else {
            AR.SFX[f.atkType === "heavy" ? "heavy" : "slash"]();
            fx.slashArc(f.x + f.face * 14, f.y - 10, f.atkType === "heavy" ? 76 : 62, f.face > 0 ? 0 : Math.PI, 1.85,
              f.atkType === "heavy" ? "#c084fc" : (f.tier === "vip" ? "#fde047" : "#38bdf8"), f.atkType === "heavy" ? 18 : 12);
            if (f.atkType === "finisher" && f.wave) {
              waves.push({ x: f.x + f.face * 24, y: f.y - 12, vx: f.face * 580, owner: f, life: 0.7 });
            }
          }
        }
      } else if (f.active > 0) {
        f.active -= dt;
        if (!f.hitDone) {
          var reach = f.atkType === "ult" ? 160 : (f.atkType === "heavy" ? 102 : 88);
          var dx = (opp.x - f.x) * f.face;
          if ((f.atkType === "ult" && Math.abs(opp.x - f.x) < 160) || (dx > -18 && dx < reach)) {
            f.hitDone = true;
            resolveHit(f, opp);
          }
        }
      }

      f.x += f.vx * dt;
      f.vx *= 0.82;
      f.x = Math.max(66, Math.min(SW - 66, f.x));
    }

    function syncHud() {
      if (!p1 || !p2) return;
      var p1Hp = Math.max(0, Math.min(100, (p1.hp / p1.maxHp) * 100));
      var p2Hp = Math.max(0, Math.min(100, (p2.hp / p2.maxHp) * 100));
      host.setHud(
        '<div class="duel-bars">' +
          '<div class="db-side p1"><div class="db-top"><span>' + p1.name + '</span><b>' + Math.max(0, Math.round(p1.hp)) + '</b></div>' +
            '<div class="db-hp-bg"><div class="db-hp-fill" style="width:' + p1Hp.toFixed(1) + '%"></div></div>' +
            '<div class="db-ult-bg"><div class="db-ult-fill" style="width:' + Math.min(100, Math.round(p1.ult)) + '%"></div></div></div>' +
          '<div class="db-mid">🔥 <b>' + streak + '</b>胜 · ✨<b>' + parryCount + '</b></div>' +
          '<div class="db-side p2"><div class="db-top"><b>' + Math.max(0, Math.round(p2.hp)) + '</b><span>' + p2.name + '</span></div>' +
            '<div class="db-hp-bg"><div class="db-hp-fill" style="width:' + p2Hp.toFixed(1) + '%"></div></div>' +
            '<div class="db-ult-bg"><div class="db-ult-fill" style="width:' + Math.min(100, Math.round(p2.ult)) + '%"></div></div></div>' +
        '</div>'
      );
      host.setUltReady(playing && p1.ult >= 100);
    }

    return {
      title: "3. 孤影擂台 · 弹反连招死斗",
      desc: "一进屏两个创世小人正面拼刀 · 红光瞬间精准弹反 · 居合奥义无尽守擂",
      keysHint: "A/D 走位 · J 三连斩 · K 完美弹反/格挡 · Space 极限闪避 · Q 居合千刃绝斩",
      touchLabels: { atk: "连斩", alt: "弹反", dash: "闪避", ult: "绝斩" },
      start: function (asPlay) { initArena(asPlay); },
      onProfile: function (prof) {
        if (!p1) return;
        p1.name = prof.name; p1.tier = prof.tier; p1.num = prof.num; p1.color = prof.color; p1.cape = prof.cape;
      },
      update: function (dt) {
        var rdt = slowMo > 0 ? dt * 0.35 : dt;
        slowMo = Math.max(0, slowMo - dt);
        time += rdt;
        fx.update(rdt);
        if (fx.consumeHitStop(dt)) return;
        if (ended || !p1 || !p2) return;

        for (var ai = afterimages.length - 1; ai >= 0; ai--) {
          afterimages[ai].life -= dt; if (afterimages[ai].life <= 0) afterimages.splice(ai, 1);
        }
        for (var wi = waves.length - 1; wi >= 0; wi--) {
          var wv = waves[wi]; wv.life -= rdt; wv.x += wv.vx * rdt;
          var target = wv.owner === p1 ? p2 : p1;
          if (Math.abs(wv.x - target.x) < 36) {
            target.hp -= 24; target.hurt = 0.14;
            fx.spark(target.x, target.y - 12, "#fde047", 12, 240, 3.5);
            fx.popText(target.x, target.y - 46, "⚡24", "#fde047", 1.1);
            waves.splice(wi, 1);
            if (target.hp <= 0) onKO(wv.owner, target);
            continue;
          }
          if (wv.life <= 0) waves.splice(wi, 1);
        }

        if (playing) {
          if (p1.stunT <= 0 && p1.windup <= 0 && p1.active <= 0) {
            var ax = host.input.axis();
            if (Math.abs(ax.x) > 0.1) { p1.vx += ax.x * 1650 * rdt; p1.face = ax.x > 0 ? 1 : -1; }
            else { p1.face = p2.x >= p1.x ? 1 : -1; }
            if (host.input.consume("ult")) startAttack(p1, "ult");
            if (host.input.consume("dash")) startDash(p1, p2);
            if (host.input.consume("alt")) startParry(p1);
            if (host.input.consume("atk")) startAttack(p1, "light");
          }
        } else {
          updateDuelAI(p1, p2, rdt);
        }
        updateDuelAI(p2, p1, rdt);

        stepFighter(p1, p2, rdt);
        stepFighter(p2, p1, rdt);

        // 防止重叠穿模
        var gap = p2.x - p1.x;
        if (Math.abs(gap) < 42 && p1.dashT <= 0 && p2.dashT <= 0) {
          var push = (42 - Math.abs(gap)) * 0.5 * (gap >= 0 ? 1 : -1);
          p1.x -= push; p2.x += push;
        }

        hudTick += dt;
        if (hudTick > 0.12) { hudTick = 0; syncHud(); }
      },
      draw: function (ctx, w, h) {
        // 赛博月夜决斗擂台背景
        var bg = ctx.createLinearGradient(0, 0, 0, h);
        bg.addColorStop(0, "#140c29"); bg.addColorStop(0.65, "#261547"); bg.addColorStop(1, "#0d0919");
        ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);

        // 手机竖屏自动智能聚焦拉近镜头，让两个对砍小人和创世域名足够大气震撼！
        var midX = (p1 && p2) ? (p1.x + p2.x) * 0.5 : SW * 0.5;
        var span = (p1 && p2) ? Math.abs(p2.x - p1.x) + 260 : SW;
        var scale = w < h ? Math.min(w / Math.max(460, span), h / 480) : Math.min(w / SW, h / SH);
        var ox = w * 0.5 - midX * scale;
        var oy = (w < h ? h * 0.58 : h * 0.54) - (FLOOR - 40) * scale;

        ctx.save();
        fx.applyShake(ctx);
        ctx.translate(ox, oy);
        ctx.scale(scale, scale);

        // 巨轮紫金满月 + 赛博神殿石柱氛围
        var mg = ctx.createRadialGradient(SW * 0.5, 190, 20, SW * 0.5, 190, 155);
        mg.addColorStop(0, "rgba(253, 224, 71, 0.42)");
        mg.addColorStop(0.55, "rgba(168, 85, 247, 0.22)");
        mg.addColorStop(1, "rgba(168, 85, 247, 0)");
        ctx.fillStyle = mg; ctx.beginPath(); ctx.arc(SW * 0.5, 190, 155, 0, Math.PI * 2); ctx.fill();

        // 远景对称神殿立柱
        ctx.fillStyle = "rgba(196, 181, 253, 0.08)";
        [150, 310, 650, 810].forEach(function (px) {
          ctx.fillRect(px - 14, 150, 28, FLOOR + 24 - 150);
          ctx.fillStyle = "rgba(253, 224, 71, 0.22)";
          ctx.fillRect(px - 18, 148, 36, 6);
          ctx.fillStyle = "rgba(196, 181, 253, 0.08)";
        });

        // 擂台地板与金纹边框
        var fg = ctx.createLinearGradient(0, FLOOR + 24, 0, FLOOR + 120);
        fg.addColorStop(0, "#231947"); fg.addColorStop(1, "#0d0919");
        ctx.fillStyle = fg;
        ctx.fillRect(40, FLOOR + 24, SW - 80, 96);
        ctx.fillStyle = "#fde047";
        ctx.fillRect(40, FLOOR + 24, SW - 80, 4);
        ctx.strokeStyle = "rgba(253, 224, 71, 0.25)"; ctx.lineWidth = 1;
        for (var fx2 = 90; fx2 < SW - 90; fx2 += 60) {
          ctx.beginPath(); ctx.moveTo(fx2, FLOOR + 28); ctx.lineTo(fx2 - 18, FLOOR + 120); ctx.stroke();
        }

        // 残影
        for (var ai = 0; ai < afterimages.length; ai++) {
          var im = afterimages[ai];
          ctx.save(); ctx.globalAlpha = im.life * 2.2;
          AR.drawHero(ctx, im.x, im.y, { radius: 22, face: im.face, sideView: true, color: im.c, cape: im.c, weapon: "sword" });
          ctx.restore();
        }

        // 雷电剑气波
        for (var wi = 0; wi < waves.length; wi++) {
          var wv = waves[wi];
          ctx.save(); ctx.strokeStyle = "#fde047"; ctx.lineWidth = 6; ctx.shadowColor = "#fde047"; ctx.shadowBlur = 14;
          ctx.beginPath(); ctx.arc(wv.x, wv.y, 26, -0.9, 0.9); ctx.stroke(); ctx.restore();
        }

        // 绘制双人
        [p1, p2].forEach(function (f) {
          if (!f) return;
          // 攻击前摇红/紫闪光预警（让玩家能精准按 K 弹反！）
          if (f.windup > 0) {
            ctx.save();
            ctx.fillStyle = f.atkType === "heavy" ? "#c084fc" : "#ef4444";
            ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 16;
            ctx.beginPath(); ctx.arc(f.x + f.face * 18, f.y - 26, 8 + Math.sin(time * 40) * 3, 0, Math.PI * 2); ctx.fill();
            ctx.restore();
          }
          AR.drawHero(ctx, f.x, f.y, {
            radius: f.r, face: f.face, sideView: true, time: time,
            move: Math.min(1, Math.abs(f.vx) / 140),
            swing: f.active > 0 ? 0.75 : (f.windup > 0 ? 0.15 : 0),
            hurt: f.hurt, block: f.blockT > 0,
            tier: f.tier, color: f.color, cape: f.cape, isPlayer: f.isPlayer, weapon: "sword", weaponLen: 56
          });
          if (f.stunT > 0) {
            ctx.fillStyle = "#fde047"; ctx.font = "900 13px sans-serif"; ctx.textAlign = "center";
            ctx.fillText("💫 破防眩晕!", f.x, f.y - 74);
          }
          var closeLift = (f === p2 && Math.abs(p2.x - p1.x) < 155) ? 26 : 0;
          AR.drawNameplate(ctx, f.x, f.y - f.r * 1.9 - closeLift, {
            name: f.name, tier: f.tier, num: f.num, isPlayer: f.isPlayer, hpPct: f.hp / f.maxHp
          });
        });

        fx.drawWorld(ctx);
        ctx.restore();
        fx.drawScreen(ctx, w, h);
      },
      debug: function () {
        return {
          streak: streak, parryCount: parryCount,
          p1: p1 ? { x: Math.round(p1.x), hp: Math.round(p1.hp), ult: Math.round(p1.ult), stun: p1.stunT > 0 } : null,
          p2: p2 ? { x: Math.round(p2.x), hp: Math.round(p2.hp), windup: p2.windup > 0, name: p2.name } : null
        };
      }
    };
  };
})();
