(function () {
  "use strict";
  var SDK = window.AIL_GAME || {
    onLang: function(){}, onSave: function(){}, save: function(){}, ready: function(){},
    score: function(){}, buyItem: function(){ return Promise.resolve(false); },
    sfx: { tile:function(){}, combo:function(){}, jackpot:function(){}, heartbeat:function(){},
      shield:function(){}, boom:function(){}, powerup:function(){}, clear:function(){}, gameover:function(){} }
  };
  var SLUG = "rocket-crash-100x";
  var L = "en";
  var TXT = {
    zh:{cash:"落袋",launch:"发射",bet:"赌注",bal:"余额",next:"目标",shield:"护盾",boost:"推进",dbl:"翻倍",boom:"爆炸！",won:"落袋成功",lost:"火箭爆炸",rev:"购买护盾救援",again:"再来一局",sub:"护盾保命并自动落袋",best:"最高",auto:"自动落袋",streak:"连胜",level:"等级",milestone:"里程碑"},
    hant:{cash:"落袋",launch:"發射",bet:"賭注",bal:"餘額",next:"目標",shield:"護盾",boost:"推進",dbl:"翻倍",boom:"爆炸！",won:"落袋成功",lost:"火箭爆炸",rev:"購買護盾救援",again:"再來一局",sub:"護盾保命並自動落袋",best:"最高",auto:"自動落袋",streak:"連勝",level:"等級",milestone:"里程碑"},
    en:{cash:"CASH OUT",launch:"LAUNCH",bet:"BET",bal:"BALANCE",next:"NEXT",shield:"Shield",boost:"Boost",dbl:"Double",boom:"EXPLODED!",won:"CASHED OUT",lost:"ROCKET BLEW UP",rev:"Buy Shield Rescue",again:"PLAY AGAIN",sub:"Shield saves your bet & auto-cashes",best:"BEST",auto:"AUTO",streak:"STREAK",level:"LV",milestone:"MILESTONE"},
    ko:{cash:"현금화",launch:"발사",bet:"베팅",bal:"잔액",next:"목표",shield:"보호막",boost:"부스터",dbl:"더블",boom:"폭발!",won:"현금화 성공",lost:"로켓 폭발",rev:"보호막 구매",again:"다시 하기",sub:"보호막이 베팅을 지키고 자동 현금화",best:"최고",auto:"자동",streak:"연승",level:"레벨",milestone:"마일스톤"},
    hi:{cash:"कैश आउट",launch:"लॉन्च",bet:"बेट",bal:"बैलेंस",next:"लक्ष्य",shield:"शील्ड",boost:"बूस्ट",dbl:"डबल",boom:"धमाका!",won:"कैश आउट",lost:"रॉकेट फट गया",rev:"शील्ड खरीदें",again:"फिर खेलें",sub:"शील्ड बेट बचाती है और ऑटो कैश",best:"सर्वश्रेष्ठ",auto:"ऑटो",streak:"स्ट्रीक",level:"लेवल",milestone:"माइलस्टोन"}
  };
  var ITEM_NAMES = {
    booster:{zh:"推进器",hant:"推進器",en:"Booster",ko:"부스터",hi:"बूस्टर"},
    doubler:{zh:"翻倍器",hant:"翻倍器",en:"Doubler",ko:"더블러",hi:"डबलर"},
    shield:{zh:"逃生护盾",hant:"逃生護盾",en:"Escape Shield",ko:"탈출 보호막",hi:"एस्केप शील्ड"}
  };
  var ITEM_COST = { booster:15, doubler:25, shield:40 };
  var MILESTONES = [2,5,10,25,50,100];
  var SKINS = ["#ffd54a","#4ff0ff","#ff6ec7","#7dff8a","#ff9a3d","#c77dff"];

  var P = { bankroll:100, totalWins:0, totalLosses:0, highestMultiplier:1, bestScore:0,
    shieldCount:0, boosterCount:0, doubleCount:0, streak:0, bestStreak:0, level:1, xp:0,
    unlocked:0, skin:0, autoTarget:0 };
  var state = { phase:"idle", mult:1, t:0, crashAt:0, bet:10, shake:0, flash:0,
    particles:[], pops:[], trail:[], rocketY:0, rocketX:0, angle:0, shieldActive:false,
    boostNext:false, dblNext:false, lastWin:0, nearMiss:0, stars:[], speed:0, confetti:[] };

  var cv, ctx, W=360, H=500, dpr=1, last=0, running=false, bgImg=null, bgReady=false;
  var el = {};

  function $(id){ return document.getElementById(id); }
  function clamp(v,a,b){ return v<a?a:v>b?b:v; }
  function rnd(a,b){ return a+Math.random()*(b-a); }

  function applyLang(l){
    L = TXT[l] ? l : "en";
    var t = TXT[L];
    if(el.lblSc) el.lblSc.textContent = t.bal;
    if(el.lblWave) el.lblWave.textContent = t.next;
    if(el.lblBest) el.lblBest.textContent = t.best;
    if(el.t0) el.t0.textContent = t.boost;
    if(el.t1) el.t1.textContent = t.dbl;
    if(el.t2) el.t2.textContent = t.shield;
    if(el.ovT) el.ovT.textContent = t.lost;
    if(el.btnRev) el.btnRev.textContent = t.rev;
    if(el.btnAgain) el.btnAgain.textContent = t.again;
    if(el.ovSub) el.ovSub.textContent = t.sub;
    updateHUD();
  }

  function updateHUD(){
    if(el.valSc) el.valSc.textContent = Math.floor(P.bankroll);
    if(el.valWave) el.valWave.textContent = state.phase==="flying" ? state.mult.toFixed(2)+"x" : (state.boostNext?"2.00x":"1.00x");
    if(el.valBest) el.valBest.textContent = P.highestMultiplier.toFixed(2)+"x";
  }

  function persist(){ SDK.save(P); }

  function resize(){
    var r = cv.getBoundingClientRect();
    W = Math.floor(r.width || 360); H = Math.floor(r.height || 500);
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = W*dpr; cv.height = H*dpr;
    ctx.setTransform(dpr,0,0,dpr,0,0);
    if(!state.stars.length){
      for(var i=0;i<70;i++) state.stars.push({x:Math.random()*W,y:Math.random()*H,z:rnd(0.3,1),s:rnd(0.6,2)});
    }
  }

  function addXp(n){
    P.xp += n;
    var need = P.level*100;
    while(P.xp >= need){ P.xp -= need; P.level++; need = P.level*100; }
  }

  function startRound(){
    if(state.phase==="flying") return;
    if(P.bankroll < state.bet){ state.bet = Math.max(1, Math.floor(P.bankroll)); }
    if(P.bankroll <= 0){ P.bankroll = 20; }
    state.phase = "flying"; state.t = 0;
    state.mult = state.boostNext ? 2 : 1;
    state.boostNext = false;
    state.shieldActive = P.shieldCount > 0;
    if(state.shieldActive){ P.shieldCount--; persist(); }
    var early = Math.random() < 0.15;
    state.crashAt = early ? rnd(1.2, 3.5) : rnd(5, 30);
    state.rocketY = H*0.82; state.rocketX = W*0.5; state.angle = -Math.PI/2;
    state.trail.length = 0; state.particles.length = 0; state.nearMiss = 0;
    SDK.sfx.powerup();
    updateHUD();
  }

  function cashOut(){
    if(state.phase!=="flying") return;
    var win = Math.floor(state.bet * state.mult);
    P.bankroll += win; P.totalWins++;
    P.streak++; if(P.streak > P.bestStreak) P.bestStreak = P.streak;
    state.lastWin = win;
    if(state.mult > P.highestMultiplier){
      P.highestMultiplier = state.mult;
      var idx = 0; for(var m=0;m<MILESTONES.length;m++){ if(state.mult>=MILESTONES[m]) idx=m+1; }
      if(idx > P.unlocked){ P.unlocked = idx; P.skin = Math.min(SKINS.length-1, idx); }
    }
    var sc = Math.floor(state.mult*100);
    if(sc > P.bestScore){ P.bestScore = sc; SDK.score(sc, false); }
    addXp(Math.floor(state.mult*10));
    persist();
    state.phase = "cashed"; state.flash = 1; state.shake = 8;
    for(var i=0;i<26;i++) spawnParticle(state.rocketX, state.rocketY, true);
    addPop(state.rocketX, state.rocketY-30, "+"+win, "#ffd54a");
    if(state.mult>=10) for(var c=0;c<40;c++) spawnConfetti();
    SDK.sfx.jackpot(); SDK.sfx.combo(Math.min(8, Math.floor(state.mult)));
    updateHUD();
    setTimeout(function(){ if(state.phase==="cashed") state.phase="idle"; }, 900);
  }

  function explode(){
    state.phase = "boom"; state.shake = 22; state.flash = 1;
    for(var i=0;i<50;i++) spawnParticle(state.rocketX, state.rocketY, false);
    SDK.sfx.boom();
    if(state.shieldActive){
      state.shieldActive = false;
      var win = Math.floor(state.bet * state.mult);
      P.bankroll += win; P.totalWins++;
      P.streak++; if(P.streak > P.bestStreak) P.bestStreak = P.streak;
      if(state.mult > P.highestMultiplier) P.highestMultiplier = state.mult;
      addXp(Math.floor(state.mult*8));
      persist();
      addPop(state.rocketX, state.rocketY-40, "+"+win+" SHIELD", "#4ff0ff");
      SDK.sfx.shield(); updateHUD();
      setTimeout(function(){ state.phase="idle"; }, 1100);
    } else {
      P.bankroll -= state.bet; P.totalLosses++; P.streak = 0;
      if(P.bankroll < 0) P.bankroll = 0;
      persist(); SDK.sfx.gameover();
      showOverlay();
    }
  }

  function showOverlay(){
    if(el.ov) el.ov.hidden = false;
    if(el.ovSc) el.ovSc.textContent = Math.floor(P.bankroll);
    if(el.ovT) el.ovT.textContent = TXT[L].lost;
  }
  function hideOverlay(){ if(el.ov) el.ov.hidden = true; }

  function spawnParticle(x,y,good){
    var a = Math.random()*Math.PI*2, sp = rnd(1,6);
    state.particles.push({x:x,y:y,vx:Math.cos(a)*sp,vy:Math.sin(a)*sp-1,life:1,
      col: good ? (Math.random()<0.5?"#ffd54a":"#4ff0ff") : (Math.random()<0.5?"#ff7a3d":"#ff3d6e"),
      r: rnd(2,5)});
  }
  function spawnConfetti(){
    state.confetti.push({x:rnd(0,W),y:-10,vx:rnd(-1,1),vy:rnd(1,3),rot:rnd(0,6),vr:rnd(-0.2,0.2),
      col:SKINS[Math.floor(Math.random()*SKINS.length)],life:1});
  }
  function addPop(x,y,txt,col){ state.pops.push({x:x,y:y,txt:txt,col:col,life:1}); }

  function drawRocket(x,y,ang,scale){
    var skin = SKINS[P.skin] || "#ffd54a";
    ctx.save(); ctx.translate(x,y); ctx.rotate(ang+Math.PI/2); ctx.scale(scale,scale);
    // exhaust plume
    var plume = 18 + Math.sin(state.t*40)*6 + state.speed*10;
    var pg = ctx.createLinearGradient(0,16,0,16+plume);
    pg.addColorStop(0,"rgba(255,255,255,0.95)"); pg.addColorStop(0.4,"rgba(255,213,74,0.8)"); pg.addColorStop(1,"rgba(255,120,40,0)");
    ctx.fillStyle=pg;
    ctx.beginPath(); ctx.moveTo(-7,16); ctx.lineTo(0,16+plume); ctx.lineTo(7,16); ctx.fill();
    // body bevel
    ctx.shadowColor=skin; ctx.shadowBlur=20;
    var g = ctx.createLinearGradient(-14,0,14,0);
    g.addColorStop(0,"#5a4410"); g.addColorStop(0.25,skin); g.addColorStop(0.5,"#fff6c8"); g.addColorStop(0.75,skin); g.addColorStop(1,"#5a4410");
    ctx.fillStyle=g;
    ctx.beginPath(); ctx.moveTo(0,-28); ctx.quadraticCurveTo(15,-6,13,16); ctx.lineTo(-13,16); ctx.quadraticCurveTo(-15,-6,0,-28); ctx.fill();
    ctx.shadowBlur=0;
    // specular
    ctx.fillStyle="rgba(255,255,255,0.55)";
    ctx.beginPath(); ctx.ellipse(-4,-8,3,10,-0.2,0,Math.PI*2); ctx.fill();
    // window
    ctx.fillStyle="#4ff0ff"; ctx.beginPath(); ctx.arc(0,-6,5,0,Math.PI*2); ctx.fill();
    ctx.fillStyle="rgba(255,255,255,0.9)"; ctx.beginPath(); ctx.arc(-1.5,-7.5,2,0,Math.PI*2); ctx.fill();
    // fins
    ctx.fillStyle=skin;
    ctx.beginPath(); ctx.moveTo(-13,10); ctx.lineTo(-20,20); ctx.lineTo(-10,18); ctx.fill();
    ctx.beginPath(); ctx.moveTo(13,10); ctx.lineTo(20,20); ctx.lineTo(10,18); ctx.fill();
    ctx.restore();
  }

  function draw(){
    ctx.clearRect(0,0,W,H);
    if(bgReady){ ctx.globalAlpha=0.55; ctx.drawImage(bgImg,0,0,W,H); ctx.globalAlpha=1; }
    var sh = state.shake;
    if(sh>0){ ctx.save(); ctx.translate(rnd(-sh,sh),rnd(-sh,sh)); }

    // starfield parallax
    var spd = state.phase==="flying" ? 1+state.mult*0.4 : 0.4;
    for(var s=0;s<state.stars.length;s++){
      var st = state.stars[s];
      st.y += st.z*spd*2;
      if(st.y>H){ st.y=-2; st.x=Math.random()*W; }
      ctx.globalAlpha = 0.3+st.z*0.7;
      ctx.fillStyle="#cfefff";
      ctx.fillRect(st.x, st.y, st.s, st.s*2);
    }
    ctx.globalAlpha=1;

    // altitude grid
    if(state.phase==="flying"){
      ctx.strokeStyle="rgba(79,240,255,0.12)"; ctx.lineWidth=1;
      for(var g=0;g<8;g++){
        var gy = ((state.t*80 + g*70) % H);
        ctx.beginPath(); ctx.moveTo(0,gy); ctx.lineTo(W,gy); ctx.stroke();
      }
    }

    // speed lines
    if(state.phase==="flying" && state.mult>1.5){
      var n = Math.min(20, Math.floor(state.mult*2));
      ctx.strokeStyle="rgba(255,213,74,"+Math.min(0.5,state.mult*0.03)+")";
      for(var l=0;l<n;l++){
        var lx = (l*97 + state.t*300)%W, ly = (l*53)%H;
        ctx.beginPath(); ctx.moveTo(lx,ly); ctx.lineTo(lx,ly+30+state.mult*4); ctx.stroke();
      }
    }

    // trail
    for(var i=0;i<state.trail.length;i++){
      var p = state.trail[i], a = i/state.trail.length;
      ctx.globalAlpha = a*0.7;
      var tg = ctx.createRadialGradient(p.x,p.y,0,p.x,p.y,10+a*14);
      tg.addColorStop(0,"rgba(255,240,180,0.9)"); tg.addColorStop(0.5,"rgba(255,180,60,0.5)"); tg.addColorStop(1,"rgba(255,120,40,0)");
      ctx.fillStyle=tg; ctx.beginPath(); ctx.arc(p.x,p.y,10+a*14,0,Math.PI*2); ctx.fill();
    }
    ctx.globalAlpha=1;

    // particles
    for(var j=state.particles.length-1;j>=0;j--){
      var q = state.particles[j];
      q.x+=q.vx; q.y+=q.vy; q.vy+=0.12; q.life-=0.02;
      if(q.life<=0){ state.particles.splice(j,1); continue; }
      ctx.globalAlpha = q.life;
      ctx.fillStyle = q.col; ctx.shadowColor=q.col; ctx.shadowBlur=10;
      ctx.beginPath(); ctx.arc(q.x,q.y,q.r*q.life,0,Math.PI*2); ctx.fill();
      ctx.shadowBlur=0;
    }
    ctx.globalAlpha=1;

    // confetti
    for(var c=state.confetti.length-1;c>=0;c--){
      var cf = state.confetti[c];
      cf.x+=cf.vx; cf.y+=cf.vy; cf.rot+=cf.vr; cf.life-=0.006;
      if(cf.life<=0 || cf.y>H+20){ state.confetti.splice(c,1); continue; }
      ctx.save(); ctx.translate(cf.x,cf.y); ctx.rotate(cf.rot);
      ctx.globalAlpha=cf.life; ctx.fillStyle=cf.col;
      ctx.fillRect(-3,-5,6,10); ctx.restore();
    }
    ctx.globalAlpha=1;

    // rocket
    if(state.phase==="flying" || state.phase==="cashed"){
      drawRocket(state.rocketX, state.rocketY, state.angle, 1);
    }

    // multiplier text
    if(state.phase==="flying"){
      ctx.save();
      ctx.textAlign="center"; ctx.font="bold 46px system-ui,sans-serif";
      ctx.shadowColor="rgba(79,240,255,0.9)"; ctx.shadowBlur=22;
      var mg = ctx.createLinearGradient(0,H*0.15-30,0,H*0.15+20);
      mg.addColorStop(0,"#fff6c8"); mg.addColorStop(0.5,"#ffd54a"); mg.addColorStop(1,"#ff9a3d");
      ctx.fillStyle=mg;
      ctx.fillText(state.mult.toFixed(2)+"x", W/2, H*0.18);
      // potential win
      ctx.font="bold 16px system-ui,sans-serif"; ctx.fillStyle="#4ff0ff"; ctx.shadowBlur=10;
      ctx.fillText("+"+Math.floor(state.bet*state.mult), W/2, H*0.18+24);
      ctx.restore();
    }

    // pops
    for(var k=state.pops.length-1;k>=0;k--){
      var pp = state.pops[k]; pp.y-=0.9; pp.life-=0.014;
      if(pp.life<=0){ state.pops.splice(k,1); continue; }
      ctx.globalAlpha = pp.life; ctx.textAlign="center";
      ctx.font="bold 22px system-ui,sans-serif";
      ctx.fillStyle=pp.col; ctx.shadowColor=pp.col; ctx.shadowBlur=14;
      ctx.fillText(pp.txt, pp.x, pp.y); ctx.shadowBlur=0;
    }
    ctx.globalAlpha=1;

    if(sh>0) ctx.restore();

    // vignette
    var vg = ctx.createRadialGradient(W/2,H/2,H*0.3,W/2,H/2,H*0.75);
    vg.addColorStop(0,"rgba(0,0,0,0)"); vg.addColorStop(1,"rgba(0,0,0,0.45)");
    ctx.fillStyle=vg; ctx.fillRect(0,0,W,H);

    if(state.flash>0){
      ctx.fillStyle="rgba(255,255,255,"+(state.flash*0.35)+")";
      ctx.fillRect(0,0,W,H);
    }
  }

  function loop(ts){
    if(!running) return;
    var dt = Math.min(0.05, (ts-last)/1000 || 0.016); last = ts;
    if(state.phase==="flying"){
      state.t += dt;
      var rate = state.dblNext ? 2 : 1;
      var boost = state.boostNext ? 0.5 : 0;
      state.mult = Math.min(100, Math.pow(1.05, state.t*rate*3.2) + boost*state.t);
      var prog = clamp(state.t/state.crashAt,0,1);
      state.rocketY = H*0.82 - prog*H*0.62;
      state.rocketX = W*0.5 + Math.sin(state.t*3)*W*0.12;
      state.angle = -Math.PI/2 + Math.sin(state.t*3)*0.25;
      state.speed = state.mult*0.1;
      state.trail.push({x:state.rocketX,y:state.rocketY+18});
      if(state.trail.length>26) state.trail.shift();
      if(Math.random()<0.6) spawnParticle(state.rocketX, state.rocketY+20, true);
      // near-miss wobble
      if(state.t > state.crashAt-0.6 && state.t < state.crashAt){
        state.nearMiss = 1;
        state.rocketX += rnd(-4,4);
        if(Math.random()<0.5) spawnParticle(state.rocketX, state.rocketY, false);
      }
      if(state.t >= state.crashAt){ explode(); }
      updateHUD();
    } else {
      state.trail.length = 0;
    }
    state.shake *= 0.88; if(state.shake<0.2) state.shake=0;
    state.flash *= 0.9; if(state.flash<0.02) state.flash=0;
    draw();
    requestAnimationFrame(loop);
  }

  function buy(id){
    var cost = ITEM_COST[id];
    var names = ITEM_NAMES[id];
    SDK.buyItem(id, cost, names).then(function(ok){
      if(!ok) return;
      if(id==="booster"){ P.boosterCount++; state.boostNext=true; }
      else if(id==="doubler"){ P.doubleCount++; state.dblNext=true; }
      else if(id==="shield"){ P.shieldCount++; }
      persist(); SDK.sfx.powerup(); updateHUD();
    });
  }

  function init(){
    cv = $("cv"); if(!cv) return; ctx = cv.getContext("2d");
    el.lblSc=$("lbl-sc"); el.valSc=$("val-sc"); el.lblWave=$("lbl-wave"); el.valWave=$("val-wave");
    el.lblBest=$("lbl-best"); el.valBest=$("val-best"); el.btnRst=$("btn-rst");
    el.t0=$("t-0"); el.t1=$("t-1"); el.t2=$("t-2");
    el.ov=$("ov"); el.ovT=$("ov-t"); el.ovSc=$("ov-sc"); el.ovSub=$("ov-sub");
    el.btnRev=$("btn-rev"); el.btnAgain=$("btn-again");

    bgImg = new Image();
    bgImg.onload = function(){ bgReady = true; };
    bgImg.src = "bg.jpg";

    resize(); window.addEventListener("resize", resize);

    SDK.onSave(function(saved){
      if(saved && typeof saved==="object"){
        for(var k in P){ if(typeof saved[k]==="number") P[k]=saved[k]; }
      }
    });
    SDK.onLang(applyLang);
    SDK.ready({ slug: SLUG });

    cv.addEventListener("pointerdown", function(e){
      e.preventDefault();
      if(state.phase==="flying") cashOut();
      else if(state.phase==="idle") startRound();
    });
    window.addEventListener("keydown", function(e){
      if(e.code==="Space" || e.key===" "){
        e.preventDefault();
        if(state.phase==="flying") cashOut();
        else if(state.phase==="idle") startRound();
      }
    });

    var it0=$("it-0"), it1=$("it-1"), it2=$("it-2");
    if(it0) it0.addEventListener("click", function(){ buy("booster"); });
    if(it1) it1.addEventListener("click", function(){ buy("doubler"); });
    if(it2) it2.addEventListener("click", function(){ buy("shield"); });
    if(el.btnRev) el.btnRev.addEventListener("click", function(){
      SDK.buyItem("shield", 40, ITEM_NAMES.shield).then(function(ok){
        if(ok){ P.shieldCount++; persist(); hideOverlay(); state.phase="idle"; SDK.sfx.shield(); updateHUD(); }
      });
    });
    if(el.btnAgain) el.btnAgain.addEventListener("click", function(){
      hideOverlay(); state.phase="idle"; if(P.bankroll<=0) P.bankroll=20; updateHUD();
    });
    if(el.btnRst) el.btnRst.addEventListener("click", function(){
      P.bankroll=100; P.totalWins=0; P.totalLosses=0; P.highestMultiplier=1; P.bestScore=0;
      P.shieldCount=0; P.boosterCount=0; P.doubleCount=0; P.streak=0; P.bestStreak=0;
      P.level=1; P.xp=0; P.unlocked=0; P.skin=0; P.autoTarget=0;
      state.phase="idle"; state.boostNext=false; state.dblNext=false; hideOverlay(); persist(); updateHUD();
    });

    applyLang("en");
    running = true; last = performance.now();
    requestAnimationFrame(loop);
  }

  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
