/* 🛡️ AiLGNS Arcade Sandboxed Game SDK (v2 · Permanent Cloud Save + Musical SFX)
   运行在 /play/g/<slug>/ 沙箱 iframe 内：
   1. 抹除所有钱包注入对象与弹窗能力（与 HTTP CSP sandbox 构成双保险）；
   2. 向游戏提供标准 postMessage 接口：ready / start / score / buyItem / save / onSave / onLang / sfx；
   3. 内置零依赖商业级 WebAudio 合成音效引擎（上升五声音阶连击、神装金光爆出、心跳悬念、护盾反弹等）。 */
(function () {
  "use strict";
  ["ethereum", "okxwallet", "bitkeep", "tokenpocket", "tronWeb", "solana", "phantom"].forEach(function (k) {
    try { Object.defineProperty(window, k, { value: undefined, writable: false, configurable: false }); } catch (e) {}
  });
  try { window.open = function () { return null; }; } catch (e) {}

  var slug = "";
  try {
    var m = /\/play\/g\/([a-z0-9-]+)\//i.exec(location.pathname || "");
    if (m) slug = m[1].toLowerCase();
  } catch (e) {}

  var curLang = "zh";
  try {
    var q = /[?&]lang=(zh|hant|en|ko|hi)\b/i.exec(location.search || "");
    if (q) curLang = q[1].toLowerCase();
  } catch (e) {}

  var langCbs = [], saveCbs = [], curSave = null, pending = {}, reqSeq = 0, started = false, muted = false;

  function post(msg) {
    try {
      if (window.parent && window.parent !== window) {
        msg.ailArcade = 1;
        msg.slug = slug;
        window.parent.postMessage(msg, "*");
      }
    } catch (e) {}
  }

  window.addEventListener("message", function (e) {
    var d = e && e.data;
    if (!d || d.ailArcade !== 1) return;
    if (d.type === "lang" && d.lang && d.lang !== curLang) {
      curLang = d.lang;
      for (var i = 0; i < langCbs.length; i++) { try { langCbs[i](curLang); } catch (err) {} }
    } else if (d.type === "saveData") {
      curSave = (d.data && typeof d.data === "object") ? d.data : null;
      for (var j = 0; j < saveCbs.length; j++) { try { saveCbs[j](curSave); } catch (err) {} }
    } else if (d.type === "buyResult" && d.reqId && pending[d.reqId]) {
      var fn = pending[d.reqId];
      delete pending[d.reqId];
      try { fn(!!d.ok, d); } catch (err) {}
    } else if (d.type === "mute") {
      muted = !!d.muted;
    }
  });

  // 2. 商业级 WebAudio 零依赖音效合成器
  var ac = null;
  function ctx() {
    if (muted) return null;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      if (!ac) ac = new AC();
      if (ac.state === "suspended") ac.resume().catch(function () {});
      return ac;
    } catch (e) { return null; }
  }
  function tone(freq, dur, type, vol, slideTo, delaySec) {
    var c = ctx(); if (!c) return;
    try {
      var t = c.currentTime + (delaySec || 0);
      var o = c.createOscillator(), g = c.createGain();
      o.type = type || "sine";
      o.frequency.setValueAtTime(freq, t);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(35, slideTo), t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vol || 0.14, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
      o.connect(g); g.connect(c.destination);
      o.start(t); o.stop(t + dur + 0.03);
    } catch (e) {}
  }
  var PENT = [523.25, 587.33, 659.25, 783.99, 880.00, 1046.50, 1174.66, 1318.51, 1567.98];
  var sfx = {
    click: function () { tone(580, 0.055, "triangle", 0.1, 760); },
    tile: function () { tone(720, 0.045, "triangle", 0.12, 980); tone(1440, 0.03, "sine", 0.05, 1100, 0.01); },
    drop: function () { tone(340, 0.085, "sine", 0.13, 170); },
    pop: function (lvl) {
      var f = PENT[Math.min(PENT.length - 1, Math.max(0, lvl || 0))];
      tone(f, 0.13, "sine", 0.15, f * 1.28);
      tone(f * 2, 0.09, "triangle", 0.05, f * 2.1, 0.02);
    },
    combo: function (n) {
      var idx = Math.min(PENT.length - 1, Math.max(0, (n || 1) - 1));
      var base = PENT[idx];
      tone(base, 0.12, "triangle", 0.14, base * 1.04, 0);
      tone(base * 1.25, 0.14, "sine", 0.13, base * 1.32, 0.055);
      tone(base * 1.5, 0.18, "sine", 0.1, base * 1.56, 0.11);
    },
    clear: function () {
      [523.25, 659.25, 783.99, 1046.5].forEach(function (f, i) {
        tone(f, 0.18, "triangle", 0.13, f * 1.03, i * 0.05);
      });
    },
    jackpot: function () {
      [523.25, 659.25, 783.99, 1046.5, 1318.5, 1568.0].forEach(function (f, i) {
        tone(f, 0.28, "triangle", 0.14, f * 1.02, i * 0.055);
        tone(f * 0.5, 0.25, "sine", 0.08, f * 0.5, i * 0.055);
      });
    },
    powerup: function () {
      [392, 523.25, 659.25, 880, 1046.5].forEach(function (f, i) {
        tone(f, 0.17, "sine", 0.14, f * 1.1, i * 0.048);
      });
    },
    shield: function () {
      tone(440, 0.18, "sine", 0.14, 880, 0);
      tone(659.25, 0.22, "triangle", 0.12, 1318.5, 0.05);
    },
    heartbeat: function () {
      tone(95, 0.12, "sine", 0.18, 52, 0);
      tone(82, 0.14, "sine", 0.13, 46, 0.15);
    },
    boom: function () {
      tone(150, 0.32, "sawtooth", 0.16, 38, 0);
      tone(95, 0.36, "triangle", 0.18, 32, 0.02);
    },
    gameover: function () {
      [392, 349.23, 311.13, 246.94].forEach(function (f, i) {
        tone(f, 0.2, "sawtooth", 0.075, f * 0.91, i * 0.095);
      });
    }
  };

  function firstTouch() {
    ctx();
    if (!started) {
      started = true;
      post({ type: "start" });
    }
  }
  window.addEventListener("pointerdown", firstTouch, { passive: true });
  window.addEventListener("keydown", firstTouch, { passive: true });

  document.addEventListener("touchmove", function (e) {
    if (e.target && e.target.tagName === "CANVAS") e.preventDefault();
  }, { passive: false });

  window.AIL_GAME = {
    slug: slug,
    getLang: function () { return curLang; },
    onLang: function (fn) { if (typeof fn === "function") { langCbs.push(fn); fn(curLang); } },
    ready: function (meta) { post({ type: "ready", meta: meta || {} }); },
    start: function () { if (!started) { started = true; post({ type: "start" }); } },
    save: function (data) {
      if (!data || typeof data !== "object") return;
      curSave = data;
      post({ type: "save", data: data });
    },
    onSave: function (fn) {
      if (typeof fn === "function") {
        saveCbs.push(fn);
        if (curSave) { try { fn(curSave); } catch (e) {} }
      }
    },
    getSave: function () { return curSave; },
    score: function (val, isFinal) {
      var n = Math.floor(Number(val) || 0);
      if (n < 0) n = 0;
      post({ type: "score", score: n, final: !!isFinal });
    },
    buyItem: function (itemId, cost, labels) {
      return new Promise(function (resolve) {
        var reqId = "r" + (++reqSeq) + "_" + Date.now().toString(36);
        var label = typeof labels === "string" ? labels : (labels && (labels[curLang] || labels.en || labels.zh)) || itemId;
        pending[reqId] = function (ok) {
          if (ok) sfx.powerup();
          resolve(ok);
        };
        post({ type: "buy", reqId: reqId, item: String(itemId || ""), cost: Math.max(1, Math.floor(Number(cost) || 0)), label: String(label) });
      });
    },
    sfx: sfx
  };
})();
