/* g4_brawl_survivor.js — 模式 4《六兵无双斗 · 割草合成》
 * 契约里没写明的三处，本文件按下面的格式传参，lab.js 请照此读取：
 *   showPick.actions = [{ id, label, primary, disabled, onClick }]
 *   showPick.onPick(序号 | item | 'refresh' | 'next')，几种写法都能识别
 *   showResult.stats = [{ label, value }]
 */
(function () {
  'use strict';
  const AR = window.ARENA = window.ARENA || {};
  AR.GAMES = AR.GAMES || {};

  const TAU = Math.PI * 2, BG = 'assets/bg_survivor_void.jpg';
  const ARENA_R = 760, MAX_WAVE = 6, WAVE_SEC = 30;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');

  const STAR_COL = ['#e8ecf5', '#5db4ff', '#b679ff', '#ffc94a', '#ff4560'];
  const STAR_RARE = ['common', 'rare', 'epic', 'legend', 'myth'];
  const STAR_DMG = [1, 1.9, 3.4, 6, 10.5];
  const STAR_COST = [14, 30, 62, 120, 230];
  const SPECS = {
    blade: { id: 'blade', artId: 'greatsword', icon: '🗡️', name: '焚天巨刃', kind: 'sweep', dmg: 26, cd: 1.25, range: 132, len: 46, dur: 0.34, desc: '大范围横扫，专治怪堆' },
    katana: { id: 'katana', artId: 'katana', icon: '⚔️', name: '残月太刀', kind: 'thrust', dmg: 17, cd: 0.7, range: 170, len: 42, dur: 0.24, desc: '贯穿突刺，一线全中' },
    hammer: { id: 'hammer', artId: 'hammer', icon: '🔨', name: '陨星战锤', kind: 'slam', dmg: 40, cd: 1.75, range: 160, len: 40, dur: 0.48, desc: '砸地范围伤害，附带眩晕' },
    dual: { id: 'dual', artId: 'dual', icon: '🔪', name: '幽影双刃', kind: 'flurry', dmg: 9, cd: 0.42, range: 130, len: 32, dur: 0.26, desc: '极速连刺，单体高频' },
    laser: { id: 'laser', artId: 'laser', icon: '🔆', name: '裁决光矛', kind: 'beam', dmg: 20, cd: 1.15, range: 340, len: 40, dur: 0.34, desc: '超远穿透光束' },
    axe: { id: 'axe', artId: 'axe', icon: '🪓', name: '回旋魔斧', kind: 'throw', dmg: 20, cd: 1.4, range: 230, len: 38, dur: 0.8, desc: '飞出再飞回，来回各切一次' }
  };
  const SPEC_IDS = Object.keys(SPECS);
  const RELICS = [
    { id: 'atk', icon: '🔥', name: '战神印记', desc: '全部伤害 +15%' },
    { id: 'haste', icon: '⏳', name: '时之沙漏', desc: '六兵攻速 +12%' },
    { id: 'hp', icon: '☥', name: '生命安卡', desc: '最大生命 +25，并立即回复 25' },
    { id: 'spd', icon: '👢', name: '疾风战靴', desc: '移动速度 +8%' },
    { id: 'mag', icon: '🧲', name: '拾荒金瞳', desc: '吸金范围 +45%' },
    { id: 'crit', icon: '👁️', name: '荷鲁斯之眼', desc: '暴击率 +8%' },
    { id: 'leech', icon: '🍷', name: '血祭圣杯', desc: '每次击杀回复 0.5 生命' },
    { id: 'armor', icon: '🛡️', name: '黑曜石甲', desc: '受到伤害 -8%（上限 50%）' }
  ];
  const FOES = {
    crawler: { r: 15, hp: 16, spd: 84, dmg: 6, gold: 1 },
    knight: { r: 19, hp: 58, spd: 66, dmg: 13, gold: 3 },
    orb: { r: 17, hp: 34, spd: 58, dmg: 8, gold: 2 },
    boss: { r: 58, hp: 650, spd: 46, dmg: 20, gold: 0 }
  };

  AR.GAMES.survivor = function (host) {
    const ART = window.ARENA_ART, fx = AR.createFX(), input = host.input;
    const P2 = (d) => new Path2D(d);
    const SH = {
      crawl: P2('M18 0L11 -5L14 -12L5 -8L2 -16L-4 -9L-12 -13L-11 -5L-20 0L-11 5L-12 13L-4 9L2 16L5 8L14 12L11 5Z'),
      crawlIn: P2('M10 0L2 -5L-11 0L2 5Z'),
      kCape: P2('M-11 -9L-23 20L-13 16L-6 23L2 8Z'),
      kBody: P2('M-13 18L-16 -2L-9 -12L9 -12L16 -2L13 18L5 22L0 17L-5 22Z'),
      kHelm: P2('M-8 -11L-9 -21L0 -27L9 -21L8 -11L0 -7Z'),
      kHorn: P2('M-8 -20Q-20 -22 -19 -36Q-13 -28 -4 -25ZM8 -20Q20 -22 19 -36Q13 -28 4 -25Z'),
      kVisor: P2('M-6 -18L0 -15L6 -18L5 -14L0 -11L-5 -14Z'),
      lance: P2('M4 -4L48 0L4 4Z'),
      gem: P2('M0 -25L13 -4L0 24L-13 -4Z'),
      gemL: P2('M0 -25L-4 -4L0 24L-13 -4Z'),
      shard: P2('M0 -7L3 0L0 7L-3 0Z'),
      bTorso: P2('M-34 44L-46 4L-38 -26L-16 -36L16 -36L38 -26L46 4L34 44L14 56L0 46L-14 56Z'),
      bShoulder: P2('M-36 -30L-66 -38L-76 -14L-62 8L-44 0ZM36 -30L66 -38L76 -14L62 8L44 0ZM-66 -38L-76 -60L-52 -35ZM66 -38L76 -60L52 -35Z'),
      bHead: P2('M-17 -34L-20 -54L-10 -66L10 -66L20 -54L17 -34L0 -26Z'),
      bHorn: P2('M-17 -58Q-46 -62 -44 -96Q-32 -76 -8 -70ZM17 -58Q46 -62 44 -96Q32 -76 8 -70Z'),
      bCrown: P2('M-15 -65L-19 -86L-9 -75L0 -95L9 -75L19 -86L15 -65Z'),
      bCrack: P2('M-20 -18L-8 0L-16 18L-6 36M18 -20L10 -2L20 14L8 34M-30 -6L-22 6M31 -8L24 8'),
      bCore: P2('M0 -14L11 2L0 18L-11 2Z'),
      bEyes: P2('M-13 -52L-3 -46L-12 -43ZM13 -52L3 -46L12 -43Z'),
      bFist: P2('M-13 -12L10 -14L16 2L8 14L-12 12L-17 0Z')
    };

    let size = host.getSize(), prof = host.getProfile();
    let phase = 'idle', auto = true, time = 0, wave = 1, timeLeft = 0, spawnT = 0, bossDone = false, boss = null;
    let online = false, mpRoom = null, myPid = '', mpSpecs = false;
    const remotes = Object.create(null);
    let P, weapons, rivals, foes, coins, chests, shots, waves, beams, bolts, relic, shop;
    let orbit = 0, ult = 0, ultT = 0, boltT = 0, clearT = 0, overT = 0, resultWin = false, resultShown = false;
    let streak = 0, streakT = 0, bestStreak = 0, bestCombo = 0, merges = 0, refreshN = 0, popBudget = 0;
    let uiT = 0, lastHud = '', lastUlt = null, uid = 0;
    const cam = { x: 0, y: 0 }, sfxAt = {}, drawList = [];

    ART.loadBackdrop(BG);

    function sfx(name, gap, arg) {
      if (auto) return;
      if (gap && time - (sfxAt[name] || -9) < gap) return;
      sfxAt[name] = time;
      AR.SFX[name](arg);
    }
    const stars = (n) => '★★★★★'.slice(0, n);
    const tierOf = (st) => (st >= 5 ? 'vip' : st >= 3 ? 'genesis' : 'normal');
    const hpMul = () => 1 + 0.55 * (wave - 1) + 0.12 * (wave - 1) * (wave - 1);
    function keepIn(o, r) {
      const d = Math.hypot(o.x, o.y), m = ARENA_R - r;
      if (d > m) { o.x *= m / d; o.y *= m / d; }
    }
    function sweep(arr, dead) {
      let j = 0;
      for (let i = 0; i < arr.length; i++) if (!dead(arr[i])) arr[j++] = arr[i];
      arr.length = j;
    }
    function nearest(x, y, range, arr) {
      let best = null, bd = range;
      for (let i = 0; i < arr.length; i++) {
        const e = arr[i];
        if (e.dead || e.spawn > 0) continue;
        const d = Math.hypot(e.x - x, e.y - y) - (e.r || 0);
        if (d < bd) { bd = d; best = e; }
      }
      return best;
    }

    /* ---------- 开局 / 波次 ---------- */
    function recalc() {
      P.power = 1 + 0.15 * relic.atk; P.haste = 1 + 0.12 * relic.haste; P.maxHp = 100 + 25 * relic.hp;
      P.speed = 205 * (1 + 0.08 * relic.spd); P.mag = 85 * (1 + 0.45 * relic.mag);
      P.crit = 0.08 + 0.08 * relic.crit; P.leech = 0.5 * relic.leech; P.armor = Math.min(0.5, 0.08 * relic.armor);
    }
    function makeRival(i) {
      const a = rand(0, TAU);
      return { rival: true, prof: AR.pickBotProfile(i, i ? 'normal' : 'genesis'), x: Math.cos(a) * 260, y: Math.sin(a) * 260, hp: 130, maxHp: 130, trail: 130,
        gold: 0, kills: 0, face: 0, move: 0, swing: 0, hurt: 0, cd: 0, down: 0, think: 0, stealCd: 0, tg: null, weapon: i ? 'axe' : 'katana' };
    }
    function start(asPlay) {
      online = false; mpRoom = null; myPid = ''; mpSpecs = false;
      Object.keys(remotes).forEach((k) => { delete remotes[k]; });
      auto = !asPlay; prof = host.getProfile(); size = host.getSize();
      host.hidePick();
      if (asPlay) host.hideOverlays();
      fx.reset();
      relic = {}; RELICS.forEach((r) => { relic[r.id] = 0; });
      P = { x: auto ? -95 : 0, y: 0, hp: 100, trail: 100, face: 0, move: 0, swing: 0, atkCd: 0, altCd: 0, dashCd: 0, dashT: 0, dx: 1, dy: 0, inv: 0, hurt: 0, magT: 0, gold: 0, earned: 0, kills: 0 };
      recalc();
      weapons = []; foes = []; coins = []; chests = []; shots = []; waves = []; beams = []; bolts = []; shop = [];
      rivals = [makeRival(0)];
      ult = 0; ultT = 0; streak = 0; streakT = 0; bestStreak = 0; bestCombo = 0; merges = 0; boss = null; resultShown = false;
      cam.x = 0; cam.y = 0; lastHud = ''; lastUlt = null;
      addWeapon('blade', 1); addWeapon('katana', 1);
      host.setWeaponBar(null);
      input.clearPressed();
      if (auto) {
        // 大厅预览：安静展示六兵悬浮环绕与对手对峙，绝不一通乱打
        phase = 'preview';
        rivals[0].x = 95; rivals[0].y = 0; rivals[0].face = Math.PI;
        syncUi(1);
        return;
      }
      startWave(1);
    }

    function syncOnlineRoom(room, pid, startNow) {
      online = true; auto = false; mpRoom = room; myPid = pid || myPid;
      prof = host.getProfile(); size = host.getSize();
      const activeList = (room && room.players ? room.players : []).filter((p) => !p.spectator);
      mpSpecs = !activeList.some((p) => p.pid === myPid);

      if (startNow || !P) {
        host.hidePick();
        if (startNow) host.hideOverlays();
        fx.reset();
        relic = {}; RELICS.forEach((r) => { relic[r.id] = 0; });
        const slot = (activeList.find((p) => p.pid === myPid) || { slot: 0 }).slot || 0;
        const a0 = (slot / Math.max(2, activeList.length)) * TAU;
        P = { x: Math.cos(a0) * 120, y: Math.sin(a0) * 120, hp: 120, trail: 120, face: a0 + Math.PI, move: 0, swing: 0, atkCd: 0, altCd: 0, dashCd: 0, dashT: 0, dx: 1, dy: 0, inv: 0, hurt: 0, magT: 0, gold: 0, earned: 0, kills: 0 };
        recalc();
        weapons = []; foes = []; coins = []; chests = []; shots = []; waves = []; beams = []; bolts = []; shop = [];
        rivals = [];
        Object.keys(remotes).forEach((k) => { delete remotes[k]; });
        activeList.forEach((rp, idx) => {
          if (rp.pid === myPid) return;
          const aa = ((rp.slot >= 0 ? rp.slot : idx) / Math.max(2, activeList.length)) * TAU;
          const rv = {
            rival: true, isRemote: true, isHuman: true, pid: rp.pid,
            prof: rp, x: Math.cos(aa) * 120, y: Math.sin(aa) * 120, tx: Math.cos(aa) * 120, ty: Math.sin(aa) * 120,
            hp: 120, maxHp: 120, trail: 120, gold: 0, kills: 0, face: aa + Math.PI, move: 0,
            swing: 0, hurt: 0, cd: 0, down: 0, think: 0, stealCd: 0, tg: null, weapon: rp.weapon || 'katana'
          };
          rivals.push(rv); remotes[rp.pid] = rv;
        });
        ult = 0; ultT = 0; streak = 0; streakT = 0; bestStreak = 0; bestCombo = 0; merges = 0; boss = null; resultShown = false;
        cam.x = P.x; cam.y = P.y; lastHud = ''; lastUlt = null;
        addWeapon('blade', 1); addWeapon('katana', 1);
        host.setWeaponBar(null);
        input.clearPressed();
        if (room && room.phase === 'playing') {
          startWave(1);
          fx.banner('🔥 真人同场六兵无双！', '3 波竞速抢金 · 冲刺可撞飞抢真人金币 · 零打断弹窗', '#fde047');
        } else {
          phase = 'preview';
          syncUi(1);
        }
        return;
      }

      const seen = Object.create(null);
      activeList.forEach((rp, idx) => {
        seen[rp.pid] = true;
        if (rp.pid === myPid) return;
        if (!remotes[rp.pid]) {
          const rv = {
            rival: true, isRemote: true, isHuman: true, pid: rp.pid,
            prof: rp, x: 120, y: 0, tx: 120, ty: 0,
            hp: 120, maxHp: 120, trail: 120, gold: 0, kills: 0, face: Math.PI, move: 0,
            swing: 0, hurt: 0, cd: 0, down: 0, think: 0, stealCd: 0, tg: null, weapon: rp.weapon || 'katana'
          };
          rivals.push(rv); remotes[rp.pid] = rv;
        } else {
          remotes[rp.pid].prof = rp;
        }
      });
      for (let i = rivals.length - 1; i >= 0; i--) {
        if (rivals[i].isRemote && !seen[rivals[i].pid]) {
          delete remotes[rivals[i].pid];
          rivals.splice(i, 1);
        }
      }
      syncUi(1);
    }
    function startWave(n) {
      wave = n; phase = 'play'; timeLeft = online ? 25 : WAVE_SEC; spawnT = 0.35; bossDone = false; boss = null;
      host.hidePick(); input.clearPressed();
      if (!online && n === 3 && rivals.length < 2) {
        rivals.push(makeRival(1));
        fx.killFeed(rivals[1].prof.name, '战场', '🔥');
      }
      // 开波即刷出一组立体暗黑先锋（爬虫 + 冲锋骑士 + 紫晶法球），入场 1 秒即燃！
      for (let i = 0; i < 6; i++) {
        const ef = spawnFoe('crawler'); ef.spawn = 0.15;
      }
      const ek = spawnFoe('knight'); ek.spawn = 0.25;
      const eo = spawnFoe('orb'); eo.spawn = 0.25;
      fx.banner('第 ' + n + ' / ' + MAX_WAVE + ' 波', n === MAX_WAVE ? '最终决战，守住熔炉！' : '割草、抢金、合成神兵', '#ffc94a');
    }
    function finish(win) {
      if (phase === 'over') return;
      phase = 'over'; resultWin = win; overT = win ? 1.6 : 1.2;
      bestCombo = Math.max(bestCombo, fx.getCombo().maxCombo || 0);
      fx.flash(win ? '#ffd66b' : '#ff2f4a', 0.5); fx.shake(14);
      sfx(win ? 'win' : 'ko');
    }
    function showEnd() {
      resultShown = true;
      const top = weapons.reduce((m, w) => Math.max(m, w.star), 1);
      const rank = 1 + rivals.filter((r) => r.kills > P.kills).length;
      AR.STATS.recordRun('survivor', { win: resultWin, kills: P.kills, streak: bestStreak, combo: bestCombo, wave: wave, lv: top });
      host.setUltReady(false);
      const stat = (label, value) => ({ label: label, value: value });
      host.showResult({
        win: resultWin, badge: AR.formatBadge(prof),
        title: resultWin ? '六波通关 · 无双斗神' : '倒在第 ' + wave + ' 波',
        note: '同场人头第 ' + rank + ' 名 · ' + weapons.map((w) => w.spec.icon + '★' + w.star).join(' '),
        stats: [stat('击杀', P.kills), stat('最高连斩', bestStreak), stat('最高连击', bestCombo), stat('到达波次', wave + '/' + MAX_WAVE), stat('累计金币', P.earned), stat('升星次数', merges)]
      });
    }

    /* ---------- 神兵与合成 ---------- */
    function tune(w) {
      const s = w.star;
      w.dmg = w.spec.dmg * STAR_DMG[s - 1]; w.rate = w.spec.cd * (1 - 0.06 * (s - 1)); w.range = w.spec.range * (1 + 0.06 * (s - 1));
      w.len = (w.spec.len + s * 3) * (s === 5 ? 1.28 : 1);
    }
    const canMerge = (id, star) => star < 5 && weapons.some((w) => w.spec.id === id && w.star === star);
    function addWeapon(id, star) {
      const nw = { spec: SPECS[id], star: star, x: P.x, y: P.y, ang: 0, cd: rand(0.1, 0.6), on: false, p: 0, aim: 0, tx: 0, ty: 0, hit: 0, hits: [], glow: 0, trail: ART.createRibbonTrail(12) };
      tune(nw); weapons.push(nw);
      for (let again = true; again;) {
        again = false;
        for (let i = 0; i < weapons.length && !again; i++) {
          for (let j = i + 1; j < weapons.length; j++) {
            const a = weapons[i], b = weapons[j];
            if (a.spec !== b.spec || a.star !== b.star || a.star >= 5) continue;
            weapons.splice(j, 1); a.star++; a.glow = 1; tune(a); merges++; again = true;
            const c = STAR_COL[a.star - 1];
            sfx('merge');
            fx.ring(P.x, P.y, 12, 130, c, 0.6); fx.ring(P.x, P.y, 6, 210, '#fff4cf', 0.8); fx.spark(P.x, P.y, c, 30, 330, 4);
            fx.flash(c, 0.3); fx.zoomPunch(0.05);
            fx.banner(a.spec.name + ' ' + stars(a.star), a.star === 5 ? '红神话降世！' : '二合一升星成功', c);
            break;
          }
        }
      }
    }
    function updateWeapon(w, i, dt) {
      const ha = orbit + i * TAU / weapons.length, sp = w.spec, spd = P.haste * (ultT > 0 ? 2 : 1);
      const hx = P.x + Math.cos(ha) * 54, hy = P.y - 6 + Math.sin(ha) * 44 + Math.sin(time * 3 + i) * 3;
      let gx = hx, gy = hy, ga = ha;
      w.cd -= dt * spd; w.glow = Math.max(0, w.glow - dt);
      if (!w.on && w.cd <= 0 && phase === 'play') {
        const t = nearest(hx, hy, w.range, foes);
        if (t) {
          w.on = true; w.p = 0; w.hit = 0; w.hits.length = 0; w.cd = w.rate; w.tx = t.x; w.ty = t.y;
          w.aim = sp.kind === 'beam' ? Math.atan2(t.y - hy, t.x - hx) : Math.atan2(t.y - P.y, t.x - P.x);
        } else w.cd = 0.08;
      }
      if (w.on) {
        w.p += dt / sp.dur * Math.sqrt(spd);
        const p = Math.min(1, w.p), k = Math.sin(Math.PI * p);
        let a = w.aim, reach = 0;
        if (sp.kind === 'sweep') { a += -1.25 + 2.5 * p; reach = lerp(50, w.range * 0.7, k); }
        else if (sp.kind === 'thrust') reach = lerp(46, w.range * 0.85, k);
        else if (sp.kind === 'flurry') { a += Math.sin(p * 18) * 0.4; reach = lerp(40, Math.min(w.range, Math.hypot(w.tx - P.x, w.ty - P.y)), k); }
        else if (sp.kind === 'throw') reach = lerp(46, w.range, k);
        if (reach) { gx = P.x + Math.cos(a) * reach; gy = P.y + Math.sin(a) * reach; }
        ga = sp.kind === 'throw' ? time * 22 : a;
        if (sp.kind === 'slam') {
          const f = Math.min(1, p * 2), b = Math.max(0, p * 2 - 1);
          gx = lerp(lerp(hx, w.tx, f), hx, b); gy = lerp(lerp(hy, w.ty, f), hy, b) - Math.sin(f * Math.PI) * 70; ga = -1.9 + f * 3.4;
        }
        strike(w, p, hx, hy);
        ART.pushRibbonPoint(w.trail, w.x + Math.cos(w.ang) * w.len * 0.5, w.y + Math.sin(w.ang) * w.len * 0.5, 0.2);
        if (w.p >= 1) w.on = false;
      }
      const f = 1 - Math.exp(-dt * (w.on ? 34 : 14));
      w.x = lerp(w.x, gx, f); w.y = lerp(w.y, gy, f);
      if (sp.kind === 'throw' && w.on) w.ang = ga;
      else w.ang += Math.atan2(Math.sin(ga - w.ang), Math.cos(ga - w.ang)) * f;
      ART.updateRibbonTrail(w.trail, dt);
    }
    function hitLine(x, y, a, len, wid, dmg, src, kb) {
      const c = Math.cos(a), s = Math.sin(a);
      for (let i = 0; i < foes.length; i++) {
        const e = foes[i], ex = e.x - x, ey = e.y - y, u = ex * c + ey * s;
        if (u > -e.r && u < len + e.r && Math.abs(ey * c - ex * s) < wid + e.r) hurtFoe(e, dmg, src, c * kb, s * kb, 0);
      }
    }
    function hitArc(x, y, a, r, half, dmg, src, kb, stun) {
      let n = 0;
      for (let i = 0; i < foes.length; i++) {
        const e = foes[i], ex = e.x - x, ey = e.y - y, d = Math.hypot(ex, ey) || 1;
        if (d > r + e.r) continue;
        const da = Math.atan2(ey, ex) - a;
        if (half < Math.PI && d > e.r + 14 && Math.abs(Math.atan2(Math.sin(da), Math.cos(da))) > half) continue;
        if (hurtFoe(e, dmg, src, ex / d * kb, ey / d * kb, stun)) n++;
      }
      return n;
    }
    function strike(w, p, hx, hy) {
      const kind = w.spec.kind, col = STAR_COL[w.star - 1];
      if (kind === 'throw') {
        if (p > 0.5 && !w.hit) { w.hit = 1; w.hits.length = 0; }
        for (let i = 0; i < foes.length; i++) {
          const e = foes[i];
          if (w.hits.indexOf(e.id) >= 0 || Math.hypot(e.x - w.x, e.y - w.y) > e.r + w.len * 0.65) continue;
          w.hits.push(e.id); hurtFoe(e, w.dmg, P, 0, 0, 0);
        }
        return;
      }
      const need = kind === 'slam' ? 0.5 : kind === 'flurry' && w.hit ? 0.7 : 0.3;
      if (p < need || w.hit >= (kind === 'flurry' ? 2 : 1)) return;
      w.hit++;
      if (kind === 'sweep') { fx.slashArc(P.x, P.y, w.range * 0.85, w.aim, 2.4, col, 9 + w.star * 2); hitArc(P.x, P.y, w.aim, w.range, 1.25, w.dmg, P, 190, 0); sfx('slash', 0.12); }
      else if (kind === 'thrust') { hitLine(P.x, P.y, w.aim, w.range, 16, w.dmg, P, 110); sfx('slash', 0.12); }
      else if (kind === 'flurry') hitArc(w.x, w.y, 0, 34 + w.star * 3, Math.PI, w.dmg, P, 40, 0);
      else if (kind === 'beam') {
        beams.push({ x: w.x, y: w.y, a: w.aim, len: w.range * 1.2, t: 0.22, col: col, w: 5 + w.star * 2 });
        hitLine(hx, hy, w.aim, w.range * 1.2, 9 + w.star, w.dmg, P, 50); sfx('laser', 0.2);
      } else {
        const r = 66 + w.star * 7;
        hitArc(w.tx, w.ty, 0, r, Math.PI, w.dmg, P, 230, 0.55);
        fx.ring(w.tx, w.ty, 10, r, col, 0.35); fx.addDecal(w.tx, w.ty, r * 0.6, 'crack', rand(0, TAU), '#ff9a3c', 0.7);
        fx.shake(4 + w.star); sfx('heavy', 0.15);
      }
    }

    /* ---------- 伤害 / 掉落 ---------- */
    function dropCoins(x, y, total, spread) {
      let n = Math.min(total, 26);
      const base = Math.floor(total / Math.max(1, n));
      let extra = total - base * n;
      while (n-- > 0) {
        const v = base + (extra-- > 0 ? 1 : 0), a = rand(0, TAU), s = rand(0.3, 1) * spread;
        if (coins.length > 200) { coins[Math.floor(Math.random() * coins.length)].v += v; continue; }
        coins.push({ x: x, y: y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, v: v, t: rand(0, 6), age: 0, got: false });
      }
    }
    function hurtFoe(e, base, src, kx, ky, stun) {
      if (e.dead || e.spawn > 0 || phase !== 'play') return false;
      const mine = src === P, crit = mine && Math.random() < P.crit;
      const d = base * (mine ? P.power * rand(0.9, 1.1) : 1) * (crit ? 2 : 1);
      e.hp -= d; e.flash = 0.1;
      if (e.type !== 'boss') { e.kx += kx; e.ky += ky; if (stun && e.st !== 2) { e.stun = Math.max(e.stun, stun); e.st = 0; } }
      if (mine && popBudget > 0) {
        popBudget--;
        fx.popText(e.x + rand(-8, 8), e.y - e.r - 8, (crit ? '暴击 ' : '') + Math.round(d), crit ? '#ffcf4d' : '#ffffff', crit ? 1.25 : 0.8);
        fx.spark(e.x, e.y, crit ? '#ffcf4d' : '#c9a6ff', crit ? 8 : 3, 190, 2.5);
      }
      if (mine) sfx(crit ? 'crit' : 'hit', crit ? 0.12 : 0.07);
      if (e.hp <= 0) killFoe(e, src);
      return true;
    }
    function killFoe(e, src) {
      e.dead = true;
      const col = e.type === 'knight' ? '#ff5a4a' : e.type === 'boss' ? '#ffb13c' : '#a56bff';
      fx.spark(e.x, e.y, col, e.type === 'boss' ? 60 : 9, e.type === 'boss' ? 480 : 230, 3.5);
      if (e.type !== 'boss' && Math.random() < 0.35) fx.addDecal(e.x, e.y, e.r * 1.1, 'scorch', rand(0, TAU), col, 0.6);
      if (src === P) {
        P.kills++; streak++; streakT = 3; bestStreak = Math.max(bestStreak, streak);
        P.hp = Math.min(P.maxHp, P.hp + P.leech);
        if (ultT <= 0) ult = Math.min(100, ult + (e.type === 'boss' ? 35 : e.type === 'crawler' ? 1.8 : 3));
        fx.addCombo(1); sfx('kill', 0.1);
        if (streak % 15 === 0) { sfx('streak', 0, streak / 15); fx.popText(P.x, P.y - 78, streak + ' 连斩！', '#ff7a4d', 1.5); }
      } else src.kills++;
      if (e.type !== 'boss') { dropCoins(e.x, e.y, FOES[e.type].gold, 120); return; }
      const who = src === P ? prof.name : src.prof.name;
      boss = null; shots.length = 0; waves.length = 0;
      dropCoins(e.x, e.y, 20 + wave * 6, 430);
      chests.push({ x: e.x, y: e.y, t: 0, got: false });
      fx.hitStop(0.16); fx.shake(20); fx.zoomPunch(0.08); fx.flash('#ffd66b', 0.55); fx.speedLines(0.6, '#ffd66b');
      fx.ring(e.x, e.y, 20, 320, '#ffd66b', 0.8); fx.ring(e.x, e.y, 10, 210, '#ff6a3c', 0.6); fx.addDecal(e.x, e.y, 110, 'crack', 0, '#ffb13c', 0.7);
      fx.killFeed(who, '深渊巨像', '👑'); fx.banner('巨像崩毁', '黄金宝箱 + 满地金雨！', '#ffd66b');
      sfx('ko'); sfx('boom');
    }
    function hitActor(a, d, x, y) {
      if (phase !== 'play') return;
      const dd = Math.hypot(a.x - x, a.y - y) || 1;
      if (a === P) {
        if (P.inv > 0) return;
        const real = d * (1 - P.armor);
        P.hp -= real; P.inv = 0.5; P.hurt = 0.25;
        P.x += (P.x - x) / dd * 14; P.y += (P.y - y) / dd * 14;
        fx.shake(7); fx.flash('#ff2f4a', 0.22); fx.popText(P.x, P.y - 50, '-' + Math.round(real), '#ff5f6e', 1.1); sfx('hit');
        if (P.hp <= 0) { P.hp = 0; finish(false); }
      } else if (a.down <= 0 && a.hurt <= 0) {
        a.hp -= d; a.hurt = 0.4;
        if (a.hp <= 0) { a.hp = 0; a.down = 7; dropCoins(a.x, a.y, Math.ceil(a.gold / 2), 240); a.gold = Math.floor(a.gold / 2); fx.killFeed('虚空魔物', a.prof.name, '💀'); }
      }
    }
    function gain(v) { P.gold += v; P.earned += v; }
    function openChest(c) {
      c.got = true; const g = 14 + wave * 6;
      gain(g); P.hp = Math.min(P.maxHp, P.hp + P.maxHp * 0.25);
      fx.popText(c.x, c.y - 30, '宝箱 +' + g + ' 金', '#ffd66b', 1.4); fx.spark(c.x, c.y, '#ffd66b', 34, 320, 4); fx.ring(c.x, c.y, 8, 120, '#ffd66b', 0.5); sfx('levelup');
    }

    /* ---------- 魔物 ---------- */
    function spawnFoe(type) {
      const b = FOES[type], a = rand(0, TAU), d = type === 'boss' ? 300 : rand(300, 500), m = hpMul() * (type === 'boss' ? 1 + 0.15 * (wave - 1) : 1);
      const e = { id: ++uid, type: type, x: P.x + Math.cos(a) * d, y: P.y + Math.sin(a) * d, r: b.r, hp: b.hp * m, maxHp: b.hp * m, trail: b.hp * m, spd: b.spd * (1 + 0.04 * wave) * rand(0.9, 1.1),
        dmg: b.dmg + wave * 1.6, spawn: type === 'boss' ? 1.1 : 0.55, kx: 0, ky: 0, stun: 0, flash: 0, st: 0, t: 0, cd: rand(1, 2.2), hitCd: 0, ang: 0, aim: 0, tg: P, think: 0, n: 0, seed: rand(0, 9), dead: false };
      keepIn(e, b.r + 20); foes.push(e);
      return e;
    }
    function shoot(x, y, a, spd, dmg, col) {
      if (shots.length < 120) shots.push({ x: x, y: y, vx: Math.cos(a) * spd, vy: Math.sin(a) * spd, t: 3.6, dmg: dmg, col: col });
    }
    function updateFoe(e, dt) {
      if (e.spawn > 0) { e.spawn -= dt; return; }
      e.flash -= dt; e.hitCd -= dt; e.cd -= dt; e.think -= dt; e.trail = lerp(e.trail, e.hp, 1 - Math.exp(-dt * 4));
      if (e.think <= 0 || (e.tg !== P && e.tg.down > 0)) {
        e.think = 0.6; e.tg = P;
        for (let i = 0; i < rivals.length; i++) if (rivals[i].down <= 0 && dist(e, rivals[i]) < dist(e, e.tg) * 0.7) e.tg = rivals[i];
      }
      e.x += e.kx * dt; e.y += e.ky * dt;
      const damp = Math.exp(-dt * 7); e.kx *= damp; e.ky *= damp;
      if (e.stun > 0) { e.stun -= dt; keepIn(e, e.r); return; }
      const tg = e.tg, dx = tg.x - e.x, dy = tg.y - e.y, d = Math.hypot(dx, dy) || 1, a = Math.atan2(dy, dx);
      let go = e.spd, dir = a;
      if (e.type === 'crawler') dir += Math.sin(time * 4 + e.seed) * 0.45;
      else if (e.type === 'knight') {
        if (e.st === 0 && d < 270 && e.cd <= 0) { e.st = 1; e.t = 0.75; e.aim = a; }
        if (e.st === 1) { go = 0; e.t -= dt; if (e.t <= 0) { e.st = 2; e.t = 0.5; } }
        else if (e.st === 2) { go = 580; dir = e.aim; e.t -= dt; if (e.t <= 0) { e.st = 0; e.cd = 2.4; } }
      } else if (e.type === 'orb') {
        if (d < 200) dir = a + Math.PI; else if (d < 270) { dir = a + Math.PI / 2; go *= 0.6; }
        if (e.cd <= 0 && d < 480) {
          e.cd = 2.6; const k = wave >= 4 ? 1 : 0;
          for (let i = -k; i <= k; i++) shoot(e.x, e.y - 4, a + i * 0.28, 165 + wave * 6, e.dmg, '#c77bff');
        }
      } else updateBoss(e, dt, d);
      if (e.type === 'boss' && e.st) go = 0;
      if (go && d > e.r * 0.5) { e.x += Math.cos(dir) * go * dt; e.y += Math.sin(dir) * go * dt; }
      e.ang += Math.atan2(Math.sin(dir - e.ang), Math.cos(dir - e.ang)) * Math.min(1, dt * 9);
      keepIn(e, e.r);
      if (e.hitCd <= 0 && d < e.r + 17) { e.hitCd = 0.7; hitActor(tg, e.dmg * (e.st === 2 ? 1.5 : 1), e.x, e.y); }
    }
    function updateBoss(e, dt, d) {
      const rage = timeLeft <= 0 || e.hp < e.maxHp * 0.4;
      if (e.st === 1) {
        e.t -= dt;
        if (e.t > 0) return;
        e.st = 0; e.cd = rage ? 1.7 : 2.6;
        for (let i = 0; i <= rivals.length; i++) { const a = i ? rivals[i - 1] : P; if (dist(a, e) < 165) hitActor(a, e.dmg * 1.3, e.x, e.y); }
        waves.push({ x: e.x, y: e.y, r: 80, dmg: e.dmg, hits: [] });
        fx.shake(15); fx.addDecal(e.x, e.y, 120, 'crack', rand(0, TAU), '#ff7a2f', 0.7); fx.spark(e.x, e.y + 30, '#ff9a3c', 26, 340, 4); sfx('boom');
      } else if (e.cd <= 0) {
        if (e.n++ % 2 === 0 || d < 150) { e.st = 1; e.t = rage ? 0.7 : 0.95; return; }
        const n = 12 + wave, off = rand(0, 1);
        for (let i = 0; i < n; i++) shoot(e.x, e.y - 10, off + i * TAU / n, 150 + wave * 7, e.dmg * 0.7, '#ff8a3c');
        if (foes.length < 60) for (let i = 0; i < 2 + wave; i++) spawnFoe('crawler');
        fx.ring(e.x, e.y, 20, 110, '#ff8a3c', 0.4); sfx('laser', 0.2); e.cd = rage ? 1.6 : 2.4;
      }
    }
    function director(dt) {
      timeLeft -= dt; spawnT -= dt;
      const el = WAVE_SEC - timeLeft;
      if (!bossDone && timeLeft < WAVE_SEC * 0.45) {
        bossDone = true; boss = spawnFoe('boss');
        fx.banner('深渊巨像降临', '看准红圈，冲刺穿过震地波', '#ff5a3c'); fx.shake(12); sfx('exec');
      }
      if (spawnT <= 0 && timeLeft > 0 && foes.length < (size.w < 600 ? 66 : 92)) {
        spawnT = Math.max(0.42, 1.05 - wave * 0.1);
        const n = 1 + Math.floor(rand(0.6, 1.6 + wave * 0.45));
        for (let i = 0; i < n; i++) {
          const r = Math.random();
          spawnFoe(el > 7 && r < 0.14 + wave * 0.012 ? 'knight' : (wave > 1 || el > 13) && r > 0.86 - wave * 0.012 ? 'orb' : 'crawler');
        }
      }
      if (timeLeft <= 0 && bossDone && !boss) {
        phase = 'clear'; clearT = 1.9; shots.length = 0; waves.length = 0; ultT = 0; bolts.length = 0;
        foes.forEach((e) => fx.spark(e.x, e.y, '#a56bff', 5, 180, 3)); foes.length = 0;
        P.hp = Math.min(P.maxHp, P.hp + P.maxHp * 0.4);
        fx.banner('第 ' + wave + ' 波 肃清！', wave < MAX_WAVE ? '金币回收中，铁匠铺即将开张' : '虚空熔炉已被征服', '#7dffb0'); sfx('levelup');
      }
    }

    /* ---------- 铁匠铺 ---------- */
    function rollShop() {
      const cap = wave >= 5 ? 3 : wave >= 3 ? 2 : 1;
      for (let i = 0; i < 4; i++) {
        const old = shop[i];
        if (old && old.locked && !old.sold) continue;
        if (i === 3) { const r = pick(RELICS); shop[i] = { relic: r, cost: 16 + wave * 4 + relic[r.id] * 5, locked: false, sold: false }; continue; }
        const own = weapons.filter((w) => w.star <= cap), o = own.length && Math.random() < 0.55 ? pick(own) : null;
        const star = o ? o.star : 1 + Math.floor(Math.random() * cap);
        shop[i] = { spec: o ? o.spec : SPECS[pick(SPEC_IDS)], star: star, cost: STAR_COST[star - 1], locked: false, sold: false };
      }
    }
    const blocked = (it) => it.sold || P.gold < it.cost || (!!it.spec && weapons.length >= 6 && !canMerge(it.spec.id, it.star));
    function buy(i) {
      const it = shop[i];
      if (!it || blocked(it)) return false;
      P.gold -= it.cost; it.sold = true; it.locked = false;
      if (it.spec) addWeapon(it.spec.id, it.star);
      else { relic[it.relic.id]++; recalc(); if (it.relic.id === 'hp') P.hp = Math.min(P.maxHp, P.hp + 25); sfx('levelup'); }
      return true;
    }
    function openShop() {
      phase = 'shop';
      if (auto || online) {
        // 联机模式不弹出阻塞铁匠铺，自动把金币买成最强神兵并立即进下一波！
        for (let i = 0; i < 4; i++) buy(i);
        if (online) fx.popText(P.x, P.y - 52, '⚒️ 战备自动强化完毕！', '#fde047', 1.2);
        startWave(wave + 1);
        return;
      }
      const fee = 3 + refreshN * 2;
      let used = false; /* 每次渲染只响应一次有效操作，防止重复扣金币 */
      const once = (fn) => { if (used || phase !== 'shop') return; used = true; if (fn() === false) used = false; };
      const refresh = () => once(() => { if (P.gold < fee) return false; P.gold -= fee; refreshN++; rollShop(); openShop(); return true; });
      const next = () => once(() => { startWave(wave + 1); return true; });
      const items = shop.map((it) => {
        const w = it.spec, up = !!w && !it.sold && canMerge(w.id, it.star), full = !!w && !up && weapons.length >= 6;
        return {
          icon: w ? w.icon : it.relic.icon, rarity: w ? STAR_RARE[it.star - 1] : 'relic',
          tag: it.sold ? '已售出' : up ? '✨ 购买自动升星!' : full ? '兵器位已满' : w ? '神兵' : '被动圣物',
          name: w ? w.name + ' ' + stars(it.star) : it.relic.name + (relic[it.relic.id] ? ' ×' + relic[it.relic.id] : ''),
          desc: w ? w.desc + ' · 伤害 ' + Math.round(w.dmg * STAR_DMG[it.star - 1]) + (up ? ' → 升为 ' + stars(it.star + 1) : '') : it.relic.desc,
          costText: it.sold ? '✓ 已购' : '🪙 ' + it.cost, disabled: blocked(it), locked: it.locked,
          lockLabel: it.locked ? '🔓 取消锁定' : '🔒 锁定留到下波',
          onLock: () => once(() => { if (it.sold) return false; it.locked = !it.locked; openShop(); return true; })
        };
      });
      host.showPick({
        title: '🔥 黑曜石铁匠铺', sub: '🪙 ' + P.gold + ' 金 · 六兵 ' + weapons.length + '/6：' + weapons.map((w) => w.spec.icon + '★' + w.star).join(' '), items: items,
        actions: [
          { id: 'refresh', label: '🎲 刷新商店（' + fee + ' 金）', primary: false, disabled: P.gold < fee, onClick: refresh },
          { id: 'next', label: '⚔️ 开启第 ' + (wave + 1) + ' 波 →', primary: true, disabled: false, onClick: next }
        ],
        onPick: (a, b) => {
          const key = a && typeof a === 'object' ? (a.id || (typeof b === 'number' ? b : items.indexOf(a))) : a;
          if (key === 'refresh') refresh();
          else if (key === 'next') next();
          else once(() => { if (!buy(Number(key))) return false; openShop(); return true; });
        }
      });
    }

    /* ---------- 玩家 / 宿敌 ---------- */
    function autopilot() {
      let x = -P.x * 0.002, y = -P.y * 0.002;
      for (let i = 0; i < foes.length; i++) { const e = foes[i], d = dist(e, P) || 1, k = 130 + e.r; if (d < k) { const f = (k - d) / k * 2; x += (P.x - e.x) / d * f; y += (P.y - e.y) / d * f; } }
      const c = nearest(P.x, P.y, 420, coins);
      if (c) { const d = dist(c, P) || 1; x += (c.x - P.x) / d * 0.6; y += (c.y - P.y) / d * 0.6; }
      const m = Math.hypot(x, y);
      return m > 1 ? { x: x / m, y: y / m } : { x: x, y: y };
    }
    function updatePlayer(dt) {
      const mv = auto ? autopilot() : input.getMove(), mag = Math.min(1, Math.hypot(mv.x, mv.y));
      const live = phase === 'play';
      ['atkCd', 'altCd', 'dashCd', 'dashT', 'inv', 'hurt', 'magT'].forEach((k) => { P[k] = Math.max(0, P[k] - dt); });
      P.swing = Math.max(0, P.swing - dt * 4); P.trail = lerp(P.trail, P.hp, 1 - Math.exp(-dt * 4)); P.move = mag;
      if (mag > 0.1) { P.dx = mv.x / Math.hypot(mv.x, mv.y); P.dy = mv.y / Math.hypot(mv.x, mv.y); if (P.swing <= 0) P.face = Math.atan2(P.dy, P.dx); }
      const wantDash = auto ? P.hurt > 0 : input.consume('dash'), wantAlt = auto ? P.hp < 50 : input.consume('alt'), wantUlt = auto ? foes.length > 14 : input.consume('ult');
      if (live && wantDash && P.dashCd <= 0) {
        P.dashCd = 2.4; P.dashT = 0.2; P.inv = Math.max(P.inv, 0.38); P.magT = 0.9;
        fx.ring(P.x, P.y, 20, 300, '#ffd66b', 0.45); fx.speedLines(0.35, '#d9c2ff'); sfx('dash');
      }
      if (P.dashT > 0) {
        P.x += P.dx * 780 * dt; P.y += P.dy * 780 * dt; fx.spark(P.x, P.y, '#b679ff', 2, 70, 3);
        rivals.forEach((r) => {
          if (r.down > 0 || r.stealCd > 0 || dist(r, P) > 52) return;
          if (online && r.isRemote && AR.MP) {
            r.stealCd = 3;
            AR.MP.sendEvent('steal', { target: r.pid, amt: 8 });
            fx.popText(r.x, r.y - 66, '⚡ 冲撞抢金！', '#ffd66b', 1.2); sfx('parry');
            return;
          }
          if (r.gold <= 0) return;
          const g = Math.min(8, r.gold); r.gold -= g; r.stealCd = 3; r.hurt = 0.4; dropCoins(r.x, r.y, g, 220);
          fx.popText(r.x, r.y - 66, '撞出 ' + g + ' 金！', '#ffd66b', 1.2); sfx('parry');
        });
      } else { P.x += mv.x * P.speed * dt; P.y += mv.y * P.speed * dt; }
      keepIn(P, 24);
      if (!live) return;
      if (P.atkCd <= 0 && (auto || input.isDown('atk') || input.consume('atk'))) {
        const t = nearest(P.x, P.y, 120, foes);
        if (t || !auto) {
          P.face = t ? Math.atan2(t.y - P.y, t.x - P.x) : P.face; P.atkCd = 0.42; P.swing = 1;
          fx.slashArc(P.x, P.y, 78, P.face, 2, '#fff1c9', 8); hitArc(P.x, P.y, P.face, 92, 1.05, 13 + wave * 5, P, 170, 0); sfx('slash', 0.1);
        }
      }
      if (wantAlt && P.altCd <= 0) {
        P.altCd = 7; hitArc(P.x, P.y, 0, 180, Math.PI, 10 + wave * 6, P, 620, 0.6); sweep(shots, (s) => dist(s, P) < 190);
        fx.ring(P.x, P.y, 14, 190, '#7fd4ff', 0.4); fx.shake(7); sfx('heavy');
      }
      if (wantUlt && ult >= 100 && ultT <= 0) {
        ult = 0; ultT = 4; boltT = 0; P.inv = Math.max(P.inv, 0.8);
        fx.banner('剑雨天罚', '六兵超载 · 攻速翻倍', '#ff5a7a'); fx.flash('#ffffff', 0.5); fx.zoomPunch(0.07); fx.speedLines(0.7, '#ffc94a'); sfx('exec');
      }
    }
    function updateRival(r, dt) {
      r.stealCd -= dt; r.hurt = Math.max(0, r.hurt - dt); r.swing = Math.max(0, r.swing - dt * 4); r.cd -= dt; r.think -= dt; r.trail = lerp(r.trail, r.hp, 1 - Math.exp(-dt * 4));
      if (r.isRemote) {
        const k = 1 - Math.exp(-dt * 16);
        r.x = lerp(r.x, r.tx, k); r.y = lerp(r.y, r.ty, k);
        return;
      }
      r.move = 0;
      if (r.down > 0) { r.down -= dt; if (r.down <= 0) { r.hp = r.maxHp; fx.ring(r.x, r.y, 8, 80, '#7fd4ff', 0.5); } return; }
      if (r.think <= 0 || !r.tg || r.tg.dead || r.tg.got) { r.think = 0.45; const c = nearest(r.x, r.y, 200, coins); r.tg = c && Math.random() < 0.6 ? c : nearest(r.x, r.y, 900, foes) || c; }
      if (!r.tg) return;
      const d = dist(r, r.tg) || 1, isFoe = !!r.tg.type, stop = isFoe ? r.tg.r + 46 : 4;
      r.face = Math.atan2(r.tg.y - r.y, r.tg.x - r.x);
      if (d > stop) { r.move = 1; r.x += Math.cos(r.face) * 172 * dt; r.y += Math.sin(r.face) * 172 * dt; keepIn(r, 24); }
      if (isFoe && d < stop + 26 && r.cd <= 0) { r.cd = 0.75; r.swing = 1; fx.slashArc(r.x, r.y, 70, r.face, 1.8, r.prof.color || '#7fd4ff', 6); hitArc(r.x, r.y, r.face, 84, 0.95, 13 * hpMul(), r, 90, 0); }
    }
    function updateLoot(dt) {
      const vac = phase === 'clear';
      for (let i = 0; i < coins.length; i++) {
        const c = coins[i]; c.age += dt; c.t += dt * 7;
        let who = P, d = dist(c, P);
        if (!vac && d > (P.magT > 0 ? 480 : P.mag)) {
          who = null;
          for (let j = 0; j < rivals.length; j++) if (rivals[j].down <= 0 && dist(c, rivals[j]) < 60) { who = rivals[j]; d = dist(c, who); }
        }
        if (who && c.age > 0.3) {
          const s = (vac || P.magT > 0 ? 900 : 480) * dt;
          if (d < 20 + s) { c.got = true; if (who === P) gain(c.v); else who.gold += c.v; continue; }
          c.x += (who.x - c.x) / d * s; c.y += (who.y - c.y) / d * s;
        } else { const k = Math.exp(-dt * 4); c.x += c.vx * dt; c.y += c.vy * dt; c.vx *= k; c.vy *= k; keepIn(c, 12); }
      }
      sweep(coins, (c) => c.got);
      chests.forEach((c) => { c.t += dt; if (c.t > 0.6 && dist(c, P) < 46) openChest(c); });
      sweep(chests, (c) => c.got);
    }
    function updateHazards(dt) {
      const hitAll = (test, dmg, x, y) => { let hit = null; if (test(P)) hit = P; rivals.forEach((r) => { if (!hit && r.down <= 0 && test(r)) hit = r; }); if (hit) hitActor(hit, dmg, x, y); return hit; };
      shots.forEach((s) => {
        s.t -= dt; s.x += s.vx * dt; s.y += s.vy * dt;
        if (Math.hypot(s.x, s.y) > ARENA_R) s.t = 0;
        if (hitAll((a) => dist(a, s) < 22 && !(a === P && P.inv > 0), s.dmg, s.x, s.y)) s.t = 0;
      });
      sweep(shots, (s) => s.t <= 0);
      waves.forEach((v) => {
        v.r += 270 * dt;
        const h = hitAll((a) => v.hits.indexOf(a) < 0 && Math.abs(dist(a, v) - v.r) < 15, v.dmg, v.x, v.y);
        if (h) v.hits.push(h);
      });
      sweep(waves, (v) => v.r > 380);
      beams.forEach((b) => { b.t -= dt; }); sweep(beams, (b) => b.t <= 0);
      if (ultT > 0) {
        ultT -= dt; boltT -= dt;
        while (boltT <= 0 && ultT > 0) {
          boltT += 0.085;
          const e = foes.length && Math.random() < 0.8 ? pick(foes) : null;
          bolts.push({ x: e ? e.x : P.x + rand(-420, 420), y: e ? e.y : P.y + rand(-420, 420), t: 0, hit: false, seed: rand(0, 9) });
        }
      }
      bolts.forEach((b) => {
        b.t += dt;
        if (b.t < 0.2 || b.hit) return;
        b.hit = true; hitArc(b.x, b.y, 0, 68, Math.PI, 34 + wave * 20, P, 130, 0.3);
        fx.ring(b.x, b.y, 6, 70, '#ffd66b', 0.3); fx.spark(b.x, b.y, '#fff1c9', 7, 260, 3); fx.shake(4); sfx('boom', 0.16);
        if (Math.random() < 0.4) fx.addDecal(b.x, b.y, 34, 'scorch', rand(0, TAU), '#ffb13c', 0.7);
      });
      sweep(bolts, (b) => b.t > 0.36);
    }

    /* ---------- 主循环 ---------- */
    function update(dt) {
      if (!P) return;
      dt = Math.min(dt, 0.05); time += dt;
      const frozen = fx.consumeHitStop(dt);
      fx.update(dt); syncUi(dt);
      if (frozen || phase === 'idle') return;
      orbit += dt * (ultT > 0 ? 4 : 1.1); popBudget = 5;
      if (phase === 'preview') {
        weapons.forEach((w, i) => updateWeapon(w, i, dt));
        cam.x = lerp(cam.x, 0, 1 - Math.exp(-dt * 5));
        cam.y = lerp(cam.y, 0, 1 - Math.exp(-dt * 5));
        return;
      }
      if (phase === 'over') {
        overT -= dt;
        if (overT <= 0) {
          if (auto) start(false);
          else if (online) {
            if (!resultShown) {
              resultShown = true;
              const topPlayer = [{ pid: myPid, score: P.kills * 10 + P.earned }].concat(rivals.map((r) => ({ pid: r.pid, score: r.kills * 10 + r.gold }))).sort((a, b) => b.score - a.score)[0];
              if (AR.MP) AR.MP.sendEvent('ko', { victim: myPid, killer: topPlayer ? topPlayer.pid : myPid, matchOver: true, reason: 'survivor_done' });
            }
          } else if (!resultShown) showEnd();
        }
        return;
      }
      if (phase !== 'shop') updatePlayer(dt);
      if (online && !mpSpecs && AR.MP && AR.MP.isConnected() && phase === 'play') {
        AR.MP.sendState({
          x: Math.round(P.x), y: Math.round(P.y), f: Number(P.face.toFixed(2)),
          mv: Number(P.move.toFixed(2)), sw: Number(P.swing.toFixed(2)),
          hp: Math.round(P.hp), mhp: P.maxHp, k: P.kills, g: P.earned
        });
      }
      weapons.forEach((w, i) => updateWeapon(w, i, dt));
      if (phase === 'play') {
        streakT -= dt; if (streakT <= 0) streak = 0;
        rivals.forEach((r) => updateRival(r, dt));
        for (let i = 0; i < foes.length; i++) if (!foes[i].dead) updateFoe(foes[i], dt);
        for (let i = 0; i < foes.length; i++) {
          const a = foes[i];
          for (let j = i + 1; j < foes.length; j++) {
            const b = foes[j], dx = b.x - a.x, dy = b.y - a.y, m = (a.r + b.r) * 0.85, q = dx * dx + dy * dy;
            if (q >= m * m || q < 0.01) continue;
            const d = Math.sqrt(q), f = (m - d) / d * 0.5, ka = a.type === 'boss' ? 0 : f, kb = b.type === 'boss' ? 0 : f;
            a.x -= dx * ka; a.y -= dy * ka; b.x += dx * kb; b.y += dy * kb;
          }
        }
        updateHazards(dt); sweep(foes, (e) => e.dead);
        if (phase === 'play') director(dt);
      }
      if (phase === 'play' || phase === 'clear') updateLoot(dt);
      if (phase === 'clear') {
        clearT -= dt;
        if (clearT <= 0) {
          chests.forEach(openChest); chests.length = 0; coins.forEach((c) => gain(c.v)); coins.length = 0;
          const maxW = online ? 3 : MAX_WAVE;
          if (wave >= maxW) finish(true); else { refreshN = 0; rollShop(); openShop(); }
        }
      }
      const f = 1 - Math.exp(-dt * 7); cam.x = lerp(cam.x, P.x, f); cam.y = lerp(cam.y, P.y, f);
    }
    function syncUi(dt) {
      uiT -= dt; if (uiT > 0) return; uiT = 0.1;
      const ready = ult >= 100 && phase === 'play' && !auto;
      if (ready !== lastUlt) { lastUlt = ready; host.setUltReady(ready); }
      host.setCooldowns({ alt: P.altCd / 7, dash: P.dashCd / 2.4, ult: ultT > 0 ? 1 : 1 - ult / 100 });
      const html = '<div class="hud-pill"><b>第 ' + wave + '/' + MAX_WAVE + ' 波</b><span>' + (timeLeft > 0 ? '⏱ ' + Math.ceil(timeLeft) + 's' : boss ? '👑 击败巨像' : '✅ 肃清') + '</span><span>❤️ ' + Math.ceil(P.hp) + '/' + P.maxHp + '</span><span>🪙 <b>' + P.gold + '</b></span><span>⚔️ <b>' + P.kills + '</b></span></div>' +
        '<div class="hud-pill"><span>兵器 <b>' + weapons.length + '/6</b></span>' +
        rivals.map((r) => '<span>' + esc(r.prof.name) + ' <b>' + r.kills + '</b></span>').join('') + '</div>';
      if (html !== lastHud) { lastHud = html; host.setHud(html); }
    }

    /* ---------- 绘制 ---------- */
    function dot(ctx, x, y, r, col) { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); }
    function shape(ctx, path, fill, line, lw) { if (fill) { ctx.fillStyle = fill; ctx.fill(path); } if (line) { ctx.strokeStyle = line; ctx.lineWidth = lw || 1.5; ctx.stroke(path); } }
    function circle(ctx, x, y, r, col, lw) { ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke(); }
    function drawFloor(ctx) {
      circle(ctx, 0, 0, 250, 'rgba(255,190,90,0.10)', 2); circle(ctx, 0, 0, 500, 'rgba(182,121,255,0.10)', 2);
      ctx.strokeStyle = 'rgba(255,190,90,0.08)'; ctx.lineWidth = 2; ctx.beginPath();
      for (let i = 0; i < 12; i++) { const a = i * TAU / 12; ctx.moveTo(Math.cos(a) * 250, Math.sin(a) * 250); ctx.lineTo(Math.cos(a) * 500, Math.sin(a) * 500); }
      ctx.stroke();
      const k = 0.5 + 0.5 * Math.sin(time * 2.2);
      circle(ctx, 0, 0, ARENA_R + 10, 'rgba(255,90,30,' + (0.10 + k * 0.06) + ')', 44); circle(ctx, 0, 0, ARENA_R + 4, 'rgba(255,160,50,0.28)', 16); circle(ctx, 0, 0, ARENA_R, '#ffe2a0', 3);
      ctx.save(); ctx.rotate(time * 0.03); ctx.setLineDash([26, 40]); circle(ctx, 0, 0, ARENA_R + 24, 'rgba(255,205,110,0.55)', 5); ctx.restore();
    }
    function drawTelegraphs(ctx) {
      foes.forEach((e) => {
        if (e.spawn > 0) { const c = e.type === 'boss' ? '255,110,50' : '165,107,255'; ctx.save(); ctx.translate(e.x, e.y + e.r * 0.5); ctx.scale(1, 0.5); dot(ctx, 0, 0, e.r * 1.5, 'rgba(' + c + ',0.22)'); circle(ctx, 0, 0, e.r * (1 + e.spawn), 'rgba(' + c + ',0.8)', 2.5); ctx.restore(); return; }
        if (e.st !== 1) return;
        if (e.type === 'knight') {
          const p = 1 - e.t / 0.75; ctx.save(); ctx.translate(e.x, e.y); ctx.rotate(e.aim);
          ctx.fillStyle = 'rgba(255,50,50,0.16)'; ctx.fillRect(0, -19, 300, 38); ctx.fillStyle = 'rgba(255,60,50,0.38)'; ctx.fillRect(0, -19, 300 * p, 38);
          ctx.strokeStyle = '#ff6a5a'; ctx.lineWidth = 2; ctx.strokeRect(0, -19, 300, 38); ctx.restore();
        } else { const p = clamp(1 - e.t / 0.95, 0, 1); dot(ctx, e.x, e.y, 165, 'rgba(255,50,40,0.15)'); dot(ctx, e.x, e.y, 165 * p, 'rgba(255,80,40,0.25)'); circle(ctx, e.x, e.y, 165, '#ff6a4a', 3); }
      });
      waves.forEach((v) => { const a = clamp(1 - (v.r - 80) / 320, 0.1, 1); circle(ctx, v.x, v.y, v.r, 'rgba(255,100,40,' + a * 0.35 + ')', 26); circle(ctx, v.x, v.y, v.r, 'rgba(255,225,150,' + a + ')', 4); });
    }
    function drawFoe(ctx, e) {
      if (e.spawn > 0) return;
      const hot = e.flash > 0, body = hot ? '#ffffff' : '#171126', side = Math.cos(e.ang) < 0 ? -1 : 1;
      ctx.save(); ctx.translate(e.x, e.y);
      ctx.fillStyle = 'rgba(0,0,0,0.56)'; ctx.beginPath(); ctx.ellipse(0, e.r * 1.05, e.r * 1.25, e.r * 0.46, 0, 0, TAU); ctx.fill();
      if (e.type === 'crawler') {
        ctx.scale(1.38, 1.38);
        ctx.rotate(e.ang); const s = Math.sin(time * 18 + e.seed) * 4;
        ctx.strokeStyle = '#07040e'; ctx.lineWidth = 4.6; ctx.beginPath();
        for (let i = -1; i <= 1; i++) { ctx.moveTo(i * 8, -7); ctx.lineTo(i * 10 + s * (i ? 1 : -1), -20); ctx.moveTo(i * 8, 7); ctx.lineTo(i * 10 - s * (i ? 1 : -1), 20); }
        ctx.stroke();
        ctx.strokeStyle = '#6d44c2'; ctx.lineWidth = 2.4; ctx.stroke();
        shape(ctx, SH.crawl, body, '#06030d', 3.4); shape(ctx, SH.crawl, null, '#a855f7', 1.6); shape(ctx, SH.crawlIn, '#3e2770', '#c084fc', 0.9);
        dot(ctx, 10, -4, 4.8, 'rgba(244,114,182,0.38)'); dot(ctx, 10, 4, 4.8, 'rgba(244,114,182,0.38)'); dot(ctx, 10, -4, 2.3, '#fff0f7'); dot(ctx, 10, 4, 2.3, '#fff0f7');
      } else if (e.type === 'knight') {
        ctx.scale(1.22, 1.22);
        const a = e.st ? e.aim : e.ang; ctx.save(); ctx.scale(side, 1); if (e.st === 2) ctx.rotate(0.22);
        shape(ctx, SH.kCape, '#6e1424', '#f43f5e', 1.5); shape(ctx, SH.kBody, body, '#06030d', 3.2); shape(ctx, SH.kBody, null, '#c2785c', 1.5); shape(ctx, SH.kHorn, hot ? '#ffffff' : '#ebd7b5', '#42261a', 1.2); shape(ctx, SH.kHelm, hot ? '#ffffff' : '#2d1e33', '#d98a6c', 1.4);
        shape(ctx, SH.kVisor, e.st ? '#fde047' : '#fb7185'); ctx.restore();
        ctx.rotate(a); if (e.st === 1) ctx.translate(-10 + Math.sin(time * 60) * 1.5, 0); shape(ctx, SH.lance, e.st ? '#fecdd3' : '#cbd5e1', '#f43f5e', 1.4);
      } else if (e.type === 'orb') {
        ctx.scale(1.24, 1.24);
        ctx.translate(0, -8 + Math.sin(time * 3 + e.seed) * 5); const k = e.cd < 0.5 ? 1.5 : 1 + Math.sin(time * 6) * 0.12;
        shape(ctx, SH.gem, hot ? '#ffffff' : '#4a2390', '#06030d', 3.2); shape(ctx, SH.gem, null, '#e879f9', 1.6); shape(ctx, SH.gemL, 'rgba(216,180,254,0.48)');
        dot(ctx, 0, -3, 11 * k, 'rgba(232,121,249,0.28)'); dot(ctx, 0, -3, 6 * k, 'rgba(245,208,254,0.75)'); dot(ctx, 0, -3, 3 * k, '#ffffff');
        for (let i = 0; i < 3; i++) { const a = time * 2 + i * TAU / 3; ctx.save(); ctx.translate(Math.cos(a) * 24, Math.sin(a) * 9); shape(ctx, SH.shard, '#f0abfc', '#06030d', 1.2); ctx.restore(); }
      } else {
        const up = e.st === 1 ? -46 : Math.sin(time * 4) * 5, core = e.st ? '#fff1b0' : '#ff8a3c';
        shape(ctx, SH.bHorn, hot ? '#ffffff' : '#3a2838', '#ff9a4a', 2); shape(ctx, SH.bTorso, hot ? '#ffffff' : '#15101f', '#6b4a3a', 3);
        shape(ctx, SH.bCrack, null, 'rgba(255,100,30,0.35)', 7); shape(ctx, SH.bCrack, null, core, 2.4); shape(ctx, SH.bShoulder, hot ? '#ffffff' : '#241a30', '#c07a45', 2.5);
        shape(ctx, SH.bHead, hot ? '#ffffff' : '#1d1528', '#8a5a40', 2); shape(ctx, SH.bEyes, '#ffde7a'); shape(ctx, SH.bCrown, '#f2b632', '#fff0b5', 2); dot(ctx, 0, -76, 3.5, '#ff3050');
        dot(ctx, 0, 2, 24 + Math.sin(time * 5) * 3, 'rgba(255,120,40,0.22)'); shape(ctx, SH.bCore, core, '#fff4cf', 2);
        [-1, 1].forEach((s) => { ctx.save(); ctx.translate(s * 66, 28 + up * (e.st ? 1 : s)); ctx.scale(s * 1.25, 1.25); shape(ctx, SH.bFist, hot ? '#ffffff' : '#2a1e38', '#ff8a3c', 2); ctx.restore(); });
      }
      ctx.restore();
      if (e.stun > 0) for (let i = 0; i < 3; i++) dot(ctx, e.x + Math.cos(time * 6 + i * 2.1) * 13, e.y - e.r - 12 + Math.sin(time * 6 + i * 2.1) * 4, 2.2, '#ffe27a');
      if (e.type === 'knight' && e.hp < e.maxHp) { ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(e.x - 18, e.y - 44, 36, 4); ctx.fillStyle = '#ff5a4a'; ctx.fillRect(e.x - 18, e.y - 44, 36 * clamp(e.hp / e.maxHp, 0, 1), 4); }
    }
    function drawFighter(ctx, a) {
      const me = a === P, pr = me ? prof : a.prof, ko = me ? phase === 'over' && !resultWin : a.down > 0;
      const pose = ko ? 'ko' : me && P.dashT > 0 ? 'dash' : a.hurt > 0 ? 'hurt' : a.swing > 0 ? 'slash' : me && ultT > 3.4 ? 'ult' : a.move > 0.1 ? 'run' : 'idle';
      ctx.save(); if (ko && !me) ctx.globalAlpha = 0.45;
      if (me && P.magT > 0) circle(ctx, a.x, a.y, 40 + (P.magT * 300) % 90, 'rgba(255,214,107,0.45)', 2);
      AR.drawHero(ctx, a.x, a.y, { radius: 22, face: a.face, sideView: false, time: time, move: a.move, pose: pose, swing: 1 - a.swing, swingKind: 'slash', hurt: a.hurt, block: false, parryWin: 0, stun: 0, tier: pr.tier, color: pr.color, cape: pr.cape,
        weapon: me ? 'katana' : a.weapon, weaponLen: 38, charge: 0, isPlayer: me, scale: 1, ultReady: me && ult >= 100 });
      ctx.restore();
    }
    function drawPlate(ctx, a) {
      const me = a === P, pr = me ? prof : a.prof, max = a.maxHp;
      if (a.down > 0) return;
      AR.drawNameplate(ctx, a.x, a.y - 68, { tier: pr.tier, name: pr.name, num: pr.num, isPlayer: me, hpPct: a.hp / max, trailHpPct: a.trail / max, time: time, lv: wave });
    }
    function drawWeapon(ctx, w) {
      const st = w.star, col = STAR_COL[st - 1];
      if (w.on) ART.drawRibbonTrail(ctx, w.trail, col, '#ffffff', 7 + st * 2);
      ctx.save(); ctx.translate(w.x, w.y);
      if (st >= 2 || w.glow > 0) {
        ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.05 + st * 0.018 + w.glow * 0.3;
        dot(ctx, 0, 0, w.len * 0.75, col); dot(ctx, 0, 0, w.len * 0.48, col);
        if (st === 5) { ctx.rotate(time * 1.6); ctx.globalAlpha = 0.3; ctx.beginPath(); for (let i = 0; i < 6; i++) { const a = i * TAU / 6; ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a - 0.09) * w.len, Math.sin(a - 0.09) * w.len); ctx.lineTo(Math.cos(a + 0.09) * w.len, Math.sin(a + 0.09) * w.len); } ctx.fill(); }
        ctx.restore();
      }
      ctx.rotate(w.ang); ctx.translate(-w.len * 0.4, 0);
      ART.drawWeaponDetailed(ctx, w.spec.artId, w.len, tierOf(st), ultT > 0 ? 1 : w.on ? 0.6 : 0, time);
      ctx.restore();
    }
    function drawLoot(ctx, seen) {
      coins.forEach((c) => {
        if (!seen(c, 20)) return;
        const k = Math.abs(Math.cos(c.t)) * 0.8 + 0.2, r = c.v > 2 ? 8 : 6;
        ctx.fillStyle = '#a86a10'; ctx.beginPath(); ctx.ellipse(c.x, c.y + 1.5, r * k, r, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = '#ffd24a'; ctx.beginPath(); ctx.ellipse(c.x, c.y, r * k, r, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = '#fff4c0'; ctx.fillRect(c.x - k, c.y - r * 0.5, 2 * k, r);
      });
      chests.forEach((c) => {
        const y = c.y - Math.abs(Math.sin(c.t * 4)) * 8; dot(ctx, c.x, y, 44 + Math.sin(time * 5) * 4, 'rgba(255,205,90,0.18)');
        ctx.fillStyle = '#7a4210'; ctx.fillRect(c.x - 22, y - 6, 44, 22); ctx.fillStyle = '#e0a52c'; ctx.beginPath(); ctx.moveTo(c.x - 24, y - 6); ctx.lineTo(c.x - 18, y - 20); ctx.lineTo(c.x + 18, y - 20); ctx.lineTo(c.x + 24, y - 6); ctx.fill();
        ctx.strokeStyle = '#ffe9a6'; ctx.lineWidth = 2; ctx.strokeRect(c.x - 22, y - 6, 44, 22); dot(ctx, c.x, y, 5, '#fff4c0');
      });
    }
    function drawProjectiles(ctx, seen) {
      shots.forEach((s) => { if (!seen(s, 20)) return; ctx.globalAlpha = 0.28; dot(ctx, s.x, s.y, 13, s.col); ctx.globalAlpha = 1; dot(ctx, s.x, s.y, 7, s.col); dot(ctx, s.x, s.y, 3.2, '#ffffff'); });
      beams.forEach((b) => {
        const k = b.t / 0.22; ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.a); ctx.fillStyle = b.col;
        ctx.globalAlpha = 0.22 * k; ctx.fillRect(0, -b.w * 1.8, b.len, b.w * 3.6); ctx.globalAlpha = 0.6 * k; ctx.fillRect(0, -b.w * 0.8, b.len, b.w * 1.6);
        ctx.globalAlpha = k; ctx.fillStyle = '#ffffff'; ctx.fillRect(0, -b.w * 0.3, b.len, b.w * 0.6); ctx.restore();
      });
      bolts.forEach((b) => {
        if (!seen(b, 460)) return;
        if (!b.hit) {
          const y = b.y - (1 - b.t / 0.2) * 420; ctx.fillStyle = 'rgba(255,214,107,0.25)'; ctx.fillRect(b.x - 5, y - 150, 10, 150);
          ctx.save(); ctx.translate(b.x, y - 40); ctx.rotate(Math.PI / 2); ART.drawWeaponDetailed(ctx, 'katana', 58, 'vip', 1, time); ctx.restore();
        } else {
          const k = clamp(1 - (b.t - 0.2) / 0.16, 0, 1); ctx.beginPath(); ctx.moveTo(b.x, b.y);
          for (let i = 1; i <= 7; i++) ctx.lineTo(b.x + Math.sin(b.seed + i * 5.3) * 20, b.y - i * 62);
          ctx.strokeStyle = 'rgba(255,190,90,' + k * 0.4 + ')'; ctx.lineWidth = 12; ctx.stroke(); ctx.strokeStyle = 'rgba(255,255,255,' + k + ')'; ctx.lineWidth = 3; ctx.stroke();
        }
      });
    }
    function drawBossBar(ctx, w, h, z) {
      if (!boss) return;
      const bw = Math.min(w * 0.72, 440), x = (w - bw) / 2, y = 78;
      ctx.fillStyle = 'rgba(8,5,16,0.78)'; ctx.fillRect(x - 4, y - 4, bw + 8, 18); ctx.fillStyle = '#fff0c0'; ctx.fillRect(x, y, bw * clamp(boss.trail / boss.maxHp, 0, 1), 10);
      ctx.fillStyle = timeLeft <= 0 ? '#ff2f3c' : '#ff7a2f'; ctx.fillRect(x, y, bw * clamp(boss.hp / boss.maxHp, 0, 1), 10); ctx.strokeStyle = '#e0a52c'; ctx.lineWidth = 1.5; ctx.strokeRect(x - 4, y - 4, bw + 8, 18);
      ctx.fillStyle = '#ffe9b0'; ctx.font = 'bold 13px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillText('👑 戴冠深渊巨像' + (timeLeft <= 0 ? ' · 狂暴' : ''), w / 2, y - 7);
      const dx = (boss.x - cam.x) * z, dy = (boss.y - cam.y) * z;
      if (Math.abs(dx) < w / 2 && Math.abs(dy) < h / 2) return;
      const k = Math.min((w / 2 - 28) / (Math.abs(dx) || 1), (h / 2 - 110) / (Math.abs(dy) || 1));
      ctx.save(); ctx.translate(w / 2 + dx * k, h / 2 + dy * k); ctx.rotate(Math.atan2(dy, dx)); ctx.fillStyle = '#ff7a2f'; ctx.beginPath(); ctx.moveTo(15, 0); ctx.lineTo(-9, -11); ctx.lineTo(-4, 0); ctx.lineTo(-9, 11); ctx.fill(); ctx.restore();
    }
    function draw(ctx, w, h) {
      ART.drawBackdrop(ctx, w, h, BG, { parallaxX: -cam.x * 0.06, parallaxY: -cam.y * 0.06, tint: 'rgba(6,4,16,0.20)', vignette: 0.55 });
      ART.drawAmbientDust(ctx, w, h, time, 'void');
      if (!P) return;
      const z = clamp(Math.min(w, h) / 560, 0.68, 1.15) * fx.getZoom(), hw = w / 2 / z, hh = h / 2 / z;
      const seen = (o, m) => Math.abs(o.x - cam.x) < hw + m && Math.abs(o.y - cam.y) < hh + m;
      ctx.save(); fx.applyShake(ctx); ctx.translate(w / 2, h / 2); ctx.scale(z, z); ctx.translate(-cam.x, -cam.y);
      drawFloor(ctx); fx.drawDecals(ctx); drawTelegraphs(ctx); drawLoot(ctx, seen);
      drawList.length = 0; drawList.push(P);
      rivals.forEach((r) => { if (seen(r, 80)) drawList.push(r); });
      foes.forEach((e) => { if (seen(e, e.r + 60)) drawList.push(e); });
      drawList.sort((a, b) => a.y - b.y);
      drawList.forEach((o) => { if (o.type) drawFoe(ctx, o); else drawFighter(ctx, o); });
      weapons.forEach((wp) => drawWeapon(ctx, wp));
      drawProjectiles(ctx, seen); fx.drawWorld(ctx);
      // 玩家与同场宿敌铭牌矩形碰撞避让（同时避让顶部 HUD 栏与右侧连击徽章区域）
      const minPY = cam.y - hh + 72 / z, comboActive = (fx.getCombo().count || 0) >= 2;
      const plates = [{ a: P, x: P.x, y: Math.max(minPY, P.y - 68), origY: P.y - 68, me: true }];
      rivals.forEach((r) => {
        if (r.down <= 0 && seen(r, 120)) {
          let rx = clamp(r.x, cam.x - hw + 86, cam.x + hw - 86);
          let ry = Math.max(minPY, r.y - 68);
          if (comboActive) {
            const sx = w * 0.5 + (rx - cam.x) * z, sy = h * 0.5 + (ry - cam.y) * z;
            if (sx > w - 128 && sy > 100 && sy < 250) rx -= 105 / z;
          }
          plates.push({ a: r, x: rx, y: ry, origY: r.y - 68, me: false });
        }
      });
      for (let pass = 0; pass < 3; pass++) {
        for (let i = 1; i < plates.length; i++) {
          const pi = plates[i];
          for (let j = 0; j < i; j++) {
            const pj = plates[j];
            if (Math.abs(pi.x - pj.x) < 158 && Math.abs(pi.y - pj.y) < 42) {
              pi.y = pj.y - 44;
              pi.x = clamp(pi.x + (pi.x >= pj.x ? 26 : -26), cam.x - hw + 86, cam.x + hw - 86);
            }
          }
        }
      }
      for (let i = plates.length - 1; i >= 0; i--) {
        const pl = plates[i], a = pl.a, pr = pl.me ? prof : a.prof;
        if (!pl.me && (pl.origY - pl.y > 12 || Math.abs(pl.x - a.x) > 18)) {
          ctx.save(); ctx.strokeStyle = 'rgba(253,224,71,0.34)'; ctx.lineWidth = 1.2;
          ctx.beginPath(); ctx.moveTo(a.x, pl.origY + 6); ctx.lineTo(pl.x, pl.y + 14); ctx.stroke(); ctx.restore();
        }
        AR.drawNameplate(ctx, pl.x, pl.y, {
          tier: pr.tier, name: pr.name, num: pl.me ? pr.num : 0, isPlayer: pl.me,
          isHuman: online && (pl.me || !!a.isHuman),
          hpPct: a.hp / a.maxHp, trailHpPct: a.trail / a.maxHp, time: time, lv: pl.me ? wave : 0
        });
      }
      ctx.restore();
      fx.drawScreen(ctx, w, h); drawBossBar(ctx, w, h, z);
    }

    function onNetState(msg) {
      if (!online || !msg || msg.pid === myPid) return;
      const r = remotes[msg.pid];
      if (!r) return;
      if (typeof msg.x === 'number') r.tx = msg.x;
      if (typeof msg.y === 'number') r.ty = msg.y;
      if (typeof msg.f === 'number') r.face = msg.f;
      if (typeof msg.mv === 'number') r.move = msg.mv;
      if (typeof msg.sw === 'number') r.swing = msg.sw;
      if (typeof msg.hp === 'number') r.hp = msg.hp;
      if (typeof msg.mhp === 'number') r.maxHp = Math.max(1, msg.mhp);
      if (typeof msg.k === 'number') r.kills = msg.k;
      if (typeof msg.g === 'number') r.gold = msg.g;
    }

    function onNetEvent(msg) {
      if (!online || !msg) return;
      if (msg.ev === 'steal' && msg.target === myPid && P && phase === 'play') {
        const lost = Math.min(P.gold, Number(msg.amt) || 8);
        if (lost > 0) {
          P.gold -= lost; P.hurt = 0.35;
          dropCoins(P.x, P.y, lost, 220);
          fx.popText(P.x, P.y - 60, '被真人撞掉 ' + lost + ' 金！', '#fb7185', 1.25);
          sfx('parry');
        }
      }
    }

    function onNetMatchEnd(msg) {
      if (!online) return;
      phase = 'over'; resultShown = true;
      const iWon = msg && msg.winnerPid === myPid;
      sfx(iWon ? 'win' : 'ko');
      const winObj = (msg && msg.room && msg.room.players || []).find((p) => p.pid === msg.winnerPid);
      const stat = (label, value) => ({ label: label, value: value });
      AR.STATS.recordRun('survivor', { win: iWon, kills: P ? P.kills : 0, streak: bestStreak, combo: bestCombo, wave: wave, lv: wave });
      host.showResult({
        online: true, win: iWon, badge: iWon ? '👑 真人割草冠军' : '🔥 同场激战结束',
        title: iWon ? '六兵无双 · 真人榜首！' : ((winObj ? winObj.name : '对手') + ' 夺得榜首！'),
        note: msg && msg.reason === 'opponent_left' ? '对手已离开房间' : ('累计击杀 ' + (P ? P.kills : 0) + ' · 金币 ' + (P ? P.earned : 0)),
        stats: [stat('真人击杀', P ? P.kills : 0), stat('累计金币', P ? P.earned : 0), stat('最高连斩', bestStreak), stat('升星次数', merges)]
      });
    }

    return {
      title: '六兵无双 · 真人联机割草',
      desc: '2~4 位真人同场割草抢金 · 冲刺可撞飞抢对方金币 · 零打断自动升星',
      keysHint: 'WASD / 方向键移动 · 攻击键斩击 · 副技能震退 · Space 冲刺抢金 · Q 剑雨天罚',
      touchLabels: { atk: '斩击', alt: '震退', dash: '冲刺', ult: '剑雨' },
      start: start,
      onNetRoom: syncOnlineRoom,
      onNetMatchStart: (msg) => { syncOnlineRoom(msg.room, myPid, true); },
      onNetState: onNetState,
      onNetEvent: onNetEvent,
      onNetMatchEnd: onNetMatchEnd,
      resize: (w, h) => { size = { w: w, h: h }; },
      onProfile: (p) => { prof = p; },
      update: update,
      draw: draw,
      getState: () => ({
        mode: 'survivor', online: online, phase: phase, auto: auto, over: phase === 'over', win: phase === 'over' && resultWin, time: time,
        wave: wave, maxWave: online ? 3 : MAX_WAVE, timeLeft: Math.max(0, timeLeft),
        hp: P ? P.hp : 0, maxHp: P ? P.maxHp : 0, gold: P ? P.gold : 0, kills: P ? P.kills : 0, x: P ? P.x : 0, y: P ? P.y : 0,
        streak: streak, bestStreak: bestStreak, bestCombo: Math.max(bestCombo, fx.getCombo().maxCombo || 0), merges: merges,
        ult: ult, ultActive: ultT > 0, enemies: P ? foes.length : 0, coins: P ? coins.length : 0,
        boss: boss ? { hp: boss.hp, maxHp: boss.maxHp } : null, relics: Object.assign({}, relic),
        weapons: P ? weapons.map((w) => ({ id: w.spec.id, star: w.star, tier: tierOf(w.star) })) : [],
        rivals: P ? rivals.map((r) => ({ name: r.prof.name, kills: r.kills, gold: r.gold, hp: r.hp, down: r.down > 0, human: !!r.isHuman })) : [],
        shop: P ? shop.map((s) => ({ id: s.spec ? s.spec.id : s.relic.id, star: s.star || 0, cost: s.cost, locked: s.locked, sold: s.sold })) : []
      })
    };
  };
})();
