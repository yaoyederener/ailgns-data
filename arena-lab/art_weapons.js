/* art_weapons.js · 暗黑紫金机甲武侠神兵绘制（纯 Vanilla ES2019，零依赖）
 * 用法：ARENA_ART.drawWeaponDetailed(ctx, weaponId, len, tier, charge, time)
 * time 单位为秒；若传入毫秒（performance.now()），请设 ARENA_ART.weaponTimeScale = 0.001
 * 所有造型在 56 单位的设计空间内绘制，Path2D 与渐变只创建一次并缓存，保证手机帧率。 */
(function () {
  'use strict';
  var ROOT = window.ARENA_ART = window.ARENA_ART || {};
  var TAU = Math.PI * 2, UNIT = 56;
  var paths = Object.create(null), grads = Object.create(null);
  var A = 1; // 调用方传入的基础透明度，所有绘制都与它相乘

  var THEMES = {
    vip: {
      id: 'vip', ink: '#05030a', dark: '#0d0818', mid: '#2b1c47', lite: '#7657ad', edge: '#f7f0ff',
      core: '#a855f7', hot: '#fde047', gD: '#7a4706', g: '#f0b323', gL: '#fff4b8',
      grip: '#1b1029', wrap: '#8b5cf6', blood: '#7e1155', bloodL: '#f472b6'
    },
    genesis: {
      id: 'genesis', ink: '#080502', dark: '#17110a', mid: '#46341d', lite: '#a88349', edge: '#fffbea',
      core: '#f59e0b', hot: '#fef08a', gD: '#854d0e', g: '#fbbf24', gL: '#fffbd1',
      grip: '#24170b', wrap: '#d97706', blood: '#8f1414', bloodL: '#fb7a4b'
    },
    normal: {
      id: 'normal', ink: '#070b12', dark: '#3b4759', mid: '#7d8ca1', lite: '#d3dde9', edge: '#ffffff',
      core: '#38bdf8', hot: '#e0f2fe', gD: '#475569', g: '#a9b8ca', gL: '#f8fafc',
      grip: '#172131', wrap: '#4f6b8c', blood: '#85182f', bloodL: '#fb7185'
    }
  };

  var ALIAS = Object.create(null);
  ALIAS.katana = ALIAS.sword = ALIAS.blade = 'katana';
  ALIAS.greatsword = 'greatsword';
  ALIAS.hammer = ALIAS.staff = 'hammer';
  ALIAS.dual = ALIAS.kunai = 'dual';
  ALIAS.axe = 'axe';
  ALIAS.laser = ALIAS.shotgun = ALIAS.ice = 'laser';

  /* ---------- 基础工具 ---------- */
  function P(d) { return paths[d] || (paths[d] = new Path2D(d)); }
  function hash(n) { var s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); }

  // 纵向金属渐变（按主题缓存）；kind: steel 刃身 / gold 护手 / silver 刃口 / blood 血晶
  function metal(ctx, T, kind, y0, y1) {
    var key = T.id + kind + y0 + '_' + y1;
    if (grads[key]) return grads[key];
    var g = ctx.createLinearGradient(0, y0, 3, y1), c;
    if (kind === 'gold') c = [T.gL, T.g, T.gD, T.g];
    else if (kind === 'silver') c = ['#ffffff', '#dbe4f0', '#8492a8', '#f8fafc'];
    else if (kind === 'blood') c = [T.bloodL, T.blood, '#2a0410', T.blood];
    else c = [T.lite, T.mid, T.dark, T.mid];
    g.addColorStop(0, c[0]); g.addColorStop(0.35, c[1]);
    g.addColorStop(0.72, c[2]); g.addColorStop(1, c[3]);
    return (grads[key] = g);
  }
  function fill(ctx, d, style, alpha) {
    ctx.globalAlpha = A * (alpha === undefined ? 1 : alpha);
    ctx.fillStyle = style;
    ctx.fill(P(d), 'evenodd');
  }
  function line(ctx, d, style, w, alpha) {
    ctx.globalAlpha = A * (alpha === undefined ? 1 : alpha);
    ctx.strokeStyle = style; ctx.lineWidth = w;
    ctx.stroke(P(d));
  }
  // 部件：深色描边托出剪影，再铺金属
  function plate(ctx, d, style, ink) {
    line(ctx, d, ink, 1.9);
    fill(ctx, d, style);
  }
  // 多层半透明叠画发光
  function glow(ctx, T, d, w, power) {
    ctx.globalCompositeOperation = 'lighter';
    line(ctx, d, T.core, w * 5.5, 0.10 * power);
    line(ctx, d, T.core, w * 3, 0.22 * power);
    ctx.globalCompositeOperation = 'source-over';
    line(ctx, d, T.core, w * 1.5, Math.min(1, 0.65 + 0.35 * power));
    line(ctx, d, T.hot, w * 0.65, Math.min(1, 0.6 + 0.4 * power));
  }
  // 沿能量槽奔流的脉冲
  function flow(ctx, T, d, w, t, c) {
    ctx.setLineDash([5, 13]);
    ctx.lineDashOffset = -t * (16 + 44 * c);
    line(ctx, d, '#ffffff', w, 0.4 + 0.6 * c);
    ctx.setLineDash([]);
  }
  // 蓄力时锋刃外扩辉光
  function edgeAura(ctx, T, d, t, c) {
    if (c < 0.02) return;
    var p = c * (0.75 + 0.25 * Math.sin(t * 18));
    ctx.globalCompositeOperation = 'lighter';
    line(ctx, d, T.core, 3 + 8 * p, 0.13 * c);
    line(ctx, d, T.core, 2 + 4 * p, 0.28 * c);
    line(ctx, d, T.hot, 0.8 + 1.2 * p, 0.7 * c);
    ctx.globalCompositeOperation = 'source-over';
  }
  function disc(ctx, x, y, r, style, alpha) {
    ctx.globalAlpha = A * Math.min(1, alpha);
    ctx.fillStyle = style;
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  }
  function orb(ctx, T, x, y, r, power) {
    ctx.globalCompositeOperation = 'lighter';
    disc(ctx, x, y, r * (2.3 + 0.7 * power), T.core, 0.10 + 0.08 * power);
    disc(ctx, x, y, r * 1.6, T.core, 0.22 + 0.14 * power);
    ctx.globalCompositeOperation = 'source-over';
    disc(ctx, x, y, r, T.core, 0.95);
    disc(ctx, x, y, r * 0.62, T.hot, 0.95);
    disc(ctx, x - r * 0.2, y - r * 0.22, r * 0.28, '#ffffff', 1);
  }
  function bolt(ctx, T, x0, y0, x1, y1, amp, seed, alpha) {
    var dx = x1 - x0, dy = y1 - y0, l = Math.sqrt(dx * dx + dy * dy) || 1, i, k, o;
    ctx.beginPath(); ctx.moveTo(x0, y0);
    for (i = 1; i < 5; i++) {
      k = i / 5; o = (hash(seed + i * 3.7) - 0.5) * 2 * amp;
      ctx.lineTo(x0 + dx * k - dy / l * o, y0 + dy * k + dx / l * o);
    }
    ctx.lineTo(x1, y1);
    ctx.strokeStyle = T.core; ctx.lineWidth = 2.4; ctx.globalAlpha = A * 0.32 * alpha; ctx.stroke();
    ctx.strokeStyle = T.hot; ctx.lineWidth = 0.75; ctx.globalAlpha = A * alpha; ctx.stroke();
  }
  // 锋刃火舌：pts 为 [x, y, 法线方向 y] 列表
  function flames(ctx, T, pts, t, c) {
    if (c < 0.05) return;
    ctx.globalCompositeOperation = 'lighter';
    for (var i = 0; i < pts.length; i++) {
      var p = pts[i], f = 0.55 + 0.45 * Math.sin(t * 15 + i * 2.1);
      var h = (3 + 7 * f) * c * p[2], lean = -3 - 2 * f;
      ctx.beginPath();
      ctx.moveTo(p[0] + 2.6, p[1]);
      ctx.quadraticCurveTo(p[0] + 1.6, p[1] + h * 0.6, p[0] + lean, p[1] + h);
      ctx.quadraticCurveTo(p[0] - 2.4, p[1] + h * 0.35, p[0] - 2.6, p[1]);
      ctx.closePath();
      ctx.globalAlpha = A * 0.38 * c; ctx.fillStyle = T.core; ctx.fill();
      disc(ctx, p[0] + lean * 0.4, p[1] + h * 0.42, 0.9 * f + 0.3, T.hot, 0.75 * c);
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  // 通用握柄：缠绳 + 尾镦
  function grip(ctx, T, x0, x1, h) {
    var d = 'M' + x0 + ' ' + -h + 'L' + x1 + ' ' + -h + 'L' + x1 + ' ' + h + 'L' + x0 + ' ' + h + 'Z', w = '', x;
    plate(ctx, d, T.grip, T.ink);
    for (x = x0 + 1; x < x1 - 2; x += 3.2) w += 'M' + x + ' ' + h + 'L' + (x + 2) + ' ' + -h;
    line(ctx, w, T.wrap, 0.9, 0.9);
    line(ctx, 'M' + x0 + ' ' + (-h + 0.5) + 'L' + x1 + ' ' + (-h + 0.5), '#ffffff', 0.45, 0.35);
    var e = x0 - 3.4, k = h + 1;
    plate(ctx, 'M' + x0 + ' ' + -k + 'L' + e + ' ' + -h * 0.6 + 'L' + e + ' ' + h * 0.6 + 'L' + x0 + ' ' + k + 'Z',
      metal(ctx, T, 'gold', -4, 4), T.ink);
  }

  /* ---------- 1. 太刀 ---------- */
  function katana(ctx, T, t, c, pulse) {
    var blade = 'M5 -2.2Q32 -2.6 56 -7Q53 -2.6 48 -1.1Q28 3.2 5 2.4Z';
    var edge = 'M56 -7Q53 -2.6 48 -1.1Q28 3.2 9 2.4', vein = 'M10 -0.8Q30 -1 51 -5';
    edgeAura(ctx, T, edge, t, c);
    flames(ctx, T, [[18, 2.2, 1], [27, 1.7, 1], [36, 0.7, 1], [45, -0.6, 1]], t, c);
    grip(ctx, T, -11, 5, 2);
    plate(ctx, blade, metal(ctx, T, 'steel', -6, 3), T.ink);
    fill(ctx, 'M9 0.7Q29 1 50 -3.6L56 -7Q53 -2.6 48 -1.1Q28 3.2 9 2.4Z', T.lite, 0.8);
    line(ctx, 'M9 -1.9Q32 -2.3 54 -6.5', T.lite, 0.5, 0.9);
    glow(ctx, T, vein, 0.9, pulse);
    line(ctx, 'M16 -1.1L19 -2.3M23 -1.4L20.5 0.1M30 -1.9L33 -3M37 -2.5L34.5 -0.8M43 -3.4L46 -4.7', T.core, 0.6, 0.6 + 0.4 * c);
    flow(ctx, T, vein, 0.8, t, c);
    line(ctx, edge, T.edge, 0.8);
    plate(ctx, 'M6 -7.4L9.6 0L6 7.4L2.4 0ZM6 -4L4.3 0L6 4L7.7 0Z', metal(ctx, T, 'gold', -7, 7), T.ink);
    line(ctx, 'M2.8 -0.4L6 -7L9.2 -0.4', T.gL, 0.6);
    disc(ctx, 6, 0, 1.1, T.hot, 0.6 + 0.4 * pulse);
  }

  /* ---------- 2. 重巨剑 ---------- */
  function greatsword(ctx, T, t, c, pulse) {
    var blade = 'M9 -6L13 -7.8L46 -6.8L56 0L46 6.8L13 7.8L9 6Z';
    var edge = 'M13 -7.8L46 -6.8L56 0L46 6.8L13 7.8';
    var runes = 'M18 -2.7L20 0L18 2.7M20 0L23 0M26 -2.6L26 2.6M26 0L29 -2.4M29 2.4L26 0M32 -2.4L35 0L32 2.4M38 -2L38 2M38 0L42 0';
    edgeAura(ctx, T, edge, t, c);
    flames(ctx, T, [[20, -7.4, -1], [30, -7.1, -1], [40, -6.8, -1], [20, 7.4, 1], [30, 7.1, 1], [40, 6.8, 1]], t, c);
    grip(ctx, T, -12, 5, 2.3);
    plate(ctx, blade, metal(ctx, T, 'steel', -8, 8), T.ink);
    fill(ctx, 'M9 -6L13 -7.8L46 -6.8L56 0L45 -3.9L12 -4.3Z', T.lite, 0.85);
    fill(ctx, 'M9 6L13 7.8L46 6.8L56 0L45 3.9L12 4.3Z', T.dark, 0.6);
    line(ctx, 'M12 -4.3L45 -3.9L56 0L45 3.9L12 4.3', T.lite, 0.45, 0.7);
    fill(ctx, 'M13 -2L43 -1.6L48 0L43 1.6L13 2Z', T.ink, 0.95);
    glow(ctx, T, 'M14 0L46 0', 0.8, pulse);
    glow(ctx, T, runes, 0.7, pulse);
    flow(ctx, T, 'M14 0L46 0', 0.9, t, c);
    line(ctx, edge, T.edge, 0.85);
    plate(ctx, 'M5 -13L8.5 -10L7.6 -8.4L11 -7L9.2 -4.8L12 -3L12 3L9.2 4.8L11 7L7.6 8.4L8.5 10L5 13L4 5L2.6 0L4 -5Z',
      metal(ctx, T, 'gold', -13, 13), T.ink);
    line(ctx, 'M5 -12.4L4.4 -5L3.2 0', T.gL, 0.7);
    orb(ctx, T, 7.4, 0, 1.6, pulse);
    plate(ctx, 'M7.4 -3.7L10.4 0L7.4 3.7L4.4 0Z', T.core, T.gD);
    fill(ctx, 'M7.4 -3.7L10.4 0L7.4 0L4.4 0Z', T.hot, 0.85);
    fill(ctx, 'M7.4 -2.8L7.4 0L5.2 0Z', '#ffffff', 0.9);
  }

  /* ---------- 3. 八角战锤 ---------- */
  function hammer(ctx, T, t, c, pulse) {
    var head = 'M37 -14L51 -14L56 -9L56 9L51 14L37 14L32 9L32 -9Z', s, i;
    edgeAura(ctx, T, head, t, c);
    flames(ctx, T, [[41.5, -14, -1], [46.5, -14, -1], [41.5, 14, 1], [46.5, 14, 1]], t, c);
    plate(ctx, 'M4 -1.7L34 -1.7L34 1.7L4 1.7Z', metal(ctx, T, 'steel', -2, 2), T.ink);
    line(ctx, 'M8 0L31 0', T.core, 0.8, 0.5 + 0.5 * c);
    flow(ctx, T, 'M8 0L31 0', 0.7, t, c);
    grip(ctx, T, -11, 6, 2.2);
    plate(ctx, 'M26 -3L33 -5.5L33 5.5L26 3Z', metal(ctx, T, 'gold', -6, 6), T.ink);
    plate(ctx, head, metal(ctx, T, 'steel', -14, 14), T.ink);
    fill(ctx, 'M37 -14L51 -14L56 -9L52 -7.4L49 -10.4L39 -10.4L36 -7.4L32 -9Z', T.lite, 0.85);
    fill(ctx, 'M37 14L51 14L56 9L52 7.4L49 10.4L39 10.4L36 7.4L32 9Z', T.ink, 0.45);
    line(ctx, 'M39 -10.4L49 -10.4L52 -7.4L52 7.4L49 10.4L39 10.4L36 7.4L36 -7.4Z', metal(ctx, T, 'gold', -10, 10), 1.1);
    line(ctx, 'M32 -9L37 -14L51 -14L56 -9L56 9', T.edge, 0.8);
    for (s = -1; s <= 1; s += 2) { // 双侧推进孔
      fill(ctx, s < 0 ? 'M40 -13L48 -13L46.6 -8L41.4 -8Z' : 'M40 13L48 13L46.6 8L41.4 8Z', T.ink);
      glow(ctx, T, s < 0 ? 'M42 -11L46 -11' : 'M42 11L46 11', 1.2, pulse);
    }
    line(ctx, 'M44 -5.6L49.6 0L44 5.6L38.4 0Z', T.g, 1.2);
    orb(ctx, T, 44, 0, 3.1, pulse);
    var step = Math.floor(t * 14), n = 3 + Math.round(3 * c); // 细碎电弧
    for (i = 0; i < n; i++) {
      var a = hash(step + i * 9.3) * TAU, b = a + 0.6 + 0.5 * hash(step + i), r = 14 + 3 * hash(step * 2 + i) + 2 * c;
      bolt(ctx, T, 44 + Math.cos(a) * r * 0.9, Math.sin(a) * r, 44 + Math.cos(b) * r * 0.9, Math.sin(b) * r,
        2.2, step + i * 17, 0.5 + 0.5 * c);
    }
  }

  /* ---------- 4. 毒牙双刺刃 ---------- */
  function fang(ctx, T, t, c, pulse) {
    var edge = 'M56 -6.5Q48 4.6 34 3.6Q20 2 12 3.2';
    var ridge = 'M10 -0.6L14 -2.6L15 -0.9L20 -3L21 -1.1L26 -3L27 -1L32 -2.4L33 -0.4L38 -1.8L39 0L44 -1.6L51 -3.6';
    edgeAura(ctx, T, edge, t, c);
    flames(ctx, T, [[24, 2.6, 1], [34, 3.5, 1], [44, 2.3, 1]], t, c);
    plate(ctx, 'M5 -2.4Q18 -7 30 -4.4Q44 -1.6 56 -6.5Q48 4.6 34 3.6Q20 2 12 3.2L5 2.4Z', metal(ctx, T, 'steel', -6, 4), T.ink);
    fill(ctx, 'M12 1.2Q22 0.6 34 1.8Q46 2 56 -6.5Q48 4.6 34 3.6Q20 2 12 3.2Z', T.lite, 0.85);
    line(ctx, 'M7 -2.8Q18 -6.4 30 -3.9Q43 -1.3 54 -5.8', T.lite, 0.5, 0.9);
    glow(ctx, T, ridge, 0.75, pulse);
    flow(ctx, T, ridge, 0.7, t, c);
    line(ctx, edge, T.edge, 0.85);
    plate(ctx, 'M4 -3L8 -7L7.4 -2L9.6 0L7.4 2.4L7 6L4 3Z', metal(ctx, T, 'gold', -6, 6), T.ink);
    disc(ctx, 6.2, 0, 1.1, T.hot, 0.7 + 0.3 * pulse);
  }
  function dual(ctx, T, t, c, pulse) {
    ctx.save(); // 副刃：反握，向后下方微角探出
    ctx.translate(-3, 3.4); ctx.rotate(Math.PI - 0.36); ctx.scale(0.6, -0.6);
    fang(ctx, T, t + 0.4, c, pulse);
    ctx.restore();
    fang(ctx, T, t, c, pulse);
    grip(ctx, T, -7, 5, 2);
  }

  /* ---------- 5. 双月狂战斧 ---------- */
  function axe(ctx, T, t, c, pulse) {
    var edge = 'M27 -13Q42 -25 56 -14', s;
    plate(ctx, 'M4 -1.7L49 -1.7L49 1.7L4 1.7Z', metal(ctx, T, 'steel', -2, 2), T.ink);
    grip(ctx, T, -12, 7, 2.1);
    line(ctx, 'M13 -2L13 2M20 -2L20 2M27 -2L27 2', T.g, 1.5);
    plate(ctx, 'M49 -2.6L56.5 0L49 2.6Z', metal(ctx, T, 'silver', -3, 3), T.ink);
    for (s = 1; s >= -1; s -= 2) {
      ctx.save(); ctx.scale(1, s);
      edgeAura(ctx, T, edge, t, c);
      flames(ctx, T, [[33, -17, -1], [41, -19.2, -1], [49, -17.8, -1]], t, c);
      plate(ctx, 'M35 -2Q34 -8 27 -13Q42 -25 56 -14Q49 -9 49 -2Z', metal(ctx, T, 'steel', -20, 0), T.ink);
      fill(ctx, 'M27 -13Q42 -25 56 -14Q42 -18.6 27 -13Z', metal(ctx, T, 'silver', -20, -13));
      line(ctx, 'M29 -13Q42 -18 54 -13.8', T.ink, 0.5, 0.6);
      line(ctx, 'M37.5 -4Q37 -8.5 33 -11.6M47 -4Q47 -8.5 51 -11.8', T.g, 0.9);
      glow(ctx, T, 'M42 -6L42 -13M42 -9L38.6 -12.4M42 -9L45.6 -12.4', 0.7, pulse);
      line(ctx, edge, '#ffffff', 1);
      ctx.restore();
    }
    plate(ctx, 'M42 -8L49.5 0L42 8L34.5 0Z', metal(ctx, T, 'gold', -8, 8), T.ink);
    ctx.globalCompositeOperation = 'lighter';
    disc(ctx, 42, 0, 8 + 3 * pulse, T.bloodL, 0.10 + 0.14 * c);
    ctx.globalCompositeOperation = 'source-over';
    plate(ctx, 'M42 -5.6L46.8 0L42 5.6L37.2 0Z', metal(ctx, T, 'blood', -6, 6), T.ink);
    fill(ctx, 'M42 -5.6L43.4 -0.8L42 5.6L40.4 -0.8Z', T.bloodL, 0.45 + 0.4 * pulse);
    fill(ctx, 'M42 -4.6L40.4 -0.8L38.4 -0.4Z', '#ffffff', 0.8);
    if (c > 0.3) {
      var k = Math.floor(t * 13);
      bolt(ctx, T, 42, -6, 32 + 20 * hash(k), -18, 2, k, c);
      bolt(ctx, T, 42, 6, 32 + 20 * hash(k + 5), 18, 2, k + 9, c);
    }
  }

  /* ---------- 6. 重型轨道炮 ---------- */
  function laser(ctx, T, t, c, pulse) {
    var i, k = Math.floor(t * 16), rail = 'M25 0L48 0';
    plate(ctx, 'M-3 3L3.4 3L1.6 11.5L-4.6 11.5Z', T.grip, T.ink);
    line(ctx, 'M-3 5.6L2.4 5.6M-3.6 8L1.8 8M-4 10.2L1.4 10.2', T.wrap, 0.7);
    plate(ctx, 'M4 -6L5 -11.5L7 -11.5L7 -6ZM8.6 -6L9.6 -11.5L11.6 -11.5L11.6 -6ZM13.2 -6L14.2 -11.5L16.2 -11.5L16.2 -6ZM17.8 -6L18.8 -11.5L20.8 -11.5L20.8 -6Z',
      metal(ctx, T, 'steel', -12, -6), T.ink);
    line(ctx, 'M5.4 -11L6.8 -11M10 -11L11.4 -11M14.6 -11L16 -11M19.2 -11L20.6 -11', T.core, 1, 0.35 + 0.65 * c);
    glow(ctx, T, rail, 1.1 + 0.9 * c, pulse);
    flow(ctx, T, rail, 1.2, t, c);
    plate(ctx, 'M22 -7.6L46 -7.6L52 -5.2L52 -3L22 -3Z', metal(ctx, T, 'steel', -8, -3), T.ink);
    plate(ctx, 'M22 7.6L46 7.6L52 5.2L52 3L22 3Z', metal(ctx, T, 'steel', 3, 8), T.ink);
    edgeAura(ctx, T, 'M26 -3L52 -3M26 3L52 3', t, c);
    line(ctx, 'M24 -7L46 -7L51.4 -4.9M26 3.3L51.6 3.3', T.edge, 0.7, 0.9);
    line(ctx, 'M26 -3.4L51 -3.4M26 4L51 4', T.core, 0.6, 0.6 + 0.4 * c);
    plate(ctx, 'M28 -8.8L31 -8.8L31 -2.4L28 -2.4ZM28 8.8L31 8.8L31 2.4L28 2.4ZM35 -8.8L38 -8.8L38 -2.4L35 -2.4ZM35 8.8L38 8.8L38 2.4L35 2.4ZM42 -8.6L45 -8.6L45 -2.4L42 -2.4ZM42 8.6L45 8.6L45 2.4L42 2.4Z',
      metal(ctx, T, 'gold', -9, 9), T.ink);
    plate(ctx, 'M-11 -4L-5 -7L20 -7L25.5 -4.4L25.5 4.4L20 6L-6 6L-11 3.4Z', metal(ctx, T, 'steel', -7, 6), T.ink);
    fill(ctx, 'M-11 -4L-5 -7L20 -7L25.5 -4.4L19 -4.8L-5 -4.8Z', T.lite, 0.85);
    line(ctx, 'M-10.4 -4L-5 -6.6L20 -6.6', T.edge, 0.6);
    line(ctx, 'M-7 -3L-7 4.6M21.6 -4.4L21.6 4.6', metal(ctx, T, 'gold', -5, 5), 1.4);
    fill(ctx, 'M-3 -2.6L17 -2.6L19 0L17 2.6L-3 2.6Z', T.ink, 0.95);
    glow(ctx, T, 'M-1 0L16 0', 1.1, pulse);
    for (i = 0; i < 4; i++) disc(ctx, 1 + i * 4.4, 0, 1.2, T.hot, 0.35 + 0.65 * Math.max(0, Math.sin(t * 7 - i * 1.1)));
    orb(ctx, T, 51.5, 0, 2.5 + 1.7 * c + 0.3 * Math.sin(t * 11), pulse);
    ctx.globalAlpha = A * (0.4 + 0.6 * c); ctx.strokeStyle = T.hot; ctx.lineWidth = 0.7;
    ctx.beginPath(); ctx.ellipse(51.5, 0, 2, 6 + 2 * c, t * 3, 0, TAU); ctx.stroke();
    if (c > 0.15) for (i = 0; i < 2; i++) {
      bolt(ctx, T, 30 + 16 * hash(k + i), i ? 3 : -3, 51.5, 0, 2, k + i * 11, c);
    }
  }

  var DRAW = { katana: katana, greatsword: greatsword, hammer: hammer, dual: dual, axe: axe, laser: laser };

  ROOT.drawWeaponDetailed = function (ctx, weaponId, len, tier, charge, time) {
    var T = tier === 'vip' ? THEMES.vip : tier === 'genesis' ? THEMES.genesis : THEMES.normal;
    var size = len > 0 && isFinite(len) ? +len : UNIT;
    var c = Math.max(0, Math.min(1, +charge || 0));
    var t = (+time || 0) * (ROOT.weaponTimeScale || 1);
    var pulse = 0.55 + 0.15 * Math.sin(t * 4) + c * (0.6 + 0.25 * Math.sin(t * 16));
    var prev = A;
    ctx.save();
    A = ctx.globalAlpha;
    ctx.scale(size / UNIT, size / UNIT);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    DRAW[ALIAS[weaponId] || 'katana'](ctx, T, t, c, pulse);
    ctx.restore();
    A = prev;
  };
})();
