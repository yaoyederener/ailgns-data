// 原型 4：《六兵无双斗 · 割草合成 × 宿敌抢人头》— Brotato 六武器自动环绕合成升星 + 域名宿敌同场争霸
(function () {
  "use strict";
  var AR = window.ARENA;

  var W_CATALOG = [
    { id: "blade", icon: "🗡️", name: "烈焰长剑", desc: "近战大范围横扫，清怪与贴脸秒宿敌极强", baseDmg: 22, range: 115, cd: 0.55, type: "melee", color: "#fb923c" },
    { id: "staff", icon: "⚡", name: "天雷法杖", desc: "远程精准落雷，优先电劈高血精英与宿敌", baseDmg: 26, range: 270, cd: 0.78, type: "bolt", color: "#fde047" },
    { id: "kunai", icon: "🎯", name: "追踪飞刃", desc: "极速射出高速飞刃，射速快暴击高", baseDmg: 14, range: 290, cd: 0.34, type: "proj", color: "#38bdf8" },
    { id: "shotgun", icon: "💥", name: "裂星火枪", desc: "一次轰出 4 发扇形弹丸，近身毁天灭地", baseDmg: 12, range: 220, cd: 0.88, type: "spread", color: "#f43f5e" },
    { id: "axe", icon: "🪓", name: "旋风巨斧", desc: "高伤重斧挥砍，附带强击退与高暴击", baseDmg: 32, range: 125, cd: 0.82, type: "melee", color: "#c084fc" },
    { id: "ice", icon: "❄️", name: "寒冰长矛", desc: "远距穿透冰矛，命中减速怪物和宿敌", baseDmg: 19, range: 265, cd: 0.62, type: "proj", color: "#67e8f9" }
  ];
  var STAR_NAME = ["", "白·1星", "蓝·2星", "紫·3星", "金·4星", "红·神话"];
  var STAR_RARITY = ["", "", "", "purple", "gold", "red"];

  AR.GAMES.survivor = function (host) {
    var fx = AR.createFX();
    var WORLD = 1120;
    var player = null, rivals = [], mobs = [], projs = [], coins = [], bolts = [];
    var playing = false, ended = false, time = 0, wave = 1, waveLeft = 24;
    var spawnT = 0, hudTick = 0, cam = { x: WORLD * 0.5, y: WORLD * 0.5 };
    var gold = 0, mobKills = 0, rivalKills = 0;

    function makeWeapon(spec, star) {
      return { id: spec.id, spec: spec, star: star || 1, cd: Math.random() * 0.25, ang: 0 };
    }

    function makeHero(prof, isPlayer, x, y) {
      var ws = isPlayer
        ? [makeWeapon(W_CATALOG[0], 1), makeWeapon(W_CATALOG[2], 1), makeWeapon(W_CATALOG[1], 1)]
        : [makeWeapon(W_CATALOG[1], 1), makeWeapon(W_CATALOG[4], 1)];
      return {
        name: prof.name, tier: prof.tier, num: prof.num, color: prof.color, cape: prof.cape,
        isPlayer: !!isPlayer, x: x, y: y, vx: 0, vy: 0, face: 0, r: 20,
        hp: isPlayer ? 240 : 185, maxHp: isPlayer ? 240 : 185,
        dmgMult: isPlayer ? 1.15 : 0.72, spdMult: 1, crit: isPlayer ? 0.22 : 0.1, vamp: isPlayer ? 0.08 : 0.02,
        dashCd: 0, dashT: 0, ult: isPlayer ? 35 : 0, hurt: 0, hitInvul: 0, weapons: ws, alive: true
      };
    }

    function spawnRival(idx) {
      var bp = AR.pickBotProfile(idx + 1, idx % 2 === 0 ? "vip" : "genesis");
      if (player && bp.name === player.name) bp = AR.pickBotProfile(idx + 3, "genesis");
      var ang = Math.random() * Math.PI * 2;
      var rv = makeHero(bp, false, WORLD * 0.5 + Math.cos(ang) * 260, WORLD * 0.5 + Math.sin(ang) * 260);
      rv.maxHp = 170 + wave * 55; rv.hp = rv.maxHp;
      if (wave >= 2) rv.weapons.push(makeWeapon(W_CATALOG[3], Math.min(3, wave)));
      rivals.push(rv);
    }

    function initArena(asPlay) {
      playing = !!asPlay; ended = false; time = 0; wave = 1; waveLeft = 16;
      gold = 18; mobKills = 0; rivalKills = 0; spawnT = 0;
      rivals.length = 0; mobs.length = 0; projs.length = 0; coins.length = 0; bolts.length = 0; fx.reset();

      player = makeHero(host.getProfile(), true, WORLD * 0.5 - 110, WORLD * 0.5);
      spawnRival(0);
      for (var i = 0; i < 8; i++) spawnMob(false);
      cam.x = player.x; cam.y = player.y;
      syncHud();
    }

    function spawnMob(elite) {
      var a = Math.random() * Math.PI * 2, d = 310 + Math.random() * 190;
      var mx = Math.max(60, Math.min(WORLD - 60, player.x + Math.cos(a) * d));
      var my = Math.max(60, Math.min(WORLD - 60, player.y + Math.sin(a) * d));
      mobs.push({
        x: mx, y: my, vx: 0, vy: 0, r: elite ? 22 : 13,
        hp: (elite ? 130 : 34) + wave * (elite ? 48 : 14),
        maxHp: (elite ? 130 : 34) + wave * (elite ? 48 : 14),
        spd: elite ? 105 : 128 + wave * 8, elite: !!elite, hurt: 0, slow: 0
      });
    }

    function dropGold(x, y, n, big) {
      for (var i = 0; i < n; i++) {
        var a = Math.random() * Math.PI * 2, r = Math.random() * 34;
        coins.push({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r, v: big ? 12 : 4, r: big ? 8 : 5.5 });
      }
    }

    function autoMergeWeapons(h) {
      var merged = true, did = false;
      while (merged) {
        merged = false;
        for (var i = 0; i < h.weapons.length; i++) {
          for (var j = i + 1; j < h.weapons.length; j++) {
            if (h.weapons[i].id === h.weapons[j].id && h.weapons[i].star === h.weapons[j].star && h.weapons[i].star < 5) {
              h.weapons[i].star++;
              h.weapons.splice(j, 1);
              merged = true; did = true; break;
            }
          }
          if (merged) break;
        }
      }
      return did;
    }

    function openShop() {
      var offers = [];
      for (var i = 0; i < 3; i++) {
        var sp = W_CATALOG[Math.floor(Math.random() * W_CATALOG.length)];
        var star = Math.random() < (wave >= 3 ? 0.45 : 0.2) ? 2 : 1;
        var price = star === 2 ? 32 : 16;
        var hasSame = player.weapons.some(function (w) { return w.id === sp.id && w.star === star; });
        var full = player.weapons.length >= 6 && !hasSame;
        offers.push({
          icon: sp.icon,
          tag: hasSame ? "✨ 可合成升星!" : STAR_NAME[star],
          rarity: hasSame ? "gold" : STAR_RARITY[star],
          name: sp.name + "（" + STAR_NAME[star] + "）",
          desc: sp.desc + (hasSame ? " · 购买后自动二合一升星质变！" : ""),
          costText: "🪙 " + price + " 金币" + (full ? "（武器栏 6/6 已满）" : ""),
          disabled: gold < price || full,
          _spec: sp, _star: star, _price: price
        });
      }
      var curW = player.weapons.map(function (w) { return w.spec.icon + "★" + w.star; }).join(" ");
      host.showPick({
        title: "🔥 第 " + wave + " 波通关！神兵工坊（🪙 " + gold + "）",
        sub: "当前 " + player.weapons.length + "/6 兵：" + curW + " · 同兵同星自动合成升星",
        items: offers,
        onPick: function (it) {
          if (gold < it._price) return;
          gold -= it._price;
          player.weapons.push(makeWeapon(it._spec, it._star));
          var m = autoMergeWeapons(player);
          AR.SFX[m ? "kill" : "levelup"]();
          openShop();
        },
        actions: [
          { label: "🎲 刷新商店（🪙 6）", disabled: gold < 6, onClick: function () { gold -= 6; openShop(); } },
          { label: "❤️ 回满血+上限+30（🪙 14）", disabled: gold < 14, onClick: function () { gold -= 14; player.maxHp += 30; player.hp = player.maxHp; AR.SFX.levelup(); openShop(); } },
          { label: "⚔️ 开打第 " + (wave + 1) + " 波 →", primary: true, onClick: function () {
            wave++; waveLeft = 18 + wave * 2;
            player.hp = Math.min(player.maxHp, player.hp + Math.round(player.maxHp * 0.35));
            mobs.length = 0; projs.length = 0; rivals.length = 0;
            spawnRival(wave);
            if (wave >= 3) spawnRival(wave + 2);
            host.hidePick();
            fx.banner("⚔️ 第 " + wave + " 波开战！", "干翻潮水魔物与新空降的创世宿敌！", "#fde047");
          }}
        ]
      });
    }

    function fireWeapons(h, dt) {
      for (var i = 0; i < h.weapons.length; i++) {
        var w = h.weapons[i];
        w.cd -= dt;
        var angPos = time * 1.8 + (i / h.weapons.length) * Math.PI * 2;
        var wx = h.x + Math.cos(angPos) * (h.r + 24), wy = h.y + Math.sin(angPos) * (h.r + 24);
        w.wx = wx; w.wy = wy;
        if (w.cd > 0) continue;

        // 寻最近目标（敌对英雄或怪物）
        var tgt = null, bestD = w.spec.range * (1 + (w.star - 1) * 0.08);
        if (h.isPlayer) {
          for (var ri = 0; ri < rivals.length; ri++) {
            var rv = rivals[ri]; if (!rv.alive) continue;
            var dr = Math.hypot(rv.x - h.x, rv.y - h.y);
            if (dr < bestD) { bestD = dr; tgt = { kind: "rival", ref: rv }; }
          }
        } else if (player && player.alive) {
          var dp = Math.hypot(player.x - h.x, player.y - h.y);
          if (dp < bestD) { bestD = dp; tgt = { kind: "player", ref: player }; }
        }
        for (var mi = 0; mi < mobs.length; mi++) {
          var mb = mobs[mi];
          var dm = Math.hypot(mb.x - h.x, mb.y - h.y);
          if (dm < bestD) { bestD = dm; tgt = { kind: "mob", ref: mb }; }
        }
        if (!tgt) continue;

        var starMult = Math.pow(1.48, w.star - 1);
        var dmg = Math.round(w.spec.baseDmg * starMult * h.dmgMult);
        var aim = Math.atan2(tgt.ref.y - wy, tgt.ref.x - wx);
        w.ang = aim;
        w.cd = w.spec.cd / (1 + (w.star - 1) * 0.14);

        if (w.spec.type === "melee") {
          if (h.isPlayer) AR.SFX.slash();
          fx.slashArc(wx, wy, w.spec.range * 0.78, aim, 1.8, w.spec.color, 10 + w.star * 2);
          applyAoE(h, wx + Math.cos(aim) * 32, wy + Math.sin(aim) * 32, w.spec.range * 0.72, dmg, w.spec.color);
        } else if (w.spec.type === "bolt") {
          if (h.isPlayer) AR.SFX.laser();
          bolts.push({ x1: wx, y1: wy, x2: tgt.ref.x, y2: tgt.ref.y, c: w.spec.color, life: 0.15 });
          hitUnit(h, tgt.kind, tgt.ref, dmg, w.spec.color, false);
        } else if (w.spec.type === "spread") {
          if (h.isPlayer) AR.SFX.heavy();
          for (var s = -1.5; s <= 1.5; s += 1) {
            var sa = aim + s * 0.14;
            projs.push({ x: wx, y: wy, vx: Math.cos(sa) * 540, vy: Math.sin(sa) * 540, dmg: dmg, owner: h, c: w.spec.color, life: 0.5, ice: false });
          }
        } else {
          projs.push({ x: wx, y: wy, vx: Math.cos(aim) * 620, vy: Math.sin(aim) * 620, dmg: dmg, owner: h, c: w.spec.color, life: 0.65, ice: w.id === "ice" });
        }
      }
    }

    function applyAoE(atk, cx, cy, rad, dmg, color) {
      for (var i = mobs.length - 1; i >= 0; i--) {
        if (Math.hypot(mobs[i].x - cx, mobs[i].y - cy) < rad + mobs[i].r) hitUnit(atk, "mob", mobs[i], dmg, color, false);
      }
      if (atk.isPlayer) {
        for (var j = 0; j < rivals.length; j++) {
          if (rivals[j].alive && Math.hypot(rivals[j].x - cx, rivals[j].y - cy) < rad + rivals[j].r) hitUnit(atk, "rival", rivals[j], dmg, color, false);
        }
      } else if (player && player.alive && Math.hypot(player.x - cx, player.y - cy) < rad + player.r) {
        hitUnit(atk, "player", player, Math.round(dmg * 0.45), color, false);
      }
    }

    function hitUnit(atk, kind, ref, dmg, color, ice) {
      if (kind === "player" && (ref.dashT > 0.04 || ref.hitInvul > 0)) return;
      if (kind === "player") ref.hitInvul = 0.36;
      var crit = Math.random() < atk.crit;
      var finalD = Math.round(dmg * (crit ? 1.6 : 1));
      ref.hp -= finalD; ref.hurt = 0.12;
      if (ice && ref.slow !== undefined) ref.slow = 1.2;
      if (atk.isPlayer) {
        atk.ult = Math.min(100, atk.ult + (kind === "rival" ? 7 : 2.5));
        if (atk.vamp > 0) atk.hp = Math.min(atk.maxHp, atk.hp + finalD * atk.vamp);
      }
      fx.spark(ref.x, ref.y, crit ? "#fde047" : color, crit ? 9 : 5, 190, 3);
      if (crit || kind !== "mob") fx.popText(ref.x, ref.y - ref.r - 10, (crit ? "💥" : "") + finalD, crit ? "#fde047" : "#fff", crit ? 1.1 : 0.9);

      if (ref.hp <= 0) {
        if (kind === "mob") {
          var idx = mobs.indexOf(ref);
          if (idx >= 0) mobs.splice(idx, 1);
          if (atk.isPlayer) mobKills++;
          dropGold(ref.x, ref.y, ref.elite ? 6 : 2, ref.elite);
          fx.spark(ref.x, ref.y, ref.elite ? "#fde047" : "#a855f7", ref.elite ? 18 : 8, 240, 4);
        } else if (kind === "rival" && ref.alive) {
          ref.alive = false;
          if (atk.isPlayer) {
            rivalKills++; gold += 38; AR.SFX.kill(); fx.shake(12); fx.hitStop(0.06);
            dropGold(ref.x, ref.y, 10, true);
            fx.banner("💀 斩杀宿敌 " + ref.name + "！", "赏金 +38 金币 + 满地大金矿！", "#fde047");
          }
        } else if (kind === "player" && ref.alive) {
          ref.alive = false;
          if (!playing) { initArena(false); return; }
          ended = true; AR.SFX.ko();
          host.showResult({
            win: false, badge: "💀 止步第 " + wave + " 波",
            title: "六兵无双折戟！",
            note: "斩杀 " + mobKills + " 怪 · 击杀宿敌 " + rivalKills + " 次",
            stats: [["坚持波次", "第 " + wave + " 波"], ["清怪数", mobKills], ["击杀宿敌", rivalKills]]
          });
        }
      }
    }

    function castUlt() {
      if (!player || player.ult < 100) return;
      player.ult = 0; AR.SFX.ko(); fx.shake(14); fx.flash("#fde047", 0.25); fx.hitStop(0.06);
      fx.ring(player.x, player.y, 16, 260, "#fde047", 0.4);
      fx.popText(player.x, player.y - 44, "🔥 万剑归宗!!", "#fde047", 1.35);
      applyAoE(player, player.x, player.y, 260, 88 + wave * 28, "#fde047");
    }

    function syncHud() {
      if (!player) return;
      var ws = player.weapons.map(function (w) { return w.spec.icon + "★" + w.star; }).join(" ");
      host.setHud(
        '<div class="hud-pill" style="border-color:#fde047">第 <b>' + wave + '</b> 波 · 剩余 <b>' + Math.ceil(waveLeft) + 's</b> · 🪙 <b>' + gold + '</b> · ❤️ <b>' + Math.max(0, Math.round(player.hp)) + '/' + player.maxHp + '</b></div>' +
        '<div class="hud-pill">' + ws + ' · 怒 <b>' + Math.round(player.ult) + '%</b></div>'
      );
      host.setUltReady(playing && player.ult >= 100);
    }

    return {
      title: "4. 六兵无双斗 · 割草合成 × 宿敌抢人头",
      desc: "单手走位 6 把神兵自动狂轰 · 同兵二合一升金/红神武 · 顺手砍翻域名宿敌爆赏金",
      keysHint: "WASD 走位（6把神兵全自动索敌攻击）· Space 冲刺无敌 · Q 万剑归宗大招",
      touchLabels: { atk: "加速", alt: "吸金", dash: "冲刺", ult: "万剑" },
      start: function (asPlay) { initArena(asPlay); },
      onProfile: function (prof) {
        if (!player) return;
        player.name = prof.name; player.tier = prof.tier; player.num = prof.num; player.color = prof.color; player.cape = prof.cape;
      },
      update: function (dt) {
        time += dt;
        fx.update(dt);
        if (fx.consumeHitStop(dt)) return;
        if (ended || !player) return;

        waveLeft -= dt;
        if (waveLeft <= 0) {
          if (!playing) { initArena(false); return; }
          AR.SFX.win();
          if (wave >= 5) {
            ended = true;
            host.showResult({
              win: true, badge: "👑 五波无双制霸", title: "六神兵横扫全图！",
              note: "击杀 " + mobKills + " 魔物 · 斩杀宿敌 " + rivalKills + " 次",
              stats: [["通关波次", "5 / 5"], ["总清怪", mobKills], ["击杀宿敌", rivalKills]]
            });
            return;
          }
          openShop();
          return;
        }

        // 刷怪
        spawnT -= dt;
        if (spawnT <= 0 && mobs.length < 24 + wave * 6) {
          spawnT = Math.max(0.28, 0.85 - wave * 0.1);
          spawnMob(Math.random() < 0.12);
        }

        player.dashCd = Math.max(0, player.dashCd - dt);
        player.dashT = Math.max(0, player.dashT - dt);
        player.hurt = Math.max(0, player.hurt - dt);
        player.hitInvul = Math.max(0, player.hitInvul - dt);

        if (playing) {
          var ax = host.input.axis();
          if (player.dashT <= 0) { player.vx += ax.x * 1120 * dt; player.vy += ax.y * 1120 * dt; }
          if (Math.abs(ax.x) > 0.1 || Math.abs(ax.y) > 0.1) player.face = Math.atan2(ax.y, ax.x);
          if (host.input.consume("ult")) castUlt();
          if (host.input.consume("dash") && player.dashCd <= 0) {
            player.dashCd = 1.4; player.dashT = 0.2;
            player.vx = Math.cos(player.face) * 720; player.vy = Math.sin(player.face) * 720;
            AR.SFX.dash(); fx.spark(player.x, player.y, "#38bdf8", 10, 180, 3.5);
          }
        } else {
          // 观战自动走位绕圈打怪+追宿敌
          var ta = time * 0.9;
          var tx = WORLD * 0.5 + Math.cos(ta) * 210, ty = WORLD * 0.5 + Math.sin(ta) * 160;
          var an = Math.atan2(ty - player.y, tx - player.x);
          player.face = an; player.vx += Math.cos(an) * 900 * dt; player.vy += Math.sin(an) * 900 * dt;
          if (player.ult >= 100) castUlt();
        }

        player.x = Math.max(40, Math.min(WORLD - 40, player.x + player.vx * dt));
        player.y = Math.max(40, Math.min(WORLD - 40, player.y + player.vy * dt));
        player.vx *= 0.84; player.vy *= 0.84;
        fireWeapons(player, dt);

        // 宿敌 AI（抢怪、吃金币、顺便偷袭你！）
        for (var ri = 0; ri < rivals.length; ri++) {
          var rv = rivals[ri]; if (!rv.alive) continue;
          rv.hurt = Math.max(0, rv.hurt - dt);
          var angR = Math.atan2(player.y - rv.y, player.x - rv.x);
          var dR = Math.hypot(player.x - rv.x, player.y - rv.y);
          var mvA = dR > 160 ? angR : angR + 1.3;
          rv.face = angR; rv.vx += Math.cos(mvA) * 760 * dt; rv.vy += Math.sin(mvA) * 760 * dt;
          rv.x = Math.max(40, Math.min(WORLD - 40, rv.x + rv.vx * dt));
          rv.y = Math.max(40, Math.min(WORLD - 40, rv.y + rv.vy * dt));
          rv.vx *= 0.85; rv.vy *= 0.85;
          fireWeapons(rv, dt);
        }

        // 怪物追击
        for (var mi = mobs.length - 1; mi >= 0; mi--) {
          var m = mobs[mi];
          m.hurt = Math.max(0, m.hurt - dt); m.slow = Math.max(0, m.slow - dt);
          var aM = Math.atan2(player.y - m.y, player.x - m.x);
          var spM = m.spd * (m.slow > 0 ? 0.5 : 1);
          m.x += Math.cos(aM) * spM * dt; m.y += Math.sin(aM) * spM * dt;
          if (Math.hypot(m.x - player.x, m.y - player.y) < m.r + player.r && player.hurt <= 0) {
            hitUnit({ crit: 0, isPlayer: false, vamp: 0 }, "player", player, m.elite ? 18 : 10, "#ef4444", false);
          }
        }

        // 飞行子弹
        for (var pi = projs.length - 1; pi >= 0; pi--) {
          var pr = projs[pi]; pr.life -= dt; pr.x += pr.vx * dt; pr.y += pr.vy * dt;
          var hit = false;
          for (var mj = mobs.length - 1; mj >= 0; mj--) {
            if (Math.hypot(mobs[mj].x - pr.x, mobs[mj].y - pr.y) < mobs[mj].r + 9) {
              hitUnit(pr.owner, "mob", mobs[mj], pr.dmg, pr.c, pr.ice); hit = true; break;
            }
          }
          if (!hit && pr.owner.isPlayer) {
            for (var rj = 0; rj < rivals.length; rj++) {
              if (rivals[rj].alive && Math.hypot(rivals[rj].x - pr.x, rivals[rj].y - pr.y) < rivals[rj].r + 10) {
                hitUnit(pr.owner, "rival", rivals[rj], pr.dmg, pr.c, pr.ice); hit = true; break;
              }
            }
          } else if (!hit && !pr.owner.isPlayer && Math.hypot(player.x - pr.x, player.y - pr.y) < player.r + 9) {
            hitUnit(pr.owner, "player", player, Math.round(pr.dmg * 0.4), pr.c, pr.ice); hit = true;
          }
          if (hit || pr.life <= 0) projs.splice(pi, 1);
        }

        for (var bi = bolts.length - 1; bi >= 0; bi--) {
          bolts[bi].life -= dt; if (bolts[bi].life <= 0) bolts.splice(bi, 1);
        }

        // 吸金币
        for (var ci = coins.length - 1; ci >= 0; ci--) {
          var c = coins[ci], dc = Math.hypot(c.x - player.x, c.y - player.y);
          if (dc < 135) { c.x += (player.x - c.x) * dt * 9; c.y += (player.y - c.y) * dt * 9; }
          if (dc < player.r + 10) { gold += c.v; coins.splice(ci, 1); }
        }

        cam.x += (player.x - cam.x) * Math.min(1, dt * 8);
        cam.y += (player.y - cam.y) * Math.min(1, dt * 8);
        hudTick += dt;
        if (hudTick > 0.16) { hudTick = 0; syncHud(); }
      },
      draw: function (ctx, w, h) {
        ctx.fillStyle = "#110d24"; ctx.fillRect(0, 0, w, h);
        ctx.save();
        fx.applyShake(ctx);
        ctx.translate(w * 0.5 - cam.x, h * 0.5 - cam.y);

        // 地板与竞技场围栏
        ctx.strokeStyle = "rgba(167, 139, 250, 0.11)"; ctx.lineWidth = 1;
        for (var gx = 0; gx <= WORLD; gx += 64) { ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, WORLD); ctx.stroke(); }
        for (var gy = 0; gy <= WORLD; gy += 64) { ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(WORLD, gy); ctx.stroke(); }
        ctx.strokeStyle = "rgba(251, 191, 36, 0.45)"; ctx.lineWidth = 4; ctx.strokeRect(20, 20, WORLD - 40, WORLD - 40);

        // 金币
        for (var ci = 0; ci < coins.length; ci++) {
          var c = coins[ci];
          ctx.fillStyle = "#fde047"; ctx.beginPath(); ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2); ctx.fill();
        }

        // 魔物
        for (var mi = 0; mi < mobs.length; mi++) {
          var m = mobs[mi];
          ctx.save();
          ctx.fillStyle = m.hurt > 0 ? "#ffffff" : (m.elite ? "#f43f5e" : "#7c3aed");
          ctx.beginPath(); ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = m.elite ? "#fde047" : "#c4b5fd"; ctx.lineWidth = m.elite ? 2.5 : 1.2; ctx.stroke();
          ctx.fillStyle = "#fff"; ctx.fillRect(m.x - 5, m.y - 3, 3, 3); ctx.fillRect(m.x + 2, m.y - 3, 3, 3);
          ctx.restore();
        }

        // 雷电与弹幕
        for (var bi = 0; bi < bolts.length; bi++) {
          var bt = bolts[bi];
          ctx.save(); ctx.strokeStyle = bt.c; ctx.lineWidth = 3.5; ctx.shadowColor = bt.c; ctx.shadowBlur = 12;
          ctx.beginPath(); ctx.moveTo(bt.x1, bt.y1); ctx.lineTo(bt.x2, bt.y2); ctx.stroke(); ctx.restore();
        }
        for (var pi = 0; pi < projs.length; pi++) {
          var pr = projs[pi];
          ctx.save(); ctx.fillStyle = pr.c; ctx.shadowColor = pr.c; ctx.shadowBlur = 10;
          ctx.beginPath(); ctx.arc(pr.x, pr.y, 5, 0, Math.PI * 2); ctx.fill(); ctx.restore();
        }

        // 角色与环绕神兵
        var heroes = [player].concat(rivals.filter(function (x) { return x.alive; }));
        for (var hi = 0; hi < heroes.length; hi++) {
          var hr = heroes[hi]; if (!hr || !hr.alive) continue;
          AR.drawHero(ctx, hr.x, hr.y, {
            radius: hr.r, face: hr.face, time: time, move: Math.min(1, Math.hypot(hr.vx, hr.vy) / 140),
            hurt: hr.hurt, tier: hr.tier, color: hr.color, cape: hr.cape, isPlayer: hr.isPlayer, weapon: "none"
          });
          for (var wi = 0; wi < hr.weapons.length; wi++) {
            var wp = hr.weapons[wi];
            if (wp.wx === undefined) continue;
            ctx.save();
            ctx.fillStyle = "rgba(15, 23, 42, 0.86)";
            ctx.strokeStyle = wp.star >= 4 ? "#fde047" : (wp.star >= 3 ? "#c084fc" : wp.spec.color);
            ctx.lineWidth = wp.star >= 3 ? 2.2 : 1.4;
            ctx.beginPath(); ctx.arc(wp.wx, wp.wy, 13, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            ctx.font = "14px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
            ctx.fillText(wp.spec.icon, wp.wx, wp.wy + 1);
            ctx.restore();
          }
          AR.drawNameplate(ctx, hr.x, hr.y - hr.r * 1.65, {
            name: hr.name, tier: hr.tier, num: hr.num, isPlayer: hr.isPlayer, hpPct: hr.hp / hr.maxHp
          });
        }

        fx.drawWorld(ctx);
        ctx.restore();
        fx.drawScreen(ctx, w, h);
      },
      debug: function () {
        return {
          wave: wave, waveLeft: Math.round(waveLeft), gold: gold, mobKills: mobKills, rivalKills: rivalKills,
          weapons: player ? player.weapons.length : 0,
          hp: player ? Math.round(player.hp) : 0,
          mobs: mobs.length, rivals: rivals.filter(function (x) { return x.alive; }).length
        };
      }
    };
  };
})();
