/* art_character.js — 暗黑紫金机甲武侠战士（Q版 2.5 头身）· 零依赖 · 零 shadowBlur
 * 设计坐标：半径 22 = 1 倍，脚底 y=+22，头顶约 y=-38，角色默认朝右，朝左时镜像。
 * time 单位：秒；weaponLen 单位：世界像素。 */
(function () {
  'use strict';
  const ART = window.ARENA_ART = window.ARENA_ART || {};
  const TAU = Math.PI * 2;
  let BA = 1; // 进入绘制时的基础透明度，所有图层都乘它

  const PAL = {
    vip: { id: 'v', dark: '#0b0814', mid: '#2a1d47', trim: '#f2bd48', hi: '#fff1bd', glow: '#a958ff', core: '#ecd2ff', cape: '#4a1a86', lining: '#8a42d8',
      plate: ['#7a62b4', '#34265a', '#0f0a1c'], gold: ['#fff3c0', '#f0b63e', '#7a4a10'] },
    genesis: { id: 'g', dark: '#140f0a', mid: '#4a381c', trim: '#ffcb52', hi: '#fff5cf', glow: '#ffae26', core: '#fff0b4', cape: '#6b1620', lining: '#b8352f',
      plate: ['#c9a252', '#5a4422', '#1a130a'], gold: ['#fff7d2', '#ffc443', '#8a560f'] },
    normal: { id: 'n', dark: '#0b1322', mid: '#2a3f5e', trim: '#a9c8e6', hi: '#f4fbff', glow: '#3fc4ff', core: '#d2f5ff', cape: '#2b2a86', lining: '#5a5ae0',
      plate: ['#b4cbe4', '#4a6688', '#141f33'], gold: ['#f4fbff', '#a3c2e0', '#3d5878'] }
  };

  // 静态轮廓（扁平坐标数组，避免每帧分配）
  const CHEST = [-12, -12, -5, -14.5, 7, -14.5, 13, -11, 11, -3, 7, 4, 6, 8, -6, 8, -8, 3, -11, -4];
  const PLATE_B = [-11, -11, -5, -13, 0.5, -11.5, 0.5, -1, -4, 1.5, -9.5, -3];
  const PLATE_F = [2, -11.5, 7, -13, 12, -10.5, 10, -3.5, 6, 1, 2, -1];
  const HELM = [-11.5, -3, -9.5, -10, -2, -13.5, 6, -12.5, 11, -7, 12.5, 0, 9.5, 7, 3.5, 10.5, -6, 9.5, -11.5, 4];
  const HELM_TOP = [-10, -4, -8.5, -9.5, -2, -12.5, 5.5, -11.5, 10, -6.5, 2, -5.5];
  const FACE = [1, -5, 11.5, -5, 12, 0, 9, 6.5, 4, 9, 0.5, 3];
  const BROW = [-4, -6.5, 5, -6, 13.5, -9, 14, -5, 6, -2.4, -2, -3];
  const VISOR = [1.5, -2.6, 7, 0.2, 13, -3, 12.4, 0.6, 7.4, 4, 2.4, 0.8];
  const PAULD = [-9, 3, -8.5, -4, -3, -8.5, 5, -7, 9, -1, 7, 5, -5, 6.5];
  const PAULD_TOP = [-7.5, -2, -7, -4.5, -2.5, -7.3, 4.5, -6, 7, -2];
  const GREAVE = [-4.2, 0, 3.6, -1.5, 4.6, 4, 3.2, 11, -3.2, 11];
  const BOOT = [-5, -4, 3, -4.5, 9.5, 0, 10, 2.5, -5.5, 2.5];
  const CROWN = [-8, 0, -10, -8, -4.5, -4, 0, -11.5, 4.5, -4, 10, -8, 8, 0];

  const clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  const num = function (v, d) { return typeof v === 'number' && isFinite(v) ? v : d; };
  const lerp = function (a, b, k) { return a + (b - a) * k; };
  const easeOut = function (k) { const q = 1 - k; return 1 - q * q * q; };
  const al = function (ctx, a) { ctx.globalAlpha = BA * clamp(a, 0, 1); };

  // 渐变按画布缓存：渐变坐标跟随当前变换，可跨帧复用
  const cache = new WeakMap();
  function lin(ctx, key, x0, y0, x1, y1, c) {
    let m = cache.get(ctx);
    if (!m) { m = new Map(); cache.set(ctx, m); }
    let g = m.get(key);
    if (!g) {
      g = ctx.createLinearGradient(x0, y0, x1, y1);
      for (let i = 0; i < c.length; i++) g.addColorStop(i / (c.length - 1), c[i]);
      m.set(key, g);
    }
    return g;
  }
  function add(ctx, p) {
    ctx.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
    ctx.closePath();
  }
  function poly(ctx, p, fill) { ctx.beginPath(); add(ctx, p); ctx.fillStyle = fill; ctx.fill(); }
  function edge(ctx, color, w, a) { al(ctx, a); ctx.strokeStyle = color; ctx.lineWidth = w; ctx.stroke(); al(ctx, 1); }
  function line(ctx, x0, y0, x1, y1, color, w, a) {
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); edge(ctx, color, w, a);
  }
  // 发光描边：同一路径三层叠画
  function glowStroke(ctx, color, w, a) {
    edge(ctx, color, w * 4, a * 0.14); edge(ctx, color, w * 2.2, a * 0.28); edge(ctx, color, w, a);
  }
  function orb(ctx, x, y, r, color, core, a) {
    ctx.fillStyle = color;
    al(ctx, a * 0.13); ctx.beginPath(); ctx.arc(x, y, r * 3, 0, TAU); ctx.fill();
    al(ctx, a * 0.3); ctx.beginPath(); ctx.arc(x, y, r * 1.8, 0, TAU); ctx.fill();
    al(ctx, a); ctx.fillStyle = core; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    al(ctx, 1);
  }
  function ngon(ctx, n, r, rot, step) {
    for (let i = 0; i < n; i++) {
      const a = rot + i * step * TAU / n;
      if (i) ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); else ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
  }
  function ring(ctx, r) { ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); }

  /* ---------- 1 接触阴影 + 2 脚下法阵 ---------- */
  function drawShadow(ctx, ko) {
    ctx.fillStyle = '#000';
    al(ctx, 0.22); ctx.beginPath(); ctx.ellipse(0, 23, ko ? 36 : 23, 8, 0, 0, TAU); ctx.fill();
    al(ctx, 0.42); ctx.beginPath(); ctx.ellipse(0, 23, ko ? 27 : 15, 4.8, 0, 0, TAU); ctx.fill();
    al(ctx, 1);
  }
  function drawRune(ctx, tier, t, flat, isPlayer) {
    const P = PAL[tier], pulse = 0.75 + 0.25 * Math.sin(t * 2.4);
    ctx.save(); ctx.translate(0, 22); ctx.scale(1, flat);
    if (tier === 'normal') {
      ring(ctx, 24); glowStroke(ctx, P.glow, 1.1, isPlayer ? 0.85 : 0.42);
      ctx.beginPath(); ctx.arc(0, 0, 28, t * 0.8, t * 0.8 + 1.1); edge(ctx, P.core, 1.4, isPlayer ? 0.8 : 0.35);
      ctx.restore(); return;
    }
    const big = tier === 'vip' ? 38 : 32;
    ctx.fillStyle = P.glow;
    al(ctx, 0.055 * pulse); ring(ctx, big + 5); ctx.fill();
    al(ctx, 0.075 * pulse); ring(ctx, big * 0.72); ctx.fill();
    ring(ctx, big); glowStroke(ctx, P.trim, 1.3, 0.52);
    ring(ctx, big * 0.7); glowStroke(ctx, tier === 'vip' ? P.glow : P.trim, 1.0, 0.44 * pulse);
    if (tier === 'vip') {
      ctx.beginPath(); ngon(ctx, 8, big - 1, t * 0.35, 3); glowStroke(ctx, P.glow, 1.0, 0.48);
      ctx.beginPath(); ngon(ctx, 4, big * 0.68, -t * 0.5, 1); ngon(ctx, 4, big * 0.68, -t * 0.5 + TAU / 8, 1);
      glowStroke(ctx, P.trim, 0.9, 0.46);
      ctx.beginPath(); // 八枚胡狼耳符文
      for (let i = 0; i < 8; i++) {
        const a = t * 0.35 + i * TAU / 8, c = Math.cos(a), s = Math.sin(a), r = big + 3;
        ctx.moveTo(c * r - s * 3, s * r + c * 3); ctx.lineTo(c * (r + 5) - s * 2, s * (r + 5) + c * 2);
        ctx.lineTo(c * (r + 2), s * (r + 2)); ctx.lineTo(c * (r + 5) + s * 2, s * (r + 5) - c * 2);
        ctx.lineTo(c * r + s * 3, s * r - c * 3);
      }
      edge(ctx, P.hi, 1.0, 0.5 * pulse);
    } else {
      ctx.beginPath();
      for (let i = 0; i < 12; i++) {
        const a = t * 0.4 + i * TAU / 12, c = Math.cos(a), s = Math.sin(a), q = i % 3 ? 0.84 : 0.74;
        ctx.moveTo(c * big * q, s * big * q); ctx.lineTo(c * big * 0.96, s * big * 0.96);
      }
      edge(ctx, P.hi, 1.4, 0.48);
    }
    ctx.restore();
  }

  /* ---------- 2 背后神环 / 羽翼 / 光轮 ---------- */
  function drawAura(ctx, tier, t) {
    if (tier === 'normal') return;
    const P = PAL[tier];
    ctx.save(); ctx.translate(-2, -20 + Math.sin(t * 1.8) * 1.2);
    if (tier === 'vip') {
      const flap = Math.sin(t * 2.2) * 0.09;
      for (let s = -1; s <= 1; s += 2) {
        ctx.save(); ctx.scale(s, 1); ctx.translate(6, 8);
        for (let i = 0; i < 6; i++) {
          const len = 42 - i * 4.2;
          ctx.save(); ctx.rotate(-1.12 + i * 0.27 + flap * (1 + i * 0.25));
          ctx.beginPath(); ctx.moveTo(0, 0);
          ctx.quadraticCurveTo(len * 0.45, -6.5, len, -1.5); ctx.quadraticCurveTo(len * 0.5, 4.5, 0, 2.2); ctx.closePath();
          al(ctx, 0.20); ctx.fillStyle = lin(ctx, 'wing', 0, 0, 42, 0, ['#ffe6a0', '#a34dff', '#4a16a0']); ctx.fill();
          edge(ctx, i % 2 ? P.trim : '#d9a8ff', 0.7, 0.38);
          ctx.restore();
        }
        ctx.restore();
      }
      ring(ctx, 24); glowStroke(ctx, P.trim, 1.3, 0.52);
      ctx.beginPath(); ngon(ctx, 3, 24, t * 0.6, 1); ngon(ctx, 3, 24, t * 0.6 + Math.PI, 1);
      glowStroke(ctx, P.glow, 1.1, 0.48);
    } else {
      ring(ctx, 20); glowStroke(ctx, P.trim, 1.6, 0.52);
      ring(ctx, 16); edge(ctx, P.hi, 0.7, 0.4);
      ctx.beginPath();
      for (let i = 0; i < 12; i++) {
        const a = t * 0.5 + i * TAU / 12, r = i % 2 ? 25 : 29;
        ctx.moveTo(Math.cos(a - 0.09) * 21, Math.sin(a - 0.09) * 21);
        ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); ctx.lineTo(Math.cos(a + 0.09) * 21, Math.sin(a + 0.09) * 21);
      }
      al(ctx, 0.46); ctx.fillStyle = P.trim; ctx.fill(); al(ctx, 1);
    }
    ctx.restore();
  }

  /* ---------- 3 五节点布料 ---------- */
  const N = 5, px = new Float32Array(N), py = new Float32Array(N), nx = new Float32Array(N), ny = new Float32Array(N);
  function clothPath(ctx, w0, w1) {
    ctx.beginPath();
    for (let side = 1; side >= -1; side -= 2) {
      for (let j = 0; j < N; j++) {
        const i = side > 0 ? j : N - 1 - j, w = lerp(w0, w1, i / (N - 1)) * side;
        const X = px[i] + nx[i] * w, Y = py[i] + ny[i] * w;
        if (j === 0) { if (side > 0) ctx.moveTo(X, Y); else ctx.lineTo(X, Y); continue; }
        if (j === N - 1) { ctx.lineTo(X, Y); continue; }
        const k = i + side, wk = lerp(w0, w1, k / (N - 1)) * side;
        ctx.quadraticCurveTo(X, Y, (X + px[k] + nx[k] * wk) / 2, (Y + py[k] + ny[k] * wk) / 2);
      }
    }
    ctx.closePath();
  }
  function cloth(ctx, P, R, t, ox, oy, seg, w0, w1, phase, color, lining) {
    const wind = clamp(R.move * 0.75 + R.whip * 0.8 + R.dash, 0, 1.5);
    px[0] = ox; py[0] = oy;
    for (let i = 1; i < N; i++) {
      const wave = Math.sin(t * (3 + wind * 6) - i * 0.95 + phase) * (0.1 + 0.16 * wind);
      const a = clamp(1.78 + wind * 0.95 + wave + i * 0.04, 1.4, 3.5); // 约 1.57 垂下，约 3.14 向后拉平
      px[i] = px[i - 1] + Math.cos(a) * seg; py[i] = py[i - 1] + Math.sin(a) * seg;
    }
    for (let i = 0; i < N; i++) {
      const a = Math.max(0, i - 1), b = Math.min(N - 1, i + 1);
      const dx = px[b] - px[a], dy = py[b] - py[a], d = Math.sqrt(dx * dx + dy * dy) || 1;
      nx[i] = -dy / d; ny[i] = dx / d;
    }
    clothPath(ctx, w0, w1); ctx.fillStyle = '#07050e'; ctx.fill();
    al(ctx, 0.72); ctx.fillStyle = color; ctx.fill(); edge(ctx, P.trim, 1.3, 0.95);
    clothPath(ctx, w0 * 0.55, w1 * 0.6); al(ctx, 0.55); ctx.fillStyle = lining; ctx.fill();
    clothPath(ctx, w0 * 0.12, w1 * 0.16); al(ctx, 0.35); ctx.fillStyle = P.hi; ctx.fill(); al(ctx, 1);
  }

  /* ---------- 4 肢体 ---------- */
  function leg(ctx, P, hx, hy, fx, fy, far) {
    const kx = (hx + fx) / 2 + 3, ky = (hy + fy) / 2 - 0.5;
    ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(kx, ky); edge(ctx, '#05040a', 9.5, 1); edge(ctx, P.mid, 6.5, 1);
    ctx.save(); ctx.translate(kx, ky); ctx.rotate(Math.atan2(fy - ky, fx - kx) - Math.PI / 2);
    ctx.scale(1, clamp((fy - ky) / 9, 0.6, 1.1));
    poly(ctx, GREAVE, lin(ctx, P.id + 'gr', 4, 0, -4, 10, P.plate)); edge(ctx, '#05040a', 1.3, 1);
    line(ctx, 2.4, 1, 1.8, 9, P.hi, 1, 0.75); line(ctx, -3.6, 1.2, 4, 0, P.trim, 1.6, 1);
    ctx.restore();
    ctx.save(); ctx.translate(fx, fy);
    poly(ctx, BOOT, lin(ctx, P.id + 'bt', 4, -4, -2, 3, P.plate)); edge(ctx, '#05040a', 1.3, 1);
    line(ctx, 3, -3, 9, 0.6, P.trim, 1.4, 1); line(ctx, -5, 2, 9.5, 2, P.dark, 1.6, 1);
    ctx.restore();
    if (far) { line(ctx, hx, hy, kx, ky, '#05030c', 7, 0.5); line(ctx, kx, ky, fx, fy, '#05030c', 7.5, 0.5); }
  }
  function arm(ctx, P, sx, sy, hx, hy, far) {
    const dx = hx - sx, dy = hy - sy, d = Math.sqrt(dx * dx + dy * dy) || 1;
    const h = Math.sqrt(Math.max(0, 72 - d * d / 4));
    const ex = sx + dx / 2 - dy / d * h, ey = sy + dy / 2 + dx / d * h;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ex, ey); edge(ctx, '#05040a', 8.5, 1); edge(ctx, P.mid, 5.8, 1);
    ctx.beginPath(); ctx.moveTo(ex, ey); ctx.lineTo(hx, hy);
    edge(ctx, '#05040a', 9.5, 1); edge(ctx, P.plate[1], 7, 1); edge(ctx, P.plate[0], 2.4, 0.8);
    ctx.fillStyle = P.trim; ctx.beginPath(); ctx.arc(ex, ey, 2.7, 0, TAU); ctx.fill();
    ctx.fillStyle = '#05040a'; ctx.beginPath(); ctx.arc(hx, hy, 4.9, 0, TAU); ctx.fill();
    ctx.fillStyle = P.plate[1]; ctx.beginPath(); ctx.arc(hx, hy, 3.7, 0, TAU); ctx.fill();
    ctx.fillStyle = P.hi; al(ctx, 0.7); ctx.beginPath(); ctx.arc(hx + 0.8, hy - 1.3, 1.3, 0, TAU); ctx.fill(); al(ctx, 1);
    if (far) { ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ex, ey); ctx.lineTo(hx, hy); edge(ctx, '#05030c', 8, 0.42); }
  }
  function pauldron(ctx, P, tier, x, y, s, rot, far) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.scale(s, s);
    if (tier !== 'normal') { // 肩部尖刺
      ctx.beginPath(); ctx.moveTo(-7, -3); ctx.lineTo(-13, -12); ctx.lineTo(-1, -7.5); ctx.closePath();
      ctx.fillStyle = lin(ctx, P.id + 'sp', -12, -12, -3, -3, P.gold); ctx.fill(); edge(ctx, '#05040a', 1, 1);
    }
    ctx.save(); ctx.translate(0, 4); ctx.scale(0.86, 0.86); poly(ctx, PAULD, P.dark); edge(ctx, P.trim, 1, 0.8); ctx.restore();
    poly(ctx, PAULD, lin(ctx, P.id + 'pd', 4, -8, -4, 6, P.plate)); edge(ctx, '#05040a', 2.6, 1); edge(ctx, P.trim, 1.3, 1);
    al(ctx, 0.32); poly(ctx, PAULD_TOP, P.hi); al(ctx, 1);
    line(ctx, -7, 1.5, 7.5, 0.5, '#05040a', 1.2, 0.7); line(ctx, -7, 2.7, 7.3, 1.7, P.hi, 0.7, 0.5);
    ctx.beginPath(); ctx.moveTo(0, -4.5); ctx.lineTo(2.6, -1.5); ctx.lineTo(0, 1.5); ctx.lineTo(-2.6, -1.5); ctx.closePath();
    ctx.fillStyle = P.glow; ctx.fill(); edge(ctx, P.trim, 0.8, 1);
    if (far) { al(ctx, 0.38); poly(ctx, PAULD, '#05030c'); al(ctx, 1); }
    ctx.restore();
  }
  function torso(ctx, P, accent, t, charge) {
    for (let i = -1; i <= 1; i++) { // 裙甲
      ctx.beginPath(); ctx.moveTo(i * 5 - 3.6, 6); ctx.lineTo(i * 5 + 3.6, 6); ctx.lineTo(i * 6.4 + 3, 14); ctx.lineTo(i * 6.4, 16.5); ctx.lineTo(i * 6.4 - 3, 14); ctx.closePath();
      ctx.fillStyle = lin(ctx, P.id + 'sk', 4, 6, -4, 16, P.plate); ctx.fill(); edge(ctx, '#05040a', 2.2, 1); edge(ctx, P.trim, 0.9, 0.9);
    }
    poly(ctx, CHEST, P.dark); edge(ctx, '#05040a', 2.4, 1);
    poly(ctx, PLATE_B, lin(ctx, P.id + 'pb', 0, -13, -9, 1, P.plate)); edge(ctx, P.trim, 1, 0.9);
    poly(ctx, PLATE_F, lin(ctx, P.id + 'pf', 11, -13, 3, 1, P.plate)); edge(ctx, P.trim, 1, 0.9);
    al(ctx, 0.36); poly(ctx, PLATE_B, '#05030c'); al(ctx, 1);           // 背光面投影
    line(ctx, 3.5, -10.8, 10.5, -9.5, P.hi, 1.5, 0.75);                  // 斜切高光
    line(ctx, -8.6, -10, -2, -10.6, P.hi, 0.9, 0.4);
    for (let i = 0; i < 2; i++) line(ctx, -5.6 + i * 0.6, 2.4 + i * 2, 6.4 - i * 0.6, 2 + i * 2, P.plate[1], 1.4, 1);
    line(ctx, -6.5, 7, 6.8, 7, '#05040a', 4, 1); line(ctx, -6.5, 7, 6.8, 7, P.trim, 2.2, 1);
    ctx.save(); ctx.translate(1.3, -5);
    ctx.beginPath(); ngon(ctx, 6, 4.8, 0, 1); ctx.fillStyle = '#05040a'; ctx.fill(); edge(ctx, P.trim, 1.3, 1);
    orb(ctx, 0, 0, 2.5 + 0.45 * Math.sin(t * 3.2) + charge * 0.7, accent, P.core, 0.95);
    ctx.restore();
  }
  function flame(ctx, x, y, h, color, a) {
    al(ctx, a); ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(x - h * 0.3, y);
    ctx.quadraticCurveTo(x - h * 0.35, y - h * 0.5, x, y - h); ctx.quadraticCurveTo(x + h * 0.35, y - h * 0.5, x + h * 0.3, y); ctx.fill();
  }
  function head(ctx, P, tier, accent, t, power, dead) {
    ctx.save(); ctx.translate(1, -24);
    if (tier === 'genesis') { // 金色双角
      for (let i = 0; i < 2; i++) {
        const o = i ? -5 : 5;
        ctx.beginPath(); ctx.moveTo(o - 3, -9); ctx.quadraticCurveTo(o * 2.2, -14, o * 2.1 + 1, -25);
        ctx.quadraticCurveTo(o * 3.2 + 1, -14, o + 3.4, -7.5); ctx.closePath();
        ctx.fillStyle = lin(ctx, 'horn', 0, -25, 0, -7, P.gold); ctx.fill(); edge(ctx, '#05040a', 1, 1);
      }
    } else { // 头盔后掠鳍
      ctx.beginPath(); ctx.moveTo(-3, -11); ctx.lineTo(-17, -13); ctx.lineTo(-10, -4); ctx.closePath();
      ctx.fillStyle = P.plate[1]; ctx.fill(); edge(ctx, P.trim, 1.1, 1);
    }
    poly(ctx, HELM, lin(ctx, P.id + 'hm', 6, -13, -7, 10, P.plate)); edge(ctx, '#05040a', 2.4, 1);
    al(ctx, 0.3); poly(ctx, HELM_TOP, P.hi); al(ctx, 1);
    line(ctx, -9.5, 3, -2, 1, '#05040a', 1.3, 0.8); line(ctx, -8, 6.6, -1, 4.6, P.trim, 1.2, 0.9);
    line(ctx, -1, -12.6, 3, -6, P.trim, 1.8, 1);
    poly(ctx, FACE, '#06050c'); edge(ctx, P.mid, 1, 1);
    line(ctx, 4.2, 8, 9, 5.6, P.trim, 1.3, 0.9);
    if (power > 0.05 && !dead) { // 蓄力眼部光尾
      for (let i = 0; i < 3; i++) {
        const L = (16 + power * 24) * (1 - i * 0.25), w = 3.4 - i;
        ctx.beginPath(); ctx.moveTo(10, -1.5 - w * 0.6); ctx.lineTo(10 - L, -6 - Math.sin(t * 18 + i) * 1.6); ctx.lineTo(10, -0.5 + w * 0.6); ctx.closePath();
        al(ctx, (0.25 + i * 0.25) * power); ctx.fillStyle = i === 2 ? P.core : accent; ctx.fill();
      }
      al(ctx, 1);
    }
    ctx.beginPath(); add(ctx, VISOR);
    if (!dead) { edge(ctx, accent, 6, 0.16 + power * 0.12); edge(ctx, accent, 3, 0.35); }
    ctx.fillStyle = dead ? '#2a2833' : accent; ctx.fill();
    if (!dead) { ctx.beginPath(); ctx.moveTo(3, -0.9); ctx.lineTo(7.2, 1.7); ctx.lineTo(12, -1.2); edge(ctx, P.core, 1.3, 1); }
    poly(ctx, BROW, lin(ctx, P.id + 'bw', 0, -9, 0, -2, P.gold)); edge(ctx, '#05040a', 0.9, 1);
    if (tier === 'vip' && !dead) { // 燃烧帝冠
      ctx.translate(0, -15 + Math.sin(t * 2.6) * 0.9);
      for (let i = -1; i <= 1; i++) {
        const fy = i ? -6 : -9, h = (i ? 9 : 13) + Math.sin(t * 11 + i * 2) * 2;
        flame(ctx, i * 9, fy, h * 1.3, P.glow, 0.3); flame(ctx, i * 9, fy, h, '#d58cff', 0.6); flame(ctx, i * 9, fy, h * 0.55, P.hi, 0.9);
      }
      al(ctx, 1); poly(ctx, CROWN, lin(ctx, 'crown', 0, -11, 0, 0, P.gold)); edge(ctx, '#3a1660', 1.1, 1);
      line(ctx, -7.6, -1.3, 7.6, -1.3, '#6b22b8', 1.6, 1); orb(ctx, 0, -4.2, 1.5, P.glow, P.core, 1);
    }
    ctx.restore();
  }

  /* ---------- 姿态解算 ---------- */
  const R = { lean: 0, drop: 0, arm: 0, wep: 0, reach: 14, two: false, move: 0, whip: 0, dash: 0, f1x: 0, f1y: 0, f2x: 0, f2y: 0, hx: 0, hy: 0 };
  function solve(pose, aim, t, move, sw, charge, hurt) {
    const breath = Math.sin(t * 2.6), run = pose === 'run' ? Math.max(move, 0.6) : move, ph = t * 12;
    R.lean = 0.03 + run * 0.16; R.drop = breath * 0.6 - Math.abs(Math.sin(ph)) * 2 * run;
    R.arm = 0.75 + breath * 0.04 + Math.sin(ph) * 0.25 * run; R.wep = aim - 0.55 + breath * 0.03 + run * 0.2;
    R.reach = 14; R.two = false; R.move = run; R.whip = 0; R.dash = 0;
    R.f1x = -5 + Math.sin(ph) * 12 * run; R.f1y = 20 - Math.max(0, Math.cos(ph)) * 7 * run;
    R.f2x = 5 - Math.sin(ph) * 12 * run; R.f2y = 20 - Math.max(0, -Math.cos(ph)) * 7 * run;
    let stance = 0;
    if (pose === 'windup') {
      R.wep = aim - 2.1 - charge * 0.4 + Math.sin(t * 40) * 0.03 * charge; R.arm = aim - 1.75 - charge * 0.3;
      R.lean = -0.14 - charge * 0.08; R.drop = 1 + charge * 2; R.reach = 12; R.two = true; stance = 5;
    } else if (pose === 'slash' || pose === 'heavy') {
      const big = pose === 'heavy', k = easeOut(sw);
      R.wep = aim + lerp(big ? -2.5 : -1.9, big ? 1.35 : 1.05, k); R.arm = aim + lerp(big ? -2 : -1.5, big ? 0.8 : 0.6, k);
      R.lean = lerp(-0.15, big ? 0.38 : 0.26, k); R.drop = big ? 3 * k : 1.5 * k; R.reach = 15.5; R.two = big;
      R.whip = Math.sin(sw * Math.PI); stance = big ? 8 : 5;
    } else if (pose === 'ult') {
      const k = easeOut(clamp((sw - 0.35) / 0.65, 0, 1));
      R.wep = lerp(-1.57, aim + 1.1, k); R.arm = lerp(-1.35, aim + 0.6, k); R.lean = lerp(-0.08, 0.34, k);
      R.drop = lerp(-4, 3, k); R.reach = 15.5; R.two = true; R.whip = 1; stance = 6;
    } else if (pose === 'parry') {
      R.wep = aim - 1.25; R.arm = aim + 0.12; R.lean = -0.05; R.drop = 2; R.reach = 15.5; R.two = true; stance = 5;
    } else if (pose === 'hurt') {
      R.wep = 0.9; R.arm = 1.5; R.lean = -0.22 - hurt * 0.16; R.drop = 1.5; stance = 3;
    } else if (pose === 'stun') {
      R.wep = 1.15; R.arm = 1.35; R.lean = 0.3 + Math.sin(t * 3.4) * 0.12; R.drop = 3; stance = 2;
    } else if (pose === 'dash') {
      R.wep = Math.PI - 0.25; R.arm = 2.3; R.lean = 0.5; R.drop = 3; R.dash = 0.9;
      R.f1x = -17; R.f1y = 17; R.f2x = 12; R.f2y = 19;
    } else if (pose === 'ko') {
      R.wep = 1.9; R.arm = 1.7; R.lean = 0; R.drop = 0; R.move = 0; R.f1x = -6; R.f1y = 20; R.f2x = 6; R.f2y = 18;
    }
    R.f1x -= stance; R.f2x += stance;
    R.arm -= R.lean; R.wep -= R.lean; // 上半身整体旋转，这里抵消以保持世界朝向
    R.hx = -6 + Math.cos(R.arm) * R.reach; R.hy = -7 + Math.sin(R.arm) * R.reach;
  }
  function upper(ctx) { ctx.translate(0, 8 + R.drop); ctx.rotate(R.lean); ctx.translate(0, -8); }
  function silhouette(ctx, color, a) { // 冲刺残影与受击闪白共用
    ctx.save(); ctx.beginPath();
    add(ctx, [-8, 8, 0, 8, R.f1x + 5, R.f1y + 2, R.f1x - 5, R.f1y + 2]);
    add(ctx, [0, 8, 8, 8, R.f2x + 6, R.f2y + 2, R.f2x - 4, R.f2y + 2]);
    upper(ctx); add(ctx, CHEST);
    ctx.translate(1, -24); add(ctx, HELM); ctx.translate(-9, 15); add(ctx, PAULD); ctx.translate(18, 0); add(ctx, PAULD);
    al(ctx, a); ctx.fillStyle = color; ctx.fill(); ctx.restore(); al(ctx, 1);
  }
  function weapon(ctx, P, o, tier, wl, charge, t) {
    ctx.save(); ctx.translate(R.hx, R.hy); ctx.rotate(R.wep);
    if (typeof ART.drawWeaponDetailed === 'function') {
      ART.drawWeaponDetailed(ctx, o.weapon || 'sword', wl, tier, charge, t);
    } else { // 兜底光刃
      line(ctx, -7, 0, 5, 0, '#05040a', 4.5, 1); line(ctx, 5, -5, 5, 5, P.trim, 2.6, 1);
      ctx.beginPath(); ctx.moveTo(6, -2.4); ctx.lineTo(wl - 7, -2); ctx.lineTo(wl, 0); ctx.lineTo(wl - 7, 2); ctx.lineTo(6, 2.4); ctx.closePath();
      glowStroke(ctx, P.glow, 1.8, 0.9); ctx.fillStyle = P.core; ctx.fill();
    }
    ctx.restore(); al(ctx, 1);
  }
  function trail(ctx, color, core, wl, big, a) { // 月牙刀光
    const span = big ? 2 : 1.5;
    ctx.save(); ctx.translate(R.hx, R.hy); ctx.rotate(R.wep);
    for (let i = 0; i < 3; i++) {
      ctx.beginPath(); ctx.arc(0, 0, wl * (1.02 - i * 0.04), -span * (1 - i * 0.2), 0);
      ctx.quadraticCurveTo(wl * (0.62 + i * 0.1), -wl * 0.5, Math.cos(span * (1 - i * 0.2)) * wl, -Math.sin(span * (1 - i * 0.2)) * wl);
      al(ctx, a * (0.2 + i * 0.16)); ctx.fillStyle = i === 2 ? core : color; ctx.fill();
    }
    ctx.restore(); al(ctx, 1);
  }

  /* ---------- 战斗特效 ---------- */
  function pillar(ctx, t) {
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const g = lin(ctx, 'pillar', 0, 24, 0, -170, ['rgba(255,214,110,.95)', 'rgba(170,80,255,.6)', 'rgba(110,30,220,0)']);
    ctx.fillStyle = g;
    for (let i = 0; i < 3; i++) {
      const w = (32 - i * 10) * (1 + Math.sin(t * 16 + i) * 0.07);
      al(ctx, 0.2 + i * 0.13); ctx.beginPath(); ctx.moveTo(-w, 24); ctx.lineTo(-w * 0.7, -170); ctx.lineTo(w * 0.7, -170); ctx.lineTo(w, 24); ctx.fill();
    }
    for (let i = 0; i < 6; i++) {
      const k = (t * 1.6 + i * 0.37) % 1, X = Math.sin(i * 2.4) * 25, Y = 20 - k * 150;
      line(ctx, X, Y, X, Y - 18, i % 2 ? '#ffd970' : '#c98aff', 1.8, 1 - k);
    }
    ctx.beginPath(); ctx.ellipse(0, 22, 40, 13, 0, 0, TAU); glowStroke(ctx, '#ffd15c', 2, 0.85);
    ctx.restore(); al(ctx, 1);
  }
  function shield(ctx, aim, t, perfect) {
    const a = perfect ? 1 : 0.65, r = 34 + Math.sin(t * 9);
    ctx.save(); ctx.translate(2, -5); ctx.rotate(aim);
    ctx.beginPath(); ctx.arc(0, 0, r, -1.15, 1.15); ctx.quadraticCurveTo(r * 0.72, 0, Math.cos(1.15) * r, -Math.sin(1.15) * r); ctx.closePath();
    al(ctx, 0.26 * a); ctx.fillStyle = '#46b4ff'; ctx.fill();
    ctx.beginPath(); ctx.arc(0, 0, r, -1.15, 1.15); glowStroke(ctx, '#58c4ff', 2.4, a);
    ctx.beginPath(); ctx.arc(0, 0, r + 4, -0.85, 0.85); glowStroke(ctx, '#ffd566', 1.4, a);
    for (let i = -2; i <= 2; i++) {
      const q = i * 0.42;
      line(ctx, Math.cos(q) * (r - 7), Math.sin(q) * (r - 7), Math.cos(q) * r, Math.sin(q) * r, '#eafaff', 1.3, 0.8 * a);
    }
    if (perfect) orb(ctx, r, 0, 3.2, '#ffd566', '#ffffff', 0.95);
    ctx.restore();
  }
  function danger(ctx, charge, t) {
    const c = charge > 0.6 ? '#c44bff' : '#ff3d55', r = 40 - charge * 6;
    ctx.save(); ctx.translate(0, -6);
    ring(ctx, r + Math.sin(t * 14) * 1.2); glowStroke(ctx, c, 1.4, 0.35 + charge * 0.3);
    ctx.beginPath(); ctx.arc(0, 0, r + 4, -Math.PI / 2, -Math.PI / 2 + TAU * Math.max(0.04, charge)); glowStroke(ctx, c, 2.4, 0.95);
    ctx.restore();
  }
  function stars(ctx, t) {
    for (let i = 0; i < 3; i++) {
      const a = t * 4 + i * TAU / 3, X = Math.cos(a) * 17, Y = -46 + Math.sin(a) * 5;
      ctx.save(); ctx.translate(X, Y); ctx.beginPath(); ngon(ctx, 5, 5 + Math.sin(a) * 0.9, t * 3 - Math.PI / 2, 2);
      edge(ctx, '#ffb52e', 4, 0.28); ctx.fillStyle = '#ffe27a'; ctx.fill(); edge(ctx, '#8a4f00', 0.7, 0.9); ctx.restore();
    }
  }
  function motes(ctx, t) {
    for (let i = 0; i < 6; i++) {
      const k = (t * 0.55 + i / 6) % 1, a = t * 3.4 + i * TAU / 6;
      orb(ctx, Math.cos(a) * 27 * (1 - k * 0.3), 22 - k * 68 + Math.sin(a) * 5, 1.7 + Math.sin(a) * 0.5, i % 2 ? '#ffc94d' : '#a958ff', '#fff4d0', Math.sin(k * Math.PI));
    }
  }

  /* ---------- 主入口 ---------- */
  ART.drawWarrior = function (ctx, x, y, opts) {
    const o = opts || {}, tier = PAL[o.tier] ? o.tier : 'normal', P = PAL[tier];
    const t = num(o.time, performance.now() / 1000), k = Math.max(1, num(o.radius, 22)) / 22, face = num(o.face, 1);
    const move = clamp(num(o.move, 0), 0, 1), sw = clamp(num(o.swing, 0), 0, 1), charge = clamp(num(o.charge, 0), 0, 1);
    const hurt = clamp(num(o.hurt, 0), 0, 1), stunned = Number(o.stun) > 0, perfect = Number(o.parryWin) > 0;
    let pose = o.pose || 'idle';
    if (pose === 'idle' || pose === 'run') { // 外部没给动作时按状态推断
      if (stunned) pose = 'stun';
      else if (o.block || perfect) pose = 'parry';
      else if (sw > 0) pose = o.swingKind === 'ult' ? 'ult' : o.swingKind === 'heavy' ? 'heavy' : 'slash';
      else if (charge > 0) pose = 'windup';
      else if (move > 0.15) pose = 'run';
    } else if (pose === 'slash' && o.swingKind === 'heavy') pose = 'heavy';
    const ko = pose === 'ko', ult = pose === 'ult', side = !!o.sideView;
    const dir = side ? (face < 0 ? -1 : 1) : (Math.cos(face) < 0 ? -1 : 1);
    const aim = side ? 0 : Math.atan2(Math.sin(face), Math.abs(Math.cos(face)));
    const accent = o.color || P.glow, capeC = o.cape || P.cape, wl = num(o.weaponLen, 46 * k) / k;
    const power = ult ? 1 : pose === 'windup' ? Math.max(0.35, charge) : charge;
    solve(pose, aim, t, move, sw, charge, hurt);

    ctx.save();
    const oldBA = BA; BA = ctx.globalAlpha;
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.translate(x, y); ctx.scale(k * num(o.scale, 1), k * num(o.scale, 1));
    drawShadow(ctx, ko);
    if (!ko) drawRune(ctx, tier, t, side ? 0.3 : 0.46, !!o.isPlayer);
    if (ult) pillar(ctx, t);

    ctx.save(); ctx.scale(dir, 1);
    if (ko) { BA *= 0.58; al(ctx, 1); ctx.translate(8, 15); ctx.rotate(-1.48); }
    if (hurt > 0) { ctx.translate(-hurt * 3, 22); ctx.scale(1 + hurt * 0.12, 1 - hurt * 0.12); ctx.translate(0, -22); }
    if (pose === 'dash') for (let i = 3; i > 0; i--) { ctx.save(); ctx.translate(-i * 13, 0); silhouette(ctx, accent, 0.32 - i * 0.08); ctx.restore(); }

    ctx.save(); upper(ctx);
    if (!ko) drawAura(ctx, tier, t);
    if (tier === 'normal') {
      cloth(ctx, P, R, t, -5, -13, 9, 3.2, 4.2, 1.7, capeC, o.cape || P.lining);
      cloth(ctx, P, R, t, -6, -12, 10.5, 3.4, 4.8, 0, capeC, o.cape || P.lining);
    } else cloth(ctx, P, R, t, -4, -12, tier === 'vip' ? 9.6 : 9, 8.5, tier === 'vip' ? 16 : 13.5, 0, capeC, o.cape || P.lining);
    const fx = R.two ? R.hx - Math.cos(R.wep) * 5 : 14 - R.move * 3, fy = R.two ? R.hy - Math.sin(R.wep) * 5 : 4 + Math.sin(t * 12) * 3 * R.move;
    arm(ctx, P, 9, -8, fx, fy, true);
    pauldron(ctx, P, tier, 11, -10, 0.82, 0.18, true);
    ctx.restore();

    leg(ctx, P, 4, 8 + R.drop, R.f2x, R.f2y, true);
    leg(ctx, P, -4, 8 + R.drop, R.f1x, R.f1y, false);

    ctx.save(); upper(ctx);
    torso(ctx, P, accent, t, charge);
    if (tier === 'normal') { line(ctx, -8, -13, 8, -12.5, '#07050e', 6, 1); line(ctx, -7.5, -13.3, 7.5, -12.8, o.cape || P.lining, 3.8, 1); }
    head(ctx, P, tier, accent, t, power, ko);
    if (sw > 0 && sw < 1 && (pose === 'slash' || pose === 'heavy' || (ult && sw > 0.35))) {
      trail(ctx, ult ? '#a958ff' : accent, ult ? '#ffe9a8' : P.core, wl, pose !== 'slash', Math.sin(sw * Math.PI));
    }
    weapon(ctx, P, o, tier, wl, charge, t);
    arm(ctx, P, -7, -7, R.hx, R.hy, false);
    pauldron(ctx, P, tier, -9, -10, 1.05, clamp((R.arm - 0.7) * 0.22, -0.5, 0.35), false);
    ctx.restore();

    if (hurt > 0) silhouette(ctx, '#ffffff', hurt * 0.8);
    if (pose === 'parry' || (o.block && !ko)) shield(ctx, aim, t, perfect);
    ctx.restore();

    if (ko) BA = oldBA === 0 ? 1 : BA / 0.58;
    if (pose === 'windup') danger(ctx, charge, t);
    if (!ko && (stunned || pose === 'stun')) stars(ctx, t);
    if (o.ultReady && !ko) motes(ctx, t);
    BA = oldBA;
    ctx.restore();
  };
})();
