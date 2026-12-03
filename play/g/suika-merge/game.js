(function () {
  "use strict";
  var SDK = window.AIL_GAME || { getLang: function () { return "zh"; }, onLang: function (f) { f("zh"); }, ready: function () {}, score: function () {}, buyItem: function () { return Promise.resolve(false); }, sfx: { click: function () {}, drop: function () {}, pop: function () {}, clear: function () {}, powerup: function () {}, gameover: function () {} } };

  var L = {
    zh: { sc: "得分", best: "最高", nxt: "下个", over: "超出警戒线！", revBtn: "⚡ 清顶复活保留大球 (40 🪙)", again: "再来一局", smash: "🔨 敲碎挡路球", shake: "🌪️ 引力震荡", rev: "⚡ 清顶续命", sun: "☀️ 合成超新星！" },
    hant: { sc: "得分", best: "最高", nxt: "下個", over: "超出警戒線！", revBtn: "⚡ 清頂復活保留大球 (40 🪙)", again: "再來一局", smash: "🔨 敲碎擋路球", shake: "🌪️ 引力震盪", rev: "⚡ 清頂續命", sun: "☀️ 合成超新星！" },
    en: { sc: "SCORE", best: "BEST", nxt: "NEXT", over: "Overflowed!", revBtn: "⚡ Clear Top & Revive (40 🪙)", again: "Play Again", smash: "🔨 Smash Top", shake: "🌪️ Gravity Shake", rev: "⚡ Clear Top", sun: "☀️ SUPERNOVA!" },
    ko: { sc: "점수", best: "최고", nxt: "다음", over: "경계선 초과!", revBtn: "⚡ 상단 비우고 부활 (40 🪙)", again: "다시 하기", smash: "🔨 방해 행성 파괴", shake: "🌪️ 중력 흔들기", rev: "⚡ 상단 정리", sun: "☀️ 초신성 완성!" },
    hi: { sc: "स्कोर", best: "सर्वश्रेष्ठ", nxt: "अगला", over: "सीमा पार हो गई!", revBtn: "⚡ ऊपर साफ कर जीवित हों (40 🪙)", again: "फिर खेलें", smash: "🔨 ग्रह तोड़ें", shake: "🌪️ ग्रैविटी शेक", rev: "⚡ ऊपर साफ", sun: "☀️ सुपरनोवा!" }
  };
  var lang = "zh";
  function T(k) { return (L[lang] && L[lang][k]) || L.zh[k] || k; }
  function applyLang(l) {
    lang = L[l] ? l : "zh";
    document.getElementById("lbl-sc").textContent = T("sc");
    document.getElementById("lbl-best").textContent = T("best");
    document.getElementById("lbl-nxt").textContent = T("nxt");
    document.getElementById("ov-t").textContent = T("over");
    document.getElementById("btn-rev").textContent = T("revBtn");
    document.getElementById("btn-again").textContent = T("again");
    document.getElementById("t-smash").textContent = T("smash");
    document.getElementById("t-shake").textContent = T("shake");
    document.getElementById("t-rev").textContent = T("rev");
  }
  SDK.onLang(applyLang);

  // 11 级星体配置：[半径比例, 亮色, 暗色, 分数, 是否有土星环]
  var TIERS = [
    { r: 15, c1: "#a78bfa", c2: "#5b21b6", pts: 2 },
    { r: 20, c1: "#38bdf8", c2: "#0369a1", pts: 4 },
    { r: 26, c1: "#fb7185", c2: "#be123c", pts: 8 },
    { r: 32, c1: "#fbbf24", c2: "#b45309", pts: 16 },
    { r: 39, c1: "#34d399", c2: "#047857", pts: 32 },
    { r: 47, c1: "#f472b6", c2: "#9d174d", pts: 64 },
    { r: 56, c1: "#818cf8", c2: "#312e81", pts: 128 },
    { r: 66, c1: "#f59e0b", c2: "#78350f", pts: 256, ring: true },
    { r: 77, c1: "#22d3ee", c2: "#155e75", pts: 512 },
    { r: 89, c1: "#ef4444", c2: "#7f1d1d", pts: 1024 },
    { r: 102, c1: "#fef08a", c2: "#ea580c", pts: 2048, sun: true }
  ];

  var cv = document.getElementById("cv"), ctx = cv.getContext("2d");
  var ncv = document.getElementById("nxt-cv"), nctx = ncv.getContext("2d");
  var W = 360, H = 500, dpr = 1, scale = 1;
  var boxL = 16, boxR = 344, boxT = 76, boxB = 486, dangerY = 120;

  var balls = [], particles = [], rings = [], floats = [];
  var score = 0, best = 0, curTier = 0, nextTier = 1, aimX = 180;
  var cool = 0, dangerSec = 0, gameOver = false, shakeAmt = 0, idSeq = 1;

  function resize() {
    var r = cv.getBoundingClientRect();
    W = Math.max(260, Math.floor(r.width));
    H = Math.max(360, Math.floor(r.height));
    dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.floor(W * dpr);
    cv.height = Math.floor(H * dpr);
    scale = Math.min(W / 380, H / 520);
    boxL = Math.max(10, Math.floor((W - 350 * scale) / 2));
    boxR = W - boxL;
    boxT = Math.floor(66 * scale);
    boxB = H - Math.floor(14 * scale);
    dangerY = boxT + Math.floor(54 * scale);
    aimX = Math.max(boxL + 30, Math.min(boxR - 30, aimX));
  }
  window.addEventListener("resize", resize);

  function radOf(tier) { return TIERS[tier].r * scale; }
  function pickSpawnTier() { return Math.floor(Math.random() * 5); }

  function drawPlanet(c, x, y, r, tier, ang) {
    var t = TIERS[tier];
    c.save();
    c.translate(x, y);
    if (t.sun) {
      c.shadowColor = "#f59e0b";
      c.shadowBlur = 18;
    }
    var g = c.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.1, 0, 0, r);
    g.addColorStop(0, "#ffffff");
    g.addColorStop(0.22, t.c1);
    g.addColorStop(1, t.c2);
    c.beginPath();
    c.arc(0, 0, r, 0, Math.PI * 2);
    c.fillStyle = g;
    c.fill();
    c.strokeStyle = "rgba(255,255,255,0.28)";
    c.lineWidth = 1.5;
    c.stroke();

    if (t.ring) {
      c.save();
      c.rotate(ang * 0.35 - 0.3);
      c.beginPath();
      c.ellipse(0, 0, r * 1.28, r * 0.32, 0, 0, Math.PI * 2);
      c.strokeStyle = "rgba(253,224,71,0.75)";
      c.lineWidth = Math.max(2, r * 0.08);
      c.stroke();
      c.restore();
    }

    // 萌系星体眼睛表情
    c.rotate(ang);
    var eo = r * 0.27, ey = -r * 0.06, er = Math.max(1.8, r * 0.09);
    c.fillStyle = "rgba(15,10,36,0.82)";
    c.beginPath(); c.arc(-eo, ey, er, 0, Math.PI * 2); c.arc(eo, ey, er, 0, Math.PI * 2); c.fill();
    c.fillStyle = "#fff";
    c.beginPath(); c.arc(-eo - er * 0.3, ey - er * 0.3, er * 0.35, 0, Math.PI * 2); c.arc(eo - er * 0.3, ey - er * 0.3, er * 0.35, 0, Math.PI * 2); c.fill();
    // 微笑弧线
    c.beginPath();
    c.arc(0, ey + er * 0.8, r * 0.14, 0.15 * Math.PI, 0.85 * Math.PI);
    c.strokeStyle = "rgba(15,10,36,0.75)";
    c.lineWidth = Math.max(1.3, r * 0.055);
    c.lineCap = "round";
    c.stroke();
    c.restore();
  }

  function paintNext() {
    nctx.clearRect(0, 0, 56, 56);
    drawPlanet(nctx, 28, 28, 21, nextTier, 0);
  }

  function addScore(pts, x, y, txt) {
    score += pts;
    if (score > best) best = score;
    document.getElementById("val-sc").textContent = score;
    document.getElementById("val-best").textContent = best;
    if (x !== undefined) floats.push({ x: x, y: y, txt: txt || ("+" + pts), life: 1, col: txt ? "#fde047" : "#fff" });
    SDK.score(score, false);
  }

  function burst(x, y, col, n) {
    for (var i = 0; i < (n || 12); i++) {
      var a = Math.random() * Math.PI * 2, sp = 1.2 + Math.random() * 4.5;
      particles.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: 2.2 + Math.random() * 3.2, col: col, life: 1 });
    }
  }

  function dropBall(x) {
    if (gameOver || cool > 0) return;
    var r = radOf(curTier);
    var cx = Math.max(boxL + r + 2, Math.min(boxR - r - 2, x));
    balls.push({ id: idSeq++, tier: curTier, x: cx, y: boxT - 4, vx: (Math.random() - 0.5) * 0.4, vy: 1.5, r: r, ang: 0, va: 0, age: 0, merged: false });
    SDK.sfx.drop();
    curTier = nextTier;
    nextTier = pickSpawnTier();
    paintNext();
    cool = 22;
  }

  function resetGame() {
    balls = []; particles = []; rings = []; floats = [];
    score = 0; dangerSec = 0; gameOver = false; cool = 0; shakeAmt = 0;
    curTier = pickSpawnTier(); nextTier = pickSpawnTier();
    document.getElementById("val-sc").textContent = "0";
    document.getElementById("ov").hidden = true;
    paintNext();
    // 开局预放 3 颗萌系星体，首屏即生动并可立即触发策略合成
    var mid = (boxL + boxR) / 2;
    [
      { t: 2, dx: -52, dy: -32 },
      { t: 3, dx: 36, dy: -38 },
      { t: 1, dx: -6, dy: -74 }
    ].forEach(function (st) {
      var r = radOf(st.t);
      balls.push({ id: idSeq++, tier: st.t, x: mid + st.dx * scale, y: boxB + st.dy * scale, vx: 0, vy: 0, r: r, ang: 0, va: 0, age: 40, merged: false });
    });
  }

  // ---------- 道具 ----------
  function doSmash() {
    if (!balls.length) return;
    SDK.buyItem("smash", 20, { zh: "敲碎最高挡路星体", hant: "敲碎最高擋路星體", en: "Smash Top Blocker Planet", ko: "상단 방해 행성 파괴", hi: "ऊपरी बाधा ग्रह तोड़ें" }).then(function (ok) {
      if (!ok || !balls.length) return;
      // 优先找顶部较小/中等的挡路球（按 y 最小且 tier < 7）
      var cand = balls.filter(function (b) { return b.tier < 7; });
      if (!cand.length) cand = balls;
      cand.sort(function (a, b) { return a.y - b.y; });
      var target = cand[0];
      burst(target.x, target.y, TIERS[target.tier].c1, 18);
      rings.push({ x: target.x, y: target.y, r: target.r * 0.6, maxR: target.r * 2.2, col: "#f43f5e", life: 1 });
      balls = balls.filter(function (b) { return b.id !== target.id; });
      dangerSec = 0; gameOver = false; document.getElementById("ov").hidden = true;
      shakeAmt = 7;
    });
  }

  function doShake() {
    if (!balls.length) return;
    SDK.buyItem("shake", 15, { zh: "引力震荡触发连环合成", hant: "引力震盪觸發連環合成", en: "Gravity Shake Combo", ko: "중력 흔들기 연쇄 합치기", hi: "ग्रैविटी शेक कॉम्बो" }).then(function (ok) {
      if (!ok) return;
      for (var i = 0; i < balls.length; i++) {
        balls[i].vy -= (5 + Math.random() * 5) * scale;
        balls[i].vx += (Math.random() - 0.5) * 9 * scale;
      }
      shakeAmt = 12;
      floats.push({ x: W / 2, y: boxT + 60, txt: "🌪️ SHAKE!", life: 1.1, col: "#38bdf8" });
    });
  }

  function doRevive() {
    SDK.buyItem("revive", 40, { zh: "清顶复活 · 保留底部大星球", hant: "清頂復活 · 保留底部大星球", en: "Clear Top & Revive", ko: "상단 비우고 부활", hi: "ऊपरी ग्रह साफ कर जीवित हों" }).then(function (ok) {
      if (!ok) return;
      var cutY = dangerY + (boxB - dangerY) * 0.44;
      var kept = [];
      for (var i = 0; i < balls.length; i++) {
        if (balls[i].y < cutY) {
          burst(balls[i].x, balls[i].y, TIERS[balls[i].tier].c1, 12);
        } else {
          kept.push(balls[i]);
        }
      }
      if (kept.length === balls.length && balls.length > 2) {
        balls.sort(function (a, b) { return a.y - b.y; });
        var dropN = Math.ceil(balls.length * 0.4);
        for (var j = 0; j < dropN; j++) burst(balls[j].x, balls[j].y, "#fde047", 12);
        kept = balls.slice(dropN);
      }
      balls = kept;
      dangerSec = 0; gameOver = false; document.getElementById("ov").hidden = true;
      shakeAmt = 10;
      floats.push({ x: W / 2, y: dangerY + 30, txt: "⚡ REVIVED!", life: 1.2, col: "#fde047" });
    });
  }

  document.getElementById("btn-rst").onclick = function () { SDK.sfx.click(); resetGame(); };
  document.getElementById("btn-again").onclick = function () { SDK.sfx.click(); resetGame(); };
  document.getElementById("btn-rev").onclick = doRevive;
  document.getElementById("it-smash").onclick = doSmash;
  document.getElementById("it-shake").onclick = doShake;
  document.getElementById("it-rev").onclick = doRevive;

  // ---------- 指针瞄准与投放 ----------
  function ptrX(ev) {
    var r = cv.getBoundingClientRect();
    return ev.clientX - r.left;
  }
  var aiming = false;
  cv.addEventListener("pointerdown", function (ev) {
    if (gameOver) return;
    aiming = true;
    aimX = ptrX(ev);
    try { cv.setPointerCapture(ev.pointerId); } catch (e) {}
  });
  cv.addEventListener("pointermove", function (ev) {
    if (gameOver) return;
    if (aiming || ev.pointerType === "mouse") aimX = ptrX(ev);
  });
  cv.addEventListener("pointerup", function (ev) {
    if (!aiming) return;
    aiming = false;
    aimX = ptrX(ev);
    dropBall(aimX);
  });
  cv.addEventListener("pointercancel", function () { aiming = false; });

  // ---------- 60fps 2D 刚体物理求解 ----------
  function stepPhysics() {
    if (cool > 0) cool--;
    var sub = 5, dt = 1 / sub, grav = 0.44 * scale;
    var merges = [];

    for (var s = 0; s < sub; s++) {
      for (var i = 0; i < balls.length; i++) {
        var b = balls[i];
        b.vy += grav * dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.vx *= Math.pow(0.994, dt);
        b.vy *= Math.pow(0.996, dt);
        b.ang += b.va * dt;
        b.va *= Math.pow(0.98, dt);

        // 容器边界碰撞
        if (b.x - b.r < boxL) { b.x = boxL + b.r; b.vx = Math.abs(b.vx) * 0.32; }
        if (b.x + b.r > boxR) { b.x = boxR - b.r; b.vx = -Math.abs(b.vx) * 0.32; }
        if (b.y + b.r > boxB) {
          b.y = boxB - b.r;
          if (Math.abs(b.vy) > 1.2) b.vy = -b.vy * 0.22; else b.vy = 0;
          b.vx *= 0.94;
          b.va = b.vx / Math.max(10, b.r);
        }
      }

      // 球-球碰撞与同级合成检测
      for (var i2 = 0; i2 < balls.length; i2++) {
        var a = balls[i2];
        if (a.merged) continue;
        for (var j = i2 + 1; j < balls.length; j++) {
          var c = balls[j];
          if (c.merged) continue;
          var dx = c.x - a.x, dy = c.y - a.y;
          var distSq = dx * dx + dy * dy;
          var minD = a.r + c.r;
          if (distSq < minD * minD) {
            if (a.tier === c.tier && a.tier < TIERS.length - 1) {
              a.merged = true; c.merged = true;
              merges.push([a, c]);
              continue;
            }
            var dist = Math.sqrt(distSq) || 0.01;
            var nx = dx / dist, ny = dy / dist;
            var ov = (minD - dist) * 0.52;
            var ma = a.r * a.r, mc = c.r * c.r, mt = ma + mc;
            a.x -= nx * ov * (mc / mt) * 1.9;
            a.y -= ny * ov * (mc / mt) * 1.9;
            c.x += nx * ov * (ma / mt) * 1.9;
            c.y += ny * ov * (ma / mt) * 1.9;

            var rvx = c.vx - a.vx, rvy = c.vy - a.vy;
            var vn = rvx * nx + rvy * ny;
            if (vn < 0) {
              var imp = -(1 + 0.18) * vn / (1 / ma + 1 / mc);
              a.vx -= (imp / ma) * nx; a.vy -= (imp / ma) * ny;
              c.vx += (imp / mc) * nx; c.vy += (imp / mc) * ny;
              // 切向微滚
              var tx = -ny, ty = nx, vt = rvx * tx + rvy * ty;
              a.va += (vt * 0.002); c.va -= (vt * 0.002);
            }
          }
        }
      }
    }

    if (merges.length) {
      balls = balls.filter(function (b) { return !b.merged; });
      for (var m = 0; m < merges.length; m++) {
        var b1 = merges[m][0], b2 = merges[m][1];
        var nt = b1.tier + 1, nr = radOf(nt);
        var mx = Math.max(boxL + nr, Math.min(boxR - nr, (b1.x + b2.x) / 2));
        var my = Math.min(boxB - nr, (b1.y + b2.y) / 2);
        balls.push({ id: idSeq++, tier: nt, x: mx, y: my, vx: (b1.vx + b2.vx) * 0.3, vy: Math.min(-1.2, (b1.vy + b2.vy) * 0.3), r: nr, ang: 0, va: 0, age: 10, merged: false });
        var pts = TIERS[nt].pts;
        burst(mx, my, TIERS[nt].c1, 10 + nt * 2);
        rings.push({ x: mx, y: my, r: nr * 0.6, maxR: nr * 1.85, col: TIERS[nt].c1, life: 1 });
        if (nt === TIERS.length - 1) {
          SDK.sfx.clear();
          shakeAmt = 14;
          addScore(pts, mx, my, T("sun") + " +" + pts);
        } else {
          SDK.sfx.pop(nt);
          if (nt >= 6) shakeAmt = Math.max(shakeAmt, 5);
          addScore(pts, mx, my);
        }
      }
    }

    // 警戒线检测
    var over = false;
    for (var k = 0; k < balls.length; k++) {
      balls[k].age++;
      if (balls[k].age > 55 && balls[k].y - balls[k].r < dangerY) { over = true; break; }
    }
    if (over && !gameOver) {
      dangerSec += 1 / 60;
      if (dangerSec >= 2.2) {
        gameOver = true;
        SDK.sfx.gameover();
        SDK.score(score, true);
        document.getElementById("ov-sc").textContent = score;
        document.getElementById("ov").hidden = false;
      }
    } else if (!over) {
      dangerSec = Math.max(0, dangerSec - 0.05);
    }
  }

  function draw() {
    if (!gameOver) stepPhysics();
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, W, H);

    if (shakeAmt > 0.2) {
      ctx.translate((Math.random() - 0.5) * shakeAmt, (Math.random() - 0.5) * shakeAmt);
      shakeAmt *= 0.86;
    } else shakeAmt = 0;

    // 玻璃宇宙容器
    ctx.fillStyle = "rgba(18,12,44,0.82)";
    ctx.fillRect(boxL, boxT, boxR - boxL, boxB - boxT);
    ctx.strokeStyle = "rgba(167,139,250,0.45)";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(boxL, boxT); ctx.lineTo(boxL, boxB); ctx.lineTo(boxR, boxB); ctx.lineTo(boxR, boxT);
    ctx.stroke();

    // 警戒虚线
    ctx.save();
    ctx.setLineDash([6, 6]);
    ctx.strokeStyle = dangerSec > 0.1 ? ("rgba(239,68,68," + (0.45 + 0.5 * Math.abs(Math.sin(Date.now() / 120))) + ")") : "rgba(244,63,94,0.35)";
    ctx.lineWidth = dangerSec > 0.1 ? 2.5 : 1.5;
    ctx.beginPath(); ctx.moveTo(boxL + 2, dangerY); ctx.lineTo(boxR - 2, dangerY); ctx.stroke();
    ctx.restore();

    // 待落球与瞄准激光线
    if (!gameOver) {
      var cr = radOf(curTier);
      var cx = Math.max(boxL + cr + 2, Math.min(boxR - cr - 2, aimX));
      ctx.save();
      ctx.setLineDash([4, 6]);
      ctx.strokeStyle = "rgba(255,255,255,0.22)";
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(cx, boxT); ctx.lineTo(cx, boxB); ctx.stroke();
      ctx.restore();
      if (cool <= 6) drawPlanet(ctx, cx, Math.max(cr + 4, boxT - 8), cr, curTier, 0);
    }

    // 渲染全部星体
    for (var i = 0; i < balls.length; i++) {
      var b = balls[i];
      drawPlanet(ctx, b.x, b.y, b.r, b.tier, b.ang);
    }

    // 冲击波光环
    for (var ri = rings.length - 1; ri >= 0; ri--) {
      var rg = rings[ri];
      rg.r += (rg.maxR - rg.r) * 0.2;
      rg.life -= 0.055;
      if (rg.life <= 0) { rings.splice(ri, 1); continue; }
      ctx.save();
      ctx.globalAlpha = rg.life * 0.85;
      ctx.strokeStyle = rg.col; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(rg.x, rg.y, rg.r, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }

    // 粒子
    for (var pi = particles.length - 1; pi >= 0; pi--) {
      var pt = particles[pi];
      pt.x += pt.vx; pt.y += pt.vy; pt.vy += 0.1; pt.life -= 0.032;
      if (pt.life <= 0) { particles.splice(pi, 1); continue; }
      ctx.save();
      ctx.globalAlpha = pt.life; ctx.fillStyle = pt.col;
      ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.r * pt.life, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    // 飘字
    for (var ti = floats.length - 1; ti >= 0; ti--) {
      var ft = floats[ti];
      ft.y -= 1.0; ft.life -= 0.022;
      if (ft.life <= 0) { floats.splice(ti, 1); continue; }
      ctx.save();
      ctx.globalAlpha = Math.min(1, ft.life * 1.4);
      ctx.font = "900 18px system-ui,sans-serif"; ctx.textAlign = "center";
      ctx.fillStyle = ft.col; ctx.shadowColor = "rgba(0,0,0,0.6)"; ctx.shadowBlur = 6;
      ctx.fillText(ft.txt, ft.x, ft.y);
      ctx.restore();
    }

    ctx.restore();
    requestAnimationFrame(draw);
  }

  resize();
  resetGame();
  SDK.ready({ slug: "suika-merge" });
  requestAnimationFrame(draw);
})();
