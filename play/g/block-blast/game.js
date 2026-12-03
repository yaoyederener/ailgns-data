(function () {
  "use strict";
  var SDK = window.AIL_GAME || { getLang: function () { return "zh"; }, onLang: function (f) { f("zh"); }, ready: function () {}, score: function () {}, buyItem: function () { return Promise.resolve(false); }, sfx: { click: function () {}, drop: function () {}, combo: function () {}, clear: function () {}, powerup: function () {}, gameover: function () {} } };

  var L = {
    zh: { sc: "得分", best: "最高", rst: "↻ 重玩", over: "棋盘放不下啦！", revBtn: "⚡ 绝境复活 · 清半盘 (40 🪙)", again: "再来一局", shuf: "🔄 换一批", bomb: "💣 3×3 炸弹", rev: "⚡ 清中心区", combo: "连击 ×", great: "漂亮！", awesome: "绝杀！", godly: "无敌连消！" },
    hant: { sc: "得分", best: "最高", rst: "↻ 重玩", over: "棋盤放不下啦！", revBtn: "⚡ 絕境復活 · 清半盤 (40 🪙)", again: "再來一局", shuf: "🔄 換一批", bomb: "💣 3×3 炸彈", rev: "⚡ 清中心區", combo: "連擊 ×", great: "漂亮！", awesome: "絕殺！", godly: "無敵連消！" },
    en: { sc: "SCORE", best: "BEST", rst: "↻ Reset", over: "No Moves Left!", revBtn: "⚡ Revive & Clear Center (40 🪙)", again: "Play Again", shuf: "🔄 Refresh", bomb: "💣 3×3 Bomb", rev: "⚡ Clear Center", combo: "COMBO ×", great: "NICE!", awesome: "AMAZING!", godly: "UNSTOPPABLE!" },
    ko: { sc: "점수", best: "최고", rst: "↻ 다시", over: "놓을 자리가 없어요!", revBtn: "⚡ 중앙 비우고 부활 (40 🪙)", again: "새 게임", shuf: "🔄 블록 교체", bomb: "💣 3×3 폭탄", rev: "⚡ 중앙 삭제", combo: "콤보 ×", great: "나이스!", awesome: "대박!", godly: "전설의 콤보!" },
    hi: { sc: "स्कोर", best: "सर्वश्रेष्ठ", rst: "↻ फिर से", over: "कोई चाल नहीं बची!", revBtn: "⚡ केंद्र साफ कर जीवित हों (40 🪙)", again: "फिर खेलें", shuf: "🔄 नए ब्लॉक", bomb: "💣 3×3 बम", rev: "⚡ केंद्र साफ", combo: "कॉम्बो ×", great: "बढ़िया!", awesome: "शानदार!", godly: "अजेय!" }
  };
  var lang = "zh";
  function T(k) { return (L[lang] && L[lang][k]) || L.zh[k] || k; }
  function applyLang(l) {
    lang = L[l] ? l : "zh";
    document.getElementById("lbl-sc").textContent = T("sc");
    document.getElementById("lbl-best").textContent = T("best");
    document.getElementById("btn-rst").textContent = T("rst");
    document.getElementById("ov-t").textContent = T("over");
    document.getElementById("btn-rev").textContent = T("revBtn");
    document.getElementById("btn-again").textContent = T("again");
    document.getElementById("t-shuf").textContent = T("shuf");
    document.getElementById("t-bomb").textContent = T("bomb");
    document.getElementById("t-rev").textContent = T("rev");
  }
  SDK.onLang(applyLang);

  var N = 8;
  var COLORS = [
    ["#a855f7", "#6d28d9", "#e9d5ff"],
    ["#38bdf8", "#0284c7", "#bae6fd"],
    ["#f43f5e", "#be123c", "#fecdd3"],
    ["#10b981", "#047857", "#a7f3d0"],
    ["#f59e0b", "#b45309", "#fde68a"],
    ["#ec4899", "#be185d", "#fbcfe8"],
    ["#6366f1", "#3730a3", "#c7d2fe"]
  ];
  var SHAPES = [
    [[1]], [[1, 1]], [[1], [1]], [[1, 1, 1]], [[1], [1], [1]],
    [[1, 1], [1, 1]], [[1, 1, 1, 1]], [[1], [1], [1], [1]],
    [[1, 1, 1], [1, 1, 1], [1, 1, 1]],
    [[1, 0], [1, 1]], [[0, 1], [1, 1]], [[1, 1], [1, 0]], [[1, 1], [0, 1]],
    [[1, 1, 1], [0, 1, 0]], [[0, 1, 0], [1, 1, 1]],
    [[1, 1, 0], [0, 1, 1]], [[0, 1, 1], [1, 1, 0]],
    [[1, 0, 0], [1, 1, 1]], [[0, 0, 1], [1, 1, 1]],
    [[1, 1, 1], [1, 0, 0]], [[1, 1, 1], [0, 0, 1]],
    [[1, 1], [1, 1], [1, 1]], [[1, 1, 1], [1, 1, 1]]
  ];

  var cv = document.getElementById("cv"), ctx = cv.getContext("2d");
  var W = 360, H = 520, dpr = 1;
  var bx = 0, by = 0, bSize = 300, cell = 36, trayY = 350, trayH = 110;

  var grid = [], tray = [], score = 0, best = 0, combo = 0, gameOver = false;
  var drag = null; // { idx, piece, px, py, ox, oy, touch }
  var particles = [], floats = [], shake = 0, flashCells = [];

  function resize() {
    var rect = cv.getBoundingClientRect();
    W = Math.max(260, Math.floor(rect.width));
    H = Math.max(360, Math.floor(rect.height));
    dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.floor(W * dpr);
    cv.height = Math.floor(H * dpr);
    bSize = Math.min(W - 14, Math.floor(H * 0.69));
    cell = Math.floor(bSize / N);
    bSize = cell * N;
    bx = Math.floor((W - bSize) / 2);
    by = Math.max(6, Math.floor((H - bSize - 118) / 2));
    trayY = by + bSize + 14;
    trayH = Math.max(92, H - trayY - 6);
  }
  window.addEventListener("resize", resize);

  function emptyGrid() {
    grid = [];
    for (var r = 0; r < N; r++) {
      var row = [];
      for (var c = 0; c < N; c++) row.push(0);
      grid.push(row);
    }
  }

  function canPlace(shape, gr, gc) {
    for (var r = 0; r < shape.length; r++) {
      for (var c = 0; c < shape[0].length; c++) {
        if (!shape[r][c]) continue;
        var nr = gr + r, nc = gc + c;
        if (nr < 0 || nc < 0 || nr >= N || nc >= N || grid[nr][nc]) return false;
      }
    }
    return true;
  }

  function fitsAnywhere(shape) {
    for (var r = 0; r < N; r++) for (var c = 0; c < N; c++) if (canPlace(shape, r, c)) return true;
    return false;
  }

  function randPiece(mustFit) {
    var pool = [];
    for (var i = 0; i < SHAPES.length; i++) {
      if (!mustFit || fitsAnywhere(SHAPES[i])) pool.push(SHAPES[i]);
    }
    var sh = pool.length ? pool[Math.floor(Math.random() * pool.length)] : SHAPES[0];
    var ci = 1 + Math.floor(Math.random() * COLORS.length);
    return { shape: sh, color: ci };
  }

  function refillTray(smart) {
    tray = [randPiece(true), randPiece(smart), randPiece(false)];
    checkGameOver();
  }

  function addScore(pts, fx, fy, label) {
    score += pts;
    if (score > best) best = score;
    document.getElementById("val-sc").textContent = score;
    document.getElementById("val-best").textContent = best;
    if (fx !== undefined) floats.push({ x: fx, y: fy, txt: label || ("+" + pts), life: 1, col: label ? "#fde047" : "#ffffff" });
    SDK.score(score, false);
  }

  function spawnBurst(cx, cy, col, count) {
    for (var i = 0; i < (count || 10); i++) {
      var a = Math.random() * Math.PI * 2, sp = 1.4 + Math.random() * 4.2;
      particles.push({ x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: 2.5 + Math.random() * 3.5, col: col, life: 1 });
    }
  }

  function place(idx, gr, gc) {
    var p = tray[idx]; if (!p) return false;
    if (!canPlace(p.shape, gr, gc)) return false;
    var cells = 0;
    for (var r = 0; r < p.shape.length; r++) {
      for (var c = 0; c < p.shape[0].length; c++) {
        if (p.shape[r][c]) {
          grid[gr + r][gc + c] = p.color;
          cells++;
        }
      }
    }
    tray[idx] = null;
    SDK.sfx.drop();
    addScore(cells * 10);

    // 检查满行和满列
    var rows = [], cols = [];
    for (var rr = 0; rr < N; rr++) {
      var fullR = true;
      for (var cc = 0; cc < N; cc++) if (!grid[rr][cc]) { fullR = false; break; }
      if (fullR) rows.push(rr);
    }
    for (var cc2 = 0; cc2 < N; cc2++) {
      var fullC = true;
      for (var rr2 = 0; rr2 < N; rr2++) if (!grid[rr2][cc2]) { fullC = false; break; }
      if (fullC) cols.push(cc2);
    }
    var lines = rows.length + cols.length;
    if (lines > 0) {
      combo++;
      var cleared = {};
      rows.forEach(function (r0) { for (var c0 = 0; c0 < N; c0++) cleared[r0 + "," + c0] = [r0, c0]; });
      cols.forEach(function (c0) { for (var r0 = 0; r0 < N; r0++) cleared[r0 + "," + c0] = [r0, c0]; });
      Object.keys(cleared).forEach(function (k) {
        var rc = cleared[k], ci = grid[rc[0]][rc[1]] || 1;
        var cx = bx + (rc[1] + 0.5) * cell, cy = by + (rc[0] + 0.5) * cell;
        spawnBurst(cx, cy, COLORS[ci - 1][0], 7);
        flashCells.push({ r: rc[0], c: rc[1], life: 1 });
        grid[rc[0]][rc[1]] = 0;
      });
      var bonus = lines * lines * 100 * combo;
      shake = Math.min(12, 4 + lines * 3);
      if (lines >= 2) SDK.sfx.clear(); else SDK.sfx.combo(combo);
      var msg = lines >= 3 ? T("godly") : lines === 2 ? T("awesome") : (combo > 1 ? (T("combo") + combo) : T("great"));
      addScore(bonus, bx + bSize / 2, by + bSize * 0.45, msg + " +" + bonus);
    } else {
      combo = 0;
    }

    if (tray.every(function (x) { return !x; })) refillTray(false);
    else checkGameOver();
    return true;
  }

  function checkGameOver() {
    var any = false;
    for (var i = 0; i < tray.length; i++) {
      if (tray[i] && fitsAnywhere(tray[i].shape)) { any = true; break; }
    }
    if (!any) {
      gameOver = true;
      SDK.sfx.gameover();
      SDK.score(score, true);
      document.getElementById("ov-sc").textContent = score;
      document.getElementById("ov").hidden = false;
    }
  }

  function resetGame() {
    emptyGrid();
    score = 0; combo = 0; gameOver = false; drag = null; particles = []; floats = [];
    document.getElementById("val-sc").textContent = "0";
    document.getElementById("ov").hidden = true;
    refillTray(true);
  }

  // ---------- 道具回调 ----------
  function doShuffle() {
    SDK.buyItem("shuffle", 15, { zh: "换一批方块", hant: "換一批方塊", en: "Refresh Block Tray", ko: "블록 3개 교체", hi: "नए ब्लॉक रिफ्रेश करें" }).then(function (ok) {
      if (!ok) return;
      gameOver = false;
      document.getElementById("ov").hidden = true;
      refillTray(true);
      floats.push({ x: W / 2, y: trayY, txt: "🔄", life: 1, col: "#38bdf8" });
    });
  }

  function doBomb() {
    SDK.buyItem("bomb", 25, { zh: "3×3 炸弹清障", hant: "3×3 炸彈清障", en: "3×3 Area Bomb", ko: "3×3 구역 폭탄", hi: "3×3 एरिया बम" }).then(function (ok) {
      if (!ok) return;
      // 找最拥挤的 3×3 区域爆破
      var bestR = 2, bestC = 2, maxCnt = -1;
      for (var r = 0; r <= N - 3; r++) {
        for (var c = 0; c <= N - 3; c++) {
          var cnt = 0;
          for (var dr = 0; dr < 3; dr++) for (var dc = 0; dc < 3; dc++) if (grid[r + dr][c + dc]) cnt++;
          if (cnt > maxCnt) { maxCnt = cnt; bestR = r; bestC = c; }
        }
      }
      var cleared = 0;
      for (var dr2 = 0; dr2 < 3; dr2++) {
        for (var dc2 = 0; dc2 < 3; dc2++) {
          var rr = bestR + dr2, cc = bestC + dc2;
          if (grid[rr][cc]) {
            spawnBurst(bx + (cc + 0.5) * cell, by + (rr + 0.5) * cell, "#f59e0b", 12);
            grid[rr][cc] = 0;
            cleared++;
          }
          flashCells.push({ r: rr, c: cc, life: 1 });
        }
      }
      shake = 10;
      gameOver = false;
      document.getElementById("ov").hidden = true;
      addScore(cleared * 20, bx + (bestC + 1.5) * cell, by + (bestR + 1.5) * cell, "💣 +" + (cleared * 20));
      checkGameOver();
    });
  }

  function doRevive() {
    SDK.buyItem("revive", 40, { zh: "绝境复活 · 清空中心 4×4", hant: "絕境復活 · 清空中心 4×4", en: "Revive & Clear 4×4 Center", ko: "중앙 4×4 비우고 부활", hi: "केंद्र 4×4 साफ कर जीवित हों" }).then(function (ok) {
      if (!ok) return;
      for (var r = 2; r < 6; r++) {
        for (var c = 2; c < 6; c++) {
          if (grid[r][c]) spawnBurst(bx + (c + 0.5) * cell, by + (r + 0.5) * cell, "#fde047", 10);
          grid[r][c] = 0;
          flashCells.push({ r: r, c: c, life: 1 });
        }
      }
      shake = 12;
      gameOver = false;
      document.getElementById("ov").hidden = true;
      refillTray(true);
      floats.push({ x: W / 2, y: by + bSize / 2, txt: "⚡ REVIVED!", life: 1.2, col: "#fde047" });
    });
  }

  document.getElementById("btn-rst").onclick = function () { SDK.sfx.click(); resetGame(); };
  document.getElementById("btn-again").onclick = function () { SDK.sfx.click(); resetGame(); };
  document.getElementById("btn-rev").onclick = doRevive;
  document.getElementById("it-shuf").onclick = doShuffle;
  document.getElementById("it-bomb").onclick = doBomb;
  document.getElementById("it-rev").onclick = doRevive;

  // ---------- 触控 & 鼠标拖拽 ----------
  function slotRect(i) {
    var sw = Math.floor(W / 3);
    return { x: i * sw, y: trayY, w: sw, h: trayH };
  }
  function toCanvas(ev) {
    var r = cv.getBoundingClientRect();
    return { x: ev.clientX - r.left, y: ev.clientY - r.top };
  }
  function dragGridPos() {
    if (!drag) return null;
    var sh = drag.piece.shape;
    var pw = sh[0].length * cell, ph = sh.length * cell;
    var lift = drag.touch ? 58 : 16;
    var gx = drag.px - pw / 2, gy = drag.py - ph / 2 - lift;
    var gc = Math.round((gx - bx) / cell), gr = Math.round((gy - by) / cell);
    return { gr: gr, gc: gc, gx: gx, gy: gy };
  }

  cv.addEventListener("pointerdown", function (ev) {
    if (gameOver) return;
    var p = toCanvas(ev);
    if (p.y >= trayY - 12) {
      for (var i = 0; i < 3; i++) {
        if (!tray[i]) continue;
        var sr = slotRect(i);
        if (p.x >= sr.x && p.x <= sr.x + sr.w) {
          drag = { idx: i, piece: tray[i], px: p.x, py: p.y, touch: ev.pointerType === "touch" };
          SDK.sfx.click();
          try { cv.setPointerCapture(ev.pointerId); } catch (e) {}
          break;
        }
      }
    }
  });
  cv.addEventListener("pointermove", function (ev) {
    if (!drag) return;
    var p = toCanvas(ev);
    drag.px = p.x; drag.py = p.y;
  });
  function endDrag() {
    if (!drag) return;
    var pos = dragGridPos();
    if (pos && canPlace(drag.piece.shape, pos.gr, pos.gc)) {
      place(drag.idx, pos.gr, pos.gc);
    }
    drag = null;
  }
  cv.addEventListener("pointerup", endDrag);
  cv.addEventListener("pointercancel", function () { drag = null; });

  // ---------- 高清 60fps 渲染 ----------
  function roundRect(x, y, w, h, rad) {
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  function drawTile(x, y, s, ci, alpha) {
    var pal = COLORS[(ci - 1) % COLORS.length];
    ctx.save();
    if (alpha !== undefined) ctx.globalAlpha = alpha;
    var pad = 2, r = Math.max(4, s * 0.2);
    var g = ctx.createLinearGradient(x, y, x, y + s);
    g.addColorStop(0, pal[0]);
    g.addColorStop(1, pal[1]);
    roundRect(x + pad, y + pad, s - pad * 2, s - pad * 2, r);
    ctx.fillStyle = g;
    ctx.fill();
    // 顶部晶莹高光
    roundRect(x + pad + 2, y + pad + 2, s - pad * 2 - 4, (s - pad * 2) * 0.34, Math.max(2, r - 2));
    ctx.fillStyle = "rgba(255,255,255,0.28)";
    ctx.fill();
    ctx.restore();
  }

  function loop() {
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, W, H);

    if (shake > 0.2) {
      ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
      shake *= 0.85;
    } else shake = 0;

    // 棋盘底框
    roundRect(bx - 5, by - 5, bSize + 10, bSize + 10, 14);
    ctx.fillStyle = "rgba(18,12,42,0.92)";
    ctx.fill();
    ctx.strokeStyle = "rgba(167,139,250,0.32)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 预览可落点 & 将要消除的行/列高亮
    var preview = null, hiRows = {}, hiCols = {};
    if (drag) {
      var pos = dragGridPos();
      if (pos && canPlace(drag.piece.shape, pos.gr, pos.gc)) {
        preview = pos;
        // 预测哪些行/列会满
        for (var rr = 0; rr < N; rr++) {
          var fr = true;
          for (var cc = 0; cc < N; cc++) {
            var occ = grid[rr][cc] || (rr >= pos.gr && rr < pos.gr + drag.piece.shape.length && cc >= pos.gc && cc < pos.gc + drag.piece.shape[0].length && drag.piece.shape[rr - pos.gr][cc - pos.gc]);
            if (!occ) { fr = false; break; }
          }
          if (fr) hiRows[rr] = 1;
        }
        for (var cc2 = 0; cc2 < N; cc2++) {
          var fc = true;
          for (var rr2 = 0; rr2 < N; rr2++) {
            var occ2 = grid[rr2][cc2] || (rr2 >= pos.gr && rr2 < pos.gr + drag.piece.shape.length && cc2 >= pos.gc && cc2 < pos.gc + drag.piece.shape[0].length && drag.piece.shape[rr2 - pos.gr][cc2 - pos.gc]);
            if (!occ2) { fc = false; break; }
          }
          if (fc) hiCols[cc2] = 1;
        }
      }
    }

    // 绘制 8×8 格子
    for (var r = 0; r < N; r++) {
      for (var c = 0; c < N; c++) {
        var cx = bx + c * cell, cy = by + r * cell;
        roundRect(cx + 2, cy + 2, cell - 4, cell - 4, 6);
        ctx.fillStyle = (hiRows[r] || hiCols[c]) ? "rgba(253,224,71,0.22)" : "rgba(255,255,255,0.055)";
        ctx.fill();
        if (grid[r][c]) drawTile(cx, cy, cell, grid[r][c], (hiRows[r] || hiCols[c]) ? 0.95 : 1);
      }
    }

    // 落点半透明影子
    if (preview) {
      var psh = drag.piece.shape;
      for (var pr = 0; pr < psh.length; pr++) {
        for (var pc = 0; pc < psh[0].length; pc++) {
          if (psh[pr][pc]) drawTile(bx + (preview.gc + pc) * cell, by + (preview.gr + pr) * cell, cell, drag.piece.color, 0.42);
        }
      }
    }

    // 消除闪光
    for (var fi = flashCells.length - 1; fi >= 0; fi--) {
      var fl = flashCells[fi];
      ctx.save();
      ctx.globalAlpha = fl.life * 0.7;
      roundRect(bx + fl.c * cell + 1, by + fl.r * cell + 1, cell - 2, cell - 2, 6);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.restore();
      fl.life -= 0.08;
      if (fl.life <= 0) flashCells.splice(fi, 1);
    }

    // 底部 3 块备选托盘
    for (var i = 0; i < 3; i++) {
      var tp = tray[i];
      if (!tp || (drag && drag.idx === i)) continue;
      var sr = slotRect(i);
      var mini = Math.min(24, Math.floor((sr.w - 16) / Math.max(3, tp.shape[0].length)), Math.floor((sr.h - 14) / Math.max(3, tp.shape.length)));
      var tw = tp.shape[0].length * mini, th = tp.shape.length * mini;
      var ox = sr.x + Math.floor((sr.w - tw) / 2), oy = sr.y + Math.floor((sr.h - th) / 2);
      var can = fitsAnywhere(tp.shape);
      for (var tr = 0; tr < tp.shape.length; tr++) {
        for (var tc = 0; tc < tp.shape[0].length; tc++) {
          if (tp.shape[tr][tc]) drawTile(ox + tc * mini, oy + tr * mini, mini, tp.color, can ? 1 : 0.3);
        }
      }
    }

    // 正在拖动的方块
    if (drag) {
      var dp = dragGridPos();
      var dsh = drag.piece.shape;
      for (var dr = 0; dr < dsh.length; dr++) {
        for (var dc = 0; dc < dsh[0].length; dc++) {
          if (dsh[dr][dc]) drawTile(dp.gx + dc * cell, dp.gy + dr * cell, cell, drag.piece.color, 0.96);
        }
      }
    }

    // 粒子特效
    for (var pi = particles.length - 1; pi >= 0; pi--) {
      var pt = particles[pi];
      pt.x += pt.vx; pt.y += pt.vy; pt.vy += 0.14; pt.life -= 0.032;
      if (pt.life <= 0) { particles.splice(pi, 1); continue; }
      ctx.save();
      ctx.globalAlpha = pt.life;
      ctx.fillStyle = pt.col;
      ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.r * pt.life, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    // 飘字
    for (var ti = floats.length - 1; ti >= 0; ti--) {
      var ft = floats[ti];
      ft.y -= 1.1; ft.life -= 0.022;
      if (ft.life <= 0) { floats.splice(ti, 1); continue; }
      ctx.save();
      ctx.globalAlpha = Math.min(1, ft.life * 1.4);
      ctx.font = "900 20px system-ui,sans-serif";
      ctx.textAlign = "center";
      ctx.fillStyle = ft.col;
      ctx.shadowColor = "rgba(0,0,0,0.6)"; ctx.shadowBlur = 8;
      ctx.fillText(ft.txt, ft.x, ft.y);
      ctx.restore();
    }

    ctx.restore();
    requestAnimationFrame(loop);
  }

  resize();
  resetGame();
  SDK.ready({ slug: "block-blast" });
  requestAnimationFrame(loop);
})();
