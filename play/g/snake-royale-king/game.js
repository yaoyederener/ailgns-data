(function () {
  "use strict";
  var SDK = window.AIL_GAME || {
    onLang: function () {}, onSave: function () {}, save: function () {},
    ready: function () {}, score: function () {}, buyItem: function () { return Promise.resolve(false); },
    sfx: { tile: function () {}, combo: function () {}, jackpot: function () {}, heartbeat: function () {},
      shield: function () {}, boom: function () {}, powerup: function () {}, clear: function () {}, gameover: function () {} }
  };

  var cv = document.getElementById("cv"), ctx = cv.getContext("2d");
  var W = 360, H = 500, dpr = Math.min(window.devicePixelRatio || 1, 2);
  function resize() {
    var r = cv.getBoundingClientRect();
    W = Math.max(240, Math.floor(r.width || 360));
    H = Math.max(320, Math.floor(r.height || 500));
    cv.width = W * dpr; cv.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener("resize", resize);

  var LANG = "en";
  var I18N = {
    zh: { sc: "分数", wave: "排名", best: "最佳", rst: "重开", ovt: "被淘汰了！", ovs: "分数", sub: "复活并保留100%长度？", rev: "复活 (40)", again: "再来一局", coins: "金币" },
    hant: { sc: "分數", wave: "排名", best: "最佳", rst: "重開", ovt: "被淘汰了！", ovs: "分數", sub: "復活並保留100%長度？", rev: "復活 (40)", again: "再來一局", coins: "金幣" },
    en: { sc: "SCORE", wave: "RANK", best: "BEST", rst: "RESET", ovt: "ELIMINATED!", ovs: "SCORE", sub: "Revive and keep 100% length?", rev: "REVIVE (40)", again: "PLAY AGAIN", coins: "COINS" },
    ko: { sc: "점수", wave: "순위", best: "최고", rst: "재시작", ovt: "탈락!", ovs: "점수", sub: "부활하고 100% 길이 유지?", rev: "부활 (40)", again: "다시 하기", coins: "코인" },
    hi: { sc: "स्कोर", wave: "रैंक", best: "सर्वश्रेष्ठ", rst: "रीसेट", ovt: "बाहर!", ovs: "स्कोर", sub: "पुनर्जीवित और 100% लंबाई रखें?", rev: "रिवाइव (40)", again: "फिर खेलें", coins: "सिक्के" }
  };
  function applyLang(l) {
    LANG = I18N[l] ? l : "en"; var t = I18N[LANG];
    set("lbl-sc", t.sc); set("lbl-wave", t.wave); set("lbl-best", t.best);
    set("btn-rst", t.rst); set("ov-t", t.ovt); set("ov-sub", t.sub);
    set("btn-rev", t.rev); set("btn-again", t.again);
  }
  function set(id, v) { var e = document.getElementById(id); if (e) e.textContent = v; }

  var P = { rank: "Bronze", rankPoints: 0, totalWins: 0, bestLength: 0, coins: 120,
    ownedSkins: [], equippedSkin: "default", powerUpInventory: { magnet: 0, giant: 0, revive: 0 } };
  SDK.onSave(function (d) { if (d && typeof d === "object") { for (var k in d) if (k in P) P[k] = d[k]; } });
  function persist() { try { SDK.save(P); } catch (e) {} }

  var RANKS = ["Bronze", "Silver", "Gold", "Platinum", "Diamond"];
  function rankOf(pts) { return pts >= 3500 ? "Diamond" : pts >= 2000 ? "Platinum" : pts >= 1000 ? "Gold" : pts >= 500 ? "Silver" : "Bronze"; }

  var NAMES = ["Viper", "Nyx", "Kobra", "Zephyr", "Onyx", "Rex", "Luna", "Blaze", "Fang", "Echo", "Nova", "Jade", "Storm", "Cobra"];
  var COLORS = ["#ff4d6d", "#4dd2ff", "#ffd166", "#a06bff", "#4dff9e", "#ff8a3d", "#ff5ec4", "#5ee0ff", "#c0ff4d", "#ff6b6b", "#7d8bff", "#4dffd2", "#ffb84d", "#b06bff"];

  var snakes = [], orbs = [], parts = [], pops = [], shake = 0, hitstop = 0;
  var player = null, running = false, over = false, timeLeft = 120, score = 0, best = 0, tick = 0;
  var boost = 0, magnetT = 0, invuln = 0, giantT = 0, reviveUsed = false;
  var pointer = { active: false, x: 0, y: 0, lastTap: 0 };
  var ARENA = { x: 0, y: 0, w: 0, h: 0 };

  function rnd(a, b) { return a + Math.random() * (b - a); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  function makeSnake(isPlayer, idx) {
    var ang = rnd(0, Math.PI * 2);
    var len = isPlayer ? (giantT > 0 ? 50 : 8) : Math.floor(rnd(6, 22));
    var s = {
      isPlayer: isPlayer, name: isPlayer ? "YOU" : NAMES[idx % NAMES.length],
      color: isPlayer ? "#5ee0ff" : COLORS[idx % COLORS.length],
      x: rnd(ARENA.x + 60, ARENA.x + ARENA.w - 60),
      y: rnd(ARENA.y + 60, ARENA.y + ARENA.h - 60),
      ang: ang, targetAng: ang, speed: isPlayer ? 2.4 : rnd(1.9, 2.5),
      segs: [], len: len, alive: true, boost: 0, aiTimer: 0, aiAng: ang
    };
    for (var i = 0; i < len; i++) s.segs.push({ x: s.x - Math.cos(ang) * i * 6, y: s.y - Math.sin(ang) * i * 6 });
    return s;
  }

  function spawnOrb(x, y, val) {
    orbs.push({ x: x, y: y, v: val || 1, r: 5 + Math.random() * 2, ph: Math.random() * 6, vx: rnd(-0.4, 0.4), vy: rnd(-0.4, 0.4) });
  }

  function reset() {
    resize();
    ARENA.x = 10; ARENA.y = 10; ARENA.w = W - 20; ARENA.h = H - 20;
    snakes = []; orbs = []; parts = []; pops = []; shake = 0; hitstop = 0;
    timeLeft = 120; score = 0; over = false; running = true; boost = 0; magnetT = 0; invuln = 0; reviveUsed = false;
    player = makeSnake(true, 0); snakes.push(player);
    for (var i = 0; i < 14; i++) snakes.push(makeSnake(false, i));
    for (var j = 0; j < 40; j++) spawnOrb(rnd(ARENA.x + 20, ARENA.x + ARENA.w - 20), rnd(ARENA.y + 20, ARENA.y + ARENA.h - 20), 1);
    document.getElementById("ov").hidden = true;
    updateHUD();
  }

  function updateHUD() {
    set("val-sc", Math.floor(score));
    var rank = 1; for (var i = 0; i < snakes.length; i++) if (snakes[i].alive && snakes[i].len > player.len) rank++;
    set("val-wave", "#" + rank);
    set("val-best", Math.floor(best));
  }

  function burst(x, y, color, n) {
    for (var i = 0; i < n; i++) {
      var a = rnd(0, Math.PI * 2), sp = rnd(1, 5);
      parts.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, color: color, r: rnd(2, 5) });
    }
  }
  function popup(x, y, txt, color) { pops.push({ x: x, y: y, txt: txt, color: color || "#5ee0ff", life: 1 }); }

  function killSnake(s) {
    s.alive = false;
    burst(s.x, s.y, s.color, 26);
    for (var i = 0; i < s.segs.length; i += 2) spawnOrb(s.segs[i].x, s.segs[i].y, 2);
    if (s.isPlayer) { onPlayerDeath(); }
    else { SDK.sfx.boom(); shake = Math.max(shake, 8); }
  }

  function onPlayerDeath() {
    if (invuln > 0) return;
    if (P.powerUpInventory.revive > 0 && !reviveUsed) {
      P.powerUpInventory.revive--; reviveUsed = true; persist();
      player.alive = true; invuln = 3; SDK.sfx.shield(); popup(player.x, player.y, "REVIVE!", "#4dff9e");
      return;
    }
    over = true; running = false;
    SDK.sfx.gameover();
    var rank = 1; for (var i = 0; i < snakes.length; i++) if (snakes[i].alive && snakes[i].len > player.len) rank++;
    var pts = rank === 1 ? 100 : rank === 2 ? 60 : rank === 3 ? 40 : rank <= 5 ? 20 : rank <= 10 ? -10 : -30;
    P.rankPoints = Math.max(0, P.rankPoints + pts); P.rank = rankOf(P.rankPoints);
    if (rank === 1) { P.totalWins++; P.coins += 30; }
    if (player.len > P.bestLength) P.bestLength = player.len;
    P.coins += Math.floor(score / 10);
    persist();
    SDK.score(Math.floor(score), rank === 1);
    set("ov-sc", Math.floor(score));
    document.getElementById("ov").hidden = false;
    updateHUD();
  }

  function step() {
    if (!running) return;
    if (hitstop > 0) { hitstop -= 1; return; }
    tick++;
    timeLeft -= 1 / 60;
    if (timeLeft <= 0) { timeLeft = 0; endMatch(); return; }
    if (magnetT > 0) magnetT -= 1 / 60;
    if (invuln > 0) invuln -= 1 / 60;
    if (giantT > 0) giantT -= 1 / 60;
    if (boost > 0) boost -= 1 / 60;

    for (var i = 0; i < snakes.length; i++) {
      var s = snakes[i]; if (!s.alive) continue;
      if (s.isPlayer) {
        if (pointer.active) {
          var dx = pointer.x - s.x, dy = pointer.y - s.y;
          if (Math.abs(dx) + Math.abs(dy) > 6) s.targetAng = Math.atan2(dy, dx);
        }
        var sp = s.speed * (boost > 0 ? 1.9 : 1) * (giantT > 0 ? 2 : 1);
        var da = ((s.targetAng - s.ang + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
        s.ang += clamp(da, -0.14, 0.14);
        s.x += Math.cos(s.ang) * sp; s.y += Math.sin(s.ang) * sp;
      } else {
        s.aiTimer -= 1;
        if (s.aiTimer <= 0) {
          s.aiTimer = rnd(30, 90);
          var bestOrb = null, bd = 1e9;
          for (var o = 0; o < orbs.length; o++) {
            var d = (orbs[o].x - s.x) ** 2 + (orbs[o].y - s.y) ** 2;
            if (d < bd) { bd = d; bestOrb = orbs[o]; }
          }
          if (bestOrb) s.aiAng = Math.atan2(bestOrb.y - s.y, bestOrb.x - s.x);
          else s.aiAng = rnd(0, Math.PI * 2);
        }
        var da2 = ((s.aiAng - s.ang + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
        s.ang += clamp(da2, -0.08, 0.08);
        s.x += Math.cos(s.ang) * s.speed; s.y += Math.sin(s.ang) * s.speed;
      }
      if (s.x < ARENA.x + 8) { s.x = ARENA.x + 8; s.ang = Math.PI - s.ang; }
      if (s.x > ARENA.x + ARENA.w - 8) { s.x = ARENA.x + ARENA.w - 8; s.ang = Math.PI - s.ang; }
      if (s.y < ARENA.y + 8) { s.y = ARENA.y + 8; s.ang = -s.ang; }
      if (s.y > ARENA.y + ARENA.h - 8) { s.y = ARENA.y + ARENA.h - 8; s.ang = -s.ang; }
      s.segs.unshift({ x: s.x, y: s.y });
      while (s.segs.length > s.len) s.segs.pop();
    }

    for (var a = 0; a < snakes.length; a++) {
      var sa = snakes[a]; if (!sa.alive) continue;
      for (var b = 0; b < snakes.length; b++) {
        if (a === b) continue; var sb = snakes[b]; if (!sb.alive) continue;
        for (var k = 2; k < sb.segs.length; k += 2) {
          var seg = sb.segs[k];
          if ((sa.x - seg.x) ** 2 + (sa.y - seg.y) ** 2 < 64) {
            if (sa.isPlayer && invuln > 0) continue;
            killSnake(sa); break;
          }
        }
        if (!sa.alive) break;
      }
    }

    for (var oi = orbs.length - 1; oi >= 0; oi--) {
      var orb = orbs[oi];
      orb.ph += 0.1;
      if (magnetT > 0 && player.alive) {
        var mdx = player.x - orb.x, mdy = player.y - orb.y, md = Math.sqrt(mdx * mdx + mdy * mdy);
        if (md < 140 && md > 1) { orb.x += (mdx / md) * 4; orb.y += (mdy / md) * 4; }
      }
      orb.x += orb.vx; orb.y += orb.vy;
      if (orb.x < ARENA.x + 6 || orb.x > ARENA.x + ARENA.w - 6) orb.vx *= -1;
      if (orb.y < ARENA.y + 6 || orb.y > ARENA.y + ARENA.h - 6) orb.vy *= -1;
      for (var si = 0; si < snakes.length; si++) {
        var sn = snakes[si]; if (!sn.alive) continue;
        if ((sn.x - orb.x) ** 2 + (sn.y - orb.y) ** 2 < 196) {
          sn.len += orb.v; orbs.splice(oi, 1);
          if (sn.isPlayer) {
            score += orb.v * 10; SDK.sfx.tile();
            popup(orb.x, orb.y, "+" + (orb.v * 10), "#5ee0ff");
            burst(orb.x, orb.y, "#5ee0ff", 6);
          }
          break;
        }
      }
    }
    if (orbs.length < 30 && Math.random() < 0.05) spawnOrb(rnd(ARENA.x + 20, ARENA.x + ARENA.w - 20), rnd(ARENA.y + 20, ARENA.y + ARENA.h - 20), 1);

    for (var pi = parts.length - 1; pi >= 0; pi--) {
      var p = parts[pi]; p.x += p.vx; p.y += p.vy; p.vx *= 0.94; p.vy *= 0.94; p.life -= 0.03;
      if (p.life <= 0) parts.splice(pi, 1);
    }
    for (var qi = pops.length - 1; qi >= 0; qi--) { pops[qi].y -= 1; pops[qi].life -= 0.02; if (pops[qi].life <= 0) pops.splice(qi, 1); }
    if (shake > 0) shake *= 0.9;
    updateHUD();
  }

  function endMatch() {
    running = false; over = true;
    var rank = 1; for (var i = 0; i < snakes.length; i++) if (snakes[i].alive && snakes[i].len > player.len) rank++;
    var pts = rank === 1 ? 100 : rank === 2 ? 60 : rank === 3 ? 40 : rank <= 5 ? 20 : rank <= 10 ? -10 : -30;
    P.rankPoints = Math.max(0, P.rankPoints + pts); P.rank = rankOf(P.rankPoints);
    if (rank === 1) { P.totalWins++; P.coins += 30; SDK.sfx.jackpot(); }
    if (player.len > P.bestLength) P.bestLength = player.len;
    P.coins += Math.floor(score / 10);
    persist(); SDK.score(Math.floor(score), rank === 1);
    set("ov-sc", Math.floor(score)); document.getElementById("ov").hidden = false;
  }

  function drawTile(x, y, r, color, glow) {
    ctx.save();
    ctx.shadowColor = color; ctx.shadowBlur = glow ? 14 : 6;
    var g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
    g.addColorStop(0, "#ffffff"); g.addColorStop(0.35, color); g.addColorStop(1, "rgba(0,0,0,0.35)");
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.7)";
    ctx.beginPath(); ctx.arc(x - r * 0.3, y - r * 0.3, r * 0.28, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  function render() {
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    if (shake > 0.5) ctx.translate(rnd(-shake, shake), rnd(-shake, shake));

    ctx.strokeStyle = "rgba(94,224,255,0.25)"; ctx.lineWidth = 2;
    ctx.strokeRect(ARENA.x, ARENA.y, ARENA.w, ARENA.h);

    for (var o = 0; o < orbs.length; o++) {
      var orb = orbs[o]; var pulse = 1 + Math.sin(orb.ph) * 0.2;
      drawTile(orb.x, orb.y, orb.r * pulse, orb.v > 1 ? "#ffd166" : "#5ee0ff", true);
    }

    for (var i = 0; i < snakes.length; i++) {
      var s = snakes[i]; if (!s.alive) continue;
      for (var k = s.segs.length - 1; k >= 0; k--) {
        var seg = s.segs[k]; var rr = (s.isPlayer ? 7 : 6) * (1 - k / (s.segs.length + 8));
        if (rr < 1.5) rr = 1.5;
        drawTile(seg.x, seg.y, rr, s.color, k === 0);
      }
      if (s.isPlayer && invuln > 0) {
        ctx.strokeStyle = "rgba(77,255,158," + (0.4 + Math.sin(tick * 0.3) * 0.3) + ")";
        ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(s.x, s.y, 16, 0, Math.PI * 2); ctx.stroke();
      }
    }

    for (var p = 0; p < parts.length; p++) {
      var pt = parts[p]; ctx.globalAlpha = pt.life;
      ctx.fillStyle = pt.color; ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.r * pt.life, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;

    for (var q = 0; q < pops.length; q++) {
      var pp = pops[q]; ctx.globalAlpha = pp.life;
      ctx.fillStyle = pp.color; ctx.font = "bold 14px system-ui,sans-serif"; ctx.textAlign = "center";
      ctx.fillText(pp.txt, pp.x, pp.y);
    }
    ctx.globalAlpha = 1;

    ctx.fillStyle = "rgba(255,255,255,0.85)"; ctx.font = "bold 12px system-ui,sans-serif"; ctx.textAlign = "left";
    ctx.fillText("⏱ " + Math.ceil(timeLeft) + "s", ARENA.x + 8, ARENA.y + 18);
    ctx.textAlign = "right";
    ctx.fillText("LEN " + player.len, ARENA.x + ARENA.w - 8, ARENA.y + 18);
    if (magnetT > 0) { ctx.fillStyle = "#ffd166"; ctx.textAlign = "left"; ctx.fillText("MAGNET " + magnetT.toFixed(1), ARENA.x + 8, ARENA.y + 36); }
    if (boost > 0) { ctx.fillStyle = "#ff8a3d"; ctx.textAlign = "right"; ctx.fillText("BOOST", ARENA.x + ARENA.w - 8, ARENA.y + 36); }

    ctx.restore();
  }

  function loop() { step(); render(); requestAnimationFrame(loop); }

  function pos(e) {
    var r = cv.getBoundingClientRect();
    var t = e.touches ? e.touches[0] : e;
    return { x: (t.clientX - r.left) * (W / r.width), y: (t.clientY - r.top) * (H / r.height) };
  }
  function down(e) {
    e.preventDefault(); var p = pos(e); pointer.active = true; pointer.x = p.x; pointer.y = p.y;
    var now = Date.now();
    if (now - pointer.lastTap < 280 && running) { boost = 0.6; SDK.sfx.powerup(); shake = 4; }
    pointer.lastTap = now;
  }
  function move(e) { if (!pointer.active) return; e.preventDefault(); var p = pos(e); pointer.x = p.x; pointer.y = p.y; }
  function up(e) { pointer.active = false; }
  cv.addEventListener("pointerdown", down); cv.addEventListener("pointermove", move);
  cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
  cv.addEventListener("touchstart", down, { passive: false });
  cv.addEventListener("touchmove", move, { passive: false });
  cv.addEventListener("touchend", up);

  window.addEventListener("keydown", function (e) {
    if (!running) return;
    var k = e.key;
    if (k === "ArrowUp" || k === "w") player.targetAng = -Math.PI / 2;
    else if (k === "ArrowDown" || k === "s") player.targetAng = Math.PI / 2;
    else if (k === "ArrowLeft" || k === "a") player.targetAng = Math.PI;
    else if (k === "ArrowRight" || k === "d") player.targetAng = 0;
    else if (k === " ") { boost = 0.6; SDK.sfx.powerup(); shake = 4; }
  });

  function buy(id, cost, name) {
    return SDK.buyItem(id, cost, name).then(function (ok) {
      if (ok) { P.coins = Math.max(0, P.coins - cost); persist(); SDK.sfx.powerup(); }
      return ok;
    });
  }

  function wireItem(idx, id, cost, name, apply) {
    var btn = document.getElementById("it-" + idx);
    if (!btn) return;
    btn.addEventListener("click", function () {
      buy(id, cost, name).then(function (ok) {
        if (ok) { apply(); popup(W / 2, H / 2, "ACTIVATED", "#4dff9e"); }
        else { popup(W / 2, H / 2, "NEED COINS", "#ff4d6d"); }
      });
    });
  }

  wireItem(0, "item1", 15, { zh: "磁力狂吸", hant: "磁力狂吸", en: "Magnet Madness", ko: "자석 매드니스", hi: "मैग्नेट मैडनेस" }, function () { magnetT = 10; invuln = 10; SDK.sfx.shield(); });
  wireItem(1, "item2", 25, { zh: "开局巨蟒", hant: "開局巨蟒", en: "Giant Start", ko: "자이언트 스타트", hi: "जायंट स्टार्ट" }, function () { giantT = 10; if (player) { player.len = Math.max(player.len, 50); } SDK.sfx.combo(3); });
  wireItem(2, "item3", 40, { zh: "复仇复活", hant: "復仇復活", en: "Revive Revenge", ko: "리바이브 리벤지", hi: "रिवाइव रिवेंज" }, function () { P.powerUpInventory.revive++; persist(); SDK.sfx.heartbeat(); });

  var revBtn = document.getElementById("btn-rev");
  if (revBtn) revBtn.addEventListener("click", function () {
    buy("item3", 40, { zh: "复仇复活", hant: "復仇復活", en: "Revive Revenge", ko: "리바이브 리벤지", hi: "रिवाइव रिवेंज" }).then(function (ok) {
      if (ok) {
        over = false; running = true; player.alive = true; invuln = 3; reviveUsed = true;
        document.getElementById("ov").hidden = true; SDK.sfx.shield();
      }
    });
  });

  var againBtn = document.getElementById("btn-again");
  if (againBtn) againBtn.addEventListener("click", function () { reset(); SDK.sfx.clear(); });
  var rstBtn = document.getElementById("btn-rst");
  if (rstBtn) rstBtn.addEventListener("click", function () { reset(); SDK.sfx.clear(); });

  SDK.onLang(applyLang);
  applyLang("en");
  SDK.ready({ slug: "snake-royale-king" });
  resize(); reset(); loop();
})();
