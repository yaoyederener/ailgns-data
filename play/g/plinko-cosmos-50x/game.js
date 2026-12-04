(function () {
  "use strict";
  var SDK = window.AIL_GAME || {
    onLang: function(){}, onSave: function(){}, save: function(){}, ready: function(){},
    score: function(){}, buyItem: function(){ return Promise.resolve(false); },
    sfx: { tile:function(){}, combo:function(){}, jackpot:function(){}, heartbeat:function(){},
      shield:function(){}, boom:function(){}, powerup:function(){}, clear:function(){}, gameover:function(){} }
  };
  var SLUG = "plinko-cosmos-50x";
  var cv = document.getElementById("cv"), ctx = cv.getContext("2d");
  var W = 360, H = 500, dpr = Math.min(window.devicePixelRatio || 1, 2);
  var elSc = document.getElementById("val-sc"), elWave = document.getElementById("val-wave"),
      elBest = document.getElementById("val-best"), elLblSc = document.getElementById("lbl-sc"),
      elLblWave = document.getElementById("lbl-wave"), elLblBest = document.getElementById("lbl-best"),
      btnRst = document.getElementById("btn-rst"), ov = document.getElementById("ov"),
      ovT = document.getElementById("ov-t"), ovSc = document.getElementById("ov-sc"),
      ovSub = document.getElementById("ov-sub"), btnRev = document.getElementById("btn-rev"),
      btnAgain = document.getElementById("btn-again");
  var itEls = [document.getElementById("it-0"), document.getElementById("it-1"), document.getElementById("it-2")];
  var tEls = [document.getElementById("t-0"), document.getElementById("t-1"), document.getElementById("t-2")];

  var LANG = "en";
  var L = {
    zh:{ sc:"金币", wave:"投注", best:"最高", rst:"重置", bet:"投注", drop:"点击投放能量球",
      tenfold:"十连黄金狂潮", widen:"扩大50倍黄金槽", frenzy:"全盘3倍狂暴",
      ovTitle:"差一点！", ovSub:"50倍黄金槽就在眼前！再来一次？", rev:"复活加倍", again:"再来一局",
      bailout:"免费救济 +100", near:"差一点！", win:"赢得", gamble:"翻倍阶梯", take:"收下", risk:"翻倍",
      confirm:"再点一次确认重置", streak:"连胜", milestone:"里程碑达成！", ladder:"阶梯", cashout:"收下" },
    hant:{ sc:"金幣", wave:"投注", best:"最高", rst:"重置", bet:"投注", drop:"點擊投放能量球",
      tenfold:"十連黃金狂潮", widen:"擴大50倍黃金槽", frenzy:"全盤3倍狂暴",
      ovTitle:"差一點！", ovSub:"50倍黃金槽就在眼前！再來一次？", rev:"復活加倍", again:"再來一局",
      bailout:"免費救濟 +100", near:"差一點！", win:"贏得", gamble:"翻倍階梯", take:"收下", risk:"翻倍",
      confirm:"再點一次確認重置", streak:"連勝", milestone:"里程碑達成！", ladder:"階梯", cashout:"收下" },
    en:{ sc:"Coins", wave:"Bet", best:"Best", rst:"Reset", bet:"Bet", drop:"Tap to drop orb",
      tenfold:"Tenfold Rush", widen:"Widen 50x", frenzy:"Frenzy 3x",
      ovTitle:"So Close!", ovSub:"The 50x slot was right there! Double your next drop?", rev:"Revive x2", again:"Play Again",
      bailout:"Free +100", near:"Almost!", win:"Won", gamble:"Double Ladder", take:"Take", risk:"Double",
      confirm:"Tap again to reset", streak:"Streak", milestone:"Milestone!", ladder:"Ladder", cashout:"Cash Out" },
    ko:{ sc:"코인", wave:"베팅", best:"최고", rst:"리셋", bet:"베팅", drop:"탭하여 구슬 드롭",
      tenfold:"10배 러시", widen:"50배 확장", frenzy:"3배 프렌지",
      ovTitle:"아깝다!", ovSub:"50배 슬롯이 바로 앞에! 다음 드롭 두 배?", rev:"부활 x2", again:"다시 하기",
      bailout:"무료 +100", near:"아깝다!", win:"획득", gamble:"더블 래더", take:"받기", risk:"더블",
      confirm:"한 번 더 탭하여 리셋", streak:"연승", milestone:"마일스톤!", ladder:"래더", cashout:"캐시아웃" },
    hi:{ sc:"सिक्के", wave:"दांव", best:"सर्वश्रेष्ठ", rst:"रीसेट", bet:"दांव", drop:"गोला गिराने के लिए टैप करें",
      tenfold:"टेनफोल्ड रश", widen:"50x चौड़ा", frenzy:"फ्रेंजी 3x",
      ovTitle:"बहुत करीब!", ovSub:"50x स्लॉट बिल्कुल सामने था! अगला ड्रॉप दोगुना?", rev:"रिवाइव x2", again:"फिर खेलें",
      bailout:"मुफ्त +100", near:"लगभग!", win:"जीता", gamble:"डबल लैडर", take:"लें", risk:"डबल",
      confirm:"रीसेट के लिए फिर टैप करें", streak:"स्ट्रीक", milestone:"माइलस्टोन!", ladder:"लैडर", cashout:"कैश आउट" }
  };
  function T(k){ return (L[LANG] && L[LANG][k]) || L.en[k]; }

  var S = { bankroll:1000, lifetimeWins:0, totalDrops:0, highScore:0,
    ownedPowerups:{tenfold:0,widen:0,frenzy:0}, lastSave:0, lastBailout:0,
    betIdx:0, streak:0, lastDay:0, dayStreak:0, milestones:{} };
  var bets = [10,50,100,500], betIdx = 0;
  var pegs = [], slots = [], orbs = [], parts = [], pops = [], toasts = [], stars = [];
  var shake = 0, hitstop = 0, t = 0, last = 0, over = false;
  var widenLeft = 0, frenzyLeft = 0, tenfoldNext = false;
  var ladder = null; // {step, stake, timer, maxStep}
  var nearMissPeg = null, nearMissT = 0;
  var resetArmed = false, resetTimer = 0;
  var baseMults = [15,5,2,1,0.5,1,2,5,15];
  var SLOTN = 9, ROWS = 11;

  function layout(){
    var r = cv.getBoundingClientRect();
    W = Math.max(200, r.width || 360); H = Math.max(300, r.height || 500);
    cv.width = Math.floor(W*dpr); cv.height = Math.floor(H*dpr);
    ctx.setTransform(dpr,0,0,dpr,0,0);
    buildBoard(); buildStars();
  }
  function buildStars(){
    stars = [];
    for (var i=0;i<40;i++) stars.push({x:Math.random()*W, y:Math.random()*H, z:0.3+Math.random()*0.7, ph:Math.random()*6.28});
  }
  function buildBoard(){
    pegs = []; slots = [];
    var topY = H*0.16, botY = H*0.80, gapY = (botY-topY)/ROWS;
    var pegR = Math.max(3, Math.min(W,H)*0.011);
    for (var row=0; row<ROWS; row++){
      var n = row+3, y = topY + row*gapY;
      var span = W*0.86, x0 = (W-span)/2, step = span/(n-1);
      for (var i=0;i<n;i++) pegs.push({x:x0+i*step, y:y, r:pegR, glow:0, shimmer:Math.random()*6.28});
    }
    var sw = W*0.94/SLOTN, sx0 = (W-W*0.94)/2, sy = H*0.86, sh = H*0.10;
    for (var s=0;s<SLOTN;s++) slots.push({x:sx0+s*sw, y:sy, w:sw, h:sh, glow:0, pulse:0, phase:Math.random()*6.28});
  }
  function slotMult(i){
    var m = baseMults[i];
    if (widenLeft>0 && (i===0||i===SLOTN-1)) m = 50;
    if (frenzyLeft>0) m *= 3;
    return m;
  }

  function spawnOrb(offset, bet, isGamble){
    orbs.push({ x: W/2 + (offset||0), y: H*0.06, vx:(Math.random()-0.5)*40, vy:20,
      r: Math.max(5, Math.min(W,H)*0.018), trail:[], bet:bet, gamble:!!isGamble, slow:0 });
  }
  function drop(){
    if (over || ladder) return;
    var bet = bets[betIdx];
    if (S.bankroll < bet){ bailoutCheck(); return; }
    S.bankroll -= bet; S.totalDrops++;
    if (tenfoldNext){ for (var i=0;i<10;i++) spawnOrb((i-4.5)*6, bet, false); tenfoldNext=false; }
    else spawnOrb(0, bet, false);
    if (widenLeft>0) widenLeft--;
    if (frenzyLeft>0) frenzyLeft--;
    SDK.sfx.tile(); updateHUD(); persist();
  }
  function bailoutCheck(){
    var now = Date.now();
    if (S.bankroll < 10 && now - S.lastBailout > 4*3600*1000){
      S.bankroll += 100; S.lastBailout = now;
      toast(T("bailout"), "#5affc0"); SDK.sfx.shield(); updateHUD(); persist();
    }
  }
  function toast(txt, color){ toasts.push({txt:txt, color:color||"#ffd54a", life:1.8}); }

  function burst(x,y,color,n){
    for (var i=0;i<n;i++){
      var a = Math.random()*Math.PI*2, sp = 40+Math.random()*160;
      parts.push({x:x,y:y,vx:Math.cos(a)*sp,vy:Math.sin(a)*sp-40,life:1,color:color,r:1+Math.random()*2.5});
    }
  }
  function popup(x,y,txt,color){ pops.push({x:x,y:y,txt:txt,color:color,life:1}); }

  function land(orb, slotIdx){
    var m = slotMult(slotIdx), win = Math.round(orb.bet*m);
    var sl = slots[slotIdx]; sl.glow = 1; sl.pulse = 1;
    var col = m>=15 ? "#ffd54a" : m>=5 ? "#5affc0" : "#8fd0ff";
    burst(sl.x+sl.w/2, sl.y, col, m>=15?40:18);
    popup(sl.x+sl.w/2, sl.y-10, "+"+win, col);
    // near-miss detection
    if (slotIdx===1 || slotIdx===SLOTN-2){
      var edge = slotIdx===1 ? 0 : SLOTN-1;
      if (slotMult(edge)>=15){
        nearMissPeg = {x:slots[edge].x+slots[edge].w/2, y:slots[edge].y-8}; nearMissT = 1.4;
        popup(sl.x+sl.w/2, sl.y-30, T("near"), "#ff8a5a");
        SDK.sfx.heartbeat();
      }
    }
    if (m>=15){ S.bankroll += win; S.lifetimeWins += win; if (win>S.highScore) S.highScore=win;
      SDK.sfx.jackpot(); shake = 14; S.streak++; }
    else if (m>=5){ S.bankroll += win; S.lifetimeWins += win; if (win>S.highScore) S.highScore=win;
      SDK.sfx.combo(3); shake = 6; S.streak++;
      if (!orb.gamble && !ladder && S.bankroll >= orb.bet){
        // start multi-step ladder
        ladder = { step:1, stake:win, timer:6, maxStep:4 };
        S.bankroll -= win;
        popup(sl.x+sl.w/2, sl.y-40, T("ladder"), "#ffe27a");
      }
    }
    else if (m<1){ S.streak = 0; SDK.sfx.heartbeat(); if (!over) showOverlay(); }
    else { S.bankroll += win; S.lifetimeWins += win; S.streak = 0; SDK.sfx.clear(); }
    checkMilestones();
    updateHUD(); persist();
  }
  function checkMilestones(){
    var ms = [10000, 50000, 100000, 500000, 1000000];
    for (var i=0;i<ms.length;i++){
      if (S.lifetimeWins >= ms[i] && !S.milestones["m"+ms[i]]){
        S.milestones["m"+ms[i]] = 1;
        toast(T("milestone")+" "+ms[i], "#ffd54a");
        SDK.sfx.jackpot(); shake = 10;
      }
    }
  }

  function ladderCashout(){
    if (!ladder) return;
    S.bankroll += ladder.stake; toast("+"+ladder.stake, "#5affc0");
    SDK.sfx.clear(); ladder = null; updateHUD(); persist();
  }
  function ladderRisk(){
    if (!ladder) return;
    if (ladder.step >= ladder.maxStep){ ladderCashout(); return; }
    // risk: drop a gamble orb with current stake
    spawnOrb(0, ladder.stake, true);
    ladder.step++; ladder.timer = 6;
    SDK.sfx.powerup(); updateHUD();
  }

  function updateHUD(){
    if (elSc) elSc.textContent = Math.floor(S.bankroll);
    if (elWave) elWave.textContent = bets[betIdx];
    if (elBest) elBest.textContent = S.highScore;
    if (elLblSc) elLblSc.textContent = T("sc");
    if (elLblWave) elLblWave.textContent = T("wave");
    if (elLblBest) elLblBest.textContent = T("best");
    if (btnRst) btnRst.textContent = resetArmed ? T("confirm") : T("rst");
    if (tEls[0]) tEls[0].textContent = T("tenfold") + (tenfoldNext?" ✓":"");
    if (tEls[1]) tEls[1].textContent = T("widen") + (widenLeft>0?" "+widenLeft:"");
    if (tEls[2]) tEls[2].textContent = T("frenzy") + (frenzyLeft>0?" "+frenzyLeft:"");
    SDK.score(Math.floor(S.bankroll), false);
  }
  function persist(){
    S.lastSave = Date.now(); S.betIdx = betIdx;
    SDK.save({ bankroll:S.bankroll, lifetimeWins:S.lifetimeWins, totalDrops:S.totalDrops,
      highScore:S.highScore, ownedPowerups:S.ownedPowerups, lastSave:S.lastSave,
      lastBailout:S.lastBailout, betIdx:S.betIdx, streak:S.streak,
      lastDay:S.lastDay, dayStreak:S.dayStreak, milestones:S.milestones });
  }

  function showOverlay(){
    if (!ov) return;
    ov.hidden = false; over = true;
    if (ovT) ovT.textContent = T("ovTitle");
    if (ovSc) ovSc.textContent = Math.floor(S.bankroll);
    if (ovSub) ovSub.textContent = T("ovSub");
    if (btnRev) btnRev.textContent = T("rev");
    if (btnAgain) btnAgain.textContent = T("again");
    SDK.sfx.gameover();
  }
  function hideOverlay(){ if (ov) ov.hidden = true; over = false; }

  function buy(idx){
    var costs = [15,25,40], ids = ["item1","item2","item3"];
    var names = [
      {zh:"十连黄金狂潮球",hant:"十連黃金狂潮球",en:"Tenfold Golden Rush",ko:"10배 황금 러시",hi:"टेनफोल्ड गोल्डन रश"},
      {zh:"扩大50倍黄金槽",hant:"擴大50倍黃金槽",en:"Widen 50x Slots",ko:"50배 슬롯 확장",hi:"50x स्लॉट चौड़ा करें"},
      {zh:"全盘3倍狂暴倍率",hant:"全盤3倍狂暴倍率",en:"Frenzy 3x Multiplier",ko:"3배 프렌지 멀티플라이어",hi:"फ्रेंजी 3x मल्टीप्लायर"}
    ];
    SDK.buyItem(ids[idx], costs[idx], names[idx]).then(function(ok){
      if (!ok) return;
      if (S.bankroll < costs[idx]){ SDK.sfx.heartbeat(); return; }
      S.bankroll -= costs[idx];
      if (idx===0){ tenfoldNext = true; S.ownedPowerups.tenfold++; toast("10x ORBS READY", "#ffd54a"); }
      else if (idx===1){ widenLeft = 5; S.ownedPowerups.widen++; toast("50x EDGES x5", "#5affc0"); }
      else { frenzyLeft = 5; S.ownedPowerups.frenzy++; toast("FRENZY x3 x5", "#ff8a5a"); }
      SDK.sfx.powerup(); updateHUD(); persist();
    });
  }

  function step(dt){
    if (hitstop>0){ hitstop -= dt; return; }
    var g = 900;
    for (var oi=orbs.length-1; oi>=0; oi--){
      var o = orbs[oi];
      if (o.slow>0){ o.slow -= dt; dt *= 0.35; }
      o.vy += g*dt; o.x += o.vx*dt; o.y += o.vy*dt;
      o.trail.push({x:o.x,y:o.y}); if (o.trail.length>10) o.trail.shift();
      if (o.x < o.r){ o.x = o.r; o.vx = Math.abs(o.vx)*0.7; }
      if (o.x > W-o.r){ o.x = W-o.r; o.vx = -Math.abs(o.vx)*0.7; }
      for (var pi=0; pi<pegs.length; pi++){
        var p = pegs[pi], dx = o.x-p.x, dy = o.y-p.y, d2 = dx*dx+dy*dy, rr = o.r+p.r;
        if (d2 < rr*rr){
          var d = Math.sqrt(d2)||0.01, nx = dx/d, ny = dy/d;
          o.x = p.x + nx*rr; o.y = p.y + ny*rr;
          var dot = o.vx*nx + o.vy*ny;
          o.vx = (o.vx - 2*dot*nx)*0.72 + (Math.random()-0.5)*30;
          o.vy = (o.vy - 2*dot*ny)*0.72;
          p.glow = 1; hitstop = 0.05;
          burst(p.x, p.y, Math.random()<0.5?"#ffd54a":"#5affc0", 4);
          SDK.sfx.tile();
        }
      }
      if (o.y > H*0.84){
        var idx = Math.floor((o.x - (W-W*0.94)/2) / (W*0.94/SLOTN));
        idx = Math.max(0, Math.min(SLOTN-1, idx));
        land(o, idx); orbs.splice(oi,1);
      }
    }
    for (var i=parts.length-1;i>=0;i--){
      var q = parts[i]; q.vy += 400*dt; q.x += q.vx*dt; q.y += q.vy*dt; q.life -= dt*1.6;
      if (q.life<=0) parts.splice(i,1);
    }
    for (var j=pops.length-1;j>=0;j--){ var pp=pops[j]; pp.y -= 40*dt; pp.life -= dt*0.9; if (pp.life<=0) pops.splice(j,1); }
    for (var k=0;k<pegs.length;k++) if (pegs[k].glow>0) pegs[k].glow -= dt*3;
    for (var s=0;s<slots.length;s++){ if (slots[s].glow>0) slots[s].glow -= dt*1.5; if (slots[s].pulse>0) slots[s].pulse -= dt*2; }
    for (var ti=toasts.length-1;ti>=0;ti--){ toasts[ti].life -= dt; if (toasts[ti].life<=0) toasts.splice(ti,1); }
    if (nearMissT>0) nearMissT -= dt;
    if (shake>0) shake = Math.max(0, shake - dt*40);
    if (resetArmed){ resetTimer -= dt; if (resetTimer<=0){ resetArmed = false; updateHUD(); } }
    if (ladder){ ladder.timer -= dt; if (ladder.timer<=0){ ladderCashout(); } }
  }

  function roundRect(x,y,w,h,r){ ctx.beginPath(); ctx.moveTo(x+r,y); ctx.arcTo(x+w,y,x+w,y+h,r); ctx.arcTo(x+w,y+h,x,y+h,r); ctx.arcTo(x,y+h,x,y,r); ctx.arcTo(x,y,x+w,y,r); ctx.closePath(); }

  function drawParallax(){
    var cx = W/2, cy = H*0.4;
    for (var i=0;i<3;i++){
      var rad = W*(0.5+i*0.25) + Math.sin(t*0.3+i)*8;
      var g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
      var a = 0.06 - i*0.014;
      g.addColorStop(0, "rgba(120,80,255,"+a+")");
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI*2); ctx.fill();
    }
    for (var s=0;s<stars.length;s++){
      var st = stars[s];
      var sx = (st.x + t*8*st.z) % W, sy = st.y;
      ctx.globalAlpha = 0.15 + 0.25*Math.sin(t*2+st.ph);
      ctx.fillStyle = "#cfe8ff"; ctx.fillRect(sx, sy, 1.5*st.z+0.5, 1.5*st.z+0.5);
    }
    ctx.globalAlpha = 1;
  }

  function drawPeg(p){
    var gl = p.glow, shim = 0.5 + 0.5*Math.sin(t*2 + p.shimmer);
    // ambient occlusion shadow
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    ctx.beginPath(); ctx.ellipse(p.x+1, p.y+p.r*0.9, p.r*1.1, p.r*0.5, 0, 0, Math.PI*2); ctx.fill();
    // base sphere
    var grd = ctx.createRadialGradient(p.x-p.r*0.5, p.y-p.r*0.5, 0, p.x, p.y, p.r*1.6);
    grd.addColorStop(0, "rgba(255,255,255,"+(0.95+gl*0.05)+")");
    grd.addColorStop(0.45, gl>0.1 ? "rgba(255,220,120,"+(0.75+gl*0.25)+")" : "rgba(150,205,255,"+(0.55+shim*0.25)+")");
    grd.addColorStop(1, "rgba(30,60,120,0.35)");
    ctx.fillStyle = grd;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r*(1+gl*0.6), 0, Math.PI*2); ctx.fill();
    // rim light
    ctx.strokeStyle = "rgba(255,255,255,"+(0.4+gl*0.4)+")"; ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r*(1+gl*0.6), Math.PI*1.1, Math.PI*1.9); ctx.stroke();
    // specular
    ctx.fillStyle = "rgba(255,255,255,"+(0.7+gl*0.3)+")";
    ctx.beginPath(); ctx.arc(p.x-p.r*0.35, p.y-p.r*0.35, p.r*0.32, 0, Math.PI*2); ctx.fill();
  }

  function drawSlot(sl, m){
    var hot = m>=15, mid = m>=5;
    var base = hot ? [255,213,74] : mid ? [90,255,192] : [143,208,255];
    var idle = 0.5 + 0.5*Math.sin(t*2.5 + sl.phase);
    var a = 0.18 + sl.glow*0.5 + sl.pulse*0.3 + (hot?idle*0.18:0);
    // drop shadow
    ctx.fillStyle = "rgba(0,0,0,0.4)";
    roundRect(sl.x+2, sl.y+3, sl.w-2, sl.h, 6); ctx.fill();
    // body gradient
    var g2 = ctx.createLinearGradient(sl.x, sl.y, sl.x, sl.y+sl.h);
    g2.addColorStop(0, "rgba("+base[0]+","+base[1]+","+base[2]+","+(a+0.2)+")");
    g2.addColorStop(0.5, "rgba("+base[0]+","+base[1]+","+base[2]+","+(a*0.7)+")");
    g2.addColorStop(1, "rgba("+base[0]+","+base[1]+","+base[2]+","+(a*0.3)+")");
    ctx.fillStyle = g2;
    roundRect(sl.x+1, sl.y, sl.w-2, sl.h, 6); ctx.fill();
    // inner bevel: light top-left
    ctx.strokeStyle = "rgba(255,255,255,"+(0.35+sl.glow*0.4)+")"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(sl.x+3, sl.y+sl.h-3); ctx.lineTo(sl.x+3, sl.y+3); ctx.lineTo(sl.x+sl.w-3, sl.y+3); ctx.stroke();
    // inner bevel: dark bottom-right
    ctx.strokeStyle = "rgba(0,0,0,0.4)"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(sl.x+sl.w-3, sl.y+3); ctx.lineTo(sl.x+sl.w-3, sl.y+sl.h-3); ctx.lineTo(sl.x+3, sl.y+sl.h-3); ctx.stroke();
    // rim
    ctx.strokeStyle = "rgba("+base[0]+","+base[1]+","+base[2]+","+(0.6+sl.glow*0.4+idle*0.2)+")";
    ctx.lineWidth = 1.5; roundRect(sl.x+1, sl.y, sl.w-2, sl.h, 6); ctx.stroke();
    if (hot){ ctx.save(); ctx.globalAlpha = 0.25+sl.glow*0.4+idle*0.15;
      var beam = ctx.createLinearGradient(sl.x+sl.w/2, sl.y-60, sl.x+sl.w/2, sl.y);
      beam.addColorStop(0,"rgba(255,213,74,0)"); beam.addColorStop(1,"rgba(255,213,74,0.7)");
      ctx.fillStyle = beam; ctx.fillRect(sl.x+sl.w*0.3, sl.y-60, sl.w*0.4, 60); ctx.restore(); }
    ctx.fillStyle = hot ? "#fff3c4" : mid ? "#d6fff0" : "#e6f4ff";
    ctx.font = "bold " + Math.max(9, sl.w*0.34) + "px system-ui,sans-serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText((m%1===0?m:m.toFixed(1))+"x", sl.x+sl.w/2, sl.y+sl.h/2);
  }

  function draw(){
    ctx.clearRect(0,0,W,H);
    drawParallax();
    // frenzy tint
    if (frenzyLeft>0){
      ctx.fillStyle = "rgba(255,90,60,"+(0.06+0.03*Math.sin(t*4))+")";
      ctx.fillRect(0,0,W,H);
    }
    ctx.save();
    if (shake>0) ctx.translate((Math.random()-0.5)*shake, (Math.random()-0.5)*shake);
    for (var i=0;i<pegs.length;i++) drawPeg(pegs[i]);
    for (var s=0;s<slots.length;s++) drawSlot(slots[s], slotMult(s));
    // near-miss peg flash
    if (nearMissT>0 && nearMissPeg){
      ctx.globalAlpha = Math.min(1, nearMissT);
      ctx.strokeStyle = "#ff8a5a"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(nearMissPeg.x, nearMissPeg.y, 14+ (1.4-nearMissT)*20, 0, Math.PI*2); ctx.stroke();
      ctx.globalAlpha = 1;
    }
    // particles
    for (var pi=0;pi<parts.length;pi++){
      var q = parts[pi]; ctx.globalAlpha = Math.max(0,q.life);
      ctx.fillStyle = q.color; ctx.beginPath(); ctx.arc(q.x,q.y,q.r,0,Math.PI*2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    // orbs with additive glow
    ctx.globalCompositeOperation = "lighter";
    for (var oi=0;oi<orbs.length;oi++){
      var o = orbs[oi];
      for (var ti=0;ti<o.trail.length;ti++){
        var tr = o.trail[ti]; ctx.globalAlpha = (ti/o.trail.length)*0.5;
        ctx.fillStyle = o.gamble ? "#ff8a5a" : "#5affc0";
        ctx.beginPath(); ctx.arc(tr.x,tr.y,o.r*(ti/o.trail.length),0,Math.PI*2); ctx.fill();
      }
      ctx.globalAlpha = 1;
      var og = ctx.createRadialGradient(o.x-o.r*0.4,o.y-o.r*0.4,0,o.x,o.y,o.r*1.8);
      og.addColorStop(0,"#ffffff"); og.addColorStop(0.4, o.gamble?"#ffb27a":"#ffe27a"); og.addColorStop(1, o.gamble?"#ff5a3a":"#ff9d3a");
      ctx.fillStyle = og; ctx.beginPath(); ctx.arc(o.x,o.y,o.r,0,Math.PI*2); ctx.fill();
      // rim light on orb
      ctx.strokeStyle = "rgba(255,255,255,0.8)"; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(o.x,o.y,o.r, Math.PI*1.1, Math.PI*1.9); ctx.stroke();
    }
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    // popups
    for (var pj=0;pj<pops.length;pj++){
      var pp = pops[pj]; ctx.globalAlpha = Math.max(0,pp.life);
      ctx.fillStyle = pp.color; ctx.font = "bold 16px system-ui,sans-serif"; ctx.textAlign = "center";
      ctx.fillText(pp.txt, pp.x, pp.y);
    }
    ctx.globalAlpha = 1;
    // toasts
    for (var tj=0;tj<toasts.length;tj++){
      var tt = toasts[tj]; ctx.globalAlpha = Math.min(1, tt.life);
      ctx.fillStyle = "rgba(10,20,40,0.75)"; roundRect(W/2-80, H*0.02, 160, 26, 8); ctx.fill();
      ctx.fillStyle = tt.color; ctx.font = "bold 13px system-ui,sans-serif"; ctx.textAlign = "center";
      ctx.fillText(tt.txt, W/2, H*0.02+17);
    }
    ctx.globalAlpha = 1;
    // ladder UI
    if (ladder){
      var lx = W*0.1, ly = H*0.42, lw = W*0.8, lh = 90;
      ctx.fillStyle = "rgba(10,20,40,0.82)"; roundRect(lx, ly, lw, lh, 12); ctx.fill();
      ctx.strokeStyle = "#ffd54a"; ctx.lineWidth = 2; roundRect(lx, ly, lw, lh, 12); ctx.stroke();
      ctx.fillStyle = "#ffe27a"; ctx.font = "bold 14px system-ui,sans-serif"; ctx.textAlign = "center";
      ctx.fillText(T("ladder")+" "+ladder.step+"/"+ladder.maxStep, W/2, ly+22);
      // almost meter
      var meterW = lw-30, meterX = lx+15, meterY = ly+32;
      ctx.fillStyle = "rgba(255,255,255,0.15)"; roundRect(meterX, meterY, meterW, 8, 4); ctx.fill();
      var fill = Math.min(1, ladder.step/ladder.maxStep);
      var mg = ctx.createLinearGradient(meterX, 0, meterX+meterW, 0);
      mg.addColorStop(0,"#5affc0"); mg.addColorStop(0.6,"#ffd54a"); mg.addColorStop(1,"#ff8a5a");
      ctx.fillStyle = mg; roundRect(meterX, meterY, meterW*fill, 8, 4); ctx.fill();
      // countdown
      ctx.fillStyle = "#ff8a5a"; ctx.font = "bold 12px system-ui,sans-serif";
      ctx.fillText(Math.ceil(ladder.timer)+"s", W/2, ly+56);
      // stake
      ctx.fillStyle = "#5affc0"; ctx.font = "bold 13px system-ui,sans-serif";
      ctx.fillText("["+T("cashout")+"] "+ladder.stake, W/2-45, ly+76);
      ctx.fillStyle = "#ff8a5a";
      ctx.fillText("["+T("risk")+"]", W/2+55, ly+76);
    }
    // hint (repositioned below top pegs)
    if (orbs.length===0 && !over && !ladder){
      ctx.fillStyle = "rgba(255,255,255,"+(0.4+0.3*Math.sin(t*3))+")";
      ctx.font = "bold 13px system-ui,sans-serif"; ctx.textAlign = "center";
      ctx.fillText(T("drop"), W/2, H*0.11);
    }
    ctx.restore();
  }

  function loop(now){
    var dt = Math.min(0.05, (now-last)/1000 || 0.016); last = now; t += dt;
    step(dt); draw(); requestAnimationFrame(loop);
  }

  function applyLang(lang){
    LANG = L[lang] ? lang : "en";
    updateHUD();
    if (over) showOverlay();
  }

  function onPointer(e){
    if (e && e.preventDefault) e.preventDefault();
    if (ladder){
      var rect = cv.getBoundingClientRect();
      var mx = (e.clientX||0) - rect.left;
      if (mx < W/2) ladderCashout(); else ladderRisk();
      return;
    }
    if (over) return;
    drop();
  }

  cv.addEventListener("pointerdown", onPointer);
  window.addEventListener("keydown", function(e){
    if (ladder){
      if (e.code==="KeyA" || e.code==="ArrowLeft"){ ladderCashout(); return; }
      if (e.code==="KeyD" || e.code==="ArrowRight"){ ladderRisk(); return; }
    }
    if (e.code==="Space" || e.code==="Enter"){ e.preventDefault(); drop(); }
    else if (e.code==="ArrowLeft"){ betIdx = (betIdx+3)%4; updateHUD(); persist(); }
    else if (e.code==="ArrowRight"){ betIdx = (betIdx+1)%4; updateHUD(); persist(); }
    else if (e.code==="Digit1") buy(0);
    else if (e.code==="Digit2") buy(1);
    else if (e.code==="Digit3") buy(2);
  });
  if (btnRst) btnRst.addEventListener("click", function(){
    if (!resetArmed){ resetArmed = true; resetTimer = 3; updateHUD(); return; }
    resetArmed = false;
    S.bankroll = 1000; S.highScore = 0; widenLeft = 0; frenzyLeft = 0; tenfoldNext = false;
    ladder = null; orbs = []; hideOverlay(); updateHUD(); persist(); SDK.sfx.clear();
  });
  if (btnAgain) btnAgain.addEventListener("click", function(){ hideOverlay(); bailoutCheck(); });
  if (btnRev) btnRev.addEventListener("click", function(){
    SDK.buyItem("item1", 13, {zh:"十连黄金狂潮球",hant:"十連黃金狂潮球",en:"Tenfold Golden Rush",ko:"10배 황금 러시",hi:"टेनफोल्ड गोल्डन रश"}).then(function(ok){
      if (ok){ tenfoldNext = true; S.ownedPowerups.tenfold++; SDK.sfx.powerup(); }
      hideOverlay(); updateHUD(); persist();
    });
  });
  for (var bi=0; bi<3; bi++){ (function(idx){ if (itEls[idx]) itEls[idx].addEventListener("click", function(){buy(idx); }); })(bi); }

  SDK.onLang(applyLang);
  SDK.onSave(function(data){
    if (!data) return;
    if (typeof data.bankroll==="number") S.bankroll = data.bankroll;
    if (typeof data.lifetimeWins==="number") S.lifetimeWins = data.lifetimeWins;
    if (typeof data.totalDrops==="number") S.totalDrops = data.totalDrops;
    if (typeof data.highScore==="number") S.highScore = data.highScore;
    if (typeof data.lastBailout==="number") S.lastBailout = data.lastBailout;
    if (typeof data.betIdx==="number"){ betIdx = Math.max(0, Math.min(3, data.betIdx)); }
    if (typeof data.streak==="number") S.streak = data.streak;
    if (typeof data.dayStreak==="number") S.dayStreak = data.dayStreak;
    if (typeof data.lastDay==="number") S.lastDay = data.lastDay;
    if (data.ownedPowerups) S.ownedPowerups = data.ownedPowerups;
    if (data.milestones) S.milestones = data.milestones;
    updateHUD();
  });
  SDK.ready({ slug: SLUG });

  window.addEventListener("resize", layout);
  layout(); updateHUD(); requestAnimationFrame(loop);
})();
