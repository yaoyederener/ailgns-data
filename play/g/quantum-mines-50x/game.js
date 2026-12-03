(function () {
  "use strict";
  var SDK = window.AIL_GAME || {
    ready: function () {}, score: function () {}, save: function () {}, onSave: function () {},
    buyItem: function () { return Promise.resolve(false); },
    onLang: function (fn) { fn("zh"); },
    sfx: { click: function () {}, tile: function () {}, drop: function () {}, pop: function () {}, combo: function () {}, clear: function () {}, jackpot: function () {}, powerup: function () {}, shield: function () {}, heartbeat: function () {}, boom: function () {}, gameover: function () {} }
  };

  var I18N = {
    zh: {
      vault: "永久金库总分", mult: "本局实时倍率", strk: "连胜 / 最高倍",
      r3: "💎 3雷 · 稳健", r5: "⚡ 5雷 · 高倍", r8: "🔥 8雷 · 50×狂暴",
      idleCash: "💎 点击任意量子格翻钻石 · 越翻倍率越高！",
      cashFmt: function (pts, m) { return "💎 立即落袋 +" + pts.toLocaleString() + " 分（" + m.toFixed(2) + "×）"; },
      scan: "📡 透视 2 钻石", x2: "⚡ 本局倍率 ×2", shld: "🛡️ 免爆护盾",
      ovB: "💥 触雷警报！", ovH: "高倍战果命悬一线！",
      ovS: function (m, pts) { return "你刚累计到 " + m.toFixed(2) + "×（价值 +" + pts.toLocaleString() + " 分）！激活免爆护盾直接抹除这颗雷、保住全部战果继续冲 50×！"; },
      rev: "🛡️ 免爆护盾保住战果 (40 🪙)", again: "再来一局",
      shieldOn: "🛡️ 量子护盾已激活（自动免疫下一次踩雷）",
      nextHint: function (m) { return "下一颗安全钻石 → " + m.toFixed(2) + "×"; }
    },
    hant: {
      vault: "永久金庫總分", mult: "本局即時倍率", strk: "連勝 / 最高倍",
      r3: "💎 3雷 · 穩健", r5: "⚡ 5雷 · 高倍", r8: "🔥 8雷 · 50×狂暴",
      idleCash: "💎 點擊任意量子格翻鑽石 · 越翻倍率越高！",
      cashFmt: function (pts, m) { return "💎 立即落袋 +" + pts.toLocaleString() + " 分（" + m.toFixed(2) + "×）"; },
      scan: "📡 透視 2 鑽石", x2: "⚡ 本局倍率 ×2", shld: "🛡️ 免爆護盾",
      ovB: "💥 觸雷警報！", ovH: "高倍戰果命懸一線！",
      ovS: function (m, pts) { return "你剛累計到 " + m.toFixed(2) + "×（+" + pts.toLocaleString() + " 分）！啟動免爆護盾直接抹除這顆雷、保住全部倍率繼續衝 50×！"; },
      rev: "🛡️ 免爆護盾保住戰果 (40 🪙)", again: "再來一局",
      shieldOn: "🛡️ 量子護盾已啟動（自動免疫下次踩雷）",
      nextHint: function (m) { return "下一顆安全鑽石 → " + m.toFixed(2) + "×"; }
    },
    en: {
      vault: "VAULT SCORE", mult: "LIVE MULT", strk: "STREAK / BEST",
      r3: "💎 3 Mines · Safe", r5: "⚡ 5 Mines · High", r8: "🔥 8 Mines · 50×+",
      idleCash: "💎 Tap any vault tile to uncover Diamonds!",
      cashFmt: function (pts, m) { return "💎 CASH OUT +" + pts.toLocaleString() + " PTS (" + m.toFixed(2) + "×)"; },
      scan: "📡 Scan 2 Gems", x2: "⚡ Double Mult ×2", shld: "🛡️ Blast Shield",
      ovB: "💥 QUANTUM MINE HIT!", ovH: "SAVE YOUR MASSIVE MULTIPLIER!",
      ovS: function (m, pts) { return "You built " + m.toFixed(2) + "× (+" + pts.toLocaleString() + " pts)! Activate Blast Shield to erase this mine & keep pushing to 50×!"; },
      rev: "🛡️ Shield Rescue & Keep Mult (40 🪙)", again: "New Round",
      shieldOn: "🛡️ BLAST SHIELD ARMED (Blocks next mine!)",
      nextHint: function (m) { return "Next safe Diamond → " + m.toFixed(2) + "×"; }
    },
    ko: {
      vault: "영구 금고 점수", mult: "실시간 배수", strk: "연승 / 최고배수",
      r3: "💎 3지뢰 · 안정", r5: "⚡ 5지뢰 · 고배수", r8: "🔥 8지뢰 · 50×폭주",
      idleCash: "💎 양자 타일을 눌러 다이아몬드를 찾으세요!",
      cashFmt: function (pts, m) { return "💎 즉시 정산 +" + pts.toLocaleString() + "점 (" + m.toFixed(2) + "×)"; },
      scan: "📡 다이아 2개 투시", x2: "⚡ 현재 배수 ×2", shld: "🛡️ 폭발 방어막",
      ovB: "💥 양자 지뢰 폭발!", ovH: "고배수 보상을 지키세요!",
      ovS: function (m, pts) { return m.toFixed(2) + "× (+" + pts.toLocaleString() + "점)를 쌓았습니다! 방어막으로 지뢰를 제거하고 50×까지 이어가세요!"; },
      rev: "🛡️ 방어막으로 배수 보존 (40 🪙)", again: "새 라운드",
      shieldOn: "🛡️ 양자 방어막 가동 중 (다음 지뢰 자동 방어)",
      nextHint: function (m) { return "다음 다이아 성공 시 → " + m.toFixed(2) + "×"; }
    },
    hi: {
      vault: "स्थायी वॉल्ट स्कोर", mult: "लाइव मल्टीप्लायर", strk: "स्ट्रीक / बेस्ट",
      r3: "💎 3 माइन · सेफ", r5: "⚡ 5 माइन · हाई", r8: "🔥 8 माइन · 50×+",
      idleCash: "💎 हीरे खोजने के लिए किसी भी टाइल पर टैप करें!",
      cashFmt: function (pts, m) { return "💎 कैश आउट +" + pts.toLocaleString() + " (" + m.toFixed(2) + "×)"; },
      scan: "📡 2 हीरे स्कैन", x2: "⚡ मल्टीप्लायर ×2", shld: "🛡️ ब्लास्ट शील्ड",
      ovB: "💥 क्वांटम माइन ब्लास्ट!", ovH: "अपना बड़ा मल्टीप्लायर बचाएं!",
      ovS: function (m, pts) { return "आपने " + m.toFixed(2) + "× (+" + pts.toLocaleString() + " स्कोर) बना लिया था! शील्ड से माइन हटाएं और 50× तक बढ़ें!"; },
      rev: "🛡️ शील्ड से स्कोर बचाएं (40 🪙)", again: "नया राउंड",
      shieldOn: "🛡️ ब्लास्ट शील्ड चालू (अगली माइन से सुरक्षा)",
      nextHint: function (m) { return "अगला सुरक्षित हीरा → " + m.toFixed(2) + "×"; }
    }
  };

  var lang = "zh";
  var cv = document.getElementById("cv");
  var ctx = cv.getContext("2d");
  var W = 380, H = 380, DPR = 1;
  var $ = function (id) { return document.getElementById(id); };

  // Permanent Cloud-Backed Vault Stats!
  var P = { vault: 0, bestMult: 1.0, streak: 0, totalGems: 0 };
  var S = null;

  function multFor(mines, opened, bonusX) {
    if (opened <= 0) return 1.0 * (bonusX || 1);
    var prob = 1;
    for (var i = 0; i < opened; i++) {
      prob *= (25 - mines - i) / (25 - i);
    }
    var m = (0.98 / Math.max(0.0001, prob)) * (bonusX || 1);
    return Math.max(1.12, Math.round(m * 100) / 100);
  }

  function newRound(mines) {
    var m = mines || (S ? S.mines : 5);
    var cells = [];
    for (var i = 0; i < 25; i++) {
      cells.push({ idx: i, mine: false, open: false, safeHint: false, flip: 0, boom: false });
    }
    var placed = 0;
    while (placed < m) {
      var k = Math.floor(Math.random() * 25);
      if (!cells[k].mine) { cells[k].mine = true; placed++; }
    }
    S = {
      time: 0, mines: m, cells: cells, opened: 0,
      bonusX: 1, shield: false,
      over: false, cashed: false, hitIdx: -1,
      shake: 0, scanWave: 0, parts: [], floats: []
    };
    $("ov").hidden = true;
    updateRiskPills();
    syncHud();
  }

  function updateRiskPills() {
    Array.prototype.forEach.call(document.querySelectorAll(".rpill"), function (b) {
      b.classList.toggle("on", Number(b.getAttribute("data-m")) === S.mines);
    });
  }

  function roundPoints() {
    var base = 250 * (1 + Math.min(1.5, P.streak * 0.25));
    return Math.round(base * multFor(S.mines, S.opened, S.bonusX));
  }

  function syncHud() {
    var t = I18N[lang];
    var m = multFor(S.mines, S.opened, S.bonusX);
    $("l-vault").textContent = t.vault;
    $("l-mult").textContent = t.mult;
    $("l-strk").textContent = t.strk;
    $("v-vault").textContent = P.vault.toLocaleString();
    $("v-mult").textContent = m.toFixed(2) + "×";
    $("v-strk").textContent = P.streak + " · " + P.bestMult.toFixed(1) + "×";
    $("r-3").textContent = t.r3;
    $("r-5").textContent = t.r5;
    $("r-8").textContent = t.r8;
    $("t-scan").textContent = t.scan;
    $("t-x2").textContent = t.x2;
    $("t-shld").textContent = t.shld;
    $("btn-rev").textContent = t.rev;
    $("btn-again").textContent = t.again;

    var cb = $("btn-cash");
    if (S.opened > 0 && !S.over && !S.cashed) {
      cb.disabled = false;
      cb.textContent = t.cashFmt(roundPoints(), m);
    } else {
      cb.disabled = true;
      cb.textContent = t.idleCash;
    }
  }

  function applyLang(l) {
    lang = I18N[l] ? l : "zh";
    if (S) syncHud();
  }

  function persistSave() {
    SDK.save(P);
    SDK.score(P.vault, false);
  }

  function burst(x, y, col, n) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, sp = 60 + Math.random() * 200;
      S.parts.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: 2.5 + Math.random() * 3.5, col: col, life: 0.45 + Math.random() * 0.35 });
    }
  }

  function gridMetrics() {
    var pad = 16;
    var avail = Math.min(W - pad * 2, H - 56);
    var gap = 7;
    var sz = Math.floor((avail - gap * 4) / 5);
    var tot = sz * 5 + gap * 4;
    var ox = Math.round((W - tot) / 2);
    var oy = Math.round((H - tot) / 2) + 12;
    return { ox: ox, oy: oy, sz: sz, gap: gap, tot: tot };
  }

  function revealCell(idx) {
    if (S.over || S.cashed) return;
    var c = S.cells[idx];
    if (!c || c.open) return;
    var g = gridMetrics();
    var col = idx % 5, row = Math.floor(idx / 5);
    var cx = g.ox + col * (g.sz + g.gap) + g.sz / 2;
    var cy = g.oy + row * (g.sz + g.gap) + g.sz / 2;

    // First tile protection: never lose on click #1 so every round hooks immediately!
    if (S.opened === 0 && c.mine) {
      var swap = S.cells.find(function (x) { return !x.mine && !x.open; });
      if (swap) { c.mine = false; swap.mine = true; }
    }

    if (c.mine) {
      if (S.shield) {
        // Pre-armed shield neutralizes mine into a free bonus gem!
        S.shield = false;
        c.mine = false;
        c.open = true;
        c.flip = 1;
        S.opened++;
        S.shake = 8;
        burst(cx, cy, "#fde047", 24);
        S.floats.push({ x: cx, y: cy - 12, txt: "🛡️ BLOCKED!", col: "#fde047", big: true, life: 1.1 });
        SDK.sfx.shield();
        syncHud();
        return;
      }
      c.open = true;
      c.boom = true;
      c.flip = 1;
      S.over = true;
      S.hitIdx = idx;
      S.shake = 16;
      burst(cx, cy, "#ef4444", 32);
      burst(cx, cy, "#fb923c", 18);
      SDK.sfx.boom();
      var m = multFor(S.mines, S.opened, S.bonusX);
      var pts = roundPoints();
      var t = I18N[lang];
      $("ov-badge").textContent = t.ovB;
      $("ov-t").textContent = t.ovH;
      $("ov-mult").textContent = m.toFixed(2) + "×";
      $("ov-sub").textContent = t.ovS(m, pts);
      $("ov").hidden = false;
      syncHud();
      return;
    }

    // Safe Diamond uncovered!
    c.open = true;
    c.safeHint = false;
    c.flip = 1;
    S.opened++;
    P.totalGems++;
    var mNow = multFor(S.mines, S.opened, S.bonusX);
    S.shake = Math.min(9, 2 + S.opened * 0.7);
    burst(cx, cy, "#34d399", 14 + S.opened * 2);
    burst(cx, cy, "#fde047", 6);
    S.floats.push({ x: cx, y: cy - 10, txt: mNow.toFixed(2) + "×", col: mNow >= 5 ? "#fde047" : "#34d399", big: mNow >= 4, life: 0.85 });
    if (mNow >= 8) { SDK.sfx.jackpot(); }
    else {
      SDK.sfx.combo(S.opened);
      if (mNow >= 3) setTimeout(function () { SDK.sfx.heartbeat(); }, 180);
    }

    // Cleared ALL safe tiles -> automatic Grand Jackpot Cashout!
    if (S.opened >= 25 - S.mines) {
      cashOut();
      return;
    }
    syncHud();
  }

  function cashOut() {
    if (S.opened <= 0 || S.over || S.cashed) return;
    S.cashed = true;
    var m = multFor(S.mines, S.opened, S.bonusX);
    var gain = roundPoints();
    P.vault += gain;
    P.streak++;
    if (m > P.bestMult) P.bestMult = m;
    persistSave();
    SDK.sfx.jackpot();
    SDK.score(P.vault, true);
    burst(W * 0.5, H * 0.45, "#fde047", 36);
    burst(W * 0.5, H * 0.45, "#34d399", 24);
    S.floats.push({ x: W * 0.5, y: H * 0.42, txt: "💎 +" + gain.toLocaleString() + "!", col: "#fde047", big: true, life: 1.3 });
    syncHud();
    setTimeout(function () { newRound(S.mines); }, 1150);
  }

  function doScan2() {
    if (S.over) return;
    var pool = S.cells.filter(function (c) { return !c.open && !c.mine && !c.safeHint; });
    for (var i = 0; i < 2 && pool.length; i++) {
      var pick = pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
      pick.safeHint = true;
    }
    S.scanWave = 1;
    SDK.sfx.powerup();
  }

  function doDoubleMult() {
    S.bonusX *= 2;
    S.shake = 9;
    burst(W * 0.5, H * 0.5, "#fde047", 26);
    S.floats.push({ x: W * 0.5, y: H * 0.35, txt: "⚡ MULT ×2!", col: "#fde047", big: true, life: 1.1 });
    SDK.sfx.jackpot();
    syncHud();
  }

  function doShieldRescue() {
    if (S.over && S.hitIdx >= 0) {
      // Erase the hit mine, rescue the multiplier, and keep playing!
      var c = S.cells[S.hitIdx];
      c.mine = false;
      c.boom = false;
      c.open = true;
      S.mines = Math.max(1, S.mines - 1);
      S.over = false;
      S.hitIdx = -1;
      $("ov").hidden = true;
      S.shield = true; // ALSO grant 1 extra shield!
      burst(W * 0.5, H * 0.5, "#fde047", 30);
      S.floats.push({ x: W * 0.5, y: H * 0.4, txt: "🛡️ RESCUED + SHIELD!", col: "#4ade80", big: true, life: 1.3 });
      SDK.sfx.shield();
      syncHud();
      return;
    }
    S.shield = true;
    burst(W * 0.5, H * 0.5, "#38bdf8", 22);
    SDK.sfx.shield();
    syncHud();
  }

  function wireBuy(btnId, itemId, cost, names, fn) {
    $(btnId).addEventListener("click", function () {
      SDK.buyItem(itemId, cost, names).then(function (ok) { if (ok) fn(); });
    });
  }
  wireBuy("it-scan", "quantum_scan", 15, { zh: "透视 2 颗安全钻石", hant: "透視 2 顆安全鑽石", en: "Scan 2 Safe Diamonds", ko: "안전 다이아 2개 투시", hi: "2 सुरक्षित हीरे स्कैन" }, doScan2);
  wireBuy("it-x2", "mult_x2", 25, { zh: "本局倍率立即 ×2", hant: "本局倍率立即 ×2", en: "Double Active Multiplier", ko: "현재 배수 ×2", hi: "मल्टीप्लायर ×2 करें" }, doDoubleMult);
  wireBuy("it-shld", "blast_shield", 40, { zh: "量子免爆护盾", hant: "量子免爆護盾", en: "Quantum Blast Shield", ko: "양자 폭발 방어막", hi: "क्वांटम ब्लास्ट शील्ड" }, doShieldRescue);
  wireBuy("btn-rev", "shield_rescue", 40, { zh: "护盾抹雷保住倍率", hant: "護盾抹雷保住倍率", en: "Shield Rescue Multiplier", ko: "방어막 배수 보존", hi: "शील्ड से मल्टीप्लायर बचाएं" }, doShieldRescue);

  $("btn-cash").addEventListener("click", cashOut);
  $("btn-again").addEventListener("click", function () { P.streak = 0; persistSave(); SDK.sfx.click(); newRound(S.mines); });
  $("risk-row").addEventListener("click", function (ev) {
    var b = ev.target && ev.target.closest("button[data-m]");
    if (!b) return;
    SDK.sfx.click();
    newRound(Number(b.getAttribute("data-m")));
  });

  cv.addEventListener("pointerdown", function (ev) {
    if (S.over || S.cashed) return;
    var r = cv.getBoundingClientRect();
    var px = ev.clientX - r.left, py = ev.clientY - r.top;
    var g = gridMetrics();
    var c = Math.floor((px - g.ox) / (g.sz + g.gap));
    var rw = Math.floor((py - g.oy) / (g.sz + g.gap));
    if (c >= 0 && c < 5 && rw >= 0 && rw < 5) {
      revealCell(rw * 5 + c);
    }
  });

  function resize() {
    var r = cv.getBoundingClientRect();
    W = Math.max(240, Math.round(r.width || 380));
    H = Math.max(260, Math.round(r.height || 380));
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = Math.round(W * DPR);
    cv.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  }
  window.addEventListener("resize", resize);

  function update(dt) {
    S.time += dt;
    if (S.shake > 0) S.shake = Math.max(0, S.shake - dt * 28);
    if (S.scanWave > 0) S.scanWave = Math.max(0, S.scanWave - dt * 1.8);
    for (var i = 0; i < 25; i++) {
      if (S.cells[i].flip > 0) S.cells[i].flip = Math.max(0, S.cells[i].flip - dt * 5);
    }
    for (var pi = S.parts.length - 1; pi >= 0; pi--) {
      var pt = S.parts[pi];
      pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vy += 200 * dt; pt.life -= dt;
      if (pt.life <= 0) S.parts.splice(pi, 1);
    }
    for (var fi = S.floats.length - 1; fi >= 0; fi--) {
      S.floats[fi].y -= 36 * dt; S.floats[fi].life -= dt;
      if (S.floats[fi].life <= 0) S.floats.splice(fi, 1);
    }
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    if (S.shake) ctx.translate((Math.random() - 0.5) * S.shake, (Math.random() - 0.5) * S.shake);

    var g = gridMetrics();
    // Top live next-multiplier tension strip
    var nextM = multFor(S.mines, S.opened + 1, S.bonusX);
    ctx.textAlign = "center";
    ctx.font = "800 12.5px system-ui,sans-serif";
    ctx.fillStyle = S.shield ? "#fde047" : "#7dd3fc";
    ctx.fillText(S.shield ? I18N[lang].shieldOn : I18N[lang].nextHint(nextM), W / 2, Math.max(18, g.oy - 14));

    // Outer vault frame glow
    ctx.fillStyle = "rgba(8,18,44,0.72)";
    ctx.strokeStyle = S.shield ? "#fde047" : "rgba(56,189,248,0.35)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(g.ox - 8, g.oy - 8, g.tot + 16, g.tot + 16, 18);
    ctx.fill();
    ctx.stroke();

    // 5×5 Sculpted 3D Quantum Vault Tiles
    for (var i = 0; i < 25; i++) {
      var c = S.cells[i];
      var col = i % 5, row = Math.floor(i / 5);
      var x = g.ox + col * (g.sz + g.gap);
      var y = g.oy + row * (g.sz + g.gap);
      var sc = 1 + c.flip * 0.14;

      ctx.save();
      ctx.translate(x + g.sz / 2, y + g.sz / 2);
      ctx.scale(sc, sc);
      ctx.translate(-g.sz / 2, -g.sz / 2);

      if (!c.open) {
        // Unopened brushed sapphire 3D tile
        ctx.fillStyle = "#0b1a36";
        ctx.beginPath();
        ctx.roundRect(0, 4, g.sz, g.sz - 4, 11);
        ctx.fill();

        var tg = ctx.createLinearGradient(0, 0, 0, g.sz);
        tg.addColorStop(0, c.safeHint ? "#0e7490" : "#1e3a6e");
        tg.addColorStop(1, c.safeHint ? "#083344" : "#0f2247");
        ctx.fillStyle = tg;
        ctx.beginPath();
        ctx.roundRect(0, 0, g.sz, g.sz - 4, 11);
        ctx.fill();

        ctx.strokeStyle = c.safeHint ? "#22d3ee" : "rgba(147,197,253,0.35)";
        ctx.lineWidth = c.safeHint ? 2.5 : 1.3;
        ctx.stroke();

        // Subtle diamond emblem or glowing cyan scan ring
        if (c.safeHint) {
          ctx.fillStyle = "rgba(34,211,238," + (0.45 + 0.35 * Math.sin(S.time * 8)) + ")";
          ctx.font = Math.round(g.sz * 0.44) + "px system-ui,sans-serif";
          ctx.textBaseline = "middle";
          ctx.fillText("💎", g.sz / 2, g.sz / 2 - 1);
        } else {
          ctx.fillStyle = "rgba(147,197,253,0.18)";
          ctx.beginPath();
          ctx.arc(g.sz / 2, g.sz / 2 - 2, g.sz * 0.14, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (c.boom) {
        ctx.fillStyle = "#7f1d1d";
        ctx.strokeStyle = "#ef4444";
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.roundRect(0, 0, g.sz, g.sz, 11);
        ctx.fill();
        ctx.stroke();
        ctx.font = Math.round(g.sz * 0.52) + "px system-ui,sans-serif";
        ctx.textBaseline = "middle";
        ctx.fillText("💣", g.sz / 2, g.sz / 2);
      } else {
        // Revealed Radiant Emerald Diamond!
        var dg = ctx.createRadialGradient(g.sz / 2, g.sz / 2, 2, g.sz / 2, g.sz / 2, g.sz * 0.7);
        dg.addColorStop(0, "rgba(52,211,153,0.42)");
        dg.addColorStop(1, "rgba(6,78,59,0.82)");
        ctx.fillStyle = dg;
        ctx.strokeStyle = "#34d399";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(0, 0, g.sz, g.sz, 11);
        ctx.fill();
        ctx.stroke();
        ctx.font = Math.round(g.sz * 0.54) + "px system-ui,sans-serif";
        ctx.textBaseline = "middle";
        ctx.fillText("💎", g.sz / 2, g.sz / 2);
      }
      ctx.restore();
    }

    // Radar scan sweep animation
    if (S.scanWave > 0) {
      var sy = g.oy + (1 - S.scanWave) * g.tot;
      ctx.strokeStyle = "#22d3ee";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(g.ox, sy);
      ctx.lineTo(g.ox + g.tot, sy);
      ctx.stroke();
    }

    // Particles & Floating Numbers
    for (var pi = 0; pi < S.parts.length; pi++) {
      var pt = S.parts[pi];
      ctx.globalAlpha = Math.max(0, pt.life * 1.5);
      ctx.fillStyle = pt.col;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (var fi = 0; fi < S.floats.length; fi++) {
      var fl = S.floats[fi];
      ctx.globalAlpha = Math.min(1, fl.life * 1.4);
      ctx.font = (fl.big ? "900 20px " : "900 14px ") + "system-ui,sans-serif";
      ctx.fillStyle = fl.col;
      ctx.textAlign = "center";
      ctx.fillText(fl.txt, fl.x, fl.y);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  var last = performance.now();
  function loop(now) {
    var dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    update(dt);
    draw();
    requestAnimationFrame(loop);
  }

  SDK.onSave(function (data) {
    if (!data || typeof data !== "object") return;
    P.vault = Number(data.vault || 0);
    P.bestMult = Math.max(1.0, Number(data.bestMult || 1.0));
    P.streak = Number(data.streak || 0);
    P.totalGems = Number(data.totalGems || 0);
    if (S) syncHud();
  });

  resize();
  newRound(5);
  SDK.onLang(applyLang);
  SDK.ready({ slug: "quantum-mines-50x" });
  requestAnimationFrame(loop);
})();
