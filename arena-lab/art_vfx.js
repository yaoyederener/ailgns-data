/* art_vfx.js — 暗黑紫金 2D 乱斗特效与 UI 渲染（纯 Vanilla ES2019，零依赖，零 shadowBlur）
 * 约定：time / life / dt 的单位都是秒；drawPlatformSlab 的 x,y 是石台左上角；铭牌 x,y 是胶囊中心 */
(function () {
  "use strict";
  var ART = window.ARENA_ART = window.ARENA_ART || {};
  var TAU = Math.PI * 2;
  var FONT = '"PingFang SC","Microsoft YaHei","Helvetica Neue",system-ui,sans-serif';

  /* ---------- 基础工具 ---------- */
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function num(v, d) { return typeof v === "number" && isFinite(v) ? v : d; }
  function hash(n) { var s = Math.sin(n * 12.9898 + 4.137) * 43758.5453; return s - Math.floor(s); }
  function wrap(v, m) { return ((v % m) + m) % m; }
  function nowSec() { return performance.now() / 1000; }

  // 任意 CSS 颜色 → "r,g,b"，结果缓存
  var rgbCache = Object.create(null), probe = null;
  function rgb(color) {
    var hit = rgbCache[color];
    if (hit) return hit;
    if (!probe) probe = document.createElement("canvas").getContext("2d");
    probe.fillStyle = "#ffd76a";
    probe.fillStyle = color;
    var s = String(probe.fillStyle), out;
    if (s.charAt(0) === "#") {
      var v = parseInt(s.slice(1), 16);
      out = ((v >> 16) & 255) + "," + ((v >> 8) & 255) + "," + (v & 255);
    } else {
      out = (s.match(/[\d.]+/g) || [255, 215, 106]).slice(0, 3).join(",");
    }
    rgbCache[color] = out;
    return out;
  }
  function rgba(color, a) { return "rgba(" + rgb(color) + "," + a + ")"; }

  // 渐变缓存：渐变都建在局部坐标系，平移后可反复使用
  var gradCache = Object.create(null), gradCount = 0;
  function keep(key, g) {
    if (gradCount > 240) { gradCache = Object.create(null); gradCount = 0; }
    gradCache[key] = g; gradCount++;
    return g;
  }
  function addStops(g, stops) {
    for (var i = 0; i < stops.length; i += 2) g.addColorStop(stops[i], stops[i + 1]);
    return g;
  }
  function vGrad(ctx, id, y0, y1, stops) {
    var key = id + "|" + y0 + "|" + y1;
    return gradCache[key] || keep(key, addStops(ctx.createLinearGradient(0, y0, 0, y1), stops));
  }

  // 柔光椭圆：单位圆渐变 + 缩放，替代 shadowBlur
  function glow(ctx, x, y, rx, ry, color, alpha) {
    if (alpha <= 0 || rx <= 0 || ry <= 0) return;
    var key = "glow|" + color, g = gradCache[key];
    if (!g) {
      g = keep(key, addStops(ctx.createRadialGradient(0, 0, 0, 0, 0, 1),
        [0, rgba(color, 1), 0.35, rgba(color, 0.42), 1, rgba(color, 0)]));
    }
    ctx.save();
    ctx.globalAlpha *= Math.min(1, alpha);
    ctx.translate(x, y); ctx.scale(rx, ry);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, 1, 0, TAU); ctx.fill();
    ctx.restore();
  }

  function rrect(ctx, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    if (ctx.roundRect) { ctx.roundRect(x, y, w, h, r); return; }
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function slant(ctx, x, y, w, h, s) {
    ctx.beginPath();
    ctx.moveTo(x + s, y); ctx.lineTo(x + w + s, y);
    ctx.lineTo(x + w, y + h); ctx.lineTo(x, y + h);
    ctx.closePath();
  }

  var textCache = Object.create(null), textCount = 0;
  function textW(ctx, font, text) {
    var key = font + "|" + text, hit = textCache[key];
    if (hit !== undefined) return hit;
    if (textCount > 400) { textCache = Object.create(null); textCount = 0; }
    ctx.font = font; textCount++;
    return (textCache[key] = ctx.measureText(text).width);
  }

  /* ---------- 1. 背景 ---------- */
  var BACKDROPS = ART.BACKDROPS = {
    arena: "assets/bg_arena_topdown.jpg", temple: "assets/bg_duel_temple.jpg",
    sky: "assets/bg_smash_sky.jpg", "void": "assets/bg_survivor_void.jpg"
  };
  var images = Object.create(null);

  // 不传 url 时预载全部四张；失败后最多重试 3 次，每次间隔 4 秒
  ART.loadBackdrop = function (url) {
    if (!url) {
      Object.keys(BACKDROPS).forEach(function (k) { ART.loadBackdrop(BACKDROPS[k]); });
      return null;
    }
    var rec = images[url];
    if (rec && !(rec.failed && rec.tries < 3 && nowSec() - rec.at > 4)) return rec.img;
    if (!rec) rec = images[url] = { img: null, ready: false, failed: false, tries: 0, at: 0 };
    var img = new Image();
    rec.img = img; rec.failed = false; rec.tries++; rec.at = nowSec();
    img.decoding = "async";
    img.onload = function () { rec.ready = img.naturalWidth > 0; };
    img.onerror = function () { rec.failed = true; rec.at = nowSec(); };
    img.src = url;
    return img;
  };

  ART.drawBackdrop = function (ctx, w, h, url, opts) {
    opts = opts || {};
    if (url) ART.loadBackdrop(url);
    var rec = url ? images[url] : null, key, g;
    ctx.save();
    if (rec && rec.ready) {
      var iw = rec.img.naturalWidth, ih = rec.img.naturalHeight;
      var s = Math.max(w / iw, h / ih) * 1.06; // 多放大 6%，给视差留边
      var dw = iw * s, dh = ih * s, mx = (dw - w) / 2, my = (dh - h) / 2;
      ctx.drawImage(rec.img, -mx + clamp(num(opts.parallaxX, 0), -mx, mx),
        -my + clamp(num(opts.parallaxY, 0), -my, my), dw, dh);
    } else {
      key = "bgfall|" + w + "|" + h;
      g = gradCache[key] || keep(key, addStops(
        ctx.createRadialGradient(w / 2, h * 0.42, 0, w / 2, h * 0.5, Math.max(w, h) * 0.75),
        [0, "#3a2352", 0.3, "#231538", 0.65, "#120b20", 1, "#07050d"]));
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      glow(ctx, w / 2, h * 0.4, w * 0.42, h * 0.26, "#d9a441", 0.12);
    }
    if (opts.tint) { ctx.fillStyle = opts.tint; ctx.fillRect(0, 0, w, h); }
    if (opts.vignette) {
      var v = opts.vignette === true ? 0.72 : clamp(num(opts.vignette, 0.72), 0, 1);
      key = "vig|" + w + "|" + h + "|" + v;
      g = gradCache[key] || keep(key, addStops(
        ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.32, w / 2, h / 2, Math.sqrt(w * w + h * h) / 2),
        [0, "rgba(5,3,12,0)", 0.55, "rgba(5,3,12," + v * 0.35 + ")", 1, "rgba(5,3,12," + v + ")"]));
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    }
    ctx.restore();
  };

  /* ---------- 2. 环境尘埃 ---------- */
  // vx / vy：每秒漂移像素；shape：0 圆点火星，1 花瓣，2 四角星
  var DUST = {
    arena: { a: "#b36bff", b: "#ffc65c", core: "#fff1cf", vx: 7, vy: -26, shape: 0 },
    temple: { a: "#ffb3cf", b: "#ffdf94", core: "#fff6ea", vx: -16, vy: 20, shape: 1 },
    sky: { a: "#7de8ff", b: "#b9a4ff", core: "#ffffff", vx: 10, vy: -7, shape: 2 },
    "void": { a: "#ff9a3d", b: "#3fe0a0", core: "#fff3c4", vx: -5, vy: -32, shape: 0 }
  };
  ART.drawAmbientDust = function (ctx, w, h, time, theme) {
    var T = DUST[theme] || DUST.arena, t = num(time, 0);
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (var i = 0; i < 20; i++) {
      var h1 = hash(i + 1), h2 = hash(i + 51), h3 = hash(i + 101);
      var depth = 0.45 + h3 * 0.85;
      var x = wrap(h1 * (w + 40) + T.vx * depth * t + Math.sin(t * (0.5 + h2) + i) * 16, w + 40) - 20;
      var y = wrap(h2 * (h + 40) + T.vy * depth * t + Math.cos(t * (0.4 + h1) + i * 2) * 9, h + 40) - 20;
      var tw = 0.55 + 0.45 * Math.sin(t * (1.6 + h1 * 2.6) + i * 1.7);
      var r = (0.75 + h3 * 1.25) * (T.shape === 1 ? 1.35 : 1);
      ctx.fillStyle = i % 3 === 0 ? T.b : T.a;
      ctx.globalAlpha = (0.055 * tw + 0.018);
      ctx.beginPath(); ctx.arc(x, y, r * 3.6, 0, TAU); ctx.fill();
      ctx.globalAlpha = (0.12 * tw + 0.03);
      ctx.beginPath(); ctx.arc(x, y, r * 1.8, 0, TAU); ctx.fill();
      ctx.globalAlpha = 0.22 + 0.34 * tw;
      ctx.beginPath();
      if (T.shape === 1 && i % 3 !== 0) {
        ctx.ellipse(x, y, r * 1.8, r * (0.35 + 0.6 * Math.abs(Math.sin(t * 1.3 + i))), t * 0.8 + i, 0, TAU);
      } else if (T.shape === 2) {
        var L = r * 2.4, q = r * 0.42;
        ctx.moveTo(x, y - L); ctx.lineTo(x + q, y - q); ctx.lineTo(x + L, y); ctx.lineTo(x + q, y + q);
        ctx.lineTo(x, y + L); ctx.lineTo(x - q, y + q); ctx.lineTo(x - L, y); ctx.lineTo(x - q, y - q);
        ctx.closePath(); ctx.fillStyle = T.core;
      } else {
        ctx.arc(x, y, r * 0.8, 0, TAU); ctx.fillStyle = T.core;
      }
      ctx.fill();
    }
    ctx.restore();
  };

  /* ---------- 3. 刀光丝带（环形缓冲，运行时不分配数组） ---------- */
  var PX = new Float32Array(64), PY = new Float32Array(64), NX = new Float32Array(64), NY = new Float32Array(64);

  ART.createRibbonTrail = function (maxPoints) {
    var m = Math.max(4, Math.floor(num(maxPoints, 18)));
    if (m > PX.length) {
      PX = new Float32Array(m); PY = new Float32Array(m);
      NX = new Float32Array(m); NY = new Float32Array(m);
    }
    return {
      max: m, start: 0, count: 0,
      x: new Float32Array(m), y: new Float32Array(m), life: new Float32Array(m), full: new Float32Array(m)
    };
  };
  ART.pushRibbonPoint = function (trail, x, y, life) {
    var L = Math.max(0.01, num(life, 0.2)), i;
    if (trail.count > 0) {
      i = (trail.start + trail.count - 1) % trail.max;
      var dx = x - trail.x[i], dy = y - trail.y[i];
      if (dx * dx + dy * dy < 1) { trail.life[i] = L; trail.full[i] = L; return; }
    }
    if (trail.count === trail.max) { trail.start = (trail.start + 1) % trail.max; trail.count--; }
    i = (trail.start + trail.count) % trail.max;
    trail.x[i] = x; trail.y[i] = y; trail.life[i] = L; trail.full[i] = L;
    trail.count++;
  };
  ART.updateRibbonTrail = function (trail, dt) {
    for (var k = 0; k < trail.count; k++) trail.life[(trail.start + k) % trail.max] -= dt;
    while (trail.count > 0 && trail.life[trail.start] <= 0) {
      trail.start = (trail.start + 1) % trail.max; trail.count--;
    }
  };
  function ribbonLayer(ctx, n, k) {
    var i, a = PX, b = PY, u = NX, v = NY;
    ctx.beginPath();
    ctx.moveTo(a[0] + u[0] * k, b[0] + v[0] * k);
    for (i = 1; i < n - 1; i++) {
      ctx.quadraticCurveTo(a[i] + u[i] * k, b[i] + v[i] * k,
        (a[i] + u[i] * k + a[i + 1] + u[i + 1] * k) / 2, (b[i] + v[i] * k + b[i + 1] + v[i + 1] * k) / 2);
    }
    ctx.lineTo(a[n - 1], b[n - 1]);
    for (i = n - 2; i > 0; i--) {
      ctx.quadraticCurveTo(a[i] - u[i] * k, b[i] - v[i] * k,
        (a[i] - u[i] * k + a[i - 1] - u[i - 1] * k) / 2, (b[i] - v[i] * k + b[i - 1] - v[i - 1] * k) / 2);
    }
    ctx.closePath(); ctx.fill();
  }
  ART.drawRibbonTrail = function (ctx, trail, outerColor, coreColor, maxWidth) {
    var n = trail.count, i, j;
    if (n < 3) return;
    var outer = outerColor || "#a45cff", core = coreColor || "#fff4d6", half = num(maxWidth, 26) / 2;
    for (i = 0; i < n; i++) {
      j = (trail.start + i) % trail.max;
      PX[i] = trail.x[j]; PY[i] = trail.y[j];
    }
    var lx = 0, ly = -1;
    for (i = 0; i < n; i++) {
      var p = i > 0 ? i - 1 : 0, q = i < n - 1 ? i + 1 : n - 1;
      var dx = PX[q] - PX[p], dy = PY[q] - PY[p], d = Math.sqrt(dx * dx + dy * dy);
      if (d > 0.001) { lx = -dy / d; ly = dx / d; }
      j = (trail.start + i) % trail.max;
      // 细 → 粗 → 收尖，最宽处靠近刀尖
      var wd = half * Math.sin(Math.PI * Math.pow(i / (n - 1), 1.5)) * Math.sqrt(clamp(trail.life[j] / trail.full[j], 0, 1));
      NX[i] = lx * wd; NY[i] = ly * wd;
    }
    var x0 = PX[0], y0 = PY[0], x1 = PX[n - 1], y1 = PY[n - 1];
    if (Math.abs(x1 - x0) + Math.abs(y1 - y0) < 1) x1 = x0 + 1;
    var go = ctx.createLinearGradient(x0, y0, x1, y1), gc = ctx.createLinearGradient(x0, y0, x1, y1);
    go.addColorStop(0, rgba(outer, 0)); go.addColorStop(0.55, rgba(outer, 0.7)); go.addColorStop(1, rgba(outer, 1));
    gc.addColorStop(0, rgba(core, 0)); gc.addColorStop(0.45, rgba(core, 0.65)); gc.addColorStop(1, "#ffffff");
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.fillStyle = go;
    ctx.globalAlpha = 0.16; ribbonLayer(ctx, n, 1.55);
    ctx.globalAlpha = 0.34; ribbonLayer(ctx, n, 1);
    ctx.globalAlpha = 0.72; ribbonLayer(ctx, n, 0.58);
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = gc;
    ctx.globalAlpha = 0.96; ribbonLayer(ctx, n, 0.24);
    ctx.restore();
  };

  /* ---------- 4. 地面痕迹 ---------- */
  function crackPath(ctx, r, seed, arms) {
    ctx.beginPath();
    for (var i = 0; i < arms; i++) {
      var a = (i + hash(seed + i) * 0.7) / arms * TAU, len = r * (0.6 + hash(seed + i + 20) * 0.4);
      ctx.moveTo(Math.cos(a) * r * 0.08, Math.sin(a) * r * 0.08);
      for (var s = 1; s <= 4; s++) {
        var b = a + (hash(seed + i * 7 + s) - 0.5) * 0.5, d = len * s / 4;
        var x = Math.cos(b) * d, y = Math.sin(b) * d;
        ctx.lineTo(x, y);
        if (s === 2) {
          var c = b + (hash(seed + i + 40) > 0.5 ? 0.75 : -0.75);
          ctx.lineTo(x + Math.cos(c) * len * 0.26, y + Math.sin(c) * len * 0.26);
          ctx.moveTo(x, y);
        }
      }
    }
  }
  function lens(ctx, r, t) {
    ctx.beginPath(); ctx.moveTo(-r, 0);
    ctx.quadraticCurveTo(r * 0.1, -t, r, 0); ctx.quadraticCurveTo(r * 0.1, t, -r, 0);
    ctx.closePath(); ctx.fill();
  }
  ART.drawFloorDecal = function (ctx, decal) {
    var al = clamp(num(decal.alpha, 1), 0, 1), r = num(decal.r, 40), i;
    if (al <= 0 || r <= 0) return;
    var col = decal.color || "#ff9a3d", seed = Math.floor(decal.x * 3.1 + decal.y * 7.7) % 997;
    var ember = al * al; // 余烬比裂纹先熄灭
    ctx.save();
    ctx.translate(decal.x, decal.y);
    if (decal.scaleY) ctx.scale(1, decal.scaleY);
    ctx.rotate(num(decal.angle, 0));
    ctx.globalAlpha = al; ctx.lineJoin = "miter"; ctx.lineCap = "round";
    if (decal.kind === "slash") {
      ctx.fillStyle = "#08050f"; lens(ctx, r, r * 0.17);
      ctx.globalCompositeOperation = "lighter"; ctx.fillStyle = col;
      ctx.globalAlpha = ember * 0.28; lens(ctx, r * 1.04, r * 0.26);
      ctx.globalAlpha = ember * 0.75; lens(ctx, r * 0.92, r * 0.07);
      ctx.fillStyle = "#fff2d0"; ctx.globalAlpha = ember * 0.8; lens(ctx, r * 0.72, r * 0.022);
    } else {
      var scorch = decal.kind === "scorch";
      glow(ctx, 0, 0, r * (scorch ? 1.1 : 0.8), r * (scorch ? 1.1 : 0.8), "#07040c", scorch ? 0.95 : 0.7);
      crackPath(ctx, r * (scorch ? 0.72 : 1), seed, scorch ? 6 : 9);
      ctx.strokeStyle = "#07040d"; ctx.lineWidth = Math.max(2, r * 0.075); ctx.stroke();
      ctx.globalCompositeOperation = "lighter"; ctx.strokeStyle = col;
      ctx.globalAlpha = ember * 0.22; ctx.lineWidth = Math.max(2, r * 0.06); ctx.stroke();
      ctx.globalAlpha = ember * 0.8; ctx.lineWidth = Math.max(0.7, r * 0.016); ctx.stroke();
      ctx.globalAlpha = ember;
      glow(ctx, 0, 0, r * 0.42, r * 0.42, col, scorch ? 0.6 : 0.4);
    }
    ctx.fillStyle = col; ctx.globalAlpha = ember * 0.85;
    for (i = 0; i < 7; i++) {
      var a = hash(seed + i + 70) * TAU, d = r * (0.25 + hash(seed + i + 80) * 0.65), z = 0.8 + hash(seed + i + 90) * 1.4;
      ctx.fillRect(Math.cos(a) * d, Math.sin(a) * d * (decal.kind === "slash" ? 0.25 : 1), z, z);
    }
    ctx.restore();
  };

  /* ---------- 5. 域名铭牌 ---------- */
  var PLATES = {
    vip: {
      h: 22, fs: 12.5, edge: "#ffd76a", inner: "rgba(255,226,140,0.38)", glow: "#a45cff",
      bg: [0, "#4a2a78", 0.48, "#22123c", 0.52, "#160b28", 1, "#3a1f5c"],
      ink: [0, "#fffbe2", 0.5, "#ffdc73", 1, "#f0a92e"]
    },
    genesis: {
      h: 20, fs: 12, edge: "#c9973f", inner: "rgba(255,220,150,0.20)", glow: "",
      bg: [0, "#4b3a20", 0.5, "#241b10", 1, "#362814"], ink: [0, "#ffeec2", 1, "#e8b45a"]
    },
    normal: {
      h: 18, fs: 11.5, edge: "rgba(170,195,225,0.42)", inner: "", glow: "",
      bg: [0, "rgba(34,54,84,0.78)", 1, "rgba(12,22,40,0.78)"], ink: [0, "#ffffff", 1, "#d3deec"]
    }
  };
  function drawIcon(ctx, tier, x) { // 矢量图标，避免各机型 emoji 长得不一样
    ctx.beginPath();
    if (tier === "vip") {
      ctx.moveTo(x - 6, 4); ctx.lineTo(x - 7, -4); ctx.lineTo(x - 3, -0.5); ctx.lineTo(x, -6);
      ctx.lineTo(x + 3, -0.5); ctx.lineTo(x + 7, -4); ctx.lineTo(x + 6, 4); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#c04dff"; ctx.beginPath(); ctx.arc(x, 1.6, 1.4, 0, TAU); ctx.fill();
    } else if (tier === "genesis") {
      ctx.moveTo(x - 4, -6); ctx.lineTo(x + 4, -6); ctx.lineTo(x + 1.5, 0); ctx.lineTo(x - 1.5, 0); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.arc(x, 2, 4, 0, TAU); ctx.fill();
      ctx.fillStyle = "#4b3412"; ctx.beginPath(); ctx.arc(x, 2, 1.7, 0, TAU); ctx.fill();
    } else {
      ctx.moveTo(x - 5, 0); ctx.lineTo(x - 1.5, -4); ctx.lineTo(x + 5, -4);
      ctx.lineTo(x + 5, 4); ctx.lineTo(x - 1.5, 4); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#1a2b45"; ctx.beginPath(); ctx.arc(x - 1.2, 0, 1.2, 0, TAU); ctx.fill();
    }
  }
  ART.drawNameplatePro = function (ctx, x, y, opts) {
    opts = opts || {};
    var tier = PLATES[opts.tier] ? opts.tier : "normal", P = PLATES[tier], t = num(opts.time, 0);
    var name = String(opts.name || "");
    if (name.length > 24) name = name.slice(0, 23) + "…";
    var rawNum = opts.num;
    var hasNum = (tier === "vip" || tier === "genesis") && rawNum !== undefined && rawNum !== null && rawNum !== "" && Number(rawNum) > 0;
    var numStr = hasNum ? "#" + String(rawNum).replace(/^#/, "").padStart(4, "0") : "";
    var side = numStr + (opts.lv ? (numStr ? "  " : "") + "Lv" + opts.lv : "");
    var humanTag = opts.isHuman ? "真人" : "";
    var f1 = "800 " + P.fs + "px " + FONT, f2 = "700 9.5px " + FONT;
    var w1 = textW(ctx, f1, name), w2 = side ? textW(ctx, f2, side) + 6 : 0;
    var w3 = humanTag ? 30 : 0;
    var h = P.h, w = w1 + w2 + w3 + 34, L = -w / 2, T = -h / 2;
    ctx.save();
    ctx.translate(x, y);
    if (P.glow) glow(ctx, 0, 0, w * 0.62, h * 1.25, P.glow, 0.34 + 0.08 * Math.sin(t * 2.4));
    rrect(ctx, L, T, w, h, h / 2);
    ctx.fillStyle = vGrad(ctx, "plate" + tier, T, -T, P.bg); ctx.fill();
    if (tier === "vip") { // 斜向流光，裁切在胶囊内，2.6 秒一趟
      ctx.save(); ctx.clip();
      ctx.translate(L - 30 + wrap(t / 2.6, 1) * (w + 60), 0);
      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = "rgba(255,214,120,0.16)"; slant(ctx, -17, T, 26, h, 9); ctx.fill();
      ctx.fillStyle = "rgba(255,236,180,0.30)"; slant(ctx, -11, T, 14, h, 9); ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.55)"; slant(ctx, -6, T, 4, h, 9); ctx.fill();
      ctx.restore();
    }
    var ice = opts.isPlayer && tier === "normal";
    rrect(ctx, L, T, w, h, h / 2);
    if (ice) { ctx.strokeStyle = "rgba(110,220,255,0.25)"; ctx.lineWidth = 4; ctx.stroke(); }
    ctx.strokeStyle = ice ? "#7fe3ff" : P.edge; ctx.lineWidth = tier === "normal" ? 1 : 1.4; ctx.stroke();
    if (P.inner) {
      rrect(ctx, L + 2.5, T + 2.5, w - 5, h - 5, h / 2);
      ctx.strokeStyle = P.inner; ctx.lineWidth = 0.8; ctx.stroke();
    }
    var ink = vGrad(ctx, "ink" + tier, -7, 7, P.ink);
    ctx.fillStyle = ink; drawIcon(ctx, tier, L + 14);
    ctx.textAlign = "left"; ctx.textBaseline = "middle"; ctx.lineJoin = "round";
    ctx.font = f1; ctx.strokeStyle = "rgba(5,3,12,0.75)"; ctx.lineWidth = 2.5;
    ctx.strokeText(name, L + 24, 0.5);
    ctx.fillStyle = ink; ctx.fillText(name, L + 24, 0.5);
    if (side) { ctx.font = f2; ctx.globalAlpha = 0.8; ctx.fillText(side, L + 30 + w1, 0.8); ctx.globalAlpha = 1; }
    if (humanTag) {
      var tx = L + w - 31;
      rrect(ctx, tx, -6.5, 25, 13, 6.5);
      ctx.fillStyle = "rgba(16, 185, 129, 0.92)";
      ctx.fill();
      ctx.font = "900 8.5px " + FONT;
      ctx.fillStyle = "#042f2e";
      ctx.textAlign = "center";
      ctx.fillText(humanTag, tx + 12.5, 0.5);
      ctx.textAlign = "left";
    }

    var by = h / 2 + 4, bw = clamp(w * 0.86, 64, 130), bx = -bw / 2 - 2;
    if (typeof opts.hpPct === "number") {
      var hp = clamp(opts.hpPct, 0, 1), tr = clamp(num(opts.trailHpPct, hp), hp, 1);
      slant(ctx, bx - 1.5, by - 1.5, bw + 3, 9, 4.5); ctx.fillStyle = "rgba(5,3,12,0.88)"; ctx.fill();
      if (tr > hp) { slant(ctx, bx + bw * hp, by, bw * (tr - hp), 6, 3); ctx.fillStyle = "#fff6e6"; ctx.fill(); }
      if (hp > 0) {
        var low = hp < 0.28, kind = low ? "low" : opts.isPlayer ? "me" : "foe";
        slant(ctx, bx, by, bw * hp, 6, 3);
        ctx.fillStyle = vGrad(ctx, "hp" + kind + tier, by, by + 6, low ? [0, "#ff8a5c", 1, "#c4161f"]
          : opts.isPlayer ? [0, "#8dffe0", 1, "#12a886"] : [0, "#ff7f9b", 1, "#a81645"]);
        ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,0.38)"; slant(ctx, bx + 1.8, by + 0.6, Math.max(0, bw * hp - 1), 1.3, 0.7); ctx.fill();
      }
      by += 10;
    }
    if (typeof opts.posturePct === "number") {
      var ps = clamp(opts.posturePct, 0, 1), pw = bw * 0.78;
      ctx.fillStyle = "rgba(5,3,12,0.8)"; ctx.fillRect(-pw / 2 - 1, by - 1, pw + 2, 5);
      ctx.fillStyle = ps > 0.8 ? (Math.sin(t * 18) > 0 ? "#ffd0b0" : "#ff3b2f") : ps > 0.5 ? "#ff8a2b" : "#ffc04a";
      ctx.fillRect(-pw * ps / 2, by, pw * ps, 3); // 架势条由中心向两侧涨
      by += 8;
    }
    if (opts.pctText) {
      var txt = String(opts.pctText), amp = clamp((parseFloat(txt) || 0) / 90, 0, 2.2);
      ctx.translate(Math.sin(t * 47) * amp, by + 14 + Math.cos(t * 39) * amp);
      ctx.font = "italic 900 25px " + FONT; ctx.textAlign = "center";
      ctx.strokeStyle = "#05030c"; ctx.lineWidth = 6; ctx.strokeText(txt, 0, 0);
      ctx.fillStyle = opts.pctColor || "#ffd24a"; ctx.fillText(txt, 0, 0);
      ctx.strokeStyle = "rgba(255,255,255,0.6)"; ctx.lineWidth = 0.7; ctx.strokeText(txt, 0, 0);
    }
    ctx.restore();
  };

  /* ---------- 6. 连击评级 ---------- */
  var RANKS = [
    [30, "SSS", "#ff4fd8", [0, "#ffffff", 0.35, "#ffe45c", 0.65, "#ff4fa3", 1, "#8b3dff"]],
    [22, "SS", "#ff7a2b", [0, "#fff7d0", 0.5, "#ffb02e", 1, "#ff3d2e"]],
    [16, "S", "#ffc53d", [0, "#fffbe0", 0.5, "#ffd84d", 1, "#e08a12"]],
    [11, "A", "#ff5a6e", [0, "#ffe0e0", 0.5, "#ff6f7d", 1, "#c01d47"]],
    [7, "B", "#b06bff", [0, "#f2e4ff", 0.5, "#b87dff", 1, "#6a2bd1"]],
    [4, "C", "#4cc4ff", [0, "#e6f9ff", 0.5, "#62cfff", 1, "#1d78d6"]],
    [2, "D", "#9fb2c8", [0, "#ffffff", 0.5, "#c3d0de", 1, "#75879c"]]
  ];
  ART.drawComboGauge = function (ctx, x, y, combo, timer, maxTimer) {
    if (!(combo >= 2)) return;
    var R = RANKS[RANKS.length - 1], i;
    for (i = 0; i < RANKS.length; i++) if (combo >= RANKS[i][0]) { R = RANKS[i]; break; }
    var left = maxTimer > 0 ? clamp(timer / maxTimer, 0, 1) : 0;
    var pop = Math.max(0, 1 - (1 - left) / 0.14); // 刚命中时弹一下再回落
    ctx.save();
    ctx.translate(x, y);
    ctx.globalAlpha *= left < 0.2 ? 0.35 + left * 3.25 : 1;
    glow(ctx, 0, 0, 62, 48, R[2], 0.3 + pop * 0.35);
    ctx.lineCap = "round";
    ctx.beginPath(); ctx.arc(0, 0, 37, 0, TAU);
    ctx.fillStyle = "rgba(9,5,18,0.62)"; ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.12)"; ctx.lineWidth = 4; ctx.stroke();
    if (left > 0) {
      ctx.beginPath(); ctx.arc(0, 0, 37, -Math.PI / 2, -Math.PI / 2 + TAU * left);
      ctx.strokeStyle = rgba(R[2], 0.28); ctx.lineWidth = 9; ctx.stroke();
      ctx.strokeStyle = R[2]; ctx.lineWidth = 3.5; ctx.stroke();
    }
    ctx.save();
    ctx.rotate(-0.09); ctx.scale(1 + pop * 0.32, 1 + pop * 0.32);
    ctx.font = "italic 900 " + (R[1].length === 3 ? 35 : R[1].length === 2 ? 42 : 50) + "px " + FONT;
    ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineJoin = "round";
    ctx.strokeStyle = rgba(R[2], 0.3); ctx.lineWidth = 12; ctx.strokeText(R[1], 0, 0);
    ctx.strokeStyle = "#07040f"; ctx.lineWidth = 6; ctx.strokeText(R[1], 0, 0);
    ctx.fillStyle = vGrad(ctx, "rank" + R[1], -20, 20, R[3]); ctx.fillText(R[1], 0, 0);
    ctx.restore();
    var label = combo + " HITS", f = "italic 900 14px " + FONT, lw = textW(ctx, f, label) + 22;
    slant(ctx, -lw / 2 - 3, 32, lw, 20, 6); ctx.fillStyle = "rgba(9,5,18,0.92)"; ctx.fill();
    ctx.strokeStyle = R[2]; ctx.lineWidth = 1.3; ctx.stroke();
    ctx.font = f; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillStyle = "#ffffff"; ctx.fillText(label, 0, 42.5);
    ctx.restore();
  };

  /* ---------- 7. 完美弹反 ---------- */
  function star4(ctx, a, b, q) {
    ctx.beginPath();
    ctx.moveTo(0, -b); ctx.lineTo(q, -q); ctx.lineTo(a, 0); ctx.lineTo(q, q);
    ctx.lineTo(0, b); ctx.lineTo(-q, q); ctx.lineTo(-a, 0); ctx.lineTo(-q, -q);
    ctx.closePath(); ctx.fill();
  }
  ART.drawParryFlash = function (ctx, x, y, progress, color) {
    var p = clamp(num(progress, 0), 0, 1);
    if (p >= 1) return;
    var col = color || "#ffcf5a", out = 1 - Math.pow(1 - p, 3), fade = 1 - p, i;
    var len = (46 + 62 * out) * (p > 0.4 ? 1 - (p - 0.4) * 0.9 : 1), q = 9 * fade * fade + 0.6;
    ctx.save();
    ctx.translate(x, y);
    ctx.globalCompositeOperation = "lighter";
    glow(ctx, 0, 0, 70 + 40 * out, 70 + 40 * out, col, fade * 0.75);
    for (i = 0; i < 2; i++) { // 双层音爆环，第二层稍慢
      var pr = clamp(p * 1.25 - i * 0.16, 0, 1);
      if (pr <= 0 || pr >= 1) continue;
      ctx.beginPath(); ctx.arc(0, 0, 14 + (i ? 64 : 92) * (1 - Math.pow(1 - pr, 3)), 0, TAU);
      ctx.strokeStyle = col; ctx.globalAlpha = (1 - pr) * 0.25; ctx.lineWidth = 13 * (1 - pr) + 2; ctx.stroke();
      ctx.strokeStyle = "#fff6dc"; ctx.globalAlpha = (1 - pr) * 0.9; ctx.lineWidth = 3 * (1 - pr) + 0.6; ctx.stroke();
    }
    for (i = 0; i < 8; i++) {
      var d = 18 + (62 + hash(i + 11) * 52) * out, sl = (15 + hash(i + 31) * 13) * fade, sw = 3.4 * fade;
      ctx.save();
      ctx.rotate(i / 8 * TAU + (hash(i + 3) - 0.5) * 0.5);
      ctx.beginPath(); ctx.moveTo(d + sl, 0); ctx.lineTo(d - sl * 0.4, -sw); ctx.lineTo(d - sl * 0.4, sw); ctx.closePath();
      ctx.globalAlpha = fade; ctx.fillStyle = i % 2 ? col : "#fff3cc"; ctx.fill();
      ctx.restore();
    }
    ctx.rotate(0.12 * (1 - out));
    ctx.fillStyle = col;
    ctx.globalAlpha = fade * 0.3; star4(ctx, len * 1.25, len * 0.92, q * 2);
    ctx.globalAlpha = fade * 0.85; star4(ctx, len, len * 0.72, q);
    ctx.fillStyle = "#ffffff"; ctx.globalAlpha = Math.min(1, fade * 1.4); star4(ctx, len * 0.68, len * 0.48, q * 0.5);
    ctx.restore();
  };

  /* ---------- 8. 浮空石台 ---------- */
  function rune(ctx, x, y, s, k) {
    ctx.moveTo(x, y - s); ctx.lineTo(x, y + s);
    if (k === 0) { ctx.moveTo(x - s * 0.6, y - s * 0.4); ctx.lineTo(x, y); ctx.lineTo(x + s * 0.6, y - s * 0.4); }
    else if (k === 1) { ctx.moveTo(x, y - s); ctx.lineTo(x + s * 0.6, y - s * 0.3); ctx.lineTo(x, y + s * 0.3); }
    else if (k === 2) { ctx.moveTo(x - s * 0.6, y); ctx.lineTo(x, y - s * 0.7); ctx.lineTo(x + s * 0.6, y); ctx.lineTo(x, y + s * 0.7); ctx.closePath(); }
    else { ctx.moveTo(x - s * 0.6, y + s * 0.6); ctx.lineTo(x + s * 0.6, y - s * 0.6); }
  }
  ART.drawPlatformSlab = function (ctx, x, y, w, h, opts) {
    opts = opts || {};
    var soft = !!opts.soft && !opts.main, t = num(opts.time, nowSec()), i;
    var id = soft ? "soft" : "main", accent = opts.color || (soft ? "#7cc8ff" : "#a95cff");
    var seed = Math.floor(w * 1.7 + x * 0.31), pulse = 0.65 + 0.35 * Math.sin(t * 1.8 + seed);
    var lip = Math.min(h * 0.3, soft ? 4 : 7), depth = soft ? Math.min(16, w * 0.12) : clamp(w * 0.17, 26, 90);
    var n = clamp(Math.round(w / (soft ? 26 : 38)), 3, 16), step = w / n, inset = soft ? 5 : 9;
    ctx.save();
    ctx.translate(x, y);
    glow(ctx, w / 2, h + depth * 0.55, w * 0.56, depth * 1.15, accent, (soft ? 0.24 : 0.36) * pulse);

    // 底部三维分面浮空玄武岩层（拒绝机械锯齿，加入受光切面、紫金晶脉与悬浮碎岩）
    var chunks = soft ? 3 : 5;
    var cSpan = (w - inset * 2) / chunks;
    for (i = 0; i < chunks; i++) {
      var mid = 1 - Math.abs((i + 0.5) / chunks * 2 - 1);
      var bx0 = inset + i * cSpan + (i === 0 ? 4 : -3);
      var bx1 = inset + (i + 1) * cSpan + (i === chunks - 1 ? -4 : 3);
      var peakX = bx0 + (bx1 - bx0) * (0.38 + hash(seed + i + 17) * 0.24);
      var shL = h + depth * (0.28 + 0.32 * mid);
      var shR = h + depth * (0.24 + 0.36 * mid);
      var peakY = h + depth * (0.48 + 0.62 * mid) * (0.76 + 0.24 * hash(seed + i + 5));

      // 主岩块暗面底形
      ctx.beginPath();
      ctx.moveTo(bx0, h - 1);
      ctx.lineTo(bx0 + (peakX - bx0) * 0.28, shL);
      ctx.lineTo(peakX, peakY);
      ctx.lineTo(bx1 - (bx1 - peakX) * 0.28, shR);
      ctx.lineTo(bx1, h - 1);
      ctx.closePath();
      ctx.fillStyle = vGrad(ctx, "rock" + id, h, h + depth, soft
        ? [0, "#3b4a6e", 1, "#1e2742"] : [0, "#2f2046", 0.55, "#191029", 1, "#0b0615"]);
      ctx.fill();

      // 左侧受光棱面
      ctx.beginPath();
      ctx.moveTo(bx0, h - 1);
      ctx.lineTo(bx0 + (peakX - bx0) * 0.28, shL);
      ctx.lineTo(peakX, peakY);
      ctx.lineTo(peakX + 2, h - 1);
      ctx.closePath();
      ctx.fillStyle = soft ? "rgba(148, 178, 224, 0.22)" : "rgba(147, 108, 212, 0.24)";
      ctx.fill();

      // 紫金晶体能量脉络
      if (!soft) {
        ctx.beginPath();
        ctx.moveTo(peakX - 1, h + 3);
        ctx.lineTo(peakX - 4, h + (peakY - h) * 0.52);
        ctx.lineTo(peakX, peakY - 4);
        ctx.strokeStyle = rgba(accent, 0.42 * pulse); ctx.lineWidth = 2.6; ctx.stroke();
        ctx.strokeStyle = "rgba(255, 224, 148, " + (0.55 * pulse).toFixed(2) + ")"; ctx.lineWidth = 1; ctx.stroke();
      }
      ctx.strokeStyle = "rgba(6, 3, 14, 0.72)"; ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(bx0, h - 1); ctx.lineTo(bx0 + (peakX - bx0) * 0.28, shL); ctx.lineTo(peakX, peakY);
      ctx.lineTo(bx1 - (bx1 - peakX) * 0.28, shR); ctx.lineTo(bx1, h - 1);
      ctx.stroke();

      // 底部伴生悬浮小碎石（仅主岛）
      if (!soft && (i === 1 || i === 2 || i === 3)) {
        var fy = peakY + 12 + Math.sin(t * 2.1 + i * 2.3) * 4;
        var fx = peakX + (i - 2) * 14;
        ctx.beginPath();
        ctx.moveTo(fx - 7, fy); ctx.lineTo(fx, fy - 4); ctx.lineTo(fx + 8, fy + 1); ctx.lineTo(fx + 1, fy + 8); ctx.closePath();
        ctx.fillStyle = "#26193b"; ctx.fill();
        ctx.strokeStyle = rgba(accent, 0.45); ctx.lineWidth = 1; ctx.stroke();
      }
    }

    // 石台主体
    rrect(ctx, 0, 0, w, h, soft ? h / 2 : 5);
    ctx.fillStyle = vGrad(ctx, "slab" + id, 0, h, soft
      ? [0, "#7485ad", 0.4, "#465474", 1, "#29324c"] : [0, "#443257", 0.28, "#241932", 1, "#130c1f"]);
    ctx.fill();
    ctx.strokeStyle = "rgba(4,2,10,0.85)"; ctx.lineWidth = 1.5; ctx.stroke();

    // 发光符文：宽线低透明 + 细线高亮
    var rs = clamp((h - lip) * 0.26, 2, 9), ry = lip + (h - lip) / 2, cnt = Math.max(1, Math.floor(w / (soft ? 58 : 44)));
    if (h - lip >= 8) {
      ctx.beginPath();
      for (i = 0; i < cnt; i++) rune(ctx, (i + 0.5) * w / cnt, ry, rs, Math.floor(hash(seed + i + 60) * 4));
      ctx.lineCap = "round"; ctx.lineJoin = "round";
      ctx.strokeStyle = accent; ctx.globalAlpha = 0.24 * pulse; ctx.lineWidth = 5; ctx.stroke();
      ctx.strokeStyle = soft ? "#d8f0ff" : "#ffd98a"; ctx.globalAlpha = 0.35 + 0.55 * pulse; ctx.lineWidth = 1.3; ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // 顶部镶边与高光
    rrect(ctx, -2, -1, w + 4, lip + 1, soft ? lip / 2 : 2.5);
    ctx.fillStyle = vGrad(ctx, "lip" + id, -1, lip, soft
      ? [0, "#ffffff", 0.4, "#c9dcf5", 1, "#7288ad"] : [0, "#fff3c0", 0.3, "#f0bd4f", 0.75, "#a86a1c", 1, "#5a3510"]);
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.75)"; ctx.fillRect(3, -0.5, w - 6, 1);
    ctx.fillStyle = "rgba(4,2,10,0.45)"; ctx.fillRect(2, lip, w - 4, 1.5);
    ctx.restore();
  };
})();
