// 原型 2：《浮空乱斗台 · 击飞决胜》— Super Smash Bros × Stick Fight 物理击飞乱斗（支持 1v1 / 4人混战）
(function () {
  "use strict";
  var AR = window.ARENA;

  var WEAPONS = [
    { id: "hammer", icon: "🔨", name: "雷神巨锤", dmg: 26, kb: 1.55, reach: 66, cd: 0.52, ammo: 5, color: "#fde047" },
    { id: "laser", icon: "🔫", name: "激光加农炮", dmg: 18, kb: 1.25, reach: 380, cd: 0.48, ammo: 6, color: "#38bdf8" },
    { id: "dual", icon: "⚔️", name: "疾风双刃", dmg: 13, kb: 0.95, reach: 54, cd: 0.19, ammo: 14, color: "#fb7185" },
    { id: "axe", icon: "🪓", name: "狂战巨斧", dmg: 22, kb: 1.38, reach: 64, cd: 0.42, ammo: 7, color: "#f97316" }
  ];

  AR.GAMES.smash = function (host) {
    var fx = AR.createFX();
    var fighters = [], drops = [], beams = [];
    var player = null, playing = false, ended = false, time = 0, mode4p = false;
    var dropTimer = 4, hudTick = 0, koCount = 0;

    // 虚拟舞台坐标 1000 × 620（自适应居中缩放，桌面手机完全一致公平）
    var SW = 1000, SH = 620;
    var PLATS = [
      { x: 170, y: 465, w: 660, h: 24, main: true },
      { x: 205, y: 345, w: 185, h: 14, soft: true },
      { x: 610, y: 345, w: 185, h: 14, soft: true },
      { x: 405, y: 245, w: 190, h: 14, soft: true, moveX: 55 }
    ];

    function makeFighter(prof, isPlayer, sx, face) {
      return {
        id: Math.random().toString(36).slice(2, 8),
        name: prof.name, tier: prof.tier, num: prof.num, color: prof.color, cape: prof.cape,
        isPlayer: !!isPlayer,
        x: sx, y: 380, vx: 0, vy: 0, face: face || 1, r: 20,
        pct: 0, stocks: 3, kills: 0, ult: 0,
        jumps: 2, onGround: false, dropThrough: 0,
        atkCd: 0, swing: 0, swingKind: "light", swingHit: {},
        dashCd: 0, blockT: 0, hurt: 0, invul: 1.0,
        weapon: null, ammo: 0, aiT: 0
      };
    }

    function initArena(asPlay) {
      playing = !!asPlay; ended = false; time = 0; dropTimer = 3.5; koCount = 0;
      fighters.length = 0; drops.length = 0; beams.length = 0; fx.reset();

      var prof = host.getProfile();
      player = makeFighter(prof, true, 320, 1);
      fighters.push(player);

      var botCount = mode4p ? 3 : 1;
      var xs = mode4p ? [680, 440, 560] : [680];
      for (var i = 0; i < botCount; i++) {
        var bp = AR.pickBotProfile(i + 1, i === 0 ? "vip" : (i === 1 ? "genesis" : "normal"));
        if (bp.name === prof.name) bp = AR.pickBotProfile(i + 2, "genesis");
        fighters.push(makeFighter(bp, false, xs[i], -1));
      }
      syncHud();
    }

    function spawnDrop() {
      var w = WEAPONS[Math.floor(Math.random() * WEAPONS.length)];
      drops.push({ x: 240 + Math.random() * 520, y: 90, vy: 0, spec: w, life: 14 });
      fx.popText(500, 120, "🎁 空投神器：" + w.icon + " " + w.name + "！", w.color, 1.05);
    }

    function attack(f, kind) {
      if (kind === "ult") {
        if (f.ult < 100) return;
        f.ult = 0; f.atkCd = 0.45; f.swing = 1; f.swingKind = "ult"; f.swingHit = {};
        AR.SFX.ko(); fx.shake(14); fx.flash("#fde047", 0.28); fx.hitStop(0.06);
        fx.ring(f.x, f.y, 14, 155, "#fde047", 0.35);
        fx.popText(f.x, f.y - 45, "💥 创世冲击波!!", "#fde047", 1.35);
        for (var i = 0; i < fighters.length; i++) {
          var v = fighters[i];
          if (v === f || v.stocks <= 0) continue;
          if (Math.hypot(v.x - f.x, v.y - f.y) < 175) hitTarget(f, v, 28, 1.65, true);
        }
        return;
      }
      if (f.atkCd > 0) return;
      var wp = f.weapon;
      if (wp && wp.id === "laser") {
        f.atkCd = wp.cd; f.ammo--; AR.SFX.laser(); fx.shake(6);
        var lx2 = f.x + f.face * wp.reach;
        beams.push({ x1: f.x + f.face * 20, y1: f.y - 6, x2: lx2, y2: f.y - 6, c: wp.color, life: 0.16 });
        for (var j = 0; j < fighters.length; j++) {
          var vj = fighters[j];
          if (vj === f || vj.stocks <= 0) continue;
          var dx = (vj.x - f.x) * f.face;
          if (dx > 0 && dx < wp.reach && Math.abs(vj.y - f.y) < 34) {
            hitTarget(f, vj, wp.dmg, wp.kb, false);
          }
        }
        if (f.ammo <= 0) f.weapon = null;
        return;
      }
      var heavy = kind === "heavy";
      f.atkCd = wp ? wp.cd : (heavy ? 0.44 : 0.24);
      f.swing = 1; f.swingKind = heavy ? "heavy" : "light"; f.swingHit = {};
      if (heavy || (wp && wp.id === "hammer")) AR.SFX.heavy(); else AR.SFX.slash();
      var reach = wp ? wp.reach : (heavy ? 64 : 52);
      fx.slashArc(f.x, f.y - 4, reach * 0.85, f.face > 0 ? 0 : Math.PI, heavy ? 2.1 : 1.5, wp ? wp.color : (heavy ? "#fb7185" : "#38bdf8"), heavy ? 16 : 11);
      if (wp) { f.ammo--; if (f.ammo <= 0) f.weapon = null; }
    }

    function hitTarget(atk, vic, dmg, kbMult, isUlt) {
      if (vic.invul > 0) return;
      if (vic.blockT > 0) {
        AR.SFX.parry(); fx.spark(vic.x, vic.y, "#67e8f9", 14, 280, 4);
        fx.popText(vic.x, vic.y - 38, "🛡️ 弹开!", "#67e8f9", 1.15);
        atk.vx = -atk.face * 340;
        return;
      }
      vic.pct = Math.min(350, vic.pct + dmg);
      vic.hurt = 0.2;
      atk.ult = Math.min(100, atk.ult + (isUlt ? 0 : 18));
      vic.ult = Math.min(100, vic.ult + 10);

      // 核心大乱斗击飞公式：百分比越高飞得越炸裂！
      var launch = (260 + vic.pct * 5.1) * kbMult;
      var dir = vic.x >= atk.x ? 1 : -1;
      vic.vx = dir * launch * 0.92;
      vic.vy = -launch * 0.62 - 140;
      vic.onGround = false;

      var bigHit = launch > 680 || isUlt;
      if (bigHit) {
        AR.SFX.crit(); fx.hitStop(0.085); fx.shake(13); fx.flash("#ef4444", 0.2);
        fx.ring(vic.x, vic.y, 12, 95, "#fde047", 0.32);
      } else {
        AR.SFX.hit(); fx.hitStop(0.03); fx.shake(5);
      }
      fx.spark(vic.x, vic.y, bigHit ? "#fde047" : "#fb7185", bigHit ? 20 : 10, bigHit ? 380 : 220, bigHit ? 4.5 : 3);
      fx.popText(vic.x, vic.y - 34, "+" + dmg + "%", bigHit ? "#fde047" : "#ffffff", bigHit ? 1.3 : 1.0);
      vic.lastAttacker = atk;
    }

    function ringOut(f) {
      f.stocks--;
      AR.SFX.ko(); fx.shake(16); fx.flash("#fde047", 0.26); fx.hitStop(0.09);
      var k = f.lastAttacker;
      if (k && k !== f) {
        k.kills++;
        if (k.isPlayer) koCount = k.kills;
        fx.banner("💥 KO!! " + f.name + " 被轰飞出界！", "击飞者：" + k.name + "（剩余 " + Math.max(0, f.stocks) + " 命）", "#fde047");
      } else {
        fx.banner("💥 " + f.name + " 跌落深渊！", "剩余 " + Math.max(0, f.stocks) + " 命", "#fb7185");
      }
      fx.spark(Math.max(40, Math.min(SW - 40, f.x)), Math.max(40, Math.min(SH - 40, f.y)), "#fde047", 28, 420, 5.5);

      if (f.stocks > 0) {
        f.x = 340 + Math.random() * 320; f.y = 140; f.vx = 0; f.vy = 0; f.pct = 0; f.invul = 1.6; f.weapon = null;
      } else {
        var alive = fighters.filter(function (x) { return x.stocks > 0; });
        if (!playing && alive.length <= 1) { initArena(false); return; }
        if (playing && !ended) {
          if (f.isPlayer) {
            ended = true;
            host.showResult({
              win: false, badge: "💥 跌落淘汰", title: "差一点翻盘！再来一把",
              note: "击飞对手 " + koCount + " 次",
              stats: [["模式", mode4p ? "4人混战" : "1v1宿敌"], ["击飞 KO", koCount], ["最终伤害", Math.round(f.pct) + "%"]]
            });
          } else if (alive.length === 1 && alive[0].isPlayer) {
            ended = true; AR.SFX.win();
            host.showResult({
              win: true, badge: "🏆 浮空岛霸主", title: "一锤定音！制霸乱斗台",
              note: "剩余 " + player.stocks + " 命完胜",
              stats: [["模式", mode4p ? "4人混战" : "1v1宿敌"], ["击飞 KO", koCount], ["剩余命数", player.stocks + " 命"]]
            });
          }
        }
      }
    }

    function updateAI(f, dt) {
      f.aiT -= dt;
      // 优先自救回场！
      if (f.x < 210 || f.x > 790 || f.y > 475) {
        var dirIn = f.x < 500 ? 1 : -1;
        f.face = dirIn; f.vx += dirIn * 1450 * dt;
        if (f.vy > 40 && f.jumps > 0) { f.vy = -560; f.jumps--; AR.SFX.jump(); }
        return;
      }
      // 抢近处空投武器
      var goalX = 500, goalY = 380, tgt = null, bestD = 9999;
      if (!f.weapon && drops.length) {
        goalX = drops[0].x; goalY = drops[0].y;
      } else {
        for (var i = 0; i < fighters.length; i++) {
          var o = fighters[i]; if (o === f || o.stocks <= 0) continue;
          var d = Math.hypot(o.x - f.x, o.y - f.y);
          if (d < bestD) { bestD = d; tgt = o; }
        }
        if (tgt) { goalX = tgt.x; goalY = tgt.y; }
      }
      var dx = goalX - f.x;
      f.face = dx >= 0 ? 1 : -1;
      if (Math.abs(dx) > 42) f.vx += f.face * 1250 * dt;
      if (goalY < f.y - 60 && f.jumps > 0 && f.vy >= -20 && Math.random() < 0.05) {
        f.vy = -560; f.jumps--; AR.SFX.jump();
      }
      if (tgt) {
        var d2 = Math.hypot(tgt.x - f.x, tgt.y - f.y);
        if (f.ult >= 100 && d2 < 155) attack(f, "ult");
        else if (f.weapon && f.weapon.id === "laser" && Math.abs(tgt.y - f.y) < 35 && d2 < 340) attack(f, "light");
        else if (d2 < 72) {
          if (tgt.pct >= 90 && Math.random() < 0.45) attack(f, "heavy");
          else attack(f, "light");
        } else if (tgt.swing > 0.5 && d2 < 88 && f.dashCd <= 0 && Math.random() < 0.22) {
          f.blockT = 0.28; f.dashCd = 1.6;
        }
      }
    }

    function syncHud() {
      var cards = fighters.map(function (f) {
        var hearts = f.stocks > 0 ? "❤️".repeat(f.stocks) : "💀";
        return '<div class="hud-pill" style="border-color:' + (f.isPlayer ? "#fde047" : "rgba(255,255,255,0.18)") + '">' +
          '<span>' + f.name + '</span><b>' + Math.round(f.pct) + '%</b><span>' + hearts + '</span>' +
          (f.weapon ? '<span>' + f.weapon.icon + '</span>' : '') + '</div>';
      }).join("");
      host.setHud('<div style="display:flex;flex-wrap:wrap;gap:6px;width:100%;justify-content:center">' + cards + '</div>');
      host.setUltReady(playing && player && player.ult >= 100);
    }

    return {
      title: "2. 浮空乱斗台 · 击飞决胜",
      desc: "伤害越高击飞越炸裂 · 二段跳抢天降神器 · 3命轰飞出界 KO！",
      keysHint: "A/D 移动 · W/Space 跳跃(二段跳) · S 下穿 · J 普攻 · K 重击/格挡 · Q 创世冲击波",
      touchLabels: { atk: "攻击", alt: "重击", dash: "跳跃", ult: "冲击波" },
      modeToggleLabel: function () { return mode4p ? "切换 1v1 宿敌" : "切换 4人混战"; },
      toggleMode: function () { mode4p = !mode4p; initArena(playing); },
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

        // 移动顶台
        PLATS[3].curX = PLATS[3].x + Math.sin(time * 1.1) * PLATS[3].moveX;

        dropTimer -= dt;
        if (dropTimer <= 0 && drops.length < 2) { dropTimer = 6.5; spawnDrop(); }
        for (var di = drops.length - 1; di >= 0; di--) {
          var dr = drops[di]; dr.life -= dt; dr.vy += 900 * dt; dr.y += dr.vy * dt;
          for (var pi = 0; pi < PLATS.length; pi++) {
            var pl = PLATS[pi], px = pl.curX !== undefined ? pl.curX : pl.x;
            if (dr.vy > 0 && dr.x >= px && dr.x <= px + pl.w && dr.y + 14 >= pl.y && dr.y + 14 <= pl.y + 22) {
              dr.y = pl.y - 14; dr.vy = 0;
            }
          }
          if (dr.life <= 0 || dr.y > SH + 120) drops.splice(di, 1);
        }

        for (var bi = beams.length - 1; bi >= 0; bi--) {
          beams[bi].life -= dt; if (beams[bi].life <= 0) beams.splice(bi, 1);
        }

        for (var i = 0; i < fighters.length; i++) {
          var f = fighters[i]; if (f.stocks <= 0) continue;
          f.atkCd = Math.max(0, f.atkCd - dt);
          f.dashCd = Math.max(0, f.dashCd - dt);
          f.blockT = Math.max(0, f.blockT - dt);
          f.hurt = Math.max(0, f.hurt - dt);
          f.invul = Math.max(0, f.invul - dt);
          f.dropThrough = Math.max(0, f.dropThrough - dt);

          if (f.isPlayer && playing) {
            var ax = host.input.axis();
            if (Math.abs(ax.x) > 0.12) { f.vx += ax.x * 1650 * dt; f.face = ax.x > 0 ? 1 : -1; }
            if (ax.y > 0.65 && f.onGround) f.dropThrough = 0.22;
            if ((host.input.consume("jump") || host.input.consume("dash")) && f.jumps > 0) {
              f.vy = -575; f.jumps--; f.onGround = false; AR.SFX.jump();
              fx.spark(f.x, f.y + f.r, "#cbd5e1", 6, 120, 3);
            }
            if (host.input.consume("ult")) attack(f, "ult");
            if (host.input.consume("alt")) attack(f, "heavy");
            if (host.input.consume("atk") || host.input.isDown("atk")) attack(f, "light");
          } else {
            updateAI(f, dt);
          }

          f.vy += 1350 * dt;
          f.vx *= f.onGround ? 0.84 : 0.93;
          f.vx = Math.max(-980, Math.min(980, f.vx));
          var prevY = f.y + f.r;
          f.x += f.vx * dt; f.y += f.vy * dt;
          f.onGround = false;

          for (var pj = 0; pj < PLATS.length; pj++) {
            var p = PLATS[pj], plx = p.curX !== undefined ? p.curX : p.x;
            if (p.soft && f.dropThrough > 0) continue;
            if (f.vy >= 0 && f.x + f.r * 0.5 >= plx && f.x - f.r * 0.5 <= plx + p.w && prevY <= p.y + 8 && f.y + f.r >= p.y) {
              f.y = p.y - f.r; f.vy = 0; f.onGround = true; f.jumps = 2;
            }
          }

          // 捡空投神器
          for (var dk = drops.length - 1; dk >= 0; dk--) {
            if (Math.hypot(drops[dk].x - f.x, drops[dk].y - f.y) < f.r + 22) {
              f.weapon = drops[dk].spec; f.ammo = f.weapon.ammo;
              AR.SFX.levelup();
              fx.popText(f.x, f.y - 38, "装备 " + f.weapon.icon + " " + f.weapon.name, f.weapon.color, 1.1);
              drops.splice(dk, 1);
            }
          }

          // 近战挥砍判定
          if (f.swing > 0) {
            f.swing = Math.max(0, f.swing - dt * 5.2);
            var wp = f.weapon;
            var heavy = f.swingKind === "heavy";
            var reach = wp ? wp.reach : (heavy ? 66 : 54);
            var dmg = wp ? wp.dmg : (heavy ? 18 : 11);
            var kbm = wp ? wp.kb : (heavy ? 1.38 : 0.88);
            for (var k = 0; k < fighters.length; k++) {
              var v = fighters[k];
              if (v === f || v.stocks <= 0 || f.swingHit[v.id]) continue;
              var dx2 = (v.x - f.x) * f.face, dy2 = Math.abs(v.y - f.y);
              if (dx2 > -14 && dx2 < reach + v.r && dy2 < 46) {
                f.swingHit[v.id] = 1;
                hitTarget(f, v, dmg, kbm, false);
              }
            }
          }

          // 出界 KO
          if (f.x < -90 || f.x > SW + 90 || f.y > SH + 110 || f.y < -220) ringOut(f);
        }

        hudTick += dt;
        if (hudTick > 0.14) { hudTick = 0; syncHud(); }
      },
      draw: function (ctx, w, h) {
        // 暮光浮空神殿背景
        var bg = ctx.createLinearGradient(0, 0, 0, h);
        bg.addColorStop(0, "#120c2c"); bg.addColorStop(0.55, "#1f1444"); bg.addColorStop(1, "#0b0818");
        ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);

        var scale = Math.min(w / SW, h / SH);
        var ox = (w - SW * scale) * 0.5, oy = (h - SH * scale) * 0.5;
        if (w < h && player) {
          var opp = fighters.find(function (x) { return x !== player && x.stocks > 0; });
          var midX = opp ? (player.x + opp.x) * 0.5 : player.x;
          var span = opp ? Math.max(520, Math.abs(player.x - opp.x) + 230) : 560;
          scale = Math.min(w / span, h / 540);
          var fxC = Math.max(250, Math.min(750, midX));
          var fyC = Math.max(250, Math.min(410, player.y));
          ox = w * 0.5 - fxC * scale;
          oy = h * 0.48 - fyC * scale;
        }

        ctx.save();
        fx.applyShake(ctx);
        ctx.translate(ox, oy);
        ctx.scale(scale, scale);

        // 远景悬浮星环
        ctx.strokeStyle = "rgba(196, 181, 253, 0.12)"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(SW * 0.5, SH * 0.58, 290, 0, Math.PI * 2); ctx.stroke();

        // 绘制三层浮岛平台
        for (var pi = 0; pi < PLATS.length; pi++) {
          var p = PLATS[pi], px = p.curX !== undefined ? p.curX : p.x;
          ctx.save();
          if (p.main) {
            var pg = ctx.createLinearGradient(px, p.y, px, p.y + 52);
            pg.addColorStop(0, "#4c1d95"); pg.addColorStop(1, "#1e1b4b");
            ctx.fillStyle = pg;
            ctx.beginPath();
            ctx.moveTo(px, p.y); ctx.lineTo(px + p.w, p.y);
            ctx.lineTo(px + p.w - 48, p.y + 46); ctx.lineTo(px + 48, p.y + 46);
            ctx.closePath(); ctx.fill();
            ctx.fillStyle = "#fde047"; ctx.fillRect(px, p.y, p.w, 5);
          } else {
            ctx.fillStyle = "rgba(124, 58, 237, 0.75)";
            ctx.beginPath(); ctx.roundRect(px, p.y, p.w, p.h, 7); ctx.fill();
            ctx.fillStyle = "#a78bfa"; ctx.fillRect(px + 4, p.y, p.w - 8, 3);
          }
          ctx.restore();
        }

        // 空投武器箱
        for (var di = 0; di < drops.length; di++) {
          var dr = drops[di];
          ctx.save();
          ctx.fillStyle = "rgba(15, 23, 42, 0.9)"; ctx.strokeStyle = dr.spec.color; ctx.lineWidth = 2.5;
          ctx.shadowColor = dr.spec.color; ctx.shadowBlur = 14;
          ctx.beginPath(); ctx.roundRect(dr.x - 16, dr.y - 16, 32, 32, 8); ctx.fill(); ctx.stroke();
          ctx.shadowBlur = 0; ctx.font = "18px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
          ctx.fillText(dr.spec.icon, dr.x, dr.y + 1);
          ctx.restore();
        }

        // 激光束
        for (var bi = 0; bi < beams.length; bi++) {
          var bm = beams[bi];
          ctx.save(); ctx.strokeStyle = bm.c; ctx.lineWidth = 14 * (bm.life / 0.16); ctx.lineCap = "round";
          ctx.shadowColor = bm.c; ctx.shadowBlur = 18;
          ctx.beginPath(); ctx.moveTo(bm.x1, bm.y1); ctx.lineTo(bm.x2, bm.y2); ctx.stroke();
          ctx.strokeStyle = "#fff"; ctx.lineWidth = 4; ctx.stroke();
          ctx.restore();
        }

        // 战士
        for (var fi = 0; fi < fighters.length; fi++) {
          var f = fighters[fi]; if (f.stocks <= 0) continue;
          ctx.save();
          if (f.invul > 0 && Math.floor(time * 16) % 2 === 0) ctx.globalAlpha = 0.55;
          AR.drawHero(ctx, f.x, f.y, {
            radius: f.r, face: f.face, sideView: true, time: time,
            move: Math.min(1, Math.abs(f.vx) / 140), swing: f.swing, hurt: f.hurt, block: f.blockT > 0,
            tier: f.tier, color: f.color, cape: f.cape, isPlayer: f.isPlayer,
            weapon: f.weapon ? f.weapon.id : "sword", weaponLen: f.weapon ? f.weapon.reach * 0.72 : 44
          });
          ctx.restore();
          var pc = f.pct >= 120 ? "#ef4444" : (f.pct >= 60 ? "#fde047" : "#f8fafc");
          AR.drawNameplate(ctx, f.x, f.y - f.r * 1.65, {
            name: f.name, tier: f.tier, num: f.num, isPlayer: f.isPlayer,
            pctText: Math.round(f.pct) + "%", pctColor: pc
          });
        }

        fx.drawWorld(ctx);
        ctx.restore();
        fx.drawScreen(ctx, w, h);
      },
      debug: function () {
        var opp = fighters.find(function (x) { return x !== player && x.stocks > 0; });
        return {
          mode4p: mode4p, drops: drops.length,
          player: player ? { x: Math.round(player.x), y: Math.round(player.y), pct: Math.round(player.pct), stocks: player.stocks, ult: Math.round(player.ult) } : null,
          opp: opp ? { x: Math.round(opp.x), y: Math.round(opp.y), pct: Math.round(opp.pct), stocks: opp.stocks } : null
        };
      }
    };
  };
})();
