// AiLGNS 域名战斗实验室 · 旗舰共享战斗内核（分层街机音效 + 电影 FX 池 + 生涯段位 + Opus 5.6 渲染桥接 + 双端操控）
(function () {
  "use strict";

  var VIP_POOL = [
    { name: "发财.ailgns", tier: "vip", num: 1, color: "#f59e0b", cape: "#581c87" },
    { name: "局长.ailgns", tier: "vip", num: 8, color: "#a855f7", cape: "#4c1d95" },
    { name: "龙王.ailgns", tier: "vip", num: 66, color: "#f43f5e", cape: "#881337" },
    { name: "战神.ailgns", tier: "vip", num: 88, color: "#eab308", cape: "#78350f" },
    { name: "888.ailgns", tier: "vip", num: 18, color: "#fb923c", cape: "#7c2d12" }
  ];
  var GEN_POOL = [
    { name: "暴富.ailgns", tier: "genesis", num: 520, color: "#fbbf24", cape: "#7f1d1d" },
    { name: "阿努比斯.ailgns", tier: "genesis", num: 1314, color: "#86db02", cape: "#14532d" },
    { name: "千倍.ailgns", tier: "genesis", num: 2048, color: "#38bdf8", cape: "#0c4a6e" },
    { name: "剑圣.ailgns", tier: "genesis", num: 3699, color: "#c084fc", cape: "#581c87" },
    { name: "金鳞.ailgns", tier: "genesis", num: 6688, color: "#facc15", cape: "#713f12" }
  ];
  var NORM_POOL = [
    { name: "冲鸭.ailgns", tier: "normal", num: 0, color: "#38bdf8", cape: "#1e3a8a" },
    { name: "夜行者.ailgns", tier: "normal", num: 0, color: "#34d399", cape: "#065f46" },
    { name: "小红帽.ailgns", tier: "normal", num: 0, color: "#fb7185", cape: "#9f1239" },
    { name: "狂风.ailgns", tier: "normal", num: 0, color: "#60a5fa", cape: "#1e40af" },
    { name: "铁头娃.ailgns", tier: "normal", num: 0, color: "#94a3b8", cape: "#334155" },
    { name: "电光侠.ailgns", tier: "normal", num: 0, color: "#2dd4bf", cape: "#115e59" }
  ];

  function pad4(n) {
    var s = String(Math.max(0, Math.floor(Number(n) || 0)));
    while (s.length < 4) s = "0" + s;
    return s;
  }

  function pickBotProfile(idx, preferTier) {
    var pool = preferTier === "vip" ? VIP_POOL : (preferTier === "genesis" ? GEN_POOL : (preferTier === "normal" ? NORM_POOL : null));
    if (!pool) {
      var r = Math.abs(idx) % 6;
      pool = r === 0 ? VIP_POOL : (r <= 2 ? GEN_POOL : NORM_POOL);
    }
    var p = pool[Math.abs(idx) % pool.length];
    return { name: p.name, tier: p.tier, num: p.num, color: p.color, cape: p.cape };
  }

  function formatBadge(p) {
    if (!p) return "侠客.ailgns";
    var nm = p.name || "侠客.ailgns";
    if (p.tier === "vip") return "👑 创世 #" + pad4(p.num || 1) + " · " + nm;
    if (p.tier === "genesis") return "🏅 创世 #" + pad4(p.num || 520) + " · " + nm;
    return nm;
  }

  // 分层 Web Audio 零外链街机战斗音效
  var SFX = (function () {
    var ctx = null, muted = false;
    function ensure() {
      if (muted) return null;
      if (!ctx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (AC) ctx = new AC();
      }
      if (ctx && ctx.state === "suspended") {
        try { ctx.resume(); } catch (e) {}
      }
      return ctx;
    }
    function tone(type, f0, f1, dur, vol, delay) {
      var c = ensure(); if (!c) return;
      var t = c.currentTime + (delay || 0);
      var o = c.createOscillator(), g = c.createGain();
      o.type = type;
      o.frequency.setValueAtTime(Math.max(20, f0), t);
      if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vol || 0.13, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(c.destination);
      o.start(t); o.stop(t + dur + 0.025);
    }
    function noise(dur, vol, freq, kind) {
      var c = ensure(); if (!c) return;
      var n = Math.max(64, Math.floor(c.sampleRate * dur));
      var buf = c.createBuffer(1, n, c.sampleRate), ch = buf.getChannelData(0);
      for (var i = 0; i < n; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / n);
      var src = c.createBufferSource(); src.buffer = buf;
      var flt = c.createBiquadFilter();
      flt.type = kind || (freq > 1000 ? "highpass" : "lowpass");
      flt.frequency.value = freq || 900;
      var g = c.createGain();
      g.gain.setValueAtTime(vol || 0.12, c.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + dur);
      src.connect(flt); flt.connect(g); g.connect(c.destination);
      src.start();
    }
    return {
      isMuted: function () { return muted; },
      toggle: function () { muted = !muted; return muted; },
      slash: function () {
        noise(0.075, 0.11, 1800, "bandpass");
        tone("triangle", 580, 190, 0.075, 0.09);
      },
      heavy: function () {
        noise(0.15, 0.17, 520, "lowpass");
        tone("sawtooth", 240, 62, 0.17, 0.15);
        tone("sine", 110, 42, 0.18, 0.12, 0.01);
      },
      hit: function () {
        tone("square", 175, 56, 0.085, 0.12);
        noise(0.06, 0.11, 450, "lowpass");
      },
      crit: function () {
        tone("sawtooth", 740, 130, 0.17, 0.16);
        tone("triangle", 1280, 480, 0.15, 0.13, 0.018);
        tone("sine", 95, 34, 0.2, 0.17);
        noise(0.12, 0.16, 1300, "bandpass");
      },
      parry: function () {
        // 只狼级清越钢刃双谐波钟鸣 DING!
        tone("sine", 1568, 2349, 0.22, 0.17);
        tone("triangle", 2637, 2093, 0.28, 0.13, 0.012);
        tone("sine", 3136, 2860, 0.24, 0.07, 0.02);
        noise(0.05, 0.09, 2600, "highpass");
      },
      dash: function () {
        noise(0.11, 0.1, 2200, "bandpass");
        tone("sine", 420, 880, 0.09, 0.08);
      },
      jump: function () {
        tone("sine", 260, 600, 0.1, 0.09);
      },
      laser: function () {
        tone("sawtooth", 1040, 210, 0.24, 0.15);
        tone("sine", 1640, 520, 0.2, 0.08, 0.015);
        noise(0.18, 0.13, 1700, "bandpass");
      },
      boom: function () {
        tone("sawtooth", 130, 30, 0.36, 0.2);
        tone("sine", 78, 26, 0.38, 0.22);
        noise(0.32, 0.22, 320, "lowpass");
      },
      levelup: function () {
        tone("triangle", 523, 523, 0.1, 0.13, 0);
        tone("triangle", 659, 659, 0.1, 0.13, 0.07);
        tone("triangle", 784, 1046, 0.22, 0.15, 0.14);
      },
      merge: function () {
        [523, 659, 784, 1046, 1318].forEach(function (f, i) {
          tone("triangle", f, f * 1.03, 0.2, 0.12, i * 0.055);
        });
      },
      exec: function () {
        tone("sine", 180, 36, 0.42, 0.22);
        tone("sawtooth", 960, 140, 0.26, 0.16, 0.04);
        tone("triangle", 1980, 740, 0.28, 0.14, 0.06);
        noise(0.24, 0.2, 1100, "bandpass");
      },
      kill: function () {
        tone("sawtooth", 440, 659, 0.11, 0.12, 0);
        tone("triangle", 880, 1318, 0.2, 0.14, 0.07);
      },
      streak: function (n) {
        var base = 440 * Math.pow(1.08, Math.min(8, Math.max(1, n || 1)));
        tone("triangle", base, base * 1.25, 0.14, 0.13, 0);
        tone("triangle", base * 1.5, base * 2, 0.24, 0.15, 0.08);
      },
      ko: function () {
        tone("sawtooth", 175, 38, 0.44, 0.22, 0);
        tone("triangle", 660, 115, 0.36, 0.16, 0.04);
        noise(0.32, 0.22, 460, "lowpass");
      },
      win: function () {
        [523, 659, 784, 1046, 1318].forEach(function (f, i) {
          tone("triangle", f, f * 1.02, 0.24, 0.14, i * 0.085);
        });
      }
    };
  })();

  // 持久化生涯战绩与 5 档荣耀段位
  var STATS = (function () {
    var KEY = "ailgns_arena_stats_v2";
    var RANKS = [
      { min: 1400, title: "创世战神", icon: "👑", color: "#fde047" },
      { min: 700, title: "紫金统领", icon: "🔱", color: "#c084fc" },
      { min: 320, title: "黄金战将", icon: "🏅", color: "#fbbf24" },
      { min: 120, title: "白银剑豪", icon: "⚔️", color: "#7dd3fc" },
      { min: 0, title: "青铜侠客", icon: "🛡️", color: "#cbd5e1" }
    ];
    function empty() {
      return { runs: 0, wins: 0, totalKills: 0, bestKills: 0, bestStreak: 0, bestCombo: 0, bestWave: 0, score: 0, byMode: {} };
    }
    function load() {
      try {
        var raw = localStorage.getItem(KEY);
        if (!raw) return empty();
        var j = JSON.parse(raw);
        if (!j || typeof j !== "object") return empty();
        return Object.assign(empty(), j);
      } catch (e) {
        return empty();
      }
    }
    function save(st) {
      try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {}
    }
    function getRank(stObj) {
      var st = stObj || load();
      var sc = st.score || 0;
      for (var i = 0; i < RANKS.length; i++) {
        if (sc >= RANKS[i].min) {
          var next = i > 0 ? RANKS[i - 1].min : RANKS[i].min;
          return { title: RANKS[i].title, icon: RANKS[i].icon, color: RANKS[i].color, score: sc, nextScore: next };
        }
      }
      return { title: "青铜侠客", icon: "🛡️", color: "#cbd5e1", score: sc, nextScore: 120 };
    }
    function recordRun(modeId, data) {
      var st = load();
      var d = data || {};
      st.runs += 1;
      if (d.win) st.wins += 1;
      var k = Math.max(0, Math.floor(d.kills || 0));
      var sr = Math.max(0, Math.floor(d.streak || 0));
      var cb = Math.max(0, Math.floor(d.combo || 0));
      var wv = Math.max(0, Math.floor(d.wave || 0));
      st.totalKills += k;
      if (k > st.bestKills) st.bestKills = k;
      if (sr > st.bestStreak) st.bestStreak = sr;
      if (cb > st.bestCombo) st.bestCombo = cb;
      if (wv > st.bestWave) st.bestWave = wv;
      var gain = (d.win ? 65 : 15) + k * 8 + sr * 14 + Math.min(40, cb) + wv * 10;
      st.score = (st.score || 0) + gain;
      if (!st.byMode) st.byMode = {};
      var bm = st.byMode[modeId] || { runs: 0, wins: 0, best: 0 };
      bm.runs += 1;
      if (d.win) bm.wins += 1;
      bm.best = Math.max(bm.best || 0, k, sr, wv);
      st.byMode[modeId] = bm;
      save(st);
      return st;
    }
    return { load: load, recordRun: recordRun, getRank: getRank };
  })();

  // 电影级零 shadowBlur 战斗特效管理器
  function createFX() {
    var parts = [], arcs = [], texts = [], rings = [], banners = [];
    var decals = [], parries = [], feeds = [];
    var shakeMag = 0, hitStopLeft = 0, flashAlpha = 0, flashColor = "#ffffff";
    var zoomAdd = 0, speedAlpha = 0, speedColor = "#fde047";
    var comboCount = 0, maxCombo = 0, comboTimer = 0, comboMaxTimer = 3.2;

    return {
      reset: function () {
        parts.length = 0; arcs.length = 0; texts.length = 0; rings.length = 0;
        banners.length = 0; decals.length = 0; parries.length = 0; feeds.length = 0;
        shakeMag = 0; hitStopLeft = 0; flashAlpha = 0; zoomAdd = 0; speedAlpha = 0;
        comboCount = 0; maxCombo = 0; comboTimer = 0;
      },
      hitStop: function (sec) { if (sec > hitStopLeft) hitStopLeft = sec; },
      shake: function (mag) { if (mag > shakeMag) shakeMag = mag; },
      zoomPunch: function (amt) { zoomAdd = Math.min(0.11, Math.max(zoomAdd, amt || 0.05)); },
      flash: function (color, alpha) { flashColor = color || "#ffffff"; flashAlpha = Math.max(flashAlpha, alpha || 0.28); },
      speedLines: function (alpha, color) {
        speedAlpha = Math.max(speedAlpha, alpha || 0.65);
        speedColor = color || "#fde047";
      },
      addDecal: function (x, y, r, kind, angle, color, scaleY) {
        if (decals.length >= 24) decals.shift();
        decals.push({
          x: x, y: y, r: r || 42, kind: kind || "crack",
          angle: angle || 0, color: color || "#a855f7",
          scaleY: scaleY || 0, life: 9.0, max: 9.0
        });
      },
      parryFlash: function (x, y, color) {
        parries.push({ x: x, y: y, color: color || "#fde047", life: 0.34, max: 0.34 });
      },
      spark: function (x, y, color, count, speed, size) {
        var n = Math.min(28, count || 10), sp = speed || 250, sz = size || 3.4;
        for (var i = 0; i < n; i++) {
          if (parts.length > 140) parts.shift();
          var a = Math.random() * Math.PI * 2, v = sp * (0.35 + Math.random() * 0.85);
          parts.push({
            x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
            life: 0.22 + Math.random() * 0.26, max: 0.48,
            c: color || "#fde047", sz: sz * (0.6 + Math.random() * 0.7)
          });
        }
      },
      ring: function (x, y, r0, r1, color, life) {
        rings.push({ x: x, y: y, r0: r0, r1: r1, c: color || "#fde047", life: life || 0.28, max: life || 0.28 });
      },
      slashArc: function (x, y, radius, angle, spread, color, width) {
        arcs.push({ x: x, y: y, r: radius, a: angle, sp: spread || 1.65, c: color || "#a855f7", w: width || 14, life: 0.17, max: 0.17 });
      },
      popText: function (x, y, text, color, scale) {
        if (texts.length > 18) texts.shift();
        var jx = (Math.random() - 0.5) * 28;
        var jy = (Math.random() - 0.5) * 14;
        texts.push({ x: x + jx, y: y + jy, vy: -88, t: String(text), c: color || "#fde047", s: scale || 1, life: 0.72, max: 0.72 });
      },
      banner: function (title, sub, color) {
        if (banners.length > 2) banners.shift();
        banners.push({ title: title, sub: sub || "", c: color || "#fde047", life: 1.7, max: 1.7 });
      },
      killFeed: function (killerName, victimName, icon) {
        if (feeds.length >= 4) feeds.shift();
        feeds.push({
          text: String(killerName || "") + " " + (icon || "⚔️") + " " + String(victimName || ""),
          life: 3.0, max: 3.0
        });
      },
      addCombo: function (n) {
        comboCount += (n || 1);
        if (comboCount > maxCombo) maxCombo = comboCount;
        comboTimer = comboMaxTimer;
      },
      resetCombo: function () { comboCount = 0; comboTimer = 0; },
      getCombo: function () { return { count: comboCount, maxCombo: maxCombo, timer: comboTimer, maxTimer: comboMaxTimer }; },
      consumeHitStop: function (dt) {
        if (hitStopLeft > 0) { hitStopLeft = Math.max(0, hitStopLeft - dt); return true; }
        return false;
      },
      getZoom: function () { return 1 + zoomAdd; },
      update: function (dt) {
        shakeMag = Math.max(0, shakeMag - dt * 44);
        flashAlpha = Math.max(0, flashAlpha - dt * 2.4);
        zoomAdd = Math.max(0, zoomAdd - dt * 0.42);
        speedAlpha = Math.max(0, speedAlpha - dt * 2.1);
        if (comboTimer > 0) {
          comboTimer -= dt;
          if (comboTimer <= 0) { comboCount = 0; comboTimer = 0; }
        }
        var i;
        for (i = decals.length - 1; i >= 0; i--) {
          decals[i].life -= dt;
          if (decals[i].life <= 0) decals.splice(i, 1);
        }
        for (i = parries.length - 1; i >= 0; i--) {
          parries[i].life -= dt;
          if (parries[i].life <= 0) parries.splice(i, 1);
        }
        for (i = parts.length - 1; i >= 0; i--) {
          var p = parts[i]; p.life -= dt;
          if (p.life <= 0) { parts.splice(i, 1); continue; }
          p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.91; p.vy *= 0.91;
        }
        for (i = arcs.length - 1; i >= 0; i--) {
          arcs[i].life -= dt; if (arcs[i].life <= 0) arcs.splice(i, 1);
        }
        for (i = rings.length - 1; i >= 0; i--) {
          rings[i].life -= dt; if (rings[i].life <= 0) rings.splice(i, 1);
        }
        for (i = texts.length - 1; i >= 0; i--) {
          var tx = texts[i]; tx.life -= dt;
          if (tx.life <= 0) { texts.splice(i, 1); continue; }
          tx.y += tx.vy * dt; tx.vy *= 0.92;
        }
        for (i = banners.length - 1; i >= 0; i--) {
          banners[i].life -= dt; if (banners[i].life <= 0) banners.splice(i, 1);
        }
        for (i = feeds.length - 1; i >= 0; i--) {
          feeds[i].life -= dt; if (feeds[i].life <= 0) feeds.splice(i, 1);
        }
      },
      applyShake: function (ctx) {
        if (shakeMag > 0.25) {
          ctx.translate((Math.random() - 0.5) * shakeMag * 2, (Math.random() - 0.5) * shakeMag * 2);
        }
      },
      drawDecals: function (ctx) {
        var ART = window.ARENA_ART;
        if (!ART || !ART.drawFloorDecal) return;
        for (var i = 0; i < decals.length; i++) {
          var dc = decals[i];
          ART.drawFloorDecal(ctx, {
            x: dc.x, y: dc.y, r: dc.r, kind: dc.kind, angle: dc.angle,
            color: dc.color, scaleY: dc.scaleY,
            alpha: Math.min(0.92, (dc.life / dc.max) * 1.45)
          });
        }
      },
      drawWorld: function (ctx) {
        var i, ART = window.ARENA_ART;
        for (i = 0; i < rings.length; i++) {
          var rg = rings[i], k = 1 - rg.life / rg.max;
          var rr = rg.r0 + (rg.r1 - rg.r0) * k;
          ctx.save();
          ctx.strokeStyle = rg.c;
          ctx.globalAlpha = Math.max(0, (1 - k) * 0.28);
          ctx.lineWidth = (5 * (1 - k) + 2) * 2.4;
          ctx.beginPath(); ctx.arc(rg.x, rg.y, rr, 0, Math.PI * 2); ctx.stroke();
          ctx.globalAlpha = Math.max(0, 1 - k);
          ctx.lineWidth = 4 * (1 - k) + 1;
          ctx.beginPath(); ctx.arc(rg.x, rg.y, rr, 0, Math.PI * 2); ctx.stroke();
          ctx.restore();
        }
        for (i = 0; i < arcs.length; i++) {
          var ac = arcs[i], a = ac.life / ac.max;
          ctx.save();
          ctx.lineCap = "round";
          ctx.globalCompositeOperation = "lighter";
          ctx.globalAlpha = a * 0.26;
          ctx.strokeStyle = ac.c; ctx.lineWidth = ac.w * a * 2.3;
          ctx.beginPath(); ctx.arc(ac.x, ac.y, ac.r, ac.a - ac.sp * 0.52, ac.a + ac.sp * 0.52); ctx.stroke();
          ctx.globalAlpha = a * 0.85;
          ctx.lineWidth = ac.w * a;
          ctx.beginPath(); ctx.arc(ac.x, ac.y, ac.r, ac.a - ac.sp * 0.5, ac.a + ac.sp * 0.5); ctx.stroke();
          ctx.globalCompositeOperation = "source-over";
          ctx.strokeStyle = "#ffffff"; ctx.lineWidth = Math.max(2, ac.w * a * 0.34);
          ctx.beginPath(); ctx.arc(ac.x, ac.y, ac.r, ac.a - ac.sp * 0.42, ac.a + ac.sp * 0.42); ctx.stroke();
          ctx.restore();
        }
        if (ART && ART.drawParryFlash) {
          for (i = 0; i < parries.length; i++) {
            var pf = parries[i];
            ART.drawParryFlash(ctx, pf.x, pf.y, 1 - pf.life / pf.max, pf.color);
          }
        }
        for (i = 0; i < parts.length; i++) {
          var p = parts[i], al = Math.max(0, Math.min(1, (p.life / p.max) * 1.4));
          ctx.save();
          ctx.globalAlpha = al;
          ctx.fillStyle = p.c;
          ctx.beginPath(); ctx.arc(p.x, p.y, p.sz, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
        }
        for (i = 0; i < texts.length; i++) {
          var tx = texts[i], tal = Math.min(1, (tx.life / tx.max) * 1.6);
          ctx.save(); ctx.globalAlpha = tal;
          ctx.font = "900 " + Math.round(16 * tx.s) + "px -apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif";
          ctx.textAlign = "center"; ctx.lineWidth = 4; ctx.strokeStyle = "rgba(6,4,16,0.92)";
          ctx.strokeText(tx.t, tx.x, tx.y);
          ctx.fillStyle = tx.c; ctx.fillText(tx.t, tx.x, tx.y);
          ctx.restore();
        }
      },
      drawScreen: function (ctx, w, h) {
        var ART = window.ARENA_ART;
        if (flashAlpha > 0.01) {
          ctx.save(); ctx.globalAlpha = flashAlpha; ctx.fillStyle = flashColor; ctx.fillRect(0, 0, w, h); ctx.restore();
        }
        if (speedAlpha > 0.02) {
          ctx.save();
          ctx.globalCompositeOperation = "lighter";
          ctx.strokeStyle = speedColor;
          var cx = w * 0.5, cy = h * 0.5, R = Math.hypot(cx, cy);
          for (var s = 0; s < 22; s++) {
            var ang = (s / 22) * Math.PI * 2 + (s % 3) * 0.05;
            var r0 = R * (0.58 + (s % 4) * 0.05);
            ctx.globalAlpha = speedAlpha * (0.28 + (s % 3) * 0.14);
            ctx.lineWidth = 1.5 + (s % 3);
            ctx.beginPath();
            ctx.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0);
            ctx.lineTo(cx + Math.cos(ang) * (R + 20), cy + Math.sin(ang) * (R + 20));
            ctx.stroke();
          }
          ctx.restore();
        }
        if (comboCount >= 2 && ART && ART.drawComboGauge) {
          var isSmall = w < 640;
          var gx = isSmall ? w - 44 : w - 72;
          var gy = isSmall ? Math.min(182, h * 0.28) : Math.min(235, h * 0.4);
          ctx.save();
          ctx.translate(gx, gy);
          if (isSmall) ctx.scale(0.7, 0.7);
          ART.drawComboGauge(ctx, 0, 0, comboCount, comboTimer, comboMaxTimer);
          ctx.restore();
        }
        if (feeds.length) {
          ctx.save();
          ctx.font = "800 11.5px -apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif";
          ctx.textAlign = "right"; ctx.textBaseline = "middle";
          var fy = w < 640 ? 96 : 112;
          for (var f = 0; f < feeds.length; f++) {
            var it = feeds[f], fal = Math.min(1, it.life * 2.2);
            var tw = ctx.measureText(it.text).width + 18;
            ctx.globalAlpha = fal * 0.82;
            ctx.fillStyle = "rgba(10, 8, 26, 0.84)";
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(w - 12 - tw, fy - 11, tw, 22, 7);
            else ctx.rect(w - 12 - tw, fy - 11, tw, 22);
            ctx.fill();
            ctx.strokeStyle = "rgba(251, 191, 36, 0.38)"; ctx.lineWidth = 1; ctx.stroke();
            ctx.globalAlpha = fal;
            ctx.fillStyle = "#fef3c7";
            ctx.fillText(it.text, w - 21, fy + 0.5);
            fy += 26;
          }
          ctx.restore();
        }
        if (banners.length) {
          var b = banners[banners.length - 1], bal = Math.min(1, b.life * 2.5);
          ctx.save(); ctx.globalAlpha = bal;
          var by = Math.max(84, h * 0.17);
          var bw = Math.min(w - 32, 370), bh = b.sub ? 58 : 42;
          ctx.fillStyle = "rgba(10, 7, 24, 0.86)";
          ctx.beginPath();
          if (ctx.roundRect) ctx.roundRect(w * 0.5 - bw * 0.5, by - 26, bw, bh, 14);
          else ctx.rect(w * 0.5 - bw * 0.5, by - 26, bw, bh);
          ctx.fill();
          ctx.strokeStyle = b.c; ctx.lineWidth = 1.8; ctx.stroke();
          ctx.textAlign = "center"; ctx.fillStyle = b.c;
          ctx.font = "900 17px -apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif";
          ctx.fillText(b.title, w * 0.5, by - 1);
          if (b.sub) {
            ctx.fillStyle = "#e2dbff"; ctx.font = "700 12px -apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif";
            ctx.fillText(b.sub, w * 0.5, by + 20);
          }
          ctx.restore();
        }
      }
    };
  }

  function drawHero(ctx, x, y, opts) {
    if (window.ARENA_ART && window.ARENA_ART.drawWarrior) {
      window.ARENA_ART.drawWarrior(ctx, x, y, opts);
    }
  }

  function drawNameplate(ctx, x, y, opts) {
    if (window.ARENA_ART && window.ARENA_ART.drawNameplatePro) {
      window.ARENA_ART.drawNameplatePro(ctx, x, y, opts);
    }
  }

  // 键鼠 + 手机多指独立并发操控器
  function createInput() {
    var keys = Object.create(null);
    var pressed = Object.create(null);
    var held = Object.create(null);
    var mouse = { x: 0, y: 0, down: false, right: false };
    var touch = { active: false, dx: 0, dy: 0, pid: null, cx: 0, cy: 0 };

    function setAct(act, isDown) {
      if (isDown && !held[act]) pressed[act] = true;
      held[act] = !!isDown;
    }

    var MAP = {
      KeyJ: "atk", KeyK: "alt", Space: "dash", KeyQ: "ult", KeyE: "ult",
      KeyW: "jump", ArrowUp: "jump", KeyS: "down", ArrowDown: "down"
    };

    window.addEventListener("keydown", function (e) {
      if (document.activeElement && document.activeElement.tagName === "INPUT") return;
      keys[e.code] = true;
      if (MAP[e.code]) {
        setAct(MAP[e.code], true);
        if (e.code === "Space" || e.code.indexOf("Arrow") === 0) e.preventDefault();
      }
    });
    window.addEventListener("keyup", function (e) {
      keys[e.code] = false;
      if (MAP[e.code]) setAct(MAP[e.code], false);
    });
    window.addEventListener("blur", function () {
      Object.keys(keys).forEach(function (k) { keys[k] = false; });
      Object.keys(held).forEach(function (k) { held[k] = false; });
      touch.active = false; touch.dx = 0; touch.dy = 0; touch.pid = null;
    });

    function bindCanvas(cv) {
      cv.addEventListener("mousemove", function (e) {
        var r = cv.getBoundingClientRect();
        mouse.x = e.clientX - r.left; mouse.y = e.clientY - r.top;
      });
      cv.addEventListener("mousedown", function (e) {
        if (e.button === 0) { mouse.down = true; setAct("atk", true); }
        else if (e.button === 2) { mouse.right = true; setAct("alt", true); }
      });
      window.addEventListener("mouseup", function (e) {
        if (e.button === 0) { mouse.down = false; setAct("atk", false); }
        else if (e.button === 2) { mouse.right = false; setAct("alt", false); }
      });
      cv.addEventListener("contextmenu", function (e) { e.preventDefault(); });
    }

    function bindTouch(zone, base, knob, cluster) {
      var MAX_R = 40;
      zone.addEventListener("pointerdown", function (e) {
        if (touch.pid !== null) return;
        e.preventDefault();
        touch.pid = e.pointerId; touch.active = true;
        var br = base.getBoundingClientRect();
        touch.cx = br.left + br.width * 0.5;
        touch.cy = br.top + br.height * 0.5;
        try { zone.setPointerCapture(e.pointerId); } catch (err) {}
        moveJoy(e.clientX, e.clientY);
      });
      zone.addEventListener("pointermove", function (e) {
        if (e.pointerId !== touch.pid) return;
        e.preventDefault();
        moveJoy(e.clientX, e.clientY);
      });
      function endJoy(e) {
        if (e.pointerId !== touch.pid) return;
        touch.pid = null; touch.active = false; touch.dx = 0; touch.dy = 0;
        knob.style.transform = "translate(0px, 0px)";
        setAct("jump", false); setAct("down", false);
      }
      zone.addEventListener("pointerup", endJoy);
      zone.addEventListener("pointercancel", endJoy);

      function moveJoy(x, y) {
        var dx = x - touch.cx, dy = y - touch.cy;
        var d = Math.hypot(dx, dy);
        var cl = Math.min(MAX_R, d);
        var ang = Math.atan2(dy, dx);
        var kx = d > 2 ? Math.cos(ang) * cl : 0;
        var ky = d > 2 ? Math.sin(ang) * cl : 0;
        touch.dx = kx / MAX_R; touch.dy = ky / MAX_R;
        knob.style.transform = "translate(" + kx.toFixed(1) + "px," + ky.toFixed(1) + "px)";
        if (touch.dy < -0.58) setAct("jump", true); else setAct("jump", false);
        if (touch.dy > 0.62) setAct("down", true); else setAct("down", false);
      }

      var btns = cluster.querySelectorAll(".t-btn");
      Array.prototype.forEach.call(btns, function (btn) {
        var act = btn.getAttribute("data-act");
        btn.addEventListener("pointerdown", function (e) {
          e.preventDefault(); e.stopPropagation();
          btn.classList.add("down");
          setAct(act, true);
        });
        function up(e) {
          e.preventDefault();
          btn.classList.remove("down");
          setAct(act, false);
        }
        btn.addEventListener("pointerup", up);
        btn.addEventListener("pointercancel", up);
        btn.addEventListener("pointerleave", up);
      });
    }

    return {
      keys: keys, mouse: mouse, touch: touch,
      bindCanvas: bindCanvas, bindTouch: bindTouch,
      getMove: function () {
        var x = 0, y = 0;
        if (keys.KeyA || keys.ArrowLeft) x -= 1;
        if (keys.KeyD || keys.ArrowRight) x += 1;
        if (keys.KeyW || keys.ArrowUp) y -= 1;
        if (keys.KeyS || keys.ArrowDown) y += 1;
        if (touch.active && (Math.abs(touch.dx) > 0.1 || Math.abs(touch.dy) > 0.1)) {
          x = touch.dx; y = touch.dy;
        }
        var m = Math.hypot(x, y);
        if (m > 1) { x /= m; y /= m; }
        return { x: x, y: y };
      },
      consume: function (act) {
        if (pressed[act]) { pressed[act] = false; return true; }
        return false;
      },
      isDown: function (act) { return !!held[act]; },
      clearPressed: function () {
        Object.keys(pressed).forEach(function (k) { pressed[k] = false; });
      }
    };
  }

  // 立即异步预载全部 4 张 3A 战场原画
  if (window.ARENA_ART && window.ARENA_ART.loadBackdrop) {
    window.ARENA_ART.loadBackdrop();
  }

  window.ARENA = {
    GAMES: {},
    pickBotProfile: pickBotProfile,
    formatBadge: formatBadge,
    SFX: SFX,
    STATS: STATS,
    createFX: createFX,
    drawHero: drawHero,
    drawNameplate: drawNameplate,
    createInput: createInput
  };
})();
