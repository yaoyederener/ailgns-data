// AiLGNS 域名战斗实验室 · 主控壳（无缝切换 4 套战斗原型 + 观战秒切参战 + 身份试戴）
(function () {
  "use strict";
  var AR = window.ARENA;
  var cv = document.getElementById("arena-canvas");
  var ctx = cv.getContext("2d");
  var hudTop = document.getElementById("hud-top");
  var attractBar = document.getElementById("attract-bar");
  var attractTitle = document.getElementById("attract-title");
  var attractDesc = document.getElementById("attract-desc");
  var playCta = document.getElementById("play-cta");
  var modeCta = document.getElementById("mode-cta");
  var pickOverlay = document.getElementById("pick-overlay");
  var pickTitle = document.getElementById("pick-title");
  var pickSub = document.getElementById("pick-sub");
  var pickGrid = document.getElementById("pick-grid");
  var pickFt = document.getElementById("pick-ft");
  var resultOverlay = document.getElementById("result-overlay");
  var resBadge = document.getElementById("res-badge");
  var resTitle = document.getElementById("res-title");
  var resWho = document.getElementById("res-who");
  var resStats = document.getElementById("res-stats");
  var resAgain = document.getElementById("res-again");
  var resNext = document.getElementById("res-next");
  var keysHint = document.getElementById("keys-hint");
  var touchLayer = document.getElementById("touch-layer");
  var sfxBtn = document.getElementById("sfx-btn");
  var nameInp = document.getElementById("name-inp");
  var btnAtk = document.getElementById("btn-atk");
  var btnAlt = document.getElementById("btn-alt");
  var btnDash = document.getElementById("btn-dash");
  var btnUlt = document.getElementById("btn-ult");

  var input = AR.createInput();
  input.bindCanvas(cv);
  input.bindTouch(
    document.getElementById("joy-zone"),
    document.getElementById("joy-base"),
    document.getElementById("joy-knob"),
    document.getElementById("btn-cluster")
  );

  var ORDER = ["sword", "smash", "duel", "survivor"];
  var curId = "sword";
  var curGame = null;
  var playing = false;
  var paused = false;
  var profile = { name: "发财.ailgns", tier: "vip", num: 1, color: "#f59e0b", cape: "#b91c1c" };

  function syncTouchVis() {
    var small = window.innerWidth <= 900 || ("ontouchstart" in window && navigator.maxTouchPoints > 0);
    touchLayer.classList.toggle("show", playing && small && !paused);
  }

  var W = 960, H = 600, DPR = 1;
  function resize() {
    var rc = cv.parentElement.getBoundingClientRect();
    W = Math.max(320, Math.floor(rc.width));
    H = Math.max(320, Math.floor(rc.height));
    DPR = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.floor(W * DPR);
    cv.height = Math.floor(H * DPR);
    if (curGame && curGame.resize) curGame.resize(W, H);
    syncTouchVis();
  }
  window.addEventListener("resize", resize);

  function setButtonLabels(labels) {
    btnAtk.querySelector("span").textContent = (labels && labels.atk) || "攻击";
    btnAlt.querySelector("span").textContent = (labels && labels.alt) || "重击";
    btnDash.querySelector("span").textContent = (labels && labels.dash) || "闪避";
    btnUlt.querySelector("span").textContent = (labels && labels.ult) || "奥义";
  }

  var host = {
    getProfile: function () { return Object.assign({}, profile); },
    getSize: function () { return { w: W, h: H }; },
    input: input,
    setHud: function (html) { hudTop.innerHTML = html; },
    setUltReady: function (ready) { btnUlt.classList.toggle("ready", !!ready); },
    showPick: function (cfg) {
      paused = true; syncTouchVis();
      pickTitle.textContent = cfg.title || "⚡ 选择强化";
      pickSub.textContent = cfg.sub || "";
      pickGrid.innerHTML = "";
      (cfg.items || []).forEach(function (it, idx) {
        var b = document.createElement("button");
        b.type = "button";
        b.className = "pick-opt" + (it.rarity ? " r-" + it.rarity : "");
        if (it.disabled) b.disabled = true;
        b.innerHTML =
          '<div class="po-top"><span class="po-ic">' + (it.icon || "⚔️") + '</span><span class="po-tag">' + (it.tag || "神技") + '</span></div>' +
          '<div class="po-nm">' + it.name + '</div>' +
          '<div class="po-ds">' + it.desc + '</div>' +
          (it.costText ? '<div class="po-cost">' + it.costText + '</div>' : "");
        b.addEventListener("click", function () {
          if (cfg.onPick) cfg.onPick(it, idx);
        });
        pickGrid.appendChild(b);
      });
      pickFt.innerHTML = "";
      (cfg.actions || []).forEach(function (a) {
        var b = document.createElement("button");
        b.type = "button";
        b.className = a.primary ? "play-cta" : "sub-cta";
        b.textContent = a.label;
        if (a.disabled) b.disabled = true;
        b.addEventListener("click", a.onClick);
        pickFt.appendChild(b);
      });
      pickOverlay.hidden = false;
    },
    hidePick: function () {
      pickOverlay.hidden = true;
      paused = false;
      input.clearPressed();
      syncTouchVis();
    },
    showResult: function (res) {
      pickOverlay.hidden = true;
      paused = true; playing = false; syncTouchVis();
      resBadge.textContent = res.badge || (res.win ? "🏆 胜利" : "💀 败北");
      resTitle.textContent = res.title || (res.win ? "制霸全场！" : "再来一局报仇！");
      resWho.textContent = AR.formatBadge(profile) + (res.note ? " · " + res.note : "");
      resStats.innerHTML = (res.stats || []).map(function (s) {
        return '<div class="res-stat"><span>' + s[0] + '</span><b>' + s[1] + '</b></div>';
      }).join("");
      resultOverlay.hidden = false;
    },
    hideOverlays: function () {
      pickOverlay.hidden = true;
      resultOverlay.hidden = true;
      paused = false;
      syncTouchVis();
    }
  };

  function updateProfileStyle() {
    var raw = (nameInp.value || "").trim() || "发财.ailgns";
    if (raw.indexOf(".") < 0) raw += ".ailgns";
    profile.name = raw;
    if (profile.tier === "vip") { profile.num = 1; profile.color = "#f59e0b"; profile.cape = "#b91c1c"; }
    else if (profile.tier === "genesis") { profile.num = 520; profile.color = "#fbbf24"; profile.cape = "#1d4ed8"; }
    else { profile.num = 0; profile.color = "#38bdf8"; profile.cape = "#1e3a8a"; }
    if (curGame && curGame.onProfile) curGame.onProfile(host.getProfile());
  }

  function loadGame(id, autoStart) {
    var factory = AR.GAMES[id];
    if (!factory) return;
    curId = id;
    document.querySelectorAll(".lab-tab").forEach(function (b) {
      b.classList.toggle("on", b.getAttribute("data-game") === id);
    });
    host.hideOverlays();
    playing = !!autoStart;
    curGame = factory(host);
    attractTitle.textContent = curGame.title;
    attractDesc.textContent = curGame.desc;
    keysHint.textContent = curGame.keysHint || "WASD 移动 · J 攻击 · K 重击 · Space 闪避 · Q 奥义";
    setButtonLabels(curGame.touchLabels);
    if (curGame.modeToggleLabel) {
      modeCta.hidden = false;
      modeCta.textContent = curGame.modeToggleLabel();
    } else {
      modeCta.hidden = true;
    }
    attractBar.hidden = playing;
    resize();
    curGame.start(playing);
    syncTouchVis();
    try { history.replaceState(null, "", "#" + id); } catch (e) {}
  }

  document.getElementById("lab-tabs").addEventListener("click", function (e) {
    var b = e.target.closest(".lab-tab");
    if (!b) return;
    loadGame(b.getAttribute("data-game"), false);
  });

  document.getElementById("tier-seg").addEventListener("click", function (e) {
    var b = e.target.closest(".tier-btn");
    if (!b) return;
    profile.tier = b.getAttribute("data-tier");
    document.querySelectorAll(".tier-btn").forEach(function (x) { x.classList.toggle("on", x === b); });
    updateProfileStyle();
  });
  nameInp.addEventListener("input", updateProfileStyle);

  sfxBtn.addEventListener("click", function () {
    var m = AR.SFX.toggle();
    sfxBtn.textContent = m ? "🔇" : "🔊";
  });

  playCta.addEventListener("click", function () {
    playing = true;
    attractBar.hidden = true;
    host.hideOverlays();
    if (curGame) curGame.start(true);
    syncTouchVis();
    AR.SFX.levelup();
  });

  modeCta.addEventListener("click", function () {
    if (curGame && curGame.toggleMode) {
      curGame.toggleMode();
      modeCta.textContent = curGame.modeToggleLabel();
    }
  });

  resAgain.addEventListener("click", function () {
    playing = true;
    host.hideOverlays();
    attractBar.hidden = true;
    if (curGame) curGame.start(true);
    syncTouchVis();
  });

  resNext.addEventListener("click", function () {
    var idx = (ORDER.indexOf(curId) + 1) % ORDER.length;
    loadGame(ORDER[idx], false);
  });

  // 固定时间步长主循环（60Hz 逻辑，丝滑稳定不因刷新率漂移）
  var last = performance.now(), acc = 0, STEP = 1 / 60;
  function loop(now) {
    var dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    if (curGame) {
      if (!paused) {
        acc += dt;
        var guard = 0;
        while (acc >= STEP && guard < 4) {
          curGame.update(STEP);
          acc -= STEP;
          guard++;
        }
      }
      ctx.save();
      ctx.scale(DPR, DPR);
      curGame.draw(ctx, W, H);
      ctx.restore();
    }
    requestAnimationFrame(loop);
  }

  // 暴露只读检测钩子供真实浏览器深度实玩压测脚本读取实时局势
  window.__ARENA_LAB__ = {
    loadGame: loadGame,
    startPlay: function () { playCta.click(); },
    input: input,
    getState: function () {
      return {
        id: curId, playing: playing, paused: paused,
        pickOpen: !pickOverlay.hidden,
        resultOpen: !resultOverlay.hidden,
        snapshot: curGame && curGame.debug ? curGame.debug() : null
      };
    }
  };

  var hash = (location.hash || "").replace(/^#/, "");
  loadGame(ORDER.indexOf(hash) >= 0 ? hash : "sword", false);
  requestAnimationFrame(loop);
})();
