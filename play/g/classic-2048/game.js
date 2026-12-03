(function () {
  "use strict";
  var SDK = window.AIL_GAME || {
    ready: function () {}, score: function () {},
    buyItem: function () { return Promise.resolve(false); },
    onLang: function (fn) { fn("zh"); },
    sfx: { click: function () {}, pop: function () {}, combo: function () {}, clear: function () {}, powerup: function () {}, gameover: function () {} }
  };
  var ITEMS = [{"id": "x2_score", "cost": 15, "zh": "2× 双倍冲榜(60s)", "hant": "2× 双倍冲榜(60s)", "en": "2× Score Rush (60s)", "ko": "2배 점수 러시(60초)", "hi": "2× स्कोर रश (60s)"}, {"id": "lucky_tile", "cost": 25, "zh": "幸运冲分 +500", "hant": "幸运冲分 +500", "en": "Lucky +500 Bonus", "ko": "럭키 +500 보너스", "hi": "लकी +500 बोनस"}, {"id": "mega_boost", "cost": 40, "zh": "3× 狂暴冲榜(90s)", "hant": "3× 狂暴冲榜(90s)", "en": "3× Hyper Rush (90s)", "ko": "3배 하이퍼 러시(90초)", "hi": "3× हाइपर रश (90s)"}];
  var LABELS = {
    zh: { boost: "加成中", mult: "倍积分", slow: "慢放护盾", pad: "按住拖动走位·自动开火" },
    hant: { boost: "加成中", mult: "倍積分", slow: "慢放護盾", pad: "按住拖動走位·自動開火" },
    en: { boost: "ACTIVE", mult: "× SCORE", slow: "SLOW-MO", pad: "Drag to Move & Auto-Fire" },
    ko: { boost: "발동중", mult: "배 점수", slow: "슬로우", pad: "드래그 이동 · 자동 사격" },
    hi: { boost: "चालू", mult: "× स्कोर", slow: "स्लो-मो", pad: "ड्रैग करें · ऑटो-फायर" }
  };
  var lang = "zh";
  var scoreMult = 1, multUntil = 0, bonusPts = 0, lastRaw = 0, lastSent = 0;

  // Inject sleek dark-neon responsive shell CSS & floating bottom Arcade Coin Dock
  var st = document.createElement("style");
  st.textContent = [
    "html,body{margin:0!important;padding:0!important;overflow:hidden!important;height:100%!important;background:#0a061c!important;}",
    ".ail-oss-dock{position:fixed;left:8px;right:8px;bottom:8px;z-index:99999;display:grid;grid-template-columns:repeat(3,1fr);gap:6px;max-width:480px;margin:0 auto;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Noto Sans KR','Noto Sans Devanagari',system-ui,sans-serif;}",
    ".ail-oss-dock .ibtn{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;min-height:44px;padding:4px 5px;border-radius:12px;border:1px solid rgba(196,181,253,.35);background:linear-gradient(180deg,rgba(124,58,237,.86),rgba(59,7,100,.88));color:#fff;font-weight:800;font-size:11px;cursor:pointer;backdrop-filter:blur(8px);box-shadow:0 4px 14px rgba(0,0,0,.38);}",
    ".ail-oss-dock .ibtn small{font-size:10px;color:#fde047;font-weight:800;}",
    ".ail-oss-dock .ibtn:active{transform:scale(.95);}",
    ".ail-oss-pill{position:fixed;top:8px;right:8px;z-index:99999;padding:4px 10px;border-radius:999px;background:rgba(124,58,237,.9);color:#fde047;font:800 12px/1.3 system-ui,sans-serif;display:none;box-shadow:0 4px 14px rgba(124,58,237,.45);}",
    ".ail-oss-flash{position:fixed;inset:0;pointer-events:none;z-index:99998;opacity:0;background:radial-gradient(circle,rgba(250,204,21,.45),rgba(124,58,237,.18));transition:opacity .35s;}",
    ".container{transform-origin:top center;margin:0 auto!important;padding-bottom:66px!important;} .heading{margin-bottom:6px!important;} .title{color:#fde047!important;font-size:48px!important;} .above-game,.game-explanation,.container>p,hr{display:none!important;} body{display:flex;align-items:flex-start;justify-content:center;padding-top:12px!important;}",
    ""
  ].join("");
  document.head.appendChild(st);

  var pill = document.createElement("div");
  pill.className = "ail-oss-pill";
  document.body.appendChild(pill);

  var flash = document.createElement("div");
  flash.className = "ail-oss-flash";
  document.body.appendChild(flash);

  var dock = document.createElement("div");
  dock.className = "ail-oss-dock";
  var btns = [];
  ITEMS.forEach(function (it, idx) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "ibtn";
    var sp = document.createElement("span");
    var sm = document.createElement("small");
    sm.textContent = it.cost + " 🪙";
    b.appendChild(sp);
    b.appendChild(sm);
    b.addEventListener("click", function () {
      SDK.buyItem(it.id, it.cost, it).then(function (ok) {
        if (!ok) return;
        flash.style.opacity = "1";
        setTimeout(function () { flash.style.opacity = "0"; }, 260);
        SDK.sfx.powerup();
        if (idx === 0) {
          scoreMult = Math.max(scoreMult, 2);
          multUntil = Date.now() + 60000;
        } else if (idx === 1) {
          if (window.$ && $.hero) {
            $.dt = 0.45;
            $.hero.life = Math.min(1, ($.hero.life || 0.5) + 0.5);
            setTimeout(function () { if (window.$) $.dt = 1; }, 15000);
          } else {
            bonusPts += 500;
          }
        } else {
          scoreMult = 3;
          multUntil = Date.now() + 90000;
          bonusPts += 800;
          if (window.$ && $.hero) {
            $.hero.life = 1;
            if (Array.isArray($.enemies)) $.enemies.length = Math.min($.enemies.length, 2);
          }
        }
        reportScore(true);
      });
    });
    dock.appendChild(b);
    btns.push({ el: sp, it: it });
  });
  document.body.appendChild(dock);

  function applyLang(l) {
    lang = LABELS[l] ? l : "zh";
    btns.forEach(function (x) {
      x.el.textContent = x.it[lang] || x.it.en;
    });
  }

  function fitLayout() {
    var vw = window.innerWidth || 390;
    var vh = (window.innerHeight || 600) - 64;
    if ("classic-2048" === "radius-raid") {
      var wrap = document.getElementById("wrap");
      if (wrap) {
        var w0 = wrap.offsetWidth || 820;
        var h0 = wrap.offsetHeight || 620;
        var sc = Math.min((vw - 12) / w0, (vh - 12) / h0, 1);
        wrap.style.left = "50%";
        wrap.style.top = Math.round(vh / 2) + "px";
        wrap.style.marginLeft = "0";
        wrap.style.marginTop = "0";
        wrap.style.transform = "translate(-50%,-50%) scale(" + sc.toFixed(3) + ")";
      }
    } else if ("classic-2048" === "classic-2048") {
      var c = document.querySelector(".container");
      if (c) {
        var sc2 = Math.min((vw - 16) / 500, (vh - 16) / 600, 1);
        c.style.transform = "scale(" + sc2.toFixed(3) + ")";
      }
    }
  }
  window.addEventListener("resize", fitLayout);
  setInterval(fitLayout, 500);
  setTimeout(fitLayout, 150);

  // Mobile touch bridge for desktop canvas shooter (Radius Raid)
  if ("native" === "shooter") {
    var active = false, sx = 0, sy = 0;
    document.addEventListener("pointerdown", function (ev) {
      if (ev.target && ev.target.closest && ev.target.closest(".ail-oss-dock")) return;
      // Auto-start game if on menu screen
      if (window.$ && $.state === "menu" && typeof $.setState === "function") {
        $.setState("play");
      }
      active = true; sx = ev.clientX; sy = ev.clientY;
      if (window.$ && $.mouse) $.mouse.down = 1;
    });
    document.addEventListener("pointermove", function (ev) {
      if (!active || !window.$ || !$.keys || !$.keys.state) return;
      var dx = ev.clientX - sx, dy = ev.clientY - sy;
      $.keys.state.left = dx < -12 ? 1 : 0;
      $.keys.state.right = dx > 12 ? 1 : 0;
      $.keys.state.up = dy < -12 ? 1 : 0;
      $.keys.state.down = dy > 12 ? 1 : 0;
      if ($.mouse) { $.mouse.down = 1; }
    });
    function stopTouch() {
      active = false;
      if (window.$ && $.keys && $.keys.state) {
        $.keys.state.left = $.keys.state.right = $.keys.state.up = $.keys.state.down = 0;
      }
      if (window.$ && $.mouse) $.mouse.down = 0;
    }
    document.addEventListener("pointerup", stopTouch);
    document.addEventListener("pointercancel", stopTouch);
  }

  function readRawScore() {
    try { return Number((function(){var el=document.querySelector('.score-container');return el?parseInt(el.textContent,10)||0:0;})()) || 0; } catch (_) { return 0; }
  }

  function reportScore(force) {
    var now = Date.now();
    if (now > multUntil) scoreMult = 1;
    var raw = readRawScore();
    if (raw > lastRaw) lastRaw = raw;
    var total = Math.round(lastRaw * scoreMult) + bonusPts;
    if (scoreMult > 1) {
      var rem = Math.max(0, Math.ceil((multUntil - now) / 1000));
      pill.style.display = "block";
      pill.textContent = "⚡ " + scoreMult + (LABELS[lang].mult || "×") + " · " + rem + "s";
    } else {
      pill.style.display = "none";
    }
    if (force || total - lastSent >= 50) {
      lastSent = total;
      if (total > 0) SDK.score(total, false);
    }
  }
  setInterval(function () { reportScore(false); }, 1200);

  SDK.onLang(applyLang);
  SDK.ready({ slug: "classic-2048" });
})();
