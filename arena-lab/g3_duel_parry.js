(function () {
  'use strict';
  var AR = window.ARENA = window.ARENA || {};
  AR.GAMES = AR.GAMES || {};

  var VW = 1040, VH = 585, FLOOR = 472, SC = 1.5, BODY = 22 * SC, BY = FLOOR - BODY;
  var BG = 'assets/bg_duel_temple.jpg', LAST = 10;

  // 招式数组：[伤害, 削架势, 前摇, 判定, 收招, 是否重斩]
  var WEAPONS = {
    katana: { id: 'katana', icon: '🗡️', label: '暗月太刀', len: 50, reach: 128, spd: 1, parry: 0.28, dashCd: 1.1, crit: 0.12,
      chain: [[11, 7, 0.08, 0.11, 0.2], [12, 8, 0.07, 0.11, 0.2], [21, 14, 0.13, 0.13, 0.32, 1]], heavy: [26, 18, 0.24, 0.14, 0.36, 1], glow: '#a78bfa', core: '#f5f3ff' },
    greatsword: { id: 'greatsword', icon: '🔥', label: '紫金巨剑', len: 60, reach: 152, spd: 0.86, parry: 0.2, dashCd: 1.25, crit: 0.1, armor: true,
      chain: [[20, 11, 0.2, 0.14, 0.32], [36, 40, 0.28, 0.16, 0.42, 1]], heavy: [42, 46, 0.38, 0.17, 0.46, 1], glow: '#f97316', core: '#fef3c7' },
    dual: { id: 'dual', icon: '⚡', label: '疾风双匕', len: 34, reach: 106, spd: 1.2, parry: 0.2, dashCd: 0.66, crit: 0.32,
      chain: [[7, 5, 0.05, 0.08, 0.12], [7, 5, 0.04, 0.08, 0.12], [8, 6, 0.04, 0.08, 0.13], [16, 12, 0.08, 0.11, 0.26, 1]], heavy: [19, 14, 0.17, 0.12, 0.28, 1], glow: '#22d3ee', core: '#ecfeff' },
    hammer: { id: 'hammer', icon: '🔨', label: '雷神战锤', len: 52, reach: 134, spd: 0.88, parry: 0.2, dashCd: 1.25, crit: 0.08, stunMul: 1.6,
      chain: [[16, 19, 0.19, 0.13, 0.32], [28, 32, 0.27, 0.15, 0.42, 1]], heavy: [34, 40, 0.36, 0.16, 0.46, 1], glow: '#facc15', core: '#fffbeb' }
  };
  var WLIST = ['katana', 'greatsword', 'dual', 'hammer'];

  // lw / hw：轻击、重斩前摇；gap：出手间隔
  var FOES = [
    { w: 'katana', style: '初心剑客', heavy: 0.15, parry: 0.06, dodge: 0.05, lw: 0.56, hw: 0.95, gap: 1.3 },
    { w: 'dual', style: '疾风游侠', heavy: 0.15, parry: 0.08, dodge: 0.18, lw: 0.5, hw: 0.9, gap: 1.1 },
    { w: 'hammer', style: '莽撞力士', heavy: 0.42, parry: 0.05, dodge: 0.03, lw: 0.58, hw: 0.92, gap: 1.2 },
    { w: 'katana', style: '静水剑师', heavy: 0.22, parry: 0.22, dodge: 0.08, lw: 0.47, hw: 0.85, gap: 1.05 },
    { w: 'greatsword', style: '霸体重剑', heavy: 0.42, parry: 0.1, dodge: 0.03, lw: 0.52, hw: 0.84, gap: 1.0 },
    { w: 'dual', style: '影舞刺客', heavy: 0.2, parry: 0.14, dodge: 0.26, lw: 0.42, hw: 0.8, gap: 0.85 },
    { w: 'hammer', style: '雷霆统领', heavy: 0.45, parry: 0.14, dodge: 0.06, lw: 0.48, hw: 0.78, gap: 0.9 },
    { w: 'katana', style: '无明剑圣', heavy: 0.28, parry: 0.3, dodge: 0.12, lw: 0.4, hw: 0.74, gap: 0.8 },
    { w: 'greatsword', style: '创世帝王', heavy: 0.4, parry: 0.24, dodge: 0.08, lw: 0.42, hw: 0.72, gap: 0.75, boss: ['局长.ailgns', 8, '#f97316', '#7c2d12'] },
    { w: 'katana', style: '创世帝王', heavy: 0.34, parry: 0.32, dodge: 0.14, lw: 0.37, hw: 0.68, gap: 0.62, boss: ['发财.ailgns', 1, '#fbbf24', '#7e22ce'] }
  ];

  var PERKS = [
    { key: 'blade', icon: '🗡️', tag: '剑意', rarity: 'rare', name: '断罪剑意', desc: '所有斩击伤害 +18%' },
    { key: 'mirror', icon: '🌕', tag: '弹反', rarity: 'epic', name: '明镜止水', desc: '完美弹反窗 +0.05 秒，弹反架势伤害 +8%' },
    { key: 'blood', icon: '🩸', tag: '回春', rarity: 'epic', name: '血月回春', desc: '斩击吸血 6%，弹反额外回血 6 点' },
    { key: 'crush', icon: '⛰️', tag: '破势', rarity: 'rare', name: '崩山破势', desc: '斩击削架势 +30%' },
    { key: 'step', icon: '💨', tag: '身法', rarity: 'rare', name: '疾影无痕', desc: '闪避冷却 -25%，闪开攻击后 1.5 秒伤害 +40%' },
    { key: 'body', icon: '🛡️', tag: '金身', rarity: 'rare', name: '不动金身', desc: '生命上限 +30，受到伤害 -8%' },
    { key: 'fury', icon: '🔥', tag: '奥义', rarity: 'epic', name: '狂怒真传', desc: '怒气获取 +35%，奥义伤害 +30%' },
    { key: 'reaper', icon: '⚡', tag: '处决', rarity: 'legend', name: '处决之道', desc: '斩杀线 +10%，处决后回血 25 点' }
  ];

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function esc(s) {
    return String(s === undefined || s === null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function bossProfile(b) {
    var base = AR.pickBotProfile(b[1], 'genesis') || {}, pad = ('000' + b[1]).slice(-4), num = pad;
    if (typeof base.num === 'number') num = b[1];
    else if (String(base.num || '').charAt(0) === '#') num = '#' + pad;
    var bare = base.name && String(base.name).indexOf('.ailgns') < 0;
    return { name: bare ? b[0].replace('.ailgns', '') : b[0], tier: 'vip', num: num, color: b[2], cape: b[3] };
  }

  AR.GAMES.duel = function (host) {
    var ART = window.ARENA_ART, SFX = AR.SFX, fx = AR.createFX();
    var time = 0, phase = 'idle', phaseT = 0, demo = true, stage = 1, streak = 0, kills = 0, maxCombo = 0;
    var online = false, mpRoom = null, myPid = '', mpSpectator = false, mySlot = 0;
    var remoteX = 700, myWins = 0, foeWins = 0, mpRound = 1;
    var parries = 0, execs = 0, slowT = 0, slowK = 0.35, camX = VW / 2, hudT = 0, hudLast = '', ultLast = null;
    var weaponId = 'katana', perks = {}, exec = null, recorded = false, P = null, E = null;
    var buf = { atk: 0, alt: 0, dash: 0, ult: 0 };
    var execTrail = ART.createRibbonTrail(18);

    function pk(k) { return perks[k] || 0; }

    function makeFighter(prof, wid, isPlayer, hp) {
      return { prof: prof || {}, w: WEAPONS[wid], isPlayer: isPlayer, x: isPlayer ? 340 : 700, face: isPlayer ? 1 : -1,
        hp: hp, maxHp: hp, trailHp: hp, trailDelay: 0, posture: 0, postDelay: 0, rage: 0, state: 'idle', t: 0, dur: 0, win: 0,
        atk: null, hitDone: false, step: 0, chainT: 0, queue: 0, mv: 0, kx: 0, inv: 0, dashCd: 0, dashDir: 1, altCd: 0,
        hurtFx: 0, boost: 0, beat: 0, pow: 1, ai: null, trail: ART.createRibbonTrail(18), lastSwing: 0, enraged: false };
    }

    function makeAI(cfg) {
      return { heavy: cfg.heavy, parry: cfg.parry, dodge: cfg.dodge, lw: cfg.lw, hw: cfg.hw, gap: cfg.gap, think: 0.8, drift: 0 };
    }

    function setupStage() {
      var cfg = FOES[stage - 1];
      E = makeFighter(cfg.boss ? bossProfile(cfg.boss) : AR.pickBotProfile(stage * 3 + 1), cfg.w, false, 150 + stage * 26 + (cfg.boss ? 70 : 0));
      E.pow = 0.74 + stage * 0.07;
      E.ai = makeAI(cfg);
      E.style = cfg.style;
      E.boss = !!cfg.boss;
      P.x = 340; P.face = 1; P.state = 'idle'; P.t = 0; P.atk = null; P.posture = 0; P.kx = 0; P.mv = 0;
      P.inv = 0; P.queue = 0; P.step = 0; P.dashCd = 0; P.altCd = 0;
      P.trail = ART.createRibbonTrail(18);
      buf.atk = buf.alt = buf.dash = buf.ult = 0;
      exec = null; slowT = 0; camX = VW / 2;
    }

    function resetRun(asPlay) {
      online = false; mpRoom = null; myPid = ''; mpSpectator = false; mySlot = 0;
      demo = !asPlay;
      stage = 1;
      streak = kills = maxCombo = parries = execs = 0;
      myWins = foeWins = 0; mpRound = 1;
      perks = {}; recorded = false; hudLast = ''; ultLast = null;
      P = makeFighter(host.getProfile(), weaponId, true, 200);
      setupStage();
      if (demo) {
        // 大厅预览：两尊武士静立满月古桥对峙，绝不一通乱打
        phase = 'preview';
        P.x = 380; P.face = 1; P.state = 'idle';
        E.x = 660; E.face = -1; E.state = 'idle';
        camX = VW / 2;
      }
    }

    function syncOnlineRoom(room, pid, startMatch) {
      online = true; demo = false; mpRoom = room; myPid = pid || myPid;
      var activeList = (room && room.players ? room.players : []).filter(function (p) { return !p.spectator; });
      var meRec = activeList.filter(function (p) { return p.pid === myPid; })[0];
      mpSpectator = !meRec;
      var p1 = meRec || activeList[0] || { pid: myPid, slot: 0, name: host.getProfile().name, tier: host.getProfile().tier, num: host.getProfile().num, color: host.getProfile().color, cape: host.getProfile().cape, weapon: weaponId, wins: 0 };
      var p2 = activeList.filter(function (p) { return p.pid !== p1.pid; })[0];
      mySlot = p1.slot >= 0 ? p1.slot : 0;
      mpRound = (room && room.round) || 1;
      myWins = p1.wins || 0;
      foeWins = p2 ? (p2.wins || 0) : 0;

      if (!P || startMatch || !E || (p2 && E.pid !== p2.pid) || (!p2 && E.pid)) {
        var wid1 = WEAPONS[p1.weapon] ? p1.weapon : weaponId;
        weaponId = wid1;
        P = makeFighter(p1, wid1, !mpSpectator, 240);
        P.pid = p1.pid; P.isHuman = true; P.pow = 1;
        P.x = mySlot === 0 ? 340 : 700; P.face = mySlot === 0 ? 1 : -1;

        var foeProf = p2 || { name: '等待真人对手…', tier: 'normal', num: 0, color: '#64748b', cape: '#1e293b', weapon: 'katana' };
        var wid2 = WEAPONS[foeProf.weapon] ? foeProf.weapon : 'katana';
        E = makeFighter(foeProf, wid2, false, 240);
        E.pid = p2 ? p2.pid : ''; E.isHuman = !!p2; E.isRemote = !!p2; E.pow = 1;
        E.x = mySlot === 0 ? 700 : 340; E.face = mySlot === 0 ? -1 : 1;
        remoteX = E.x;
        exec = null; slowT = 0; camX = VW / 2;
        buf.atk = buf.alt = buf.dash = buf.ult = 0;
      } else {
        P.prof = p1;
        if (p2) {
          E.prof = p2; E.isHuman = true; E.isRemote = true;
          if (WEAPONS[p2.weapon]) E.w = WEAPONS[p2.weapon];
        }
      }

      if (startMatch) {
        fx.reset();
        host.hideOverlays();
        phase = 'fight';
        recorded = false;
        setWeaponBar();
        fx.banner('⚔️ 第 ' + mpRound + ' 局 · 真人对决！', P.prof.name + ' VS ' + E.prof.name, '#fde047');
      } else if (room && (room.phase === 'waiting' || room.phase === 'countdown')) {
        phase = 'wait';
        setWeaponBar();
      }
      hudLast = '';
      syncHud(1);
    }

    function beginStage() {
      phase = 'intro'; phaseT = 1.15;
      fx.banner((E.boss ? '👑 终局试炼 · 第 ' : '第 ') + stage + ' 关', E.style + ' · ' + AR.formatBadge(E.prof), E.boss ? '#fbbf24' : '#c4b5fd');
      if (E.boss) { fx.shake(8); SFX.boom(); }
    }

    function setWeaponBar() {
      if (demo) { host.setWeaponBar(null); return; }
      host.setWeaponBar(WLIST.map(function (id) {
        return { id: id, icon: WEAPONS[id].icon, label: WEAPONS[id].label };
      }), weaponId, function (id) {
        if (!WEAPONS[id] || id === weaponId || exec) return;
        weaponId = id;
        P.w = WEAPONS[id];
        P.step = 0;
        if (P.state === 'wind' || P.state === 'act' || P.state === 'rec') toIdle(P);
        fx.ring(P.x, BY, 12, 84, P.w.glow, 0.35);
        fx.popText(P.x, BY - 110, P.w.icon + ' ' + P.w.label, P.w.glow, 1.1);
        SFX.merge();
        if (online && AR.MP && AR.MP.isConnected()) {
          AR.MP.sendProfile(host.getProfile(), id);
          AR.MP.sendEvent('weapon', { w: id });
        }
        setWeaponBar();
      });
    }

    // ---------- 状态与动作 ----------
    function setState(f, s, dur) { f.state = s; f.t = 0; f.dur = dur || 0; }
    function toIdle(f) { setState(f, 'idle'); f.atk = null; f.lastSwing = 0; }
    function faceTo(f, foe) { if (Math.abs(foe.x - f.x) > 4) f.face = foe.x > f.x ? 1 : -1; }

    function startAttack(f, foe, step, heavy) {
      var m = heavy ? f.w.heavy : f.w.chain[step];
      f.atk = { kind: m[5] ? 'heavy' : 'slash', dmg: m[0], post: m[1], wind: m[2], act: m[3], rec: m[4],
        reach: f.w.reach + (heavy ? 16 : 0), step: step, peril: false, seen: false };
      if (f.ai) {
        var rush = f.enraged ? 0.84 : 1;
        f.atk.wind = (heavy ? f.ai.hw : (step ? f.ai.lw * 0.74 : f.ai.lw)) * rush;
        f.atk.rec += 0.12;
        f.atk.post *= 0.7;
        f.atk.peril = !!heavy;
        if (heavy && !f.isPlayer) {
          fx.popText(f.x, BY - 128, '危！', '#ef4444', 2);
          fx.ring(f.x, BY, 110, 24, '#c026d3', 0.45);
        }
      }
      faceTo(f, foe);
      f.step = step; f.hitDone = false; f.lastSwing = 0;
      setState(f, 'wind');
      if (online && f === P && !mpSpectator && AR.MP) {
        AR.MP.sendEvent('atk', { step: step, heavy: heavy ? 1 : 0, w: f.w.id, x: Math.round(f.x), f: f.face });
      }
    }

    function startUlt(f, foe) {
      f.rage = 0;
      f.atk = { kind: 'ult', dmg: 58 * (1 + 0.3 * pk('fury')), post: 34, wind: 0.2, act: 0.2, rec: 0.32, reach: 330, step: 0, peril: true, seen: true };
      faceTo(f, foe);
      f.hitDone = false; f.lastSwing = 0; f.inv = 0.6;
      setState(f, 'wind');
      fx.speedLines(0.55, '#c084fc');
      fx.ring(f.x, BY, 100, 10, '#e879f9', 0.25);
      fx.popText(f.x, BY - 120, '奥义 · 月影瞬斩', '#e879f9', 1.4);
      SFX.laser();
      if (online && f === P && !mpSpectator && AR.MP) {
        AR.MP.sendEvent('ult', { x: Math.round(f.x), f: f.face, w: f.w.id });
      }
    }

    function startDash(f, dir) {
      f.dashDir = dir;
      f.dashCd = f.w.dashCd * (f.isPlayer ? Math.pow(0.75, pk('step')) : 1);
      f.dashMax = f.dashCd;
      f.inv = 0.25; f.atk = null;
      setState(f, 'dash', 0.2);
      fx.spark(f.x, FLOOR - 4, '#cbd5e1', 6, 120, 2);
      SFX.dash();
      if (online && f === P && !mpSpectator && AR.MP) {
        AR.MP.sendEvent('dash', { dir: dir, x: Math.round(f.x) });
      }
    }

    function startParry(f, foe, win) {
      faceTo(f, foe);
      f.win = win; f.atk = null;
      setState(f, 'parry');
      if (online && f === P && !mpSpectator && AR.MP) {
        AR.MP.sendEvent('parry', { win: Number(win.toFixed(2)), x: Math.round(f.x), f: f.face });
      }
    }

    function gainRage(f, n) { f.rage = clamp(f.rage + n * (f.isPlayer ? 1 + 0.35 * pk('fury') : 1), 0, 100); }
    function heal(f, n) { f.hp = Math.min(f.maxHp, f.hp + n); if (f.trailHp < f.hp) f.trailHp = f.hp; }

    function addPosture(f, n) {
      if (f.state === 'stun' || f.state === 'ko') return;
      f.posture = Math.min(100, f.posture + n);
      f.postDelay = 1.3;
      if (f.posture < 100) return;
      f.atk = null; f.queue = 0;
      setState(f, 'stun', f.isPlayer ? 1.3 : 2.3);
      fx.ring(f.x, BY, 16, 150, '#fbbf24', 0.5);
      fx.spark(f.x, BY - 20, '#fde047', 24, 340, 3);
      fx.addDecal(f.x, FLOOR + 8, 62, 'crack', rnd(0, 6), '#fbbf24', 0.28);
      fx.shake(9); fx.hitStop(0.09);
      SFX.boom();
      if (f.isPlayer) fx.popText(f.x, BY - 118, '架势崩溃！', '#f87171', 1.5);
    }

    function applyDamage(d, dmg) {
      d.hp = Math.max(0, d.hp - dmg);
      d.trailDelay = 0.45;
      d.hurtFx = 1;
      if (d.boss && !d.enraged && d.hp > 0 && d.hp < d.maxHp * 0.5) {
        d.enraged = true;
        fx.banner('帝王之怒', '出招加快，看准红光再弹反', '#ef4444');
        fx.ring(d.x, BY, 20, 220, '#ef4444', 0.6);
      }
      if (d.hp <= 0) knockOut(d);
    }

    function knockOut(d) {
      if (phase !== 'fight') return;
      d.atk = null; d.queue = 0;
      setState(d, 'ko');
      phase = 'ko'; phaseT = 1.7; slowT = 0.7; slowK = 0.28;
      fx.flash('#ffffff', 0.4); fx.shake(14); fx.zoomPunch(0.08);
      fx.addDecal(d.x, FLOOR + 8, 74, 'scorch', 0, '#7c3aed', 0.28);
      SFX.ko();
      if (online) {
        if (d === P && AR.MP && !mpSpectator) {
          AR.MP.sendEvent('ko', { victim: myPid, killer: E.pid });
        }
        return;
      }
      if (!d.isPlayer) {
        kills++; streak++;
        fx.killFeed(P.prof.name, E.prof.name, P.w.icon);
        SFX.streak(streak);
      }
    }

    // ---------- 命中结算 ----------
    function perfectParry(a, d) {
      var mx = (a.x + d.x) / 2, my = BY - 18;
      fx.parryFlash(mx, my, '#fde047');
      fx.spark(mx, my, '#fef08a', 22, 420, 3);
      fx.ring(mx, my, 8, 96, '#fde047', 0.3);
      SFX.parry();
      fx.hitStop(0.11); fx.zoomPunch(0.06); fx.shake(6);
      slowT = 0.22; slowK = 0.35;
      a.queue = 0; a.atk = null; a.kx = -a.face * 230;
      setState(a, 'hurt', 0.55);
      d.altCd = 0; d.inv = 0.12;
      toIdle(d);
      if (d.isPlayer) {
        parries++;
        gainRage(d, 22);
        heal(d, 5 + 6 * pk('blood'));
        fx.popText(mx, my - 78, '✨ 完美弹反', '#fde047', 1.5);
        addPosture(a, 38 + 8 * pk('mirror'));
      } else {
        fx.popText(mx, my - 78, '被弹开', '#fca5a5', 1.1);
        addPosture(a, 20);
        if (d.ai) d.ai.think = 0.12;
      }
    }

    function resolveHit(a, d) {
      if (phase !== 'fight') return;
      // 真人 1v1 联机：本地攻击命中远端真人时发送 hit 事件，由受击方结合本地实时弹反/闪避窗裁决！
      if (online && a === P && d === E && E.isRemote && AR.MP) {
        var kN = a.atk;
        var heavyN = kN.kind !== 'slash';
        var critN = Math.random() < a.w.crit;
        var dmgN = Math.round(kN.dmg * (critN ? 1.55 : 1) * (d.state === 'stun' ? (a.w.stunMul || 1.25) : 1));
        AR.MP.sendEvent('hit', {
          target: E.pid, dmg: dmgN, post: Math.round(kN.post),
          heavy: heavyN ? 1 : 0, kind: kN.kind, peril: kN.peril ? 1 : 0,
          crit: critN ? 1 : 0, af: a.face, w: a.w.id
        });
        return;
      }
      if (online && a === E) return;
      var k = a.atk, mx = (a.x + d.x) / 2, my = BY - 14, heavy = k.kind !== 'slash';
      if (d.inv > 0) {
        fx.popText(d.x, BY - 100, '闪避', '#67e8f9', 1.1);
        if (d.isPlayer) { gainRage(d, 10); if (pk('step')) d.boost = 1.5; }
        return;
      }
      var facing = (a.x - d.x) * d.face >= 0, guard = d.state === 'parry' || d.state === 'block';
      if (facing && d.state === 'parry' && d.t <= d.win && k.kind !== 'ult') { perfectParry(a, d); return; }
      var dmg = k.dmg * a.pow * rnd(0.93, 1.07), post = k.post;
      if (a.isPlayer) {
        dmg *= 1 + 0.18 * pk('blade');
        post *= 1 + 0.3 * pk('crush');
        if (a.boost > 0) dmg *= 1.4;
      }
      if (d.isPlayer) dmg *= Math.pow(0.92, pk('body'));
      if (d.state === 'stun') dmg *= a.w.stunMul || 1.25;
      if (facing && guard && !k.peril) {
        fx.spark(mx, my, '#93c5fd', 9, 240, 2);
        fx.popText(d.x, BY - 98, '格挡', '#93c5fd', 0.95);
        SFX.hit(); fx.hitStop(0.03);
        d.kx = a.face * 150;
        applyDamage(d, dmg * 0.18);
        addPosture(d, post * 1.2);
        return;
      }
      var crit = Math.random() < a.w.crit;
      if (crit) dmg *= 1.6;
      if (guard && k.peril) fx.popText(d.x, BY - 126, '破防！', '#f43f5e', 1.5);
      var armored = d.state === 'wind' && d.atk && (d.w.armor || d.atk.peril) && k.kind !== 'ult';
      if (armored) dmg *= 0.75;
      fx.slashArc(d.x, my, 62, a.face > 0 ? 0 : Math.PI, 1.9, a.w.glow, heavy ? 9 : 5);
      fx.spark(d.x, my, crit ? '#fde047' : a.w.glow, heavy ? 20 : 11, heavy ? 380 : 270, 3);
      fx.popText(d.x + rnd(-14, 14), BY - 82, (crit ? '暴击 ' : '') + Math.round(dmg), crit ? '#fde047' : (d.isPlayer ? '#fca5a5' : '#ffffff'), heavy || crit ? 1.35 : 1);
      fx.hitStop(heavy ? 0.075 : 0.035);
      fx.shake(heavy ? 8 : 3);
      if (heavy) fx.addDecal(d.x, FLOOR + rnd(4, 14), 48, a.w.id === 'hammer' ? 'crack' : 'slash', rnd(-0.4, 0.4), a.w.glow, 0.28);
      if (crit) SFX.crit(); else if (heavy) SFX.heavy(); else SFX.hit();
      if (a.isPlayer) {
        fx.addCombo(1);
        maxCombo = Math.max(maxCombo, fx.getCombo().maxCombo || 0);
        gainRage(a, heavy ? 10 : 6);
        if (pk('blood')) heal(a, dmg * 0.06 * pk('blood'));
      } else {
        fx.resetCombo();
        fx.flash('#ef4444', 0.14);
        gainRage(d, 5);
      }
      if (!armored && d.state !== 'stun') {
        d.beat++; d.atk = null; d.queue = 0;
        d.kx = a.face * (heavy ? 330 : 150);
        setState(d, 'hurt', heavy ? 0.4 : 0.25);
      }
      applyDamage(d, dmg);
      if (d.hp > 0) addPosture(d, post);
    }

    // ---------- 绝杀处决 ----------
    function tryExecute(range) {
      if (E.state !== 'stun' || phase !== 'fight' || Math.abs(E.x - P.x) > range) return false;
      var dir = E.x >= P.x ? 1 : -1, to = E.x + dir * 135;
      if (to < 50 || to > VW - 50) { E.x = clamp(E.x, 190, VW - 190); to = E.x + dir * 135; }
      P.face = dir; P.atk = null; P.inv = 1.4;
      setState(P, 'exec');
      exec = { t: 0, from: P.x, to: to, dir: dir, cut: false, hit: false };
      fx.speedLines(0.8, '#fbbf24');
      fx.ring(P.x, BY, 120, 8, '#fbbf24', 0.28);
      execs++;
      if (online && AR.MP && !mpSpectator) {
        AR.MP.sendEvent('exec', { target: E.pid, from: Math.round(P.x), to: Math.round(to), dir: dir });
      }
      return true;
    }

    function stepExec(dt) {
      exec.t += dt;
      if (!exec.cut && exec.t >= 0.3) {
        exec.cut = true;
        P.x = exec.to;
        execTrail = ART.createRibbonTrail(18);
        for (var i = 0; i < 18; i++) {
          var u = i / 17, x = exec.from - exec.dir * 130 + (exec.to - exec.from + exec.dir * 260) * u;
          ART.pushRibbonPoint(execTrail, x, BY - 14 - Math.sin(u * Math.PI) * 24, 0.75);
        }
        SFX.exec();
        fx.flash('#f5d0fe', 0.5); fx.zoomPunch(0.08);
      }
      if (!exec.hit && exec.t >= 0.62) {
        exec.hit = true;
        var line = 0.48 + 0.1 * pk('reaper'), kill = E.hp <= E.maxHp * line;
        var dmg = kill ? E.hp : Math.min(E.hp, (E.maxHp * 0.34 + 24) * (P.w.stunMul || 1));
        fx.slashArc(E.x, BY - 14, 120, exec.dir > 0 ? 0 : Math.PI, 2.6, '#e879f9', 14);
        fx.spark(E.x, BY - 18, '#fbbf24', 34, 520, 4);
        fx.ring(E.x, BY, 20, 230, '#c026d3', 0.55);
        fx.addDecal(E.x, FLOOR + 10, 130, 'slash', 0, '#c084fc', 0.28);
        fx.addDecal(E.x, FLOOR + 10, 80, 'crack', rnd(0, 6), '#fbbf24', 0.28);
        fx.popText(E.x, BY - 118, (kill ? '绝杀 ' : '处决 ') + Math.round(dmg), '#fbbf24', 2);
        fx.shake(16); fx.hitStop(0.12);
        fx.addCombo(5);
        maxCombo = Math.max(maxCombo, fx.getCombo().maxCombo || 0);
        E.posture = 0; E.kx = -exec.dir * 90;
        setState(E, 'hurt', 0.7);
        if (pk('reaper')) heal(P, 25 * pk('reaper'));
        if (online && AR.MP && !mpSpectator) {
          AR.MP.sendEvent('hit', {
            target: E.pid, dmg: Math.round(dmg), post: 0,
            heavy: 1, kind: 'ult', peril: 1, crit: 1, af: exec.dir, w: P.w.id, forceExec: 1
          });
        } else {
          applyDamage(E, dmg);
        }
      }
      if (exec.t >= 1) { exec = null; toIdle(P); }
    }

    // ---------- 控制 ----------
    function readInput(dt) {
      var inp = host.input, k;
      for (k in buf) buf[k] = Math.max(0, buf[k] - dt);
      if (demo || !inp) return;
      if (inp.consume('atk')) buf.atk = 0.24;
      if (inp.consume('alt')) buf.alt = 0.12;
      if (inp.consume('dash')) buf.dash = 0.18;
      if (inp.consume('jump')) buf.dash = 0.18;
      if (inp.consume('ult')) buf.ult = 0.22;
    }

    function controlPlayer(f, foe) {
      var mv = host.input.getMove().x || 0, s = f.state, free = s === 'idle';
      f.mv = free ? clamp(mv, -1, 1) : 0;
      if (s === 'stun' || s === 'hurt' || s === 'exec' || s === 'ko') return;
      if ((buf.atk > 0 && tryExecute(240)) || (buf.ult > 0 && tryExecute(380))) { buf.atk = buf.ult = 0; return; }
      var soft = free || s === 'rec' || s === 'block' || (s === 'wind' && f.atk.kind !== 'ult');
      if (buf.alt > 0 && soft && f.altCd <= 0) {
        buf.alt = 0; f.altCd = 0.42;
        startParry(f, foe, f.w.parry + 0.05 * pk('mirror'));
        return;
      }
      if (buf.dash > 0 && soft && f.dashCd <= 0) {
        buf.dash = 0;
        startDash(f, Math.abs(mv) > 0.2 ? (mv > 0 ? 1 : -1) : -f.face);
        return;
      }
      if (buf.ult > 0 && f.rage >= 100 && (free || s === 'rec' || s === 'block')) { buf.ult = 0; startUlt(f, foe); return; }
      if (buf.atk > 0 && (free || (s === 'rec' && f.t > f.atk.rec * 0.3))) {
        var go = s === 'rec' || f.chainT > 0;
        buf.atk = 0;
        startAttack(f, foe, go ? (f.step + 1) % f.w.chain.length : 0, host.input.isDown('down'));
      }
    }

    function controlAI(f, foe, dt) {
      var c = f.ai, dist = Math.abs(foe.x - f.x), dir = foe.x > f.x ? 1 : -1;
      c.think -= dt;
      f.mv = 0;
      if (f.state === 'rec' && f.queue > 0 && f.t > f.atk.rec * 0.45) {
        f.queue--;
        startAttack(f, foe, (f.step + 1) % f.w.chain.length, false);
        return;
      }
      if (f.state !== 'idle') return;
      if (f.isPlayer && tryExecute(240)) return;
      var a = foe.atk;
      if (a && !a.seen && foe.state === 'wind' && dist < a.reach + 50) {
        a.seen = true;
        var r = Math.random(), p = c.parry + (f.beat >= 3 ? 0.4 : 0);
        if (r < p) {
          f.beat = 0;
          if (a.peril || Math.random() < 0.5) startParry(f, foe, a.wind + 0.22);
          else { faceTo(f, foe); setState(f, 'block', a.wind + 0.35); }
          return;
        }
        if (r < p + c.dodge && f.dashCd <= 0) { f.beat = 0; startDash(f, f.x < 130 || f.x > VW - 130 ? dir : -dir); return; }
      }
      var want = f.w.reach * 0.88;
      if (dist > want) { f.mv = dir * (dist > 260 ? 1 : 0.72); return; }
      if (c.think <= 0 || foe.state === 'stun') {
        var heavy = foe.state === 'stun' || Math.random() < c.heavy;
        f.queue = heavy ? 0 : Math.floor(Math.random() * f.w.chain.length);
        c.think = c.gap * rnd(0.7, 1.35) * (f.enraged ? 0.75 : 1);
        c.drift = Math.random() < 0.55 ? -0.45 : 0;
        startAttack(f, foe, 0, heavy);
      } else f.mv = dir * c.drift;
    }

    // ---------- 单人推进 ----------
    function swingOf(f) {
      if (!f.atk) return 0;
      if (f.state === 'act') return clamp(f.t / f.atk.act, 0, 1);
      return f.state === 'rec' ? 1 : 0;
    }

    function pushTip(f, u) {
      var up = f.atk && f.atk.kind === 'slash' && f.atk.step % 2 === 1;
      var a = up ? 1 - 2.9 * u : -2.3 + 3.2 * u, r = f.w.len * SC + 24;
      ART.pushRibbonPoint(f.trail, f.x + f.face * Math.cos(a) * r, BY - 12 + Math.sin(a) * r, 0.22);
    }

    function stepFighter(f, foe, dt) {
      var k = f.atk, i, s;
      f.t += dt;
      f.dashCd = Math.max(0, f.dashCd - dt);
      f.altCd = Math.max(0, f.altCd - dt);
      f.inv = Math.max(0, f.inv - dt);
      f.boost = Math.max(0, f.boost - dt);
      f.chainT = Math.max(0, f.chainT - dt);
      f.hurtFx = Math.max(0, f.hurtFx - dt * 4.5);
      if (f.postDelay > 0) f.postDelay -= dt;
      else if (f.state !== 'stun') f.posture = Math.max(0, f.posture - dt * (f.state === 'block' ? 15 : 9));
      f.x += f.kx * dt;
      f.kx *= Math.pow(0.002, dt);
      if (f.state === 'idle') {
        faceTo(f, foe);
        f.x += f.mv * 255 * f.w.spd * dt;
      } else if (f.state === 'wind' && f.t >= k.wind) {
        setState(f, 'act');
        f.kx = f.face * (k.kind === 'ult' ? 0 : (k.kind === 'heavy' ? 330 : 210));
        if (k.kind === 'heavy') SFX.heavy(); else SFX.slash();
      } else if (f.state === 'act') {
        if (k.kind === 'ult') f.x += f.face * 1250 * dt;
        if (!f.hitDone && f.t >= k.act * 0.35) {
          f.hitDone = true;
          var gap = (foe.x - f.x) * f.face;
          if (gap > (k.kind === 'ult' ? -170 : -34) && gap < k.reach + 18) resolveHit(f, foe);
        }
        if (f.state === 'act' && f.atk && f.t >= k.act) {
          s = 1;
          setState(f, 'rec');
        }
      } else if (f.state === 'rec' && f.t >= k.rec) {
        toIdle(f);
        f.chainT = 0.3;
      } else if (f.state === 'dash') {
        f.x += f.dashDir * 780 * dt;
        if (f.t >= f.dur) toIdle(f);
      } else if (f.state === 'parry' && f.t > f.win) {
        if (f.isPlayer && !f.ai && host.input.isDown('alt')) setState(f, 'block');
        else if (f.t > f.win + 0.12) toIdle(f);
      } else if (f.state === 'block') {
        if (f.isPlayer && !f.ai ? !host.input.isDown('alt') : f.t >= f.dur) toIdle(f);
      } else if (f.state === 'hurt' && f.t >= f.dur) {
        toIdle(f);
      } else if (f.state === 'stun' && f.t >= f.dur) {
        f.posture = 30;
        toIdle(f);
      }
      if (f.atk && (f.state === 'act' || s)) {
        var now = swingOf(f), from = f.lastSwing;
        for (i = 1; i <= 3; i++) pushTip(f, from + (now - from) * i / 3);
        f.lastSwing = now;
      }
      f.x = clamp(f.x, 50, VW - 50);
    }

    function separate() {
      if (P.state === 'dash' || E.state === 'dash' || (P.atk && P.atk.kind === 'ult')) return;
      var dx = E.x - P.x, d = Math.abs(dx), dir = dx >= 0 ? 1 : -1;
      if (d < 66) { P.x = clamp(P.x - dir * (66 - d) / 2, 50, VW - 50); E.x = clamp(P.x + dir * 66, 50, VW - 50); }
      else if (d > 560) { P.x += dir * (d - 560) / 2; E.x -= dir * (d - 560) / 2; }
    }

    function stepBars(f, dt) {
      if (f.trailDelay > 0) f.trailDelay -= dt;
      else f.trailHp += (f.hp - f.trailHp) * Math.min(1, dt * 3.4);
      ART.updateRibbonTrail(f.trail, dt);
    }

    // ---------- 流程 ----------
    function offerPerks() {
      phase = 'pick';
      SFX.levelup();
      var pool = PERKS.slice(), items = [], used = false;
      while (items.length < 3) {
        var p = pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
        items.push({ key: p.key, icon: p.icon, tag: p.tag, rarity: p.rarity, name: p.name + (pk(p.key) ? ' · ' + (pk(p.key) + 1) + ' 重' : ''), desc: p.desc });
      }
      host.showPick({
        title: '第 ' + stage + ' 关守擂成功', sub: '参悟一卷秘籍，再战下一位宗师', items: items, actions: [],
        onPick: function (a, b) {
          var it = typeof a === 'number' ? items[a] : a;
          if ((!it || !it.key) && typeof b === 'number') it = items[b];
          if (used || phase !== 'pick' || !it || !it.key) return;
          used = true;
          perks[it.key] = pk(it.key) + 1;
          if (it.key === 'body') { P.maxHp += 30; P.hp += 30; }
          heal(P, P.maxHp * 0.38);
          host.hidePick();
          stage++;
          setupStage();
          beginStage();
        }
      });
    }

    function stat(l, v) { return { label: l, value: v, k: l, v: v }; }

    function finish(win) {
      phase = 'over';
      if (!recorded) {
        recorded = true;
        AR.STATS.recordRun('duel', { win: win, kills: kills, streak: streak, combo: maxCombo, wave: stage, lv: stage });
      }
      if (win) SFX.win();
      var rank = AR.STATS.getRank() || {};
      host.setUltReady(false);
      host.showResult({
        win: win, badge: (rank.icon || '⚔️') + ' ' + (rank.title || ''),
        title: win ? '十关全破 · 孤影宗师' : '止步第 ' + stage + ' 关',
        note: win ? '满月古桥，再无敌手。' : '看到红光再按弹反，见到「危！」就闪避或完美弹反。',
        stats: [stat('击败宗师', kills), stat('完美弹反', parries), stat('绝杀处决', execs), stat('最高连击', maxCombo)]
      });
    }

    function afterKo() {
      if (online) return; // 真人联机由服务端统一驱动 round_end / match_end
      if (demo) { resetRun(false); return; }
      if (P.hp <= 0) finish(false);
      else if (stage >= LAST) finish(true);
      else offerPerks();
    }

    function bar(cls, f) {
      var pct = Math.ceil(f.hp / f.maxHp * 100);
      var ico = f.prof.tier === 'vip' ? '👑 ' : (f.prof.tier === 'genesis' ? '🏅 ' : '');
      var tag = online && f.isHuman ? '<span class="human-dot">真人</span> ' : '';
      return '<div class="duel-side ' + cls + '"><div class="duel-name">' + tag + ico + esc(f.prof.name) + '</div>' +
        '<div class="duel-hp"><i style="width:' + pct + '%"></i></div>' +
        '<div class="duel-posture"><i style="width:' + Math.round(f.posture) + '%"></i></div>' +
        '<div class="duel-sub">' + f.w.icon + ' ' + f.w.label + ' · ' + pct + '%</div></div>';
    }

    function syncHud(dt) {
      hudT -= dt;
      if (hudT > 0) return;
      hudT = 0.08;
      var midTop = online ? ('第 ' + mpRound + ' 局 · BO3') : (demo ? '1v1 真人死斗' : ('第 ' + stage + '/' + LAST + ' 关'));
      var midMid = online ? ('比分 ' + myWins + ' : ' + foeWins) : (demo ? '等待匹配开战' : ('连胜 ' + streak));
      var html = '<div class="duel-bars">' + bar('duel-me', P) +
        '<div class="duel-mid"><b>' + midTop + '</b><span>' + midMid + '</span><span>怒气 ' + Math.floor(P.rage) + '%</span></div>' +
        bar('duel-foe', E) + '</div>';
      if (html !== hudLast) { hudLast = html; host.setHud(html); }
      var ready = !demo && !mpSpectator && (P.rage >= 100 || E.state === 'stun') && phase === 'fight';
      if (ready !== ultLast) { ultLast = ready; host.setUltReady(ready); }
      host.setCooldowns({ alt: clamp(P.altCd / 0.42, 0, 1), dash: clamp(P.dashCd / (P.dashMax || 1), 0, 1), ult: 1 - P.rage / 100 });
    }

    function update(dt) {
      dt = Math.min(dt, 0.05);
      time += dt;
      if (phase === 'idle' || phase === 'preview' || phase === 'wait') {
        fx.update(dt);
        syncHud(dt);
        if (P && E) {
          stepBars(P, dt); stepBars(E, dt);
          camX += ((P.x + E.x) / 2 - camX) * Math.min(1, dt * 6);
        }
        return;
      }
      readInput(dt);
      syncHud(dt);
      if (phase === 'pick' || phase === 'over') { fx.update(dt); return; }
      if (fx.consumeHitStop(dt)) return;
      var sd = dt;
      if (slowT > 0) { slowT -= dt; sd = dt * slowK; }
      fx.update(sd);
      stepBars(P, sd); stepBars(E, sd);
      ART.updateRibbonTrail(execTrail, sd);
      if (exec) stepExec(sd);
      else {
        if (phase === 'fight') {
          if (online) {
            if (!mpSpectator) controlPlayer(P, E);
          } else {
            if (P.ai) controlAI(P, E, sd); else controlPlayer(P, E);
            if (!exec) controlAI(E, P, sd);
          }
        } else P.mv = E.mv = 0;
        if (!exec) {
          stepFighter(P, E, sd);
          if (online) {
            // 远端真人平滑位置追踪 + 状态计时推进（绝不走 AI！）
            E.x += (remoteX - E.x) * Math.min(1, sd * 18);
            stepFighter(E, P, sd);
            E.x = clamp(E.x, 50, VW - 50);
          } else {
            stepFighter(E, P, sd);
          }
          separate();
        }
      }
      if (online && !mpSpectator && AR.MP && AR.MP.isConnected() && (phase === 'fight' || phase === 'ko')) {
        AR.MP.sendState({
          x: Math.round(P.x), mv: Number((P.mv || 0).toFixed(2)), f: P.face,
          st: P.state, w: P.w.id, hp: Math.round(P.hp), mhp: P.maxHp,
          pos: Math.round(P.posture), rg: Math.round(P.rage)
        });
      }
      if (phase === 'intro') { phaseT -= dt; if (phaseT <= 0) phase = 'fight'; }
      else if (phase === 'ko' && !exec) { phaseT -= dt; if (phaseT <= 0) afterKo(); }
      camX += ((P.x + E.x) / 2 - camX) * Math.min(1, dt * 6);
    }

    // ---------- 绘制 ----------
    function poseOf(f) {
      if (f.state === 'exec') return exec && !exec.cut ? 'windup' : 'ult';
      if (f.state === 'wind') return 'windup';
      if (f.state === 'act' || f.state === 'rec') return f.atk ? f.atk.kind : 'idle';
      if (f.state === 'block') return 'parry';
      if (f.state === 'idle') return Math.abs(f.mv) > 0.1 ? 'run' : 'idle';
      return f.state;
    }

    function drawFighter(ctx, f) {
      var cutting = f.state === 'exec' && exec && exec.cut;
      ART.drawRibbonTrail(ctx, f.trail, f.w.glow, f.w.core, f.atk && f.atk.kind !== 'slash' ? 30 : 20);
      ART.drawWarrior(ctx, f.x, BY, {
        radius: 22, scale: SC, sideView: true, face: f.face, time: time, move: Math.abs(f.mv), pose: poseOf(f),
        swing: cutting ? 1 : swingOf(f), swingKind: f.atk ? f.atk.kind : 'slash', hurt: f.hurtFx,
        block: f.state === 'block', parryWin: f.state === 'parry' && f.t <= f.win ? 1 : 0, stun: f.state === 'stun' ? 1 : 0,
        tier: f.prof.tier, color: f.prof.color, cape: f.prof.cape, weapon: f.w.id, weaponLen: f.w.len,
        charge: f.state === 'wind' && f.atk ? clamp(f.t / f.atk.wind, 0, 1) : 0, isPlayer: f.isPlayer, ultReady: f.rage >= 100
      });
    }

    // 敌人前摇：收缩环贴身的一刻就是弹反时机
    function drawTelegraph(ctx, f) {
      if (f.isPlayer || f.state !== 'wind' || !f.atk) return;
      var u = clamp(f.t / f.atk.wind, 0, 1), peril = f.atk.peril, col = peril ? '#d946ef' : '#ef4444', r = 40 + (1 - u) * 74, i;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = col;
      for (i = 0; i < 3; i++) {
        ctx.globalAlpha = (0.2 + 0.6 * u) / (i + 1);
        ctx.lineWidth = 3 + i * 5;
        ctx.beginPath(); ctx.arc(f.x, BY - 10, r, 0, Math.PI * 2); ctx.stroke();
      }
      var gx = f.x + f.face * 30, gy = BY - 48, g = (peril ? 46 : 32) * Math.sin(Math.min(1, u * 1.5) * Math.PI);
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = peril ? '#f0abfc' : '#fca5a5';
      ctx.beginPath();
      ctx.moveTo(gx - g, gy); ctx.lineTo(gx, gy - 3); ctx.lineTo(gx + g, gy); ctx.lineTo(gx, gy + 3);
      ctx.moveTo(gx, gy - g); ctx.lineTo(gx + 3, gy); ctx.lineTo(gx, gy + g); ctx.lineTo(gx - 3, gy);
      ctx.fill();
      ctx.restore();
      if (peril) label(ctx, '危！', f.x, BY - 150, 40 + 5 * Math.sin(time * 26), '#ef4444', '#fde047');
    }

    function label(ctx, text, x, y, size, fill, stroke) {
      ctx.save();
      ctx.font = '900 ' + Math.round(size) + 'px "PingFang SC","Microsoft YaHei",sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
      ctx.lineWidth = size * 0.3; ctx.strokeStyle = 'rgba(10,4,20,0.85)'; ctx.strokeText(text, x, y);
      ctx.lineWidth = size * 0.1; ctx.strokeStyle = stroke; ctx.strokeText(text, x, y);
      ctx.fillStyle = fill; ctx.fillText(text, x, y);
      ctx.restore();
    }

    function drawExecBlade(ctx) {
      if (!exec || !exec.cut) return;
      var u = clamp((exec.t - 0.3) / 0.7, 0, 1), a = exec.from - exec.dir * 420, b = exec.to + exec.dir * 420, y = BY - 16, i;
      var layers = [['#7e22ce', 46, 0.35], ['#c026d3', 26, 0.55], ['#fbbf24', 12, 0.85], ['#ffffff', 4, 1]];
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (i = 0; i < layers.length; i++) {
        var half = layers[i][1] * (1 - u);
        ctx.globalAlpha = layers[i][2] * (1 - u * u);
        ctx.fillStyle = layers[i][0];
        ctx.beginPath();
        ctx.moveTo(a, y + 10);
        ctx.quadraticCurveTo((a + b) / 2, y - half, b, y - 10);
        ctx.quadraticCurveTo((a + b) / 2, y + half, a, y + 10);
        ctx.fill();
      }
      ctx.restore();
      ART.drawRibbonTrail(ctx, execTrail, '#a855f7', '#fde68a', 54);
    }

    function drawPlate(ctx, f, foe) {
      if (f.state === 'ko') return;
      var push = Math.max(0, (210 - Math.abs(foe.x - f.x)) / 2);
      ART.drawNameplatePro(ctx, f.x + (f.x < foe.x ? -push : push), BY - 92, {
        tier: f.prof.tier, name: f.prof.name, num: f.prof.num, isPlayer: f.isPlayer, isHuman: online && f.isHuman, time: time
      });
    }

    function draw(ctx, w, h) {
      var mid = (P.x + E.x) / 2 - VW / 2;
      var portrait = h > w;
      ART.drawBackdrop(ctx, w, h, BG, { parallaxX: -mid * 0.03, tint: 'rgba(6,4,16,0.16)', vignette: 0.55 });
      ART.drawAmbientDust(ctx, w, h, time, 'temple');
      if (exec) {
        ctx.save();
        ctx.fillStyle = 'rgba(4,0,14,' + (0.68 * Math.min(1, exec.t * 6, (1 - exec.t) * 4 + 0.05)).toFixed(3) + ')';
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
      }
      // 竖屏手机将古桥基线抬至 68% 处并放大人物约 25%，底部 28% 留作干净触控安全区，彻底杜绝按钮挡人！
      var coverH = Math.max(h, w * VH / VW);
      var s = portrait ? Math.min(w / 460, h / VH) : Math.min(w / 620, h / VH);
      var fy = portrait ? h * 0.68 : Math.min(h * 0.88, h / 2 + (FLOOR / VH - 0.5) * coverH);
      if (portrait) {
        ctx.save();
        var g = ctx.createLinearGradient(0, fy - 12, 0, h);
        g.addColorStop(0, 'rgba(18,14,34,0)');
        g.addColorStop(0.08, 'rgba(16,12,30,0.86)');
        g.addColorStop(1, 'rgba(8,5,18,0.98)');
        ctx.fillStyle = g;
        ctx.fillRect(0, fy - 12, w, h - fy + 12);
        ctx.fillStyle = 'rgba(251,191,36,0.22)';
        ctx.fillRect(0, fy + 1, w, 2);
        ctx.restore();
      }
      var half = w / s / 2, cx = half * 2 >= VW ? VW / 2 : clamp(camX, half, VW - half), z = s * (fx.getZoom() || 1);
      ctx.save();
      fx.applyShake(ctx);
      ctx.translate(w / 2, fy);
      ctx.scale(z, z);
      ctx.translate(-cx, -FLOOR);
      fx.drawDecals(ctx);
      if (P.state === 'exec' || P.state === 'act') { drawFighter(ctx, E); drawFighter(ctx, P); }
      else { drawFighter(ctx, P); drawFighter(ctx, E); }
      drawExecBlade(ctx);
      drawTelegraph(ctx, E);
      fx.drawWorld(ctx);
      if (!exec) { drawPlate(ctx, E, P); drawPlate(ctx, P, E); }
      ctx.restore();
      if (E.state === 'stun' && !exec && phase === 'fight') {
        var size = Math.min(34, w / 19) * (1 + 0.05 * Math.sin(time * 14)), py = Math.max(size * 2, fy - 225 * s), bw = Math.min(280, w * 0.6);
        label(ctx, '⚡ 破势！按攻击/奥义 绝杀处决！', w / 2, py, size, '#fde047', '#dc2626');
        ctx.save();
        ctx.fillStyle = 'rgba(10,4,20,0.7)'; ctx.fillRect(w / 2 - bw / 2, py + size, bw, 5);
        ctx.fillStyle = '#f59e0b'; ctx.fillRect(w / 2 - bw / 2, py + size, bw * clamp(1 - E.t / E.dur, 0, 1), 5);
        ctx.restore();
      }
      fx.drawScreen(ctx, w, h);
    }

    function start(asPlay) {
      host.hideOverlays();
      fx.reset();
      resetRun(!!asPlay);
      if (host.input) host.input.clearPressed();
      setWeaponBar();
      if (asPlay) beginStage();
    }

    function onNetState(msg) {
      if (!online || !msg || !E || msg.pid === myPid) return;
      if (mpSpectator && P && msg.pid === P.pid) {
        if (typeof msg.x === 'number') P.x += (msg.x - P.x) * 0.45;
        if (typeof msg.f === 'number') P.face = msg.f;
        if (typeof msg.hp === 'number') P.hp = msg.hp;
        if (typeof msg.pos === 'number') P.posture = msg.pos;
        if (typeof msg.rg === 'number') P.rage = msg.rg;
        if (msg.w && WEAPONS[msg.w]) P.w = WEAPONS[msg.w];
        return;
      }
      if (E.pid && msg.pid !== E.pid) return;
      if (typeof msg.x === 'number') remoteX = msg.x;
      if (typeof msg.mv === 'number') E.mv = msg.mv;
      if (typeof msg.f === 'number') E.face = msg.f;
      if (typeof msg.hp === 'number') E.hp = msg.hp;
      if (typeof msg.mhp === 'number') E.maxHp = Math.max(1, msg.mhp);
      if (typeof msg.pos === 'number') E.posture = msg.pos;
      if (typeof msg.rg === 'number') E.rage = msg.rg;
      if (msg.w && WEAPONS[msg.w]) E.w = WEAPONS[msg.w];
    }

    function onNetEvent(msg) {
      if (!online || !msg || !P || !E) return;
      if (msg.ev === 'weapon' && msg.pid === E.pid && WEAPONS[msg.w]) {
        E.w = WEAPONS[msg.w];
        fx.ring(E.x, BY, 12, 84, E.w.glow, 0.35);
        fx.popText(E.x, BY - 110, E.w.icon + ' ' + E.w.label, E.w.glow, 1.05);
      } else if (msg.ev === 'atk' && msg.pid === E.pid) {
        if (typeof msg.x === 'number') { E.x = msg.x; remoteX = msg.x; }
        if (WEAPONS[msg.w]) E.w = WEAPONS[msg.w];
        startAttack(E, P, Number(msg.step) || 0, !!msg.heavy);
      } else if (msg.ev === 'ult' && msg.pid === E.pid) {
        if (typeof msg.x === 'number') { E.x = msg.x; remoteX = msg.x; }
        startUlt(E, P);
      } else if (msg.ev === 'dash' && msg.pid === E.pid) {
        if (typeof msg.x === 'number') { E.x = msg.x; remoteX = msg.x; }
        startDash(E, Number(msg.dir) || -E.face);
      } else if (msg.ev === 'parry' && msg.pid === E.pid) {
        startParry(E, P, Number(msg.win) || 0.24);
      } else if (msg.ev === 'hit' && msg.target === myPid && !mpSpectator && phase === 'fight') {
        var mx = (E.x + P.x) / 2, my = BY - 16;
        if (!msg.forceExec && P.inv > 0) {
          fx.popText(P.x, BY - 100, '闪避', '#67e8f9', 1.15);
          gainRage(P, 12);
          AR.MP.sendEvent('dodged', { by: myPid });
          return;
        }
        var facing = (E.x - P.x) * P.face >= 0;
        var guard = P.state === 'parry' || P.state === 'block';
        if (!msg.forceExec && facing && P.state === 'parry' && P.t <= P.win && msg.kind !== 'ult') {
          parries++;
          gainRage(P, 24);
          heal(P, 6);
          P.altCd = 0; P.inv = 0.14; toIdle(P);
          fx.parryFlash(mx, my, '#fde047'); fx.spark(mx, my, '#fef08a', 22, 420, 3);
          fx.ring(mx, my, 8, 96, '#fde047', 0.3); SFX.parry(); fx.hitStop(0.09); fx.shake(6);
          fx.popText(mx, my - 78, '✨ 完美弹反!', '#fde047', 1.5);
          AR.MP.sendEvent('parried', { by: myPid, attacker: msg.pid });
          return;
        }
        if (!msg.forceExec && facing && guard && !msg.peril) {
          var bdmg = Math.max(1, Math.round((Number(msg.dmg) || 12) * 0.18));
          var bpost = Math.round((Number(msg.post) || 10) * 1.2);
          P.kx = (Number(msg.af) || E.face) * 150;
          fx.spark(mx, my, '#93c5fd', 9, 240, 2); fx.popText(P.x, BY - 98, '格挡', '#93c5fd', 0.95);
          SFX.hit(); fx.hitStop(0.03);
          applyDamage(P, bdmg);
          if (P.hp > 0) addPosture(P, bpost);
          AR.MP.sendEvent('blocked', { by: myPid, dmg: bdmg, hp: Math.round(P.hp), pos: Math.round(P.posture) });
          return;
        }
        var dmg = Math.max(1, Math.min(240, Number(msg.dmg) || 15));
        var post = Math.max(0, Math.min(100, Number(msg.post) || 10));
        var heavy = !!msg.heavy;
        fx.slashArc(P.x, my, 62, (Number(msg.af) || E.face) > 0 ? 0 : Math.PI, 1.9, E.w.glow, heavy ? 9 : 5);
        fx.spark(P.x, my, msg.crit ? '#fde047' : E.w.glow, heavy ? 20 : 11, heavy ? 380 : 270, 3);
        fx.popText(P.x, BY - 82, (msg.crit ? '暴击 ' : '') + dmg, msg.crit ? '#fde047' : '#fca5a5', heavy || msg.crit ? 1.35 : 1);
        fx.hitStop(heavy ? 0.06 : 0.03); fx.shake(heavy ? 8 : 3.5); fx.flash('#ef4444', 0.14);
        if (msg.crit) SFX.crit(); else if (heavy) SFX.heavy(); else SFX.hit();
        fx.resetCombo(); gainRage(P, 8);
        if (P.state !== 'stun') {
          P.atk = null; P.queue = 0; P.kx = (Number(msg.af) || E.face) * (heavy ? 310 : 150);
          setState(P, 'hurt', heavy ? 0.36 : 0.22);
        }
        applyDamage(P, dmg);
        if (P.hp > 0) addPosture(P, post);
        AR.MP.sendEvent('damaged', { target: myPid, by: msg.pid, dmg: dmg, hp: Math.round(P.hp), pos: Math.round(P.posture), stun: P.state === 'stun' ? 1 : 0, heavy: heavy ? 1 : 0, crit: msg.crit ? 1 : 0 });
      } else if (msg.ev === 'parried' && msg.attacker === myPid) {
        var pmx = (P.x + E.x) / 2, pmy = BY - 18;
        fx.parryFlash(pmx, pmy, '#fde047'); fx.spark(pmx, pmy, '#fef08a', 20, 380, 3);
        SFX.parry(); fx.hitStop(0.09); fx.shake(7);
        P.queue = 0; P.atk = null; P.kx = -P.face * 230;
        setState(P, 'hurt', 0.52);
        fx.popText(pmx, pmy - 78, '被对方弹反!', '#fca5a5', 1.3);
        addPosture(P, 38);
      } else if (msg.ev === 'dodged' && msg.by === E.pid) {
        fx.popText(E.x, BY - 100, '对方闪避', '#67e8f9', 1.05);
      } else if (msg.ev === 'blocked' && msg.by === E.pid) {
        fx.spark((P.x + E.x) / 2, BY - 16, '#93c5fd', 9, 220, 2);
        fx.popText(E.x, BY - 98, '格挡', '#93c5fd', 0.95);
        SFX.hit();
        if (typeof msg.hp === 'number') E.hp = msg.hp;
        if (typeof msg.pos === 'number') E.posture = msg.pos;
      } else if (msg.ev === 'damaged' && msg.target === E.pid) {
        if (typeof msg.hp === 'number') { E.hp = msg.hp; E.trailDelay = 0.45; }
        if (typeof msg.pos === 'number') E.posture = msg.pos;
        if (msg.stun) setState(E, 'stun', 2.2);
        E.hurtFx = 1;
        fx.addCombo(1); maxCombo = Math.max(maxCombo, fx.getCombo().maxCombo || 0);
        gainRage(P, msg.heavy ? 12 : 7);
        fx.slashArc(E.x, BY - 14, 62, P.face > 0 ? 0 : Math.PI, 1.9, P.w.glow, msg.heavy ? 9 : 5);
        fx.spark(E.x, BY - 14, msg.crit ? '#fde047' : P.w.glow, msg.heavy ? 18 : 10, 320, 3);
        fx.popText(E.x, BY - 82, (msg.crit ? '暴击 ' : '') + msg.dmg, msg.crit ? '#fde047' : '#ffffff', msg.heavy || msg.crit ? 1.35 : 1);
        if (msg.crit) SFX.crit(); else if (msg.heavy) SFX.heavy(); else SFX.hit();
        fx.hitStop(msg.heavy ? 0.055 : 0.025); fx.shake(msg.heavy ? 7 : 3);
      } else if (msg.ev === 'exec' && msg.pid === E.pid) {
        fx.speedLines(0.75, '#e879f9');
        fx.flash('#f5d0fe', 0.4);
        fx.popText(P.x, BY - 118, '⚡ 对方处决!!', '#f43f5e', 1.6);
        SFX.exec();
      }
    }

    function onNetRoundEnd(msg) {
      if (!online || !msg) return;
      phase = 'ko';
      var iWon = msg.winnerPid === myPid;
      if (msg.room) syncOnlineRoom(msg.room, myPid, false);
      if (iWon) { kills++; SFX.streak(myWins); }
      fx.banner(iWon ? ('🔥 拿下第 ' + (msg.round || mpRound) + ' 局！') : ('💀 失掉第 ' + (msg.round || mpRound) + ' 局'),
        '当前总比分 ' + myWins + ' : ' + foeWins + ' · 即将开启下一局', iWon ? '#fde047' : '#fb7185');
    }

    function onNetMatchEnd(msg) {
      if (!online || !msg) return;
      phase = 'over';
      if (msg.room) syncOnlineRoom(msg.room, myPid, false);
      var iWon = msg.winnerPid === myPid;
      if (iWon) SFX.win(); else SFX.ko();
      if (!recorded) {
        recorded = true;
        AR.STATS.recordRun('duel', { win: iWon, kills: myWins, streak: iWon ? 1 : 0, combo: maxCombo, wave: mpRound, lv: mpRound });
      }
      var rank = AR.STATS.getRank() || {};
      host.setUltReady(false);
      host.showResult({
        online: true,
        win: iWon,
        badge: iWon ? '👑 1v1 真人死斗胜出' : '⚔️ 败下阵来',
        title: iWon ? ('以 ' + myWins + ':' + foeWins + ' 斩落 ' + E.prof.name + '！') : (E.prof.name + ' 赢得本场对决'),
        note: msg.reason === 'opponent_left' ? '对手已离开房间，直接判胜' : ('双方实时纯手操对决 · 完美弹反 ' + parries + ' 次'),
        stats: [stat('总局比分', myWins + ' : ' + foeWins), stat('完美弹反', parries), stat('绝杀处决', execs), stat('最高连击', maxCombo)]
      });
    }

    function snap(f) {
      return { name: f.prof.name, x: Math.round(f.x), hp: Math.round(f.hp), maxHp: f.maxHp, posture: Math.round(f.posture), rage: Math.round(f.rage), state: f.state, weapon: f.w.id };
    }

    ART.loadBackdrop(BG);
    resetRun(false);

    return {
      title: '孤影死斗 · 1v1 真人实时弹反',
      desc: '两尊头顶 .ailgns 域名的武士实时真人对打 · 零弹窗纯手操 · BO3 弹反破势绝杀',
      keysHint: 'A/D 移动 · J/左键 斩击（按住 S = 重斩）· K/右键 弹反/格挡 · Space 闪避 · Q 奥义',
      touchLabels: { atk: '斩', alt: '弹反', dash: '闪避', ult: '奥义' },
      start: start,
      onNetRoom: syncOnlineRoom,
      onNetMatchStart: function (msg) { syncOnlineRoom(msg.room, myPid, true); },
      onNetState: onNetState,
      onNetEvent: onNetEvent,
      onNetRoundEnd: onNetRoundEnd,
      onNetMatchEnd: onNetMatchEnd,
      resize: function () { hudLast = ''; },
      onProfile: function (prof) { if (prof) { P.prof = prof; hudLast = ''; } },
      update: update,
      draw: draw,
      getState: function () {
        return { mode: 'duel', online: online, phase: phase, demo: demo, stage: stage, maxStage: LAST, streak: streak, kills: kills, combo: maxCombo,
          myWins: myWins, foeWins: foeWins, parries: parries, execs: execs, weapon: weaponId, perks: Object.assign({}, perks), executing: !!exec, player: snap(P), enemy: snap(E) };
      }
    };
  };
})();
