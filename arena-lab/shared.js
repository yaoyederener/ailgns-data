// AiLGNS 域名战斗实验室 · 共享战斗爽感内核（音效合成 + 粒子/顿帧/震屏 + 三档创世域名铭牌 + 多关节动态小人 + 双端操控）
(function () {
  "use strict";

  var VIP_POOL = [
    { name: "发财.ailgns", tier: "vip", num: 1, color: "#f59e0b", cape: "#b91c1c" },
    { name: "局长.ailgns", tier: "vip", num: 8, color: "#a855f7", cape: "#4c1d95" },
    { name: "龙王.ailgns", tier: "vip", num: 66, color: "#f43f5e", cape: "#881337" },
    { name: "战神.ailgns", tier: "vip", num: 88, color: "#eab308", cape: "#78350f" },
    { name: "888.ailgns", tier: "vip", num: 18, color: "#fb923c", cape: "#7c2d12" }
  ];
  var GEN_POOL = [
    { name: "暴富.ailgns", tier: "genesis", num: 520, color: "#fbbf24", cape: "#1d4ed8" },
    { name: "阿努比斯.ailgns", tier: "genesis", num: 1314, color: "#84cc16", cape: "#14532d" },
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

  function pad4(n) { return String(n).padStart(4, "0"); }

  function pickBotProfile(idx, preferTier) {
    var pool = preferTier === "vip" ? VIP_POOL : (preferTier === "genesis" ? GEN_POOL : (preferTier === "normal" ? NORM_POOL : null));
    if (!pool) {
      var r = idx % 6;
      pool = r === 0 ? VIP_POOL : (r <= 2 ? GEN_POOL : NORM_POOL);
    }
    var p = pool[idx % pool.length];
    return { name: p.name, tier: p.tier, num: p.num, color: p.color, cape: p.cape };
  }

  function formatBadge(p) {
    var nm = p.name || "侠客.ailgns";
    if (p.tier === "vip") return "👑 创世 #" + pad4(p.num || 1) + " · " + nm;
    if (p.tier === "genesis") return "🏅 创世 #" + pad4(p.num || 520) + " · " + nm;
    return nm;
  }

  // Web Audio 合成零外部资源街机战斗音效
  var SFX = (function () {
    var ctx = null, muted = false;
    function ensure() {
      if (muted) return null;
      if (!ctx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (AC) ctx = new AC();
      }
      if (ctx && ctx.state === "suspended") { try { ctx.resume(); } catch (e) {} }
      return ctx;
    }
    function tone(type, f0, f1, dur, vol, delay) {
      var c = ensure(); if (!c) return;
      var t = c.currentTime + (delay || 0);
      var o = c.createOscillator(), g = c.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f0, t);
      if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vol || 0.14, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(c.destination);
      o.start(t); o.stop(t + dur + 0.02);
    }
    function noise(dur, vol, hp) {
      var c = ensure(); if (!c) return;
      var n = Math.floor(c.sampleRate * dur);
      var buf = c.createBuffer(1, n, c.sampleRate), ch = buf.getChannelData(0);
      for (var i = 0; i < n; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / n);
      var src = c.createBufferSource(); src.buffer = buf;
      var flt = c.createBiquadFilter(); flt.type = hp ? "highpass" : "lowpass"; flt.frequency.value = hp || 900;
      var g = c.createGain(); g.gain.setValueAtTime(vol || 0.14, c.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + dur);
      src.connect(flt); flt.connect(g); g.connect(c.destination);
      src.start();
    }
    return {
      isMuted: function () { return muted; },
      toggle: function () { muted = !muted; return muted; },
      slash: function () { noise(0.08, 0.12, 1600); tone("triangle", 520, 170, 0.08, 0.1); },
      heavy: function () { noise(0.14, 0.18, 600); tone("sawtooth", 260, 75, 0.15, 0.16); },
      hit: function () { tone("square", 170, 58, 0.09, 0.14); noise(0.07, 0.12, 400); },
      crit: function () {
        tone("sawtooth", 680, 120, 0.16, 0.18);
        tone("triangle", 1180, 440, 0.14, 0.14, 0.02);
        noise(0.12, 0.18, 1200);
      },
      parry: function () {
        tone("sine", 1480, 2240, 0.18, 0.18);
        tone("triangle", 2220, 1680, 0.22, 0.14, 0.015);
      },
      dash: function () { noise(0.1, 0.11, 2000); tone("sine", 420, 820, 0.09, 0.08); },
      jump: function () { tone("sine", 240, 560, 0.1, 0.09); },
      laser: function () { tone("sawtooth", 960, 220, 0.22, 0.16); noise(0.18, 0.14, 1500); },
      boom: function () { tone("sawtooth", 120, 32, 0.34, 0.22); noise(0.32, 0.24, 300); },
      levelup: function () {
        tone("triangle", 523, 523, 0.1, 0.14, 0);
        tone("triangle", 659, 659, 0.1, 0.14, 0.08);
        tone("triangle", 784, 1046, 0.22, 0.16, 0.16);
      },
      kill: function () {
        tone("sawtooth", 392, 587, 0.12, 0.14, 0);
        tone("triangle", 784, 1174, 0.22, 0.16, 0.08);
      },
      ko: function () {
        tone("sawtooth", 180, 42, 0.42, 0.24, 0);
        tone("triangle", 620, 110, 0.35, 0.16, 0.04);
        noise(0.3, 0.22, 500);
      },
      win: function () {
        [523, 659, 784, 1046].forEach(function (f, i) { tone("triangle", f, f * 1.02, 0.22, 0.14, i * 0.09); });
      }
    };
  })();

  // 共享粒子、斩击弧光、震屏、顿帧、大字播报管理器
  function createFX() {
    var parts = [], arcs = [], texts = [], rings = [], banners = [];
    var shakeMag = 0, hitStopLeft = 0, flashAlpha = 0, flashColor = "#ffffff";
    return {
      reset: function () {
        parts.length = 0; arcs.length = 0; texts.length = 0; rings.length = 0; banners.length = 0;
        shakeMag = 0; hitStopLeft = 0; flashAlpha = 0;
      },
      hitStop: function (sec) { if (sec > hitStopLeft) hitStopLeft = sec; },
      shake: function (mag) { if (mag > shakeMag) shakeMag = mag; },
      flash: function (color, alpha) { flashColor = color || "#ffffff"; flashAlpha = Math.max(flashAlpha, alpha || 0.28); },
      consumeHitStop: function (dt) {
        if (hitStopLeft > 0) { hitStopLeft = Math.max(0, hitStopLeft - dt); return true; }
        return false;
      },
      spark: function (x, y, color, count, speed, size) {
        var n = count || 10, sp = speed || 240, sz = size || 3.5;
        for (var i = 0; i < n; i++) {
          var a = Math.random() * Math.PI * 2, v = sp * (0.35 + Math.random() * 0.85);
          parts.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.25 + Math.random() * 0.25, max: 0.5, c: color, sz: sz * (0.6 + Math.random() * 0.7) });
        }
      },
      ring: function (x, y, r0, r1, color, life) {
        rings.push({ x: x, y: y, r0: r0, r1: r1, c: color || "#fde047", life: life || 0.26, max: life || 0.26 });
      },
      slashArc: function (x, y, radius, angle, spread, color, width) {
        arcs.push({ x: x, y: y, r: radius, a: angle, sp: spread || 1.6, c: color || "#38bdf8", w: width || 12, life: 0.16, max: 0.16 });
      },
      popText: function (x, y, text, color, scale) {
        if (texts.length > 18) texts.shift();
        var jx = (Math.random() - 0.5) * 30;
        var jy = (Math.random() - 0.5) * 14;
        texts.push({ x: x + jx, y: y + jy, vy: -84, t: text, c: color || "#fde047", s: scale || 1, life: 0.68, max: 0.68 });
      },
      banner: function (title, sub, color) {
        banners.push({ title: title, sub: sub || "", c: color || "#fde047", life: 1.5, max: 1.5 });
      },
      update: function (dt) {
        shakeMag = Math.max(0, shakeMag - dt * 42);
        flashAlpha = Math.max(0, flashAlpha - dt * 2.2);
        var i;
        for (i = parts.length - 1; i >= 0; i--) {
          var p = parts[i]; p.life -= dt;
          if (p.life <= 0) { parts.splice(i, 1); continue; }
          p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.92; p.vy *= 0.92;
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
          tx.y += tx.vy * dt; tx.vy *= 0.93;
        }
        for (i = banners.length - 1; i >= 0; i--) {
          banners[i].life -= dt; if (banners[i].life <= 0) banners.splice(i, 1);
        }
      },
      applyShake: function (ctx) {
        if (shakeMag > 0.3) {
          ctx.translate((Math.random() - 0.5) * shakeMag * 2, (Math.random() - 0.5) * shakeMag * 2);
        }
      },
      drawWorld: function (ctx) {
        var i;
        for (i = 0; i < rings.length; i++) {
          var rg = rings[i], k = 1 - rg.life / rg.max;
          ctx.save(); ctx.globalAlpha = Math.max(0, 1 - k);
          ctx.strokeStyle = rg.c; ctx.lineWidth = 4 * (1 - k) + 1;
          ctx.beginPath(); ctx.arc(rg.x, rg.y, rg.r0 + (rg.r1 - rg.r0) * k, 0, Math.PI * 2); ctx.stroke();
          ctx.restore();
        }
        for (i = 0; i < arcs.length; i++) {
          var ac = arcs[i], a = ac.life / ac.max;
          ctx.save(); ctx.globalAlpha = a * 0.92;
          ctx.strokeStyle = ac.c; ctx.lineWidth = ac.w * a; ctx.lineCap = "round";
          ctx.shadowColor = ac.c; ctx.shadowBlur = 14;
          ctx.beginPath(); ctx.arc(ac.x, ac.y, ac.r, ac.a - ac.sp * 0.5, ac.a + ac.sp * 0.5); ctx.stroke();
          ctx.strokeStyle = "#ffffff"; ctx.lineWidth = Math.max(2, ac.w * a * 0.35);
          ctx.beginPath(); ctx.arc(ac.x, ac.y, ac.r, ac.a - ac.sp * 0.42, ac.a + ac.sp * 0.42); ctx.stroke();
          ctx.restore();
        }
        for (i = 0; i < parts.length; i++) {
          var p = parts[i];
          ctx.save(); ctx.globalAlpha = Math.max(0, Math.min(1, p.life / p.max * 1.4));
          ctx.fillStyle = p.c;
          ctx.beginPath(); ctx.arc(p.x, p.y, p.sz, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
        }
        for (i = 0; i < texts.length; i++) {
          var tx = texts[i], al = Math.min(1, tx.life / tx.max * 1.6);
          ctx.save(); ctx.globalAlpha = al;
          ctx.font = "900 " + Math.round(16 * tx.s) + "px -apple-system,BlinkMacSystemFont,sans-serif";
          ctx.textAlign = "center"; ctx.lineWidth = 4; ctx.strokeStyle = "rgba(8,6,20,0.9)";
          ctx.strokeText(tx.t, tx.x, tx.y);
          ctx.fillStyle = tx.c; ctx.fillText(tx.t, tx.x, tx.y);
          ctx.restore();
        }
      },
      drawScreen: function (ctx, w, h) {
        if (flashAlpha > 0.01) {
          ctx.save(); ctx.globalAlpha = flashAlpha; ctx.fillStyle = flashColor; ctx.fillRect(0, 0, w, h); ctx.restore();
        }
        if (banners.length) {
          var b = banners[banners.length - 1], al = Math.min(1, b.life * 2.5);
          ctx.save(); ctx.globalAlpha = al;
          var by = Math.max(82, h * 0.16);
          ctx.fillStyle = "rgba(11, 8, 26, 0.78)";
          ctx.beginPath(); ctx.roundRect(w * 0.5 - 170, by - 26, 340, b.sub ? 56 : 42, 14); ctx.fill();
          ctx.strokeStyle = b.c; ctx.lineWidth = 2; ctx.stroke();
          ctx.textAlign = "center"; ctx.fillStyle = b.c;
          ctx.font = "900 18px -apple-system,BlinkMacSystemFont,sans-serif";
          ctx.fillText(b.title, w * 0.5, by);
          if (b.sub) {
            ctx.fillStyle = "#e2dbff"; ctx.font = "700 12px -apple-system,BlinkMacSystemFont,sans-serif";
            ctx.fillText(b.sub, w * 0.5, by + 20);
          }
          ctx.restore();
        }
      }
    };
  }

  // 绘制头顶三档域名铭牌（专属创世黑金紫焰 / 创世鎏金 / 普通银白）+ 血条或击飞百分比
  function drawNameplate(ctx, x, y, opts) {
    var tier = opts.tier || "normal";
    var label = formatBadge(opts);
    var isPlayer = !!opts.isPlayer;
    ctx.save();
    ctx.font = (tier === "vip" ? "900 12px " : "800 11.5px ") + "-apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif";
    var tw = ctx.measureText(label).width;
    var pw = Math.max(66, tw + 16), ph = 21;
    var px = x - pw * 0.5, py = y - ph;

    // 专属创世光环外发光
    if (tier === "vip") {
      ctx.shadowColor = "#f59e0b"; ctx.shadowBlur = 14;
      var grd = ctx.createLinearGradient(px, py, px + pw, py + ph);
      grd.addColorStop(0, "#1c1204"); grd.addColorStop(0.5, "#3b175c"); grd.addColorStop(1, "#2a1604");
      ctx.fillStyle = grd;
    } else if (tier === "genesis") {
      ctx.shadowColor = "rgba(251,191,36,0.55)"; ctx.shadowBlur = 9;
      ctx.fillStyle = "rgba(24, 18, 6, 0.92)";
    } else {
      ctx.fillStyle = "rgba(15, 23, 42, 0.84)";
    }
    ctx.beginPath(); ctx.roundRect(px, py, pw, ph, 7); ctx.fill();
    ctx.shadowBlur = 0;

    ctx.lineWidth = tier === "vip" ? 1.8 : (tier === "genesis" ? 1.4 : 1);
    ctx.strokeStyle = tier === "vip" ? "#fde047" : (tier === "genesis" ? "#f59e0b" : (isPlayer ? "#38bdf8" : "rgba(148,163,184,0.55)"));
    ctx.stroke();

    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillStyle = tier === "vip" ? "#fef08a" : (tier === "genesis" ? "#fde68a" : "#f1f5f9");
    ctx.fillText(label, x, py + ph * 0.5 + 0.5);

    // 血条或击飞值
    if (opts.hpPct !== undefined) {
      var bw = Math.max(52, Math.min(82, pw * 0.78)), bh = 6;
      var bx = x - bw * 0.5, by = py + ph + 4;
      ctx.fillStyle = "rgba(0,0,0,0.72)";
      ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 3); ctx.fill();
      var hp = Math.max(0, Math.min(1, opts.hpPct));
      ctx.fillStyle = isPlayer ? "#22c55e" : (hp > 0.35 ? "#f43f5e" : "#fb923c");
      if (hp > 0) { ctx.beginPath(); ctx.roundRect(bx + 1, by + 1, (bw - 2) * hp, bh - 2, 2); ctx.fill(); }
    } else if (opts.pctText !== undefined) {
      ctx.font = "900 13px -apple-system,BlinkMacSystemFont,sans-serif";
      ctx.lineWidth = 3.5; ctx.strokeStyle = "rgba(8,6,20,0.9)";
      ctx.strokeText(opts.pctText, x, py + ph + 12);
      ctx.fillStyle = opts.pctColor || "#fde047";
      ctx.fillText(opts.pctText, x, py + ph + 12);
    }
    ctx.restore();
  }

  // 绘制多关节动态战斗小人（含披风、眼神、武器、受击闪白、创世金甲细节）
  function drawHero(ctx, x, y, opts) {
    var r = opts.radius || 18;
    var face = opts.face || 0; // 弧度（俯视）或 +1/-1（横版）
    var sideView = !!opts.sideView;
    var dir = sideView ? (face >= 0 ? 1 : -1) : (Math.cos(face) >= 0 ? 1 : -1);
    var t = opts.time || 0;
    var move = opts.move || 0;
    var swing = opts.swing || 0; // 0..1 挥砍动画
    var hurt = opts.hurt || 0;
    var block = !!opts.block;
    var tier = opts.tier || "normal";
    var color = hurt > 0 ? "#ffffff" : (opts.color || "#38bdf8");
    var cape = opts.cape || "#4c1d95";
    var weapon = opts.weapon || "sword";
    var wLen = opts.weaponLen || r * 2.1;

    ctx.save();
    ctx.translate(x, y);

    // 脚下光环（创世 / 专属创世 / 玩家高辨识度）
    if (tier === "vip" || tier === "genesis" || opts.isPlayer) {
      ctx.save();
      ctx.globalAlpha = tier === "vip" ? 0.52 : 0.34;
      ctx.strokeStyle = tier === "vip" ? "#fde047" : (tier === "genesis" ? "#f59e0b" : "#38bdf8");
      ctx.lineWidth = tier === "vip" ? 2.6 : 1.8;
      ctx.beginPath();
      ctx.ellipse(0, sideView ? r * 1.12 : r * 0.72, r * 1.25, r * (sideView ? 0.32 : 0.55), 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 飘动披风
    ctx.save();
    var wave = Math.sin(t * 11 + x * 0.05) * (3 + move * 5);
    ctx.fillStyle = hurt > 0 ? "#fff" : cape;
    ctx.beginPath();
    ctx.moveTo(-dir * r * 0.25, -r * 0.15);
    ctx.quadraticCurveTo(-dir * r * 1.1, r * 0.15 + wave * 0.4, -dir * r * 1.45, r * 0.85 + wave * 0.6);
    ctx.lineTo(-dir * r * 0.45, r * 0.82);
    ctx.closePath();
    ctx.fill();
    if (tier === "vip" || tier === "genesis") {
      ctx.strokeStyle = "#fde047"; ctx.lineWidth = 1.6; ctx.stroke();
    }
    ctx.restore();

    // 双腿奔跑摆动
    var stride = Math.sin(t * 16) * r * 0.45 * Math.min(1, move);
    ctx.strokeStyle = hurt > 0 ? "#fff" : "#1e1b4b";
    ctx.lineWidth = Math.max(4, r * 0.24);
    ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(-r * 0.22, r * 0.45); ctx.lineTo(-r * 0.25 - stride, r * 1.05); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(r * 0.22, r * 0.45); ctx.lineTo(r * 0.25 + stride, r * 1.05); ctx.stroke();

    // 躯干战甲
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.roundRect(-r * 0.56, -r * 0.3, r * 1.12, r * 0.9, r * 0.34); ctx.fill();
    ctx.strokeStyle = tier === "vip" ? "#fde047" : "rgba(255,255,255,0.45)";
    ctx.lineWidth = tier === "vip" ? 2 : 1.2; ctx.stroke();

    // 头部与眼神护目镜
    var bob = Math.abs(Math.sin(t * 16)) * 2.4 * Math.min(1, move);
    ctx.fillStyle = hurt > 0 ? "#ffffff" : "#f8fafc";
    ctx.beginPath(); ctx.arc(0, -r * 0.72 - bob, r * 0.56, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = tier === "vip" ? "#f59e0b" : "#1e293b"; ctx.lineWidth = 2; ctx.stroke();

    // 护目镜 / 威风眉眼
    ctx.fillStyle = "#0f172a";
    ctx.beginPath(); ctx.roundRect(dir > 0 ? -r * 0.05 : -r * 0.48, -r * 0.88 - bob, r * 0.52, r * 0.28, r * 0.12); ctx.fill();
    ctx.fillStyle = tier === "vip" ? "#fde047" : (opts.isPlayer ? "#38bdf8" : "#fb7185");
    ctx.fillRect(dir > 0 ? r * 0.14 : -r * 0.38, -r * 0.81 - bob, r * 0.24, r * 0.13);

    // 专属创世皇冠
    if (tier === "vip") {
      ctx.fillStyle = "#fde047";
      ctx.beginPath();
      ctx.moveTo(-r * 0.36, -r * 1.22 - bob);
      ctx.lineTo(-r * 0.28, -r * 1.56 - bob);
      ctx.lineTo(-r * 0.08, -r * 1.32 - bob);
      ctx.lineTo(0, -r * 1.66 - bob);
      ctx.lineTo(r * 0.08, -r * 1.32 - bob);
      ctx.lineTo(r * 0.28, -r * 1.56 - bob);
      ctx.lineTo(r * 0.36, -r * 1.22 - bob);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = "#b45309"; ctx.lineWidth = 1.2; ctx.stroke();
    } else if (tier === "genesis") {
      // 创世金角头饰
      ctx.fillStyle = "#fbbf24";
      ctx.beginPath(); ctx.moveTo(-r * 0.22, -r * 1.24 - bob); ctx.lineTo(0, -r * 1.5 - bob); ctx.lineTo(r * 0.22, -r * 1.24 - bob); ctx.closePath(); ctx.fill();
    }

    // 武器绘制
    if (weapon !== "none") {
      ctx.save();
      var baseAng = sideView ? (dir > 0 ? -0.35 : Math.PI + 0.35) : face;
      var swingOff = swing > 0 ? (Math.sin(swing * Math.PI) * 1.9 - 0.85) * (sideView ? dir : 1) : 0;
      ctx.rotate(baseAng + swingOff);
      ctx.translate(r * 0.65, 0);
      if (weapon === "hammer") {
        ctx.fillStyle = "#92400e"; ctx.fillRect(0, -3, wLen * 0.78, 6);
        ctx.fillStyle = "#fde047"; ctx.strokeStyle = "#78350f"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.roundRect(wLen * 0.62, -16, 22, 32, 5); ctx.fill(); ctx.stroke();
      } else if (weapon === "laser") {
        ctx.fillStyle = "#334155"; ctx.beginPath(); ctx.roundRect(0, -6, wLen * 0.75, 12, 4); ctx.fill();
        ctx.fillStyle = "#38bdf8"; ctx.fillRect(wLen * 0.45, -3, wLen * 0.34, 6);
      } else if (weapon === "dual") {
        ctx.fillStyle = "#f43f5e";
        ctx.beginPath(); ctx.moveTo(0, -4); ctx.lineTo(wLen * 0.85, -8); ctx.lineTo(wLen * 0.7, 0); ctx.closePath(); ctx.fill();
        ctx.fillStyle = "#38bdf8";
        ctx.beginPath(); ctx.moveTo(0, 4); ctx.lineTo(wLen * 0.85, 8); ctx.lineTo(wLen * 0.7, 0); ctx.closePath(); ctx.fill();
      } else if (weapon === "axe") {
        ctx.fillStyle = "#78350f"; ctx.fillRect(0, -3, wLen * 0.85, 6);
        ctx.fillStyle = tier === "vip" ? "#fde047" : "#e2e8f0";
        ctx.beginPath(); ctx.moveTo(wLen * 0.55, -4); ctx.quadraticCurveTo(wLen * 1.05, -22, wLen * 1.0, 18); ctx.lineTo(wLen * 0.55, 6); ctx.closePath(); ctx.fill();
      } else {
        // 炫酷巨剑/光刃
        var bladeC = tier === "vip" ? "#fde047" : (tier === "genesis" ? "#fbbf24" : "#e0f2fe");
        ctx.fillStyle = "#475569"; ctx.fillRect(-4, -8, 7, 16);
        ctx.fillStyle = bladeC;
        ctx.shadowColor = tier === "vip" ? "#f59e0b" : "#38bdf8"; ctx.shadowBlur = tier === "vip" ? 12 : 6;
        ctx.beginPath();
        ctx.moveTo(3, -5); ctx.lineTo(wLen * 0.86, -3.5); ctx.lineTo(wLen, 0); ctx.lineTo(wLen * 0.86, 3.5); ctx.lineTo(3, 5);
        ctx.closePath(); ctx.fill();
        ctx.shadowBlur = 0;
      }
      ctx.restore();
    }

    // 格挡/弹反护盾
    if (block) {
      ctx.save();
      ctx.strokeStyle = "#67e8f9"; ctx.fillStyle = "rgba(56, 189, 248, 0.22)";
      ctx.lineWidth = 3; ctx.shadowColor = "#38bdf8"; ctx.shadowBlur = 14;
      ctx.beginPath(); ctx.arc(0, 0, r * 1.48, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  // 统一双端输入管理（键盘 + 鼠标 + 虚拟摇杆 + 技能按钮）
  function createInput() {
    var keys = {}, down = {}, pressed = {};
    var joy = { active: false, id: null, cx: 0, cy: 0, dx: 0, dy: 0 };
    var mouse = { x: 0, y: 0, down: false, active: false };

    function trigger(act) { down[act] = true; pressed[act] = true; }
    function release(act) { down[act] = false; }

    window.addEventListener("keydown", function (e) {
      if (document.activeElement && document.activeElement.tagName === "INPUT") return;
      var k = e.code;
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].indexOf(k) >= 0) e.preventDefault();
      if (!keys[k]) {
        if (k === "KeyJ" || k === "KeyZ") trigger("atk");
        if (k === "KeyK" || k === "KeyX") trigger("alt");
        if (k === "Space" || k === "ShiftLeft" || k === "ShiftRight") trigger("dash");
        if (k === "KeyQ" || k === "KeyL" || k === "KeyE") trigger("ult");
        if (k === "KeyW" || k === "ArrowUp") trigger("jump");
      }
      keys[k] = true;
    });
    window.addEventListener("keyup", function (e) {
      var k = e.code;
      keys[k] = false;
      if (k === "KeyJ" || k === "KeyZ") release("atk");
      if (k === "KeyK" || k === "KeyX") release("alt");
      if (k === "Space" || k === "ShiftLeft" || k === "ShiftRight") release("dash");
      if (k === "KeyQ" || k === "KeyL" || k === "KeyE") release("ult");
      if (k === "KeyW" || k === "ArrowUp") release("jump");
    });

    return {
      bindCanvas: function (cv) {
        cv.addEventListener("mousemove", function (e) {
          var rc = cv.getBoundingClientRect();
          mouse.x = e.clientX - rc.left; mouse.y = e.clientY - rc.top; mouse.active = true;
        });
        cv.addEventListener("mousedown", function (e) {
          if (e.button === 0) { mouse.down = true; trigger("atk"); }
          if (e.button === 2) { trigger("alt"); }
        });
        window.addEventListener("mouseup", function (e) {
          if (e.button === 0) { mouse.down = false; release("atk"); }
          if (e.button === 2) { release("alt"); }
        });
        cv.addEventListener("contextmenu", function (e) { e.preventDefault(); });
      },
      bindTouch: function (joyZone, joyBase, joyKnob, cluster) {
        joyZone.addEventListener("pointerdown", function (e) {
          e.preventDefault();
          joy.active = true; joy.id = e.pointerId;
          var rc = joyBase.getBoundingClientRect();
          joy.cx = rc.left + rc.width * 0.5; joy.cy = rc.top + rc.height * 0.5;
          joyZone.setPointerCapture(e.pointerId);
          updateJoy(e.clientX, e.clientY);
        });
        function updateJoy(px, py) {
          var dx = px - joy.cx, dy = py - joy.cy, maxR = 44;
          var dist = Math.hypot(dx, dy);
          if (dist > maxR) { dx = dx / dist * maxR; dy = dy / dist * maxR; }
          joy.dx = dx / maxR; joy.dy = dy / maxR;
          joyKnob.style.transform = "translate(" + dx.toFixed(1) + "px," + dy.toFixed(1) + "px)";
          if (joy.dy < -0.55) pressed.jump = true;
        }
        joyZone.addEventListener("pointermove", function (e) {
          if (!joy.active || e.pointerId !== joy.id) return;
          e.preventDefault(); updateJoy(e.clientX, e.clientY);
        });
        function endJoy(e) {
          if (!joy.active || e.pointerId !== joy.id) return;
          joy.active = false; joy.id = null; joy.dx = 0; joy.dy = 0;
          joyKnob.style.transform = "translate(0px,0px)";
        }
        joyZone.addEventListener("pointerup", endJoy);
        joyZone.addEventListener("pointercancel", endJoy);

        cluster.querySelectorAll("[data-act]").forEach(function (btn) {
          var act = btn.getAttribute("data-act");
          btn.addEventListener("pointerdown", function (e) {
            e.preventDefault(); btn.classList.add("down"); trigger(act);
          });
          var up = function () { btn.classList.remove("down"); release(act); };
          btn.addEventListener("pointerup", up);
          btn.addEventListener("pointercancel", up);
          btn.addEventListener("pointerleave", up);
        });
      },
      axis: function () {
        var x = 0, y = 0;
        if (keys.KeyA || keys.ArrowLeft) x -= 1;
        if (keys.KeyD || keys.ArrowRight) x += 1;
        if (keys.KeyW || keys.ArrowUp) y -= 1;
        if (keys.KeyS || keys.ArrowDown) y += 1;
        if (joy.active && (Math.abs(joy.dx) > 0.08 || Math.abs(joy.dy) > 0.08)) {
          x = joy.dx; y = joy.dy;
        }
        var len = Math.hypot(x, y);
        if (len > 1) { x /= len; y /= len; }
        return { x: x, y: y };
      },
      isDown: function (act) { return !!down[act]; },
      consume: function (act) { var v = !!pressed[act]; pressed[act] = false; return v; },
      clearPressed: function () { for (var k in pressed) pressed[k] = false; },
      mouse: mouse,
      // 供自动化深度试玩测试直接注入指令
      inject: function (state) {
        if (!state) return;
        if (state.dx !== undefined) { joy.active = true; joy.dx = state.dx; joy.dy = state.dy || 0; }
        if (state.releaseJoy) { joy.active = false; joy.dx = 0; joy.dy = 0; }
        if (state.press) { trigger(state.press); }
        if (state.hold) { down[state.hold] = true; }
        if (state.unhold) { down[state.unhold] = false; }
      }
    };
  }

  window.ARENA = {
    SFX: SFX,
    createFX: createFX,
    createInput: createInput,
    pickBotProfile: pickBotProfile,
    formatBadge: formatBadge,
    drawNameplate: drawNameplate,
    drawHero: drawHero,
    GAMES: {}
  };
})();
