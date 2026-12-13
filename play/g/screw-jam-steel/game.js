(function () {
  "use strict";
  var SDK = window.AIL_GAME || {
    onLang: function(){}, onSave: function(){}, save: function(){}, ready: function(){},
    score: function(){}, buyItem: function(){ return Promise.resolve(false); },
    sfx: { tile:function(){}, combo:function(){}, jackpot:function(){}, heartbeat:function(){},
      shield:function(){}, boom:function(){}, powerup:function(){}, clear:function(){}, gameover:function(){} }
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

  var COLORS = ["#ff4d6d", "#3fa9ff", "#ffd23f", "#3ddc84", "#b06bff"];
  var LANG = "en";
  var I18N = {
    zh: { sc:"分数", wave:"关卡", best:"最佳", rst:"重来", ov:"差一点就成功了！", sub:"使用道具继续通关！", rev:"复活继续", again:"再来一局", coins:"金币", left:"颗螺丝即可通关！", cash:"兑现 ×" },
    hant:{ sc:"分數", wave:"關卡", best:"最佳", rst:"重來", ov:"差一點就成功了！", sub:"使用道具繼續通關！", rev:"復活繼續", again:"再來一局", coins:"金幣", left:"顆螺絲即可通關！", cash:"兌現 ×" },
    en: { sc:"SCORE", wave:"LEVEL", best:"BEST", rst:"RESET", ov:"Almost had it!", sub:"Use a power-up to finish!", rev:"REVIVE", again:"PLAY AGAIN", coins:"COINS", left:"screws left to clear!", cash:"CASH OUT ×" },
    ko: { sc:"점수", wave:"레벨", best:"최고", rst:"리셋", ov:"거의 다 왔어요!", sub:"파워업으로 완료하세요!", rev:"부활", again:"다시 하기", coins:"코인", left:"나사 남음!", cash:"현금화 ×" },
    hi: { sc:"स्कोर", wave:"स्तर", best:"सर्वश्रेष्ठ", rst:"रीसेट", ov:"लगभग हो गया!", sub:"पूरा करने के लिए पावर-अप!", rev:"पुनर्जीवित", again:"फिर खेलें", coins:"सिक्के", left:"पेंच बाकी!", cash:"कैश आउट ×" }
  };
  var ITEM_NAMES = {
    item1: { zh:"额外孔位", hant:"額外孔位", en:"Extra Slots", ko:"추가 구멍", hi:"अतिरिक्त स्लॉट" },
    item2: { zh:"钢板拆除", hant:"鋼板拆除", en:"Plate Demolish", ko:"판 제거", hi:"प्लेट विध्वंस" },
    item3: { zh:"清孔复活", hant:"清孔復活", en:"Slot Clear & Revive", ko:"구멍 청소 및 부활", hi:"स्लॉट साफ और पुनर्जीवित" }
  };
  function applyLang(l) {
    LANG = I18N[l] ? l : "en";
    var t = I18N[LANG];
    setText("lbl-sc", t.sc); setText("lbl-wave", t.wave); setText("lbl-best", t.best);
    setText("btn-rst", t.rst); setText("ov-t", t.ov); setText("ov-sub", t.sub);
    setText("btn-rev", t.rev); setText("btn-again", t.again);
    if (state.over) refreshOverlay();
  }
  function setText(id, v) { var e = document.getElementById(id); if (e) e.textContent = v; }

  var save = { totalClears:0, bestLevel:1, coins:120, unlockedSkins:[], bestScore:0 };
  SDK.onSave(function (d) { if (d && typeof d === "object") { for (var k in save) if (d[k] !== undefined) save[k] = d[k]; } });
  function persist() { try { SDK.save(save); } catch (e) {} }

  var state = { level:1, score:0, best:0, plates:[], boxes:[], slots:[], slotCap:2, running:true, over:false,
    shake:0, hitstop:0, particles:[], pops:[], flyers:[], t:0, mult:1, screwsLeft:0, cashOut:false };

  function rnd(a,b){ return a + Math.random()*(b-a); }
  function pick(a){ return a[Math.floor(Math.random()*a.length)]; }

  function buildLevel(lv) {
    state.plates = []; state.boxes = []; state.slots = []; state.particles = []; state.pops = []; state.flyers = [];
    state.slotCap = 2; state.over = false; state.running = true; state.hitstop = 0; state.shake = 0;
    state.mult = 1 + Math.floor((lv-1)/2) * 0.5;
    var nColors = Math.min(COLORS.length, 2 + Math.floor((lv-1)/2));
    var nPlates = Math.min(6, 1 + Math.floor(lv*0.9));
    var palette = COLORS.slice(0, nColors);
    var cx = W/2, baseY = H*0.62;
    for (var i=0;i<nPlates;i++){
      var nScrews = Math.min(4, 2 + Math.floor(Math.random()*2));
      var screws = [];
      for (var s=0;s<nScrews;s++) screws.push({ color: pick(palette), x:0, y:0, gone:false, spin:0 });
      state.plates.push({ x: cx + rnd(-14,14), y: baseY - i*26, w: Math.min(W*0.62, 200) - i*6, h: 34,
        rot: rnd(-0.05,0.05), screws: screws, falling:false, vy:0, alpha:1, idx:i, sheen: rnd(0,6.28) });
    }
    var bx = W/2 - (nColors-1)*38;
    for (var c=0;c<nColors;c++) state.boxes.push({ color: palette[c], count:0, x: bx + c*76, y: 34, w: 60, h: 44 });
    layoutScrews();
    countScrews();
  }
  function layoutScrews() {
    for (var i=0;i<state.plates.length;i++){
      var p = state.plates[i], n = p.screws.length;
      for (var s=0;s<n;s++){
        var sc = p.screws[s];
        sc.x = p.x + ((s+0.5)/n - 0.5) * (p.w*0.72);
        sc.y = p.y;
      }
    }
  }
  function countScrews() {
    var n = 0;
    for (var i=0;i<state.plates.length;i++){
      if (state.plates[i].falling) continue;
      for (var s=0;s<state.plates[i].screws.length;s++) if (!state.plates[i].screws[s].gone) n++;
    }
    state.screwsLeft = n;
  }
  function topPlate() { for (var i=state.plates.length-1;i>=0;i--) if (!state.plates[i].falling) return state.plates[i]; return null; }

  function tapAt(mx, my) {
    if (state.over || !state.running || state.hitstop>0) return;
    var p = topPlate(); if (!p) return;
    for (var s=0;s<p.screws.length;s++){
      var sc = p.screws[s]; if (sc.gone) continue;
      var dx = mx - sc.x, dy = my - sc.y;
      if (dx*dx + dy*dy < 26*26) { unscrew(p, sc); return; }
    }
  }
  function unscrew(p, sc) {
    sc.gone = true; state.hitstop = 0.1; state.shake = 4;
    var box = null;
    for (var i=0;i<state.boxes.length;i++) if (state.boxes[i].color === sc.color) box = state.boxes[i];
    var target = null, toSlot = false;
    if (box && box.count < 5) { box.count++; target = { x: box.x, y: box.y }; }
    else if (state.slots.length < state.slotCap) { state.slots.push({ color: sc.color }); toSlot = true; }
    else { gameOver(); return; }
    state.flyers.push({ x: sc.x, y: sc.y, sx: sc.x, sy: sc.y, tx: target ? target.x : W/2, ty: target ? target.y : H-60,
      color: sc.color, t: 0, spin: 0, toSlot: toSlot });
    spawnParticles(sc.x, sc.y, sc.color, 8);
    SDK.sfx.tile();
    var gain = Math.round(10 * state.mult);
    state.score += gain;
    popup(sc.x, sc.y, "+"+gain, sc.color);
    var allGone = true;
    for (var k=0;k<p.screws.length;k++) if (!p.screws[k].gone) allGone = false;
    if (allGone) dropPlate(p);
    countScrews();
    updateHUD();
    checkWin();
  }
  function dropPlate(p) {
    p.falling = true; p.vy = -2;
    state.shake = 8; SDK.sfx.boom();
    spawnParticles(p.x, p.y, "#fff", 16);
    var bonus = Math.round(100 * state.mult);
    state.score += bonus; popup(p.x, p.y, "+"+bonus, "#ffd23f");
  }
  function checkWin() {
    for (var i=0;i<state.plates.length;i++) if (!state.plates[i].falling) return;
    state.running = false;
    save.totalClears = (save.totalClears||0) + 1;
    save.bestLevel = Math.max(save.bestLevel||1, state.level+1);
    var reward = 20 + state.level*5;
    save.coins = (save.coins||0) + reward;
    save.bestScore = Math.max(save.bestScore||0, state.score);
    persist();
    SDK.score(state.score, true);
    SDK.sfx.clear();
    popup(W/2, H/2, "+"+reward+"c", "#ffd23f");
    setTimeout(function(){ nextLevel(); }, 700);
  }
  function nextLevel() {
    state.level++;
    state.score += 200;
    buildLevel(state.level);
    updateHUD();
  }
  function gameOver() {
    state.over = true; state.running = false;
    SDK.sfx.gameover();
    state.best = Math.max(state.best, state.score);
    save.bestScore = Math.max(save.bestScore||0, state.score);
    persist();
    SDK.score(state.score, false);
    countScrews();
    refreshOverlay();
    var ov = document.getElementById("ov"); if (ov) ov.hidden = false;
    updateHUD();
  }
  function refreshOverlay() {
    var t = I18N[LANG];
    setText("ov-t", t.ov);
    setText("ov-sub", state.screwsLeft + " " + t.left);
    setText("ov-sc", state.score + " · " + t.coins + " " + (save.coins||0));
    var rev = document.getElementById("btn-rev");
    if (rev) rev.textContent = t.rev + " (" + reviveCost() + "c)";
  }
  function reviveCost() { return 40 + (state.level-1)*10; }

  function spawnParticles(x,y,color,n) {
    for (var i=0;i<n;i++) state.particles.push({ x:x, y:y, vx:rnd(-3,3), vy:rnd(-5,-1), life:1, color:color, r:rnd(2,4) });
  }
  function popup(x,y,txt,color) { state.pops.push({ x:x, y:y, txt:txt, color:color, life:1 }); }

  function updateHUD() {
    setText("val-sc", state.score);
    setText("val-wave", state.level);
    setText("val-best", Math.max(state.best, save.bestLevel||1));
  }

  // ---- Rendering ----
  function drawVignette() {
    var g = ctx.createRadialGradient(W/2, H*0.55, 40, W/2, H*0.55, Math.max(W,H)*0.7);
    g.addColorStop(0, "rgba(120,180,255,0.10)");
    g.addColorStop(0.6, "rgba(40,60,120,0.06)");
    g.addColorStop(1, "rgba(0,0,0,0.28)");
    ctx.fillStyle = g; ctx.fillRect(0,0,W,H);
  }
  function drawPlate(p, below) {
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    ctx.globalAlpha = p.alpha;
    var w = p.w, h = p.h;
    // cast shadow onto plate below
    if (below) {
      ctx.save();
      ctx.globalAlpha = 0.35 * p.alpha;
      ctx.fillStyle = "#000";
      roundRect(-w/2+4, -h/2+10, w, h, 8); ctx.fill();
      ctx.restore();
    }
    var g = ctx.createLinearGradient(0,-h/2,0,h/2);
    g.addColorStop(0, "#eef4fb"); g.addColorStop(0.45, "#c2cfe0"); g.addColorStop(0.55, "#a3b2c7"); g.addColorStop(1, "#6f7d92");
    ctx.fillStyle = g;
    roundRect(-w/2, -h/2, w, h, 8); ctx.fill();
    // anisotropic sheen sweep
    var sweep = (Math.sin(state.t*1.4 + p.sheen) * 0.5 + 0.5);
    var sx = -w/2 + sweep * w;
    var sg = ctx.createLinearGradient(sx-30, -h/2, sx+30, h/2);
    sg.addColorStop(0, "rgba(255,255,255,0)");
    sg.addColorStop(0.5, "rgba(255,255,255,0.55)");
    sg.addColorStop(1, "rgba(255,255,255,0)");
    ctx.save(); roundRect(-w/2, -h/2, w, h, 8); ctx.clip();
    ctx.fillStyle = sg; ctx.fillRect(-w/2, -h/2, w, h);
    ctx.restore();
    // bevel
    ctx.strokeStyle = "rgba(255,255,255,0.9)"; ctx.lineWidth = 2;
    roundRect(-w/2+2, -h/2+2, w-4, h-4, 6); ctx.stroke();
    ctx.strokeStyle = "rgba(0,0,0,0.25)"; ctx.lineWidth = 1;
    roundRect(-w/2+1, -h/2+1, w-2, h-2, 7); ctx.stroke();
    ctx.restore();
    for (var s=0;s<p.screws.length;s++){
      var sc = p.screws[s]; if (sc.gone) continue;
      drawScrew(sc.x, sc.y, sc.color, sc.spin);
    }
  }
  function drawScrew(x,y,color,spin) {
    ctx.save(); ctx.translate(x,y); ctx.rotate(spin||0);
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    ctx.beginPath(); ctx.arc(2,3,11,0,7); ctx.fill();
    var g = ctx.createRadialGradient(-3,-3,1,0,0,12);
    g.addColorStop(0, "#fff"); g.addColorStop(0.35, color); g.addColorStop(1, shade(color,-40));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0,0,11,0,7); ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.9)"; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(0,0,11,0,7); ctx.stroke();
    ctx.strokeStyle = "rgba(0,0,0,0.5)"; ctx.lineWidth = 2.5; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(-5,0); ctx.lineTo(5,0); ctx.moveTo(0,-5); ctx.lineTo(0,5); ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.beginPath(); ctx.arc(-4,-4,2.5,0,7); ctx.fill();
    ctx.restore();
  }
  function drawBox(b) {
    ctx.save(); ctx.translate(b.x, b.y);
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    roundRect(-b.w/2+2, -b.h/2+4, b.w, b.h, 10); ctx.fill();
    var g = ctx.createLinearGradient(0,-b.h/2,0,b.h/2);
    g.addColorStop(0, shade(b.color,40)); g.addColorStop(1, shade(b.color,-30));
    ctx.fillStyle = g; roundRect(-b.w/2, -b.h/2, b.w, b.h, 10); ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.7)"; ctx.lineWidth = 2;
    roundRect(-b.w/2+2, -b.h/2+2, b.w-4, b.h-4, 8); ctx.stroke();
    for (var i=0;i<5;i++){
      var px = -b.w/2 + 10 + i*((b.w-20)/4);
      ctx.beginPath(); ctx.arc(px, b.h/2-10, 3.5, 0, 7);
      ctx.fillStyle = i < b.count ? "#fff" : "rgba(0,0,0,0.3)"; ctx.fill();
    }
    ctx.restore();
  }
  function drawSlots() {
    var n = state.slotCap, sw = 34, gap = 8;
    var totalW = n*sw + (n-1)*gap;
    var sx = W/2 - totalW/2, sy = H - 60;
    for (var i=0;i<n;i++){
      var x = sx + i*(sw+gap);
      ctx.save(); ctx.translate(x+sw/2, sy);
      ctx.fillStyle = "rgba(20,30,50,0.55)";
      roundRect(-sw/2, -sw/2, sw, sw, 8); ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.35)"; ctx.lineWidth = 1.5;
      roundRect(-sw/2, -sw/2, sw, sw, 8); ctx.stroke();
      if (state.slots[i]) {
        var c = state.slots[i].color;
        var g = ctx.createRadialGradient(-3,-3,1,0,0,12);
        g.addColorStop(0,"#fff"); g.addColorStop(0.4,c); g.addColorStop(1,shade(c,-40));
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0,0,11,0,7); ctx.fill();
      }
      ctx.restore();
    }
  }
  function roundRect(x,y,w,h,r) {
    ctx.beginPath();
    ctx.moveTo(x+r,y); ctx.lineTo(x+w-r,y); ctx.quadraticCurveTo(x+w,y,x+w,y+r);
    ctx.lineTo(x+w,y+h-r); ctx.quadraticCurveTo(x+w,y+h,x+w-r,y+h);
    ctx.lineTo(x+r,y+h); ctx.quadraticCurveTo(x,y+h,x,y+h-r);
    ctx.lineTo(x,y+r); ctx.quadraticCurveTo(x,y,x+r,y); ctx.closePath();
  }
  function shade(hex, amt) {
    var c = hex.replace("#",""); if (c.length===3) c = c[0]+c[0]+c[1]+c[1]+c[2]+c[2];
    var r = parseInt(c.substr(0,2),16), g = parseInt(c.substr(2,2),16), b = parseInt(c.substr(4,2),16);
    r = Math.max(0,Math.min(255,r+amt)); g = Math.max(0,Math.min(255,g+amt)); b = Math.max(0,Math.min(255,b+amt));
    return "rgb("+r+","+g+","+b+")";
  }

  function render() {
    ctx.clearRect(0,0,W,H);
    drawVignette();
    ctx.save();
    if (state.shake > 0) ctx.translate(rnd(-state.shake,state.shake), rnd(-state.shake,state.shake));
    for (var i=0;i<state.boxes.length;i++) drawBox(state.boxes[i]);
    for (var j=0;j<state.plates.length;j++) {
      var p = state.plates[j];
      if (p.alpha > 0) drawPlate(p, j > 0 ? state.plates[j-1] : null);
    }
    drawSlots();
    // flyers
    for (var f=0;f<state.flyers.length;f++){
      var fl = state.flyers[f];
      drawScrew(fl.x, fl.y, fl.color, fl.spin);
    }
    for (var k=0;k<state.particles.length;k++){
      var pt = state.particles[k];
      ctx.globalAlpha = pt.life; ctx.fillStyle = pt.color;
      ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.r, 0, 7); ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (var m=0;m<state.pops.length;m++){
      var po = state.pops[m];
      ctx.globalAlpha = po.life; ctx.fillStyle = po.color;
      ctx.font = "bold 18px system-ui, sans-serif"; ctx.textAlign = "center";
      ctx.fillText(po.txt, po.x, po.y);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  function step(dt) {
    state.t += dt;
    if (state.hitstop > 0) state.hitstop -= dt;
    if (state.shake > 0) state.shake = Math.max(0, state.shake - dt*30);
    for (var i=0;i<state.plates.length;i++){
      var p = state.plates[i];
      if (p.falling) {
        p.vy += 900*dt; p.y += p.vy*dt; p.rot += dt*2;
        if (p.y > H + 80) p.alpha = 0;
      }
    }
    for (var f=state.flyers.length-1;f>=0;f--){
      var fl = state.flyers[f];
      fl.t += dt*2.2; fl.spin += dt*14;
      var e = Math.min(1, fl.t);
      var ease = 1 - Math.pow(1-e, 3);
      fl.x = fl.sx + (fl.tx - fl.sx) * ease;
      fl.y = fl.sy + (fl.ty - fl.sy) * ease - Math.sin(e*Math.PI)*40;
      if (e >= 1) {
        spawnParticles(fl.tx, fl.ty, fl.color, 4);
        state.flyers.splice(f,1);
      }
    }
    for (var k=state.particles.length-1;k>=0;k--){
      var pt = state.particles[k];
      pt.vy += 400*dt; pt.x += pt.vx; pt.y += pt.vy; pt.life -= dt*1.6;
      if (pt.life <= 0) state.particles.splice(k,1);
    }
    for (var m=state.pops.length-1;m>=0;m--){
      var po = state.pops[m]; po.y -= 40*dt; po.life -= dt*1.2;
      if (po.life <= 0) state.pops.splice(m,1);
    }
  }

  var last = 0;
  function loop(ts) {
    if (!last) last = ts;
    var dt = Math.min(0.05, (ts-last)/1000); last = ts;
    step(dt); render();
    requestAnimationFrame(loop);
  }

  function pos(e) {
    var r = cv.getBoundingClientRect();
    var t = e.touches ? e.touches[0] : e;
    return { x: (t.clientX - r.left), y: (t.clientY - r.top) };
  }
  cv.addEventListener("pointerdown", function (e) { var p = pos(e); tapAt(p.x, p.y); });
  cv.addEventListener("touchstart", function (e) { e.preventDefault(); var p = pos(e); tapAt(p.x, p.y); }, { passive:false });
  window.addEventListener("keydown", function (e) { if (e.key === "r" || e.key === "R") restart(); });

  function buy(id, cost, onOk) {
    var names = ITEM_NAMES[id] || { zh:"道具", hant:"道具", en:"Item", ko:"아이템", hi:"आइटम" };
    SDK.buyItem(id, cost, names).then(function (ok) {
      if (ok) { save.coins = Math.max(0, (save.coins||0) - cost); persist(); onOk(); }
    });
  }
  function wireItem(btnId, id, cost, action) {
    var b = document.getElementById(btnId);
    if (!b) return;
    b.addEventListener("click", function () {
      buy(id, cost, function () { action(); SDK.sfx.powerup(); updateHUD(); });
    });
  }
  function restart() {
    state.level = 1; state.score = 0;
    buildLevel(1); updateHUD();
    var ov = document.getElementById("ov"); if (ov) ov.hidden = true;
  }

  wireItem("it-0", "item1", 15, function () {
    state.slotCap += 2;
    save.coins = (save.coins||0) + 5; persist();
    popup(W/2, H-60, "+5c", "#ffd23f");
  });
  wireItem("it-1", "item2", 25, function () {
    var p = topPlate();
    if (p) { dropPlate(p); countScrews(); checkWin(); }
  });
  wireItem("it-2", "item3", 25, function () {
    state.slots = [];
    state.mult += 0.5;
    if (state.over) { state.over = false; state.running = true; var ov = document.getElementById("ov"); if (ov) ov.hidden = true; }
  });
  var revBtn = document.getElementById("btn-rev");
  if (revBtn) revBtn.addEventListener("click", function () {
    var cost = reviveCost();
    buy("item3", cost, function () {
      state.slots = []; state.over = false; state.running = true;
      state.mult += 0.5;
      var ov = document.getElementById("ov"); if (ov) ov.hidden = true;
      SDK.sfx.powerup();
    });
  });
  var againBtn = document.getElementById("btn-again");
  if (againBtn) againBtn.addEventListener("click", restart);
  var rstBtn = document.getElementById("btn-rst");
  if (rstBtn) rstBtn.addEventListener("click", restart);

  SDK.onLang(applyLang);
  applyLang("en");
  resize();
  buildLevel(1);
  updateHUD();
  SDK.ready({ slug: "screw-jam-steel" });
  requestAnimationFrame(loop);
})();
