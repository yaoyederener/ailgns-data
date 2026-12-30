// 模式 2：《浮空神殿 · 物理击飞台》— 大乱斗物理击飞 × 6 大空投神器 × 爆屏边缘 KO 光柱（1v1 / 4人混战）
(function () {
  "use strict";
  var AR = window.ARENA;

  var WEAPONS = [
    { id: "hammer",     artId: "hammer",     icon: "🔨", name: "雷神战锤",   dmg: 28, kb: 1.62, reach: 74,  cd: 0.48, ammo: 5,  color: "#fde047" },
    { id: "laser",      artId: "laser",      icon: "🔫", name: "轨道激光炮", dmg: 20, kb: 1.28, reach: 420, cd: 0.46, ammo: 6,  color: "#38bdf8" },
    { id: "dual",       artId: "dual",       icon: "⚔️", name: "疾风双匕",   dmg: 14, kb: 0.96, reach: 58,  cd: 0.17, ammo: 15, color: "#fb7185" },
    { id: "axe",        artId: "axe",        icon: "🪓", name: "狂战巨斧",   dmg: 25, kb: 1.44, reach: 68,  cd: 0.40, ammo: 7,  color: "#f97316" },
    { id: "greatsword", artId: "greatsword", icon: "🔥", name: "烈焰巨剑",   dmg: 24, kb: 1.38, reach: 76,  cd: 0.36, ammo: 8,  color: "#a855f7" },
    { id: "gravity",    artId: "laser",      icon: "🌀", name: "引力黑洞球", dmg: 30, kb: 1.65, reach: 260, cd: 0.65, ammo: 3,  color: "#c084fc" }
  ];

  AR.GAMES.smash = function (host) {
    var fx = AR.createFX();
    var SW = 1000, SH = 620;
    var PLATS = [
      { x: 165, y: 468, w: 670, h: 28, main: true },
      { x: 195, y: 344, w: 190, h: 16, soft: true },
      { x: 615, y: 344, w: 190, h: 16, soft: true },
      { x: 405, y: 238, w: 190, h: 16, soft: true, moveX: 62 }
    ];
    var PADS = [{ x: 215, y: 466, r: 22 }, { x: 785, y: 466, r: 22 }];

    var fighters = [], drops = [], beams = [], holes = [], koBlasts = [];
    var player = null, playing = false, ended = false, time = 0, mode4p = false;
    var online = false, mpRoom = null, myPid = "", mpSpecs = false, remotes = Object.create(null);
    var dropTimer = 3.2, hudTick = 0, koCount = 0, dropSeq = 0;

    function makeFighter(prof, isPlayer, sx, face, extra) {
      var ART = window.ARENA_ART;
      var ex = extra || {};
      return {
        id: ex.pid || Math.random().toString(36).slice(2, 8),
        pid: ex.pid || "",
        isRemote: !!ex.isRemote,
        isHuman: !!(isPlayer || ex.isRemote),
        name: prof.name, tier: prof.tier, num: prof.num, color: prof.color, cape: prof.cape,
        isPlayer: !!isPlayer,
        x: sx, y: 360, tx: sx, ty: 360, vx: 0, vy: 0, face: face || 1, r: 22,
        pct: 0, stocks: 3, kills: 0, ult: isPlayer ? 25 : 0,
        jumps: 2, onGround: false, dropThrough: 0,
        atkCd: 0, heavyCd: 0, swing: 0, swingKind: "light", swingHit: {},
        dashCd: 0, dashMaxCd: 1.15, dashT: 0,
        blockT: 0, parryWin: 0, hurt: 0, invul: 1.4, respawnPlat: 1.4,
        weapon: null, ammo: 0, lastHitBy: null, aiT: 0,
        trail: ART && ART.createRibbonTrail ? ART.createRibbonTrail(14) : null
      };
    }

    function initArena(asPlay) {
      online = false; mpRoom = null; myPid = ""; mpSpecs = false; remotes = Object.create(null);
      playing = !!asPlay; ended = false; time = 0; dropTimer = 3.0; koCount = 0;
      fighters.length = 0; drops.length = 0; beams.length = 0; holes.length = 0; koBlasts.length = 0;
      fx.reset();
      host.setWeaponBar(null);

      var prof = host.getProfile();
      player = makeFighter(prof, true, 310, 1);
      fighters.push(player);

      var botCount = playing ? (mode4p ? 3 : 1) : 1;
      var xs = mode4p && playing ? [690, 440, 560] : [690];
      for (var i = 0; i < botCount; i++) {
        var bp = AR.pickBotProfile(i + 1, i === 0 ? "vip" : (i === 1 ? "genesis" : "normal"));
        if (bp.name === prof.name) bp = AR.pickBotProfile(i + 3, "genesis");
        fighters.push(makeFighter(bp, false, xs[i], -1));
      }
      if (!playing) {
        // 大厅预览静态对峙在神殿主岛两侧，绝不一通乱打
        for (var j = 0; j < fighters.length; j++) {
          fighters[j].y = 468 - fighters[j].r;
          fighters[j].respawnPlat = 0;
          fighters[j].onGround = true;
        }
      }
      syncHud();
    }

    function syncOnlineRoom(room, pid, startNow) {
      online = true; mpRoom = room; myPid = pid || myPid;
      var activeList = (room && room.players ? room.players : []).filter(function (p) { return !p.spectator; });
      mpSpecs = !activeList.some(function (p) { return p.pid === myPid; });
      var xs = [310, 690, 440, 560];
      var faces = [1, -1, 1, -1];

      if (startNow || fighters.length === 0) {
        playing = !!(room && room.phase === "playing");
        ended = !!(room && room.phase === "ended");
        time = 0; dropTimer = 3.5; koCount = 0;
        fighters.length = 0; drops.length = 0; beams.length = 0; holes.length = 0; koBlasts.length = 0;
        remotes = Object.create(null);
        fx.reset();
        host.setWeaponBar(null);
        for (var i = 0; i < activeList.length; i++) {
          var rp = activeList[i];
          var sl = rp.slot >= 0 ? rp.slot : i;
          var isMe = rp.pid === myPid;
          var ft = makeFighter(rp, isMe, xs[sl % 4], faces[sl % 4], { pid: rp.pid, isRemote: !isMe });
          if (!playing) { ft.y = 468 - ft.r; ft.respawnPlat = 0; ft.onGround = true; }
          fighters.push(ft);
          if (isMe) player = ft; else remotes[rp.pid] = ft;
        }
        if (!player && fighters[0]) player = fighters[0];
        if (playing) fx.banner("💥 浮空神殿 · 真人开打！", activeList.length + " 位真实玩家同台击飞", "#fde047");
        syncHud();
        return;
      }

      var seen = Object.create(null);
      for (var k = 0; k < activeList.length; k++) {
        var rp2 = activeList[k];
        seen[rp2.pid] = true;
        if (rp2.pid === myPid) {
          if (player) { player.name = rp2.name; player.tier = rp2.tier; player.num = rp2.num; player.color = rp2.color; player.cape = rp2.cape; }
          continue;
        }
        if (!remotes[rp2.pid]) {
          var sl2 = rp2.slot >= 0 ? rp2.slot : k;
          var nft = makeFighter(rp2, false, xs[sl2 % 4], faces[sl2 % 4], { pid: rp2.pid, isRemote: true });
          fighters.push(nft); remotes[rp2.pid] = nft;
        } else {
          var rf = remotes[rp2.pid];
          rf.name = rp2.name; rf.tier = rp2.tier; rf.num = rp2.num; rf.color = rp2.color; rf.cape = rp2.cape;
        }
      }
      for (var m = fighters.length - 1; m >= 0; m--) {
        if (fighters[m].isRemote && !seen[fighters[m].pid]) {
          delete remotes[fighters[m].pid];
          fighters.splice(m, 1);
        }
      }
      playing = !!(room && room.phase === "playing");
      syncHud();
    }

    function spawnDrop(forced) {
      var sp = forced ? (WEAPONS.filter(function (w) { return w.id === forced.wid; })[0] || WEAPONS[0]) : WEAPONS[Math.floor(Math.random() * WEAPONS.length)];
      var dr = { did: (forced && forced.did) || ("d" + (++dropSeq)), x: forced ? forced.x : (240 + Math.random() * 520), y: 70, vy: 0, spec: sp, life: 16 };
      drops.push(dr);
      if (online && !forced && AR.MP && AR.MP.isHost()) {
        AR.MP.sendEvent("drop_spawn", { did: dr.did, x: Math.round(dr.x), wid: sp.id });
      }
      fx.popText(500, 118, "🎁 空投神器：" + sp.icon + " " + sp.name + "！", sp.color, 1.08);
    }

    function pctColor(p) {
      if (p < 45) return "#f8fafc";
      if (p < 85) return "#fde047";
      if (p < 130) return "#fb923c";
      return "#f43f5e";
    }

    function attack(f, kind, fromNet) {
      if (kind === "ult") {
        if (!fromNet && f.ult < 100) return;
        f.ult = 0; f.atkCd = 0.45; f.swing = 1; f.swingKind = "ult"; f.swingHit = {};
        AR.SFX.ko(); fx.shake(15); fx.flash("#fde047", 0.3); fx.hitStop(0.065); fx.zoomPunch(0.07); fx.speedLines(0.85, "#fde047");
        fx.ring(f.x, f.y, 16, 175, "#fde047", 0.38);
        fx.addDecal(f.x, f.y + 18, 70, "scorch", 0, "#a855f7", 0.28);
        fx.popText(f.x, f.y - 52, "💥 创世冲击波!!", "#fde047", 1.38);
        if (online && f.isPlayer && !fromNet && AR.MP) AR.MP.sendEvent("atk", { kind: "ult", f: f.face });
        for (var i = 0; i < fighters.length; i++) {
          var v = fighters[i];
          if (v === f || v.stocks <= 0) continue;
          if (Math.hypot(v.x - f.x, v.y - f.y) < 190) hitTarget(f, v, 30, 1.75, true);
        }
        return;
      }
      if (!fromNet && f.atkCd > 0) return;
      var wp = f.weapon;
      if (wp && wp.id === "gravity") {
        f.atkCd = wp.cd; f.ammo--; AR.SFX.laser();
        holes.push({ owner: f, x: f.x + f.face * 110, y: f.y - 10, vx: f.face * 160, life: 0.68, max: 0.68, color: wp.color });
        if (online && f.isPlayer && !fromNet && AR.MP) AR.MP.sendEvent("atk", { kind: "gravity", f: f.face, wid: wp.id });
        if (f.ammo <= 0) f.weapon = null;
        return;
      }
      if (wp && wp.id === "laser") {
        f.atkCd = wp.cd; f.ammo--; AR.SFX.laser(); fx.shake(6);
        var lx2 = f.x + f.face * wp.reach;
        beams.push({ x1: f.x + f.face * 22, y1: f.y - 6, x2: lx2, y2: f.y - 6, c: wp.color, life: 0.2, max: 0.2 });
        if (online && f.isPlayer && !fromNet && AR.MP) AR.MP.sendEvent("atk", { kind: "laser", f: f.face, wid: wp.id });
        for (var j = 0; j < fighters.length; j++) {
          var vj = fighters[j];
          if (vj === f || vj.stocks <= 0) continue;
          var dx = (vj.x - f.x) * f.face;
          if (dx > 0 && dx < wp.reach && Math.abs(vj.y - f.y) < 38) hitTarget(f, vj, wp.dmg, wp.kb, false);
        }
        if (f.ammo <= 0) f.weapon = null;
        return;
      }
      var heavy = kind === "heavy";
      f.atkCd = wp ? wp.cd : (heavy ? 0.42 : 0.22);
      if (heavy) f.heavyCd = 0.7;
      f.swing = 1; f.swingKind = heavy ? "heavy" : "light"; f.swingHit = {};
      if (heavy || (wp && wp.id === "hammer")) AR.SFX.heavy(); else AR.SFX.slash();
      var reach = wp ? wp.reach : (heavy ? 68 : 56);
      fx.slashArc(f.x, f.y - 4, reach * 0.88, f.face > 0 ? 0 : Math.PI, heavy ? 2.15 : 1.55, wp ? wp.color : (heavy ? "#fb7185" : "#38bdf8"), heavy ? 17 : 12);
      if (wp && wp.id === "greatsword") { f.vy = Math.min(f.vy, -280); }
      if (wp && wp.id === "hammer" && f.onGround) fx.addDecal(f.x + f.face * 36, f.y + 20, 48, "crack", 0, "#fde047", 0.25);
      if (online && f.isPlayer && !fromNet && AR.MP) AR.MP.sendEvent("atk", { kind: heavy ? "heavy" : "light", f: f.face, wid: wp ? wp.id : "" });
      if (wp) { f.ammo--; if (f.ammo <= 0) f.weapon = null; }
    }

    function hitTarget(atk, vic, dmg, kbMult, isUlt) {
      if (vic.invul > 0 || vic.dashT > 0.04) return;
      if (online && atk.isPlayer && vic.isRemote && AR.MP) {
        atk.ult = Math.min(100, atk.ult + (isUlt ? 0 : 18));
        fx.addCombo(1);
        AR.MP.sendEvent("hit", {
          target: vic.pid, dmg: Math.round(dmg), kb: Number(kbMult.toFixed(2)),
          isUlt: isUlt ? 1 : 0, ax: Math.round(atk.x), af: atk.face, axe: atk.weapon && atk.weapon.id === "axe" ? 1 : 0
        });
        return;
      }
      if (online && atk.isRemote) return;
      if (!isUlt && vic.parryWin > 0) {
        AR.SFX.parry(); fx.hitStop(0.09); fx.shake(9);
        fx.parryFlash((atk.x + vic.x) * 0.5, vic.y - 8, "#fde047");
        fx.popText(vic.x, vic.y - 48, "✨ 盾反弹开!", "#fde047", 1.25);
        atk.vx = -atk.face * 440; atk.vy = -210;
        vic.ult = Math.min(100, vic.ult + 24);
        return;
      }
      var breakShield = atk.weapon && atk.weapon.id === "axe";
      if (!isUlt && vic.blockT > 0 && !breakShield) {
        AR.SFX.parry(); fx.spark(vic.x, vic.y, "#67e8f9", 10, 220, 3.5);
        fx.popText(vic.x, vic.y - 40, "🛡️ 格挡", "#67e8f9", 0.95);
        vic.vx = atk.face * 150;
        return;
      }
      vic.pct = Math.min(350, vic.pct + dmg);
      vic.hurt = 0.22; vic.lastHitBy = atk;
      atk.ult = Math.min(100, atk.ult + (isUlt ? 0 : 18));
      vic.ult = Math.min(100, vic.ult + 10);

      var launch = (265 + vic.pct * 5.25) * kbMult;
      var dir = vic.x >= atk.x ? 1 : -1;
      vic.vx = dir * launch * 0.88;
      vic.vy = -launch * 0.56 - 110;

      if (atk.isPlayer && playing) fx.addCombo(1);
      var bigHit = vic.pct >= 90 || isUlt || kbMult >= 1.4;
      if (bigHit) {
        AR.SFX.crit(); fx.hitStop(0.075); fx.shake(11);
        fx.zoomPunch(0.06); fx.speedLines(0.7, "#fb7185");
      } else {
        AR.SFX.hit(); fx.shake(4.5);
      }
      fx.spark(vic.x, vic.y, bigHit ? "#fde047" : "#fb7185", bigHit ? 18 : 10, bigHit ? 350 : 230, bigHit ? 4.4 : 3.2);
      fx.popText(vic.x, vic.y - 42, "+" + dmg + "%", pctColor(vic.pct), bigHit ? 1.25 : 0.98);
    }

    function onRingOut(f, edge) {
      f.stocks--;
      AR.SFX.ko(); fx.shake(15); fx.flash("#fde047", 0.28); fx.speedLines(0.85, "#a855f7");
      koBlasts.push({ edge: edge, x: Math.max(0, Math.min(SW, f.x)), y: Math.max(0, Math.min(SH, f.y)), life: 0.45, max: 0.45, c: f.color || "#fde047" });
      if (f.lastHitBy && f.lastHitBy !== f) {
        f.lastHitBy.kills++;
        fx.killFeed(f.lastHitBy.name, f.name, "💥");
        if (f.lastHitBy.isPlayer && playing) { koCount++; AR.SFX.streak(koCount); }
      }
      if (f.stocks > 0) {
        f.x = SW * 0.5 + (Math.random() - 0.5) * 180; f.y = 140; f.vx = 0; f.vy = 0;
        f.pct = 0; f.invul = 2.0; f.respawnPlat = 1.6; f.weapon = null; f.jumps = 2;
      }
      if (online && f.isPlayer && AR.MP) {
        var aliveNow = fighters.filter(function (x) { return x.stocks > 0; });
        var killerPid = f.lastHitBy ? f.lastHitBy.pid : "";
        AR.MP.sendEvent("ringout", { victim: myPid, edge: edge, killer: killerPid, stocks: f.stocks, x: Math.round(f.x), y: Math.round(f.y) });
        if (f.stocks <= 0 && aliveNow.length <= 1) {
          AR.MP.sendEvent("ko", { victim: myPid, killer: killerPid || (aliveNow[0] ? aliveNow[0].pid : ""), matchOver: true, reason: "smash_ko" });
        }
        return;
      }
      if (online) return;
      if (f.stocks <= 0) checkMatchEnd();
    }

    function checkMatchEnd() {
      var alive = fighters.filter(function (x) { return x.stocks > 0; });
      if (!playing) {
        if (alive.length <= 1) setTimeout(function () { if (!playing) initArena(false); }, 1000);
        return;
      }
      if (player.stocks <= 0) {
        ended = true;
        AR.STATS.recordRun("smash", { win: false, kills: koCount, combo: fx.getCombo().maxCombo });
        host.showResult({
          win: false, badge: "💀 出局落海", title: "被轰出浮空神殿！",
          note: (mode4p ? "4人混战" : "1v1 单挑") + " · 最高连击 " + fx.getCombo().maxCombo,
          stats: [["击飞 KO", koCount], ["剩余对手", alive.length], ["用时", Math.round(time) + "s"]]
        });
      } else if (alive.length <= 1 && alive[0] === player) {
        ended = true; AR.SFX.win();
        AR.STATS.recordRun("smash", { win: true, kills: koCount, combo: fx.getCombo().maxCombo });
        host.showResult({
          win: true, badge: "🏆 神殿霸主", title: "将所有对手轰入云海！",
          note: (mode4p ? "4人混战" : "1v1 单挑") + " · 剩 " + player.stocks + " 命",
          stats: [["击飞 KO", koCount], ["最高连击", fx.getCombo().maxCombo], ["用时", Math.round(time) + "s"]]
        });
      }
    }

    function updateAI(f, dt) {
      f.aiT -= dt;
      // 紧急回场！
      if (f.x < 175 || f.x > 825 || f.y > 495) {
        var back = f.x < SW * 0.5 ? 1 : -1;
        f.face = back; f.vx += back * 950 * dt;
        if (f.y > 430 && f.jumps > 0 && f.vy > -60) { f.vy = -560; f.jumps--; AR.SFX.jump(); }
        if (f.y > 470 && f.dashCd <= 0) { f.dashCd = f.dashMaxCd; f.dashT = 0.16; f.vx = back * 460; f.vy = -420; }
        return;
      }
      // 抢空投
      if (drops.length && !f.weapon) {
        var d0 = drops[0];
        f.face = d0.x >= f.x ? 1 : -1;
        f.vx += f.face * 720 * dt;
        if (d0.y < f.y - 45 && f.jumps > 0 && f.onGround) { f.vy = -540; f.jumps--; }
        return;
      }
      var tgt = null, bd = 9999;
      for (var i = 0; i < fighters.length; i++) {
        var o = fighters[i];
        if (o === f || o.stocks <= 0) continue;
        var d = Math.hypot(o.x - f.x, o.y - f.y);
        if (d < bd) { bd = d; tgt = o; }
      }
      if (!tgt) return;
      f.face = tgt.x >= f.x ? 1 : -1;
      if (Math.abs(tgt.x - f.x) > 58) f.vx += f.face * 760 * dt;
      if (tgt.y < f.y - 68 && f.jumps > 0 && f.onGround && Math.random() < 0.08) { f.vy = -560; f.jumps--; }
      if (f.ult >= 100 && bd < 165) attack(f, "ult");
      else if (f.weapon && f.weapon.id === "laser" && Math.abs(tgt.y - f.y) < 36 && bd < 360) attack(f, "light");
      else if (bd < 86 && f.atkCd <= 0) attack(f, tgt.pct > 75 ? "heavy" : "light");
    }

    function syncHud() {
      var cards = fighters.map(function (f) {
        var orbs = "";
        for (var k = 0; k < f.stocks; k++) orbs += '<i class="smash-orb"></i>';
        var ico = f.tier === "vip" ? "👑 " : (f.tier === "genesis" ? "🏅 " : "");
        var htag = online && f.isHuman ? '<span class="human-dot">真人</span> ' : '';
        return '<div class="smash-card' + (f.isPlayer ? " me" : "") + '">' +
          '<div class="smash-meta"><div class="smash-nm">' + htag + ico + f.name + '</div>' +
          '<div class="smash-stocks">' + (orbs || "<span>💀</span>") + '</div></div>' +
          '<div class="smash-pct" style="color:' + pctColor(f.pct) + '">' + Math.round(f.pct) + '%</div></div>';
      }).join("");
      host.setHud('<div class="smash-hud">' + cards + '</div>');
      if (player) {
        host.setUltReady(player.ult >= 100);
        host.setCooldowns({
          alt: player.heavyCd / 0.7,
          dash: player.dashCd / player.dashMaxCd,
          ult: 1 - player.ult / 100
        });
      }
    }

    function update(dt) {
      fx.update(dt);
      if (fx.consumeHitStop(dt)) return;
      time += dt;
      PLATS[3].x = 405 + Math.sin(time * 1.15) * PLATS[3].moveX;

      if (!playing) {
        hudTick += dt;
        if (hudTick >= 0.2) { hudTick = 0; syncHud(); }
        return;
      }

      if (!online || (AR.MP && AR.MP.isHost())) {
        dropTimer -= dt;
        if (dropTimer <= 0 && drops.length < 2) { spawnDrop(); dropTimer = 7.2; }
      }

      var i, j, f, ART = window.ARENA_ART;
      // 更新黑洞引力球
      for (i = holes.length - 1; i >= 0; i--) {
        var hl = holes[i];
        hl.life -= dt; hl.x += hl.vx * dt; hl.vx *= 0.94;
        for (j = 0; j < fighters.length; j++) {
          var hf = fighters[j];
          if (hf === hl.owner || hf.stocks <= 0) continue;
          var hd = Math.hypot(hl.x - hf.x, hl.y - hf.y);
          if (hd < 210 && hd > 10) {
            hf.vx += ((hl.x - hf.x) / hd) * 950 * dt;
            hf.vy += ((hl.y - hf.y) / hd) * 950 * dt;
          }
        }
        if (hl.life <= 0) {
          AR.SFX.boom(); fx.shake(13); fx.ring(hl.x, hl.y, 12, 165, "#c084fc", 0.35);
          fx.spark(hl.x, hl.y, "#fde047", 22, 360, 4.5);
          for (j = 0; j < fighters.length; j++) {
            var ef = fighters[j];
            if (ef === hl.owner || ef.stocks <= 0) continue;
            if (Math.hypot(ef.x - hl.x, ef.y - hl.y) < 175) hitTarget(hl.owner, ef, 30, 1.68, false);
          }
          holes.splice(i, 1);
        }
      }

      // 更新空投
      for (i = drops.length - 1; i >= 0; i--) {
        var dr = drops[i]; dr.life -= dt;
        if (dr.life <= 0) { drops.splice(i, 1); continue; }
        dr.vy = Math.min(260, dr.vy + 460 * dt);
        dr.y += dr.vy * dt;
        for (j = 0; j < PLATS.length; j++) {
          var pl = PLATS[j];
          if (dr.x > pl.x + 12 && dr.x < pl.x + pl.w - 12 && dr.y + 16 >= pl.y && dr.y + 16 <= pl.y + 22 && dr.vy >= 0) {
            dr.y = pl.y - 16; dr.vy = 0;
          }
        }
        for (j = 0; j < fighters.length; j++) {
          var pf = fighters[j];
          if (pf.stocks <= 0) continue;
          if (Math.hypot(pf.x - dr.x, pf.y - dr.y) < pf.r + 22) {
            if (online && pf.isRemote) continue;
            pf.weapon = dr.spec; pf.ammo = dr.spec.ammo;
            AR.SFX.levelup();
            fx.ring(dr.x, dr.y, 10, 62, dr.spec.color, 0.28);
            fx.popText(pf.x, pf.y - 46, dr.spec.icon + " " + dr.spec.name, dr.spec.color, 1.15);
            if (online && pf.isPlayer && AR.MP) AR.MP.sendEvent("drop_take", { did: dr.did, wid: dr.spec.id });
            drops.splice(i, 1); break;
          }
        }
      }

      // 更新战士
      for (i = 0; i < fighters.length; i++) {
        f = fighters[i];
        if (f.stocks <= 0) continue;
        f.atkCd = Math.max(0, f.atkCd - dt);
        f.heavyCd = Math.max(0, f.heavyCd - dt);
        f.dashCd = Math.max(0, f.dashCd - dt);
        f.dashT = Math.max(0, f.dashT - dt);
        f.hurt = Math.max(0, f.hurt - dt);
        f.invul = Math.max(0, f.invul - dt);
        f.blockT = Math.max(0, f.blockT - dt);
        f.parryWin = Math.max(0, f.parryWin - dt);
        f.dropThrough = Math.max(0, f.dropThrough - dt);
        f.respawnPlat = Math.max(0, f.respawnPlat - dt);

        if (f.swing > 0) {
          f.swing = Math.max(0, f.swing - dt * 5.2);
          var wp = f.weapon;
          var reach = wp ? wp.reach : (f.swingKind === "heavy" ? 68 : 56);
          if (f.trail && ART && ART.pushRibbonPoint) {
            var sa = (f.face > 0 ? 0 : Math.PI) + (f.face > 0 ? -1 : 1) * (1.1 - f.swing * 2.2);
            ART.pushRibbonPoint(f.trail, f.x + Math.cos(sa) * reach, f.y - 6 + Math.sin(sa) * reach * 0.8, 0.18);
          }
          for (j = 0; j < fighters.length; j++) {
            var v = fighters[j];
            if (v === f || v.stocks <= 0 || f.swingHit[v.id]) continue;
            var dx = (v.x - f.x) * f.face;
            if (dx > -16 && dx < reach + v.r && Math.abs(v.y - f.y) < 48) {
              f.swingHit[v.id] = true;
              var dmg = wp ? wp.dmg : (f.swingKind === "heavy" ? 20 : 12);
              var kb = wp ? wp.kb : (f.swingKind === "heavy" ? 1.38 : 0.92);
              hitTarget(f, v, dmg, kb, false);
            }
          }
        }
        if (f.trail && ART && ART.updateRibbonTrail) ART.updateRibbonTrail(f.trail, dt);

        if (f.isRemote) {
          var kS = Math.min(1, dt * 16);
          f.x += (f.tx - f.x) * kS;
          f.y += (f.ty - f.y) * kS;
          continue;
        }

        if (f.isPlayer && playing && !mpSpecs) {
          var mv = host.input.getMove();
          if (Math.abs(mv.x) > 0.1) { f.face = mv.x > 0 ? 1 : -1; f.vx += mv.x * 1150 * dt; f.respawnPlat = 0; }
          if (host.input.consume("jump") && f.jumps > 0) {
            f.vy = -575; f.jumps--; f.onGround = false; f.respawnPlat = 0; AR.SFX.jump();
            fx.ring(f.x, f.y + f.r, 6, 30, "#38bdf8", 0.2);
          }
          if (host.input.consume("down") && f.onGround) f.dropThrough = 0.24;
          if (host.input.consume("dash") && f.dashCd <= 0) {
            f.dashCd = f.dashMaxCd; f.dashT = 0.18; f.respawnPlat = 0;
            f.vx = f.face * 560;
            if (!f.onGround) f.vy = Math.min(f.vy, -340); // 空中回场冲刺！
            AR.SFX.dash(); fx.spark(f.x, f.y, "#38bdf8", 8, 180, 3.5);
          }
          if (host.input.consume("ult")) attack(f, "ult");
          if (host.input.consume("alt")) {
            if (Math.abs(mv.x) < 0.2 && f.onGround) { f.parryWin = 0.22; f.blockT = 0.36; }
            else attack(f, "heavy");
          }
          if (host.input.consume("atk")) attack(f, "light");
          if (online && AR.MP && AR.MP.isConnected()) {
            AR.MP.sendState({
              x: Math.round(f.x), y: Math.round(f.y), vx: Math.round(f.vx), vy: Math.round(f.vy),
              f: f.face, pct: Math.round(f.pct), stk: f.stocks, rg: Math.round(f.ult),
              blk: f.blockT > 0 ? 1 : 0, pr: f.parryWin > 0 ? 1 : 0, dt: f.dashT > 0 ? 1 : 0,
              rp: f.respawnPlat > 0 ? 1 : 0, wp: f.weapon ? f.weapon.id : ""
            });
          }
        } else if (!online) {
          updateAI(f, dt);
        }

        if (f.respawnPlat > 0) {
          f.vy = 0; f.vx *= 0.86;
        } else {
          f.vy += 1280 * dt;
          f.vx *= f.onGround ? 0.84 : 0.94;
          f.vx = Math.max(-920, Math.min(920, f.vx));
          var prevY = f.y;
          f.x += f.vx * dt; f.y += f.vy * dt;
          f.onGround = false;
          for (j = 0; j < PLATS.length; j++) {
            var p = PLATS[j];
            if (p.soft && f.dropThrough > 0) continue;
            if (f.x + f.r * 0.6 > p.x && f.x - f.r * 0.6 < p.x + p.w && prevY + f.r <= p.y + 8 && f.y + f.r >= p.y && f.vy >= 0) {
              f.y = p.y - f.r; f.vy = 0; f.onGround = true; f.jumps = 2;
            }
          }
          // 踩踏主岛弹跳加速符文
          if (f.onGround) {
            for (j = 0; j < PADS.length; j++) {
              if (Math.abs(f.x - PADS[j].x) < PADS[j].r) {
                f.vy = -740; f.onGround = false; f.jumps = 2;
                AR.SFX.jump(); fx.ring(PADS[j].x, PADS[j].y, 8, 52, "#c084fc", 0.3);
              }
            }
          }
        }

        // 出界死亡判定
        if (f.x < -115) onRingOut(f, "left");
        else if (f.x > SW + 115) onRingOut(f, "right");
        else if (f.y < -160) onRingOut(f, "top");
        else if (f.y > SH + 125) onRingOut(f, "bottom");
      }

      for (i = beams.length - 1; i >= 0; i--) { beams[i].life -= dt; if (beams[i].life <= 0) beams.splice(i, 1); }
      for (i = koBlasts.length - 1; i >= 0; i--) { koBlasts[i].life -= dt; if (koBlasts[i].life <= 0) koBlasts.splice(i, 1); }

      hudTick += dt;
      if (hudTick >= 0.14) { hudTick = 0; syncHud(); }
    }

    var camCx = SW * 0.5, camCy = SH * 0.52, camZoom = 0;

    function draw(ctx, w, h) {
      var ART = window.ARENA_ART;
      var minX = 9999, maxX = -9999, minY = 9999, maxY = -9999, cnt = 0;
      for (var k = 0; k < fighters.length; k++) {
        var kf = fighters[k];
        if (kf.stocks > 0) {
          var fxCl = Math.max(60, Math.min(SW - 60, kf.x));
          var fyCl = Math.max(80, Math.min(SH - 40, kf.y));
          if (fxCl < minX) minX = fxCl;
          if (fxCl > maxX) maxX = fxCl;
          if (fyCl < minY) minY = fyCl;
          if (fyCl > maxY) maxY = fyCl;
          cnt++;
        }
      }
      if (cnt === 0) { minX = 320; maxX = SW - 320; minY = 240; maxY = 460; }
      var isPortrait = h > w;
      var targetX = (minX + maxX) * 0.5;
      var targetY = Math.min(445, (minY + maxY) * 0.5 + 16);
      var baseScale = Math.min(w / SW, h / SH);
      var spanW = Math.max(isPortrait ? 310 : 480, (maxX - minX) + (isPortrait ? 190 : 280));
      var spanH = Math.max(isPortrait ? 240 : 320, (maxY - minY) + 210);
      var fitScale = Math.min(w / spanW, (h * (isPortrait ? 0.62 : 0.86)) / spanH);
      var targetScale = isPortrait
        ? Math.max(baseScale * 1.48, Math.min(1.06, fitScale))
        : Math.max(baseScale * 1.02, Math.min(baseScale * 1.24, fitScale));
      if (camZoom <= 0) {
        camCx = targetX; camCy = targetY; camZoom = targetScale;
      } else {
        camCx += (targetX - camCx) * 0.14;
        camCy += (targetY - camCy) * 0.14;
        camZoom += (targetScale - camZoom) * 0.14;
      }

      if (ART && ART.drawBackdrop) {
        ART.drawBackdrop(ctx, w, h, "assets/bg_smash_sky.jpg", {
          parallaxX: (SW * 0.5 - camCx) * 0.08,
          parallaxY: (SH * 0.5 - camCy) * 0.05,
          tint: "rgba(6,4,18,0.14)", vignette: 0.42
        });
      } else {
        ctx.fillStyle = "#0e1026"; ctx.fillRect(0, 0, w, h);
      }

      var scale = camZoom;
      var screenY = isPortrait ? h * 0.45 : h * 0.52;
      var zoom = fx.getZoom();

      ctx.save();
      ctx.translate(w * 0.5, screenY);
      ctx.scale(zoom, zoom);
      fx.applyShake(ctx);
      ctx.scale(scale, scale);
      ctx.translate(-camCx, -camCy);

      // 3A 浮空黑曜石神殿石台
      var i;
      for (i = 0; i < PLATS.length; i++) {
        var pl = PLATS[i];
        if (ART && ART.drawPlatformSlab) {
          ART.drawPlatformSlab(ctx, pl.x, pl.y, pl.w, pl.h, { main: !!pl.main, soft: !!pl.soft, time: time });
        } else {
          ctx.fillStyle = "#312e81"; ctx.fillRect(pl.x, pl.y, pl.w, pl.h);
        }
      }

      // 弹跳加速符文阵
      for (i = 0; i < PADS.length; i++) {
        var pd = PADS[i], pGlow = 0.55 + 0.45 * Math.sin(time * 5 + i);
        ctx.save();
        ctx.fillStyle = "rgba(192, 132, 252," + (0.28 * pGlow) + ")";
        ctx.beginPath(); ctx.ellipse(pd.x, pd.y, pd.r, 6, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "#fde047"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(pd.x, pd.y, pd.r * 0.78, 4.5, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }

      fx.drawDecals(ctx);

      // 空投神器箱（实体精绘武器 + 天降金柱）
      for (i = 0; i < drops.length; i++) {
        var dr = drops[i];
        ctx.save();
        ctx.fillStyle = "rgba(253, 224, 71, 0.1)";
        ctx.fillRect(dr.x - 18, 0, 36, dr.y + 16);
        ctx.translate(dr.x, dr.y + Math.sin(time * 6 + i) * 3);
        ctx.fillStyle = "rgba(15, 10, 34, 0.88)";
        ctx.strokeStyle = dr.spec.color; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(0, 0, 22, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.rotate(-0.45);
        if (ART && ART.drawWeaponDetailed) ART.drawWeaponDetailed(ctx, dr.spec.artId, 34, "vip", 0.9, time);
        ctx.restore();
      }

      // 引力黑洞球
      for (i = 0; i < holes.length; i++) {
        var hl = holes[i], pr = 1 - hl.life / hl.max;
        ctx.save(); ctx.translate(hl.x, hl.y);
        ctx.fillStyle = "rgba(168, 85, 247, 0.28)";
        ctx.beginPath(); ctx.arc(0, 0, 48 + Math.sin(time * 24) * 5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#090414";
        ctx.beginPath(); ctx.arc(0, 0, 16 + pr * 10, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "#fde047"; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(0, 0, 24 + pr * 12, time * 8, time * 8 + 4.4); ctx.stroke();
        ctx.restore();
      }

      // 激光光束
      for (i = 0; i < beams.length; i++) {
        var bm = beams[i], ba = bm.life / bm.max;
        ctx.save(); ctx.lineCap = "round";
        ctx.globalCompositeOperation = "lighter";
        ctx.strokeStyle = bm.c; ctx.globalAlpha = ba * 0.35; ctx.lineWidth = 26 * ba;
        ctx.beginPath(); ctx.moveTo(bm.x1, bm.y1); ctx.lineTo(bm.x2, bm.y2); ctx.stroke();
        ctx.globalAlpha = ba * 0.9; ctx.lineWidth = 10 * ba; ctx.stroke();
        ctx.globalCompositeOperation = "source-over";
        ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 4 * ba; ctx.stroke();
        ctx.restore();
      }

      // 战士丝带刀光 + 角色本体
      for (i = 0; i < fighters.length; i++) {
        var f = fighters[i];
        if (f.stocks <= 0) continue;
        if (f.trail && ART && ART.drawRibbonTrail) {
          ART.drawRibbonTrail(ctx, f.trail, f.weapon ? f.weapon.color : (f.tier === "vip" ? "#a855f7" : "#38bdf8"), "#ffffff", 24);
        }
        if (f.respawnPlat > 0) {
          ctx.save();
          ctx.fillStyle = "rgba(253, 224, 71, 0.35)";
          ctx.beginPath(); ctx.ellipse(f.x, f.y + f.r + 4, 28, 6, 0, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
        }
        var mv = Math.min(1, Math.abs(f.vx) / 260);
        var pose = f.hurt > 0.04 ? "hurt" : (f.parryWin > 0 || f.blockT > 0 ? "parry" : (f.dashT > 0 ? "dash" : (f.swing > 0 ? (f.swingKind === "ult" ? "ult" : (f.swingKind === "heavy" ? "heavy" : "slash")) : (mv > 0.15 ? "run" : "idle"))));
        AR.drawHero(ctx, f.x, f.y, {
          radius: f.r, scale: 1.15, face: f.face, sideView: true, time: time, move: mv,
          pose: pose, swing: f.swing, swingKind: f.swingKind, hurt: f.hurt * 4.5,
          block: f.blockT > 0, parryWin: f.parryWin,
          tier: f.tier, color: f.color, cape: f.cape,
          weapon: f.weapon ? f.weapon.artId : (f.tier === "vip" ? "greatsword" : "katana"),
          weaponLen: f.weapon ? Math.min(72, f.weapon.reach) : 54,
          charge: f.weapon ? 0.85 : 0.25, isPlayer: f.isPlayer, ultReady: f.ult >= 100
        });
        var npScale = Math.max(1, 0.92 / Math.max(0.4, scale));
        ctx.save();
        ctx.translate(f.x, f.y - 70);
        ctx.scale(npScale, npScale);
        AR.drawNameplate(ctx, 0, 0, {
          tier: f.tier, name: f.name, num: isPortrait && !f.isPlayer ? 0 : f.num, isPlayer: f.isPlayer, isHuman: online && f.isHuman, time: time
        });
        ctx.restore();
      }

      // 出界爆屏 KO 巨型能量光柱
      for (i = 0; i < koBlasts.length; i++) {
        var kb = koBlasts[i], ka = kb.life / kb.max;
        ctx.save(); ctx.globalCompositeOperation = "lighter";
        ctx.translate(kb.x, kb.y);
        var rot = kb.edge === "left" ? 0 : (kb.edge === "right" ? Math.PI : (kb.edge === "top" ? Math.PI * 0.5 : -Math.PI * 0.5));
        ctx.rotate(rot);
        ctx.fillStyle = kb.c; ctx.globalAlpha = ka * 0.42;
        ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(420, -110 * ka); ctx.lineTo(420, 110 * ka); ctx.lineTo(0, 10); ctx.closePath(); ctx.fill();
        ctx.fillStyle = "#ffffff"; ctx.globalAlpha = ka * 0.9;
        ctx.beginPath(); ctx.moveTo(0, -4); ctx.lineTo(360, -38 * ka); ctx.lineTo(360, 38 * ka); ctx.lineTo(0, 4); ctx.closePath(); ctx.fill();
        ctx.restore();
      }

      // 视野边缘方位气泡（角色飞出屏幕边界但尚未出局）
      for (i = 0; i < fighters.length; i++) {
        var of = fighters[i];
        if (of.stocks <= 0) continue;
        if (of.x < 12 || of.x > SW - 12 || of.y < 12 || of.y > SH - 12) {
          var bx = Math.max(36, Math.min(SW - 36, of.x));
          var by = Math.max(36, Math.min(SH - 36, of.y));
          ctx.save(); ctx.translate(bx, by);
          ctx.fillStyle = "rgba(10, 8, 26, 0.88)"; ctx.strokeStyle = pctColor(of.pct); ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(0, 0, 22, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.fillStyle = pctColor(of.pct); ctx.font = "900 11px -apple-system,sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
          ctx.fillText(Math.round(of.pct) + "%", 0, 0);
          ctx.restore();
        }
      }

      fx.drawWorld(ctx);
      ctx.restore();

      if (ART && ART.drawAmbientDust) ART.drawAmbientDust(ctx, w, h, time, "sky");
      fx.drawScreen(ctx, w, h);
    }

    function onNetState(msg) {
      if (!online || !msg || msg.pid === myPid) return;
      var rf = remotes[msg.pid];
      if (!rf) return;
      if (typeof msg.x === "number") rf.tx = msg.x;
      if (typeof msg.y === "number") rf.ty = msg.y;
      if (typeof msg.vx === "number") rf.vx = msg.vx;
      if (typeof msg.vy === "number") rf.vy = msg.vy;
      if (typeof msg.f === "number") rf.face = msg.f;
      if (typeof msg.pct === "number") rf.pct = msg.pct;
      if (typeof msg.stk === "number") rf.stocks = msg.stk;
      if (typeof msg.rg === "number") rf.ult = msg.rg;
      rf.blockT = msg.blk ? 0.15 : 0;
      rf.parryWin = msg.pr ? 0.15 : 0;
      rf.dashT = msg.dt ? 0.1 : 0;
      rf.respawnPlat = msg.rp ? 0.2 : 0;
      if (msg.wp) {
        if (!rf.weapon || rf.weapon.id !== msg.wp) rf.weapon = WEAPONS.filter(function (w) { return w.id === msg.wp; })[0] || null;
      } else rf.weapon = null;
    }

    function onNetEvent(msg) {
      if (!online || !msg) return;
      var rf = remotes[msg.pid];
      if (msg.ev === "atk" && rf) {
        if (typeof msg.f === "number") rf.face = msg.f;
        if (msg.wid && (!rf.weapon || rf.weapon.id !== msg.wid)) {
          rf.weapon = WEAPONS.filter(function (w) { return w.id === msg.wid; })[0] || null;
          if (rf.weapon) rf.ammo = rf.weapon.ammo;
        }
        attack(rf, msg.kind || "light", true);
      } else if (msg.ev === "drop_spawn") {
        spawnDrop({ did: msg.did, x: msg.x, wid: msg.wid });
      } else if (msg.ev === "drop_take") {
        for (var di = drops.length - 1; di >= 0; di--) {
          if (drops[di].did === msg.did) { drops.splice(di, 1); break; }
        }
        if (rf) {
          rf.weapon = WEAPONS.filter(function (w) { return w.id === msg.wid; })[0] || null;
          if (rf.weapon) rf.ammo = rf.weapon.ammo;
        }
      } else if (msg.ev === "hit" && msg.target === myPid && player && player.stocks > 0 && playing) {
        if (player.invul > 0 || player.dashT > 0.04) return;
        if (!msg.isUlt && player.parryWin > 0) {
          AR.SFX.parry(); fx.hitStop(0.08); fx.shake(9);
          fx.parryFlash(player.x, player.y - 8, "#fde047");
          fx.popText(player.x, player.y - 48, "✨ 盾反弹开!", "#fde047", 1.25);
          player.ult = Math.min(100, player.ult + 24);
          AR.MP.sendEvent("parried", { by: myPid, attacker: msg.pid });
          return;
        }
        if (!msg.isUlt && player.blockT > 0 && !msg.axe) {
          AR.SFX.parry(); fx.spark(player.x, player.y, "#67e8f9", 10, 220, 3.5);
          fx.popText(player.x, player.y - 40, "🛡️ 格挡", "#67e8f9", 0.95);
          player.vx = (Number(msg.af) || 1) * 150;
          return;
        }
        var dmg = Math.max(1, Math.min(80, Number(msg.dmg) || 15));
        var kb = Math.max(0.5, Math.min(2.2, Number(msg.kb) || 1));
        player.pct = Math.min(350, player.pct + dmg);
        player.hurt = 0.22; player.lastHitBy = rf || null;
        player.ult = Math.min(100, player.ult + 10);
        var launch = (265 + player.pct * 5.25) * kb;
        var dir = player.x >= (Number(msg.ax) || 0) ? 1 : -1;
        player.vx = dir * launch * 0.88;
        player.vy = -launch * 0.56 - 110;
        var big = player.pct >= 90 || msg.isUlt || kb >= 1.4;
        if (big) { AR.SFX.crit(); fx.hitStop(0.065); fx.shake(11); fx.zoomPunch(0.055); fx.speedLines(0.7, "#fb7185"); }
        else { AR.SFX.hit(); fx.shake(4.5); }
        fx.spark(player.x, player.y, big ? "#fde047" : "#fb7185", big ? 16 : 9, 300, 3.8);
        fx.popText(player.x, player.y - 42, "+" + dmg + "%", pctColor(player.pct), big ? 1.25 : 0.98);
        AR.MP.sendEvent("damaged", { target: myPid, by: msg.pid, dmg: dmg, pct: Math.round(player.pct), big: big ? 1 : 0 });
      } else if (msg.ev === "parried" && msg.attacker === myPid && player) {
        AR.SFX.parry(); fx.shake(8);
        player.vx = -player.face * 440; player.vy = -210;
        fx.popText(player.x, player.y - 48, "被盾反弹飞!", "#fca5a5", 1.2);
      } else if (msg.ev === "damaged" && rf && msg.target === rf.pid) {
        rf.pct = Number(msg.pct) || rf.pct;
        rf.hurt = 0.2;
        if (msg.big) { AR.SFX.crit(); fx.hitStop(0.05); fx.shake(9); } else AR.SFX.hit();
        fx.spark(rf.x, rf.y, msg.big ? "#fde047" : "#fb7185", 14, 280, 3.6);
        fx.popText(rf.x, rf.y - 42, "+" + msg.dmg + "%", pctColor(rf.pct), msg.big ? 1.25 : 0.98);
      } else if (msg.ev === "ringout" && rf && msg.victim === rf.pid) {
        rf.stocks = Math.max(0, Number(msg.stocks) || 0);
        AR.SFX.ko(); fx.shake(14); fx.flash("#fde047", 0.25); fx.speedLines(0.8, "#a855f7");
        koBlasts.push({ edge: msg.edge || "right", x: Math.max(0, Math.min(SW, msg.x || rf.x)), y: Math.max(0, Math.min(SH, msg.y || rf.y)), life: 0.45, max: 0.45, c: rf.color || "#fde047" });
        if (msg.killer === myPid) { koCount++; AR.SFX.streak(koCount); fx.killFeed(player.name, rf.name, "💥"); }
      }
    }

    function onNetMatchEnd(msg) {
      if (!online || ended) return;
      ended = true; playing = false;
      var iWon = msg && msg.winnerPid === myPid;
      if (iWon) AR.SFX.win(); else AR.SFX.ko();
      var winObj = (msg && msg.room && msg.room.players || []).filter(function (p) { return p.pid === msg.winnerPid; })[0];
      AR.STATS.recordRun("smash", { win: iWon, kills: koCount, combo: fx.getCombo().maxCombo });
      host.showResult({
        online: true, win: iWon,
        badge: iWon ? "🏆 真人神殿霸主" : "💀 出局落海",
        title: iWon ? "将真人对手轰入云海！" : ((winObj ? winObj.name : "对手") + " 制霸神殿！"),
        note: msg && msg.reason === "opponent_left" ? "对手已离场，直接判胜" : ("真人击飞 KO " + koCount + " 次 · 最高连击 " + fx.getCombo().maxCombo),
        stats: [["真人 KO", koCount], ["剩余生命", player ? player.stocks : 0], ["用时", Math.round(time) + "s"]]
      });
    }

    return {
      title: "浮空神殿 · 真人物理击飞",
      desc: "2~4 位真人同台击飞 · 抢空投神器 · 百分比越高飞越远 + 精准盾反",
      keysHint: "AD 移动 · W 二段跳 · S 穿板 · J 攻击 · K 重击/盾反 · Space 空中回场冲刺 · Q 奥义",
      touchLabels: { atk: "攻击", alt: "盾反", dash: "回场", ult: "冲击" },
      modeToggleLabel: function () { return mode4p ? "切回 1v1 单挑" : "🔥 切 4 人乱斗"; },
      toggleMode: function () { mode4p = !mode4p; if (!online) initArena(playing); },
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
        var aliveN = fighters.filter(function (x) { return x.stocks > 0; }).length;
        return {
          mode: "smash", online: online, playing: playing, mode4p: mode4p, stocks: player ? player.stocks : 0,
          pct: player ? Math.round(player.pct) : 0, koCount: koCount,
          weapon: player && player.weapon ? player.weapon.id : "none",
          aliveCount: aliveN, time: Math.round(time * 10) / 10
        };
      }
    };
  };
})();
