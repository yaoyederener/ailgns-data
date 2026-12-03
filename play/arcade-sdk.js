/* 🛡️ AiLGNS Arcade Sandboxed Game SDK (v1)
   运行在 /play/g/<slug>/ 沙箱 iframe 内：
   1. 抹除所有钱包注入对象与弹窗能力（与 HTTP CSP sandbox 构成双保险）；
   2. 向 AI 游戏提供标准 postMessage 接口：ready / start / score / buyItem / onLang / sfx；
   3. 内置零依赖 WebAudio 合成音效引擎，让每款小游戏拥有爽快的触控与连击声效。 */
(function () {
  "use strict";
  // 1. 抹除钱包与危险全局入口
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

  var langCbs = [], pending = {}, reqSeq = 0, started = false, muted = false;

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
    } else if (d.type === "buyResult" && d.reqId && pending[d.reqId]) {
      var fn = pending[d.reqId];
      delete pending[d.reqId];
      try { fn(!!d.ok, d); } catch (err) {}
    } else if (d.type === "mute") {
      muted = !!d.muted;
    }
  });

  // 2. WebAudio 零依赖程序化音效合成器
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
  function tone(freq, dur, type, vol, slideTo) {
    var c = ctx(); if (!c) return;
    try {
      var o = c.createOscillator(), g = c.createGain(), t = c.currentTime;
      o.type = type || "sine";
      o.frequency.setValueAtTime(freq, t);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), t + dur);
      g.gain.setValueAtTime(vol || 0.14, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g); g.connect(c.destination);
      o.start(t); o.stop(t + dur + 0.02);
    } catch (e) {}
  }
  var sfx = {
    click: function () { tone(520, 0.05, "triangle", 0.09, 680); },
    drop: function () { tone(320, 0.08, "sine", 0.12, 180); },
    pop: function (lvl) {
      var f = 300 + Math.min(12, lvl || 0) * 55;
      tone(f, 0.13, "sine", 0.15, f * 1.45);
    },
    combo: function (n) {
      var base = 440 * Math.pow(1.09, Math.min(10, Math.max(0, (n || 1) - 1)));
      tone(base, 0.11, "triangle", 0.14, base * 1.25);
      setTimeout(function () { tone(base * 1.25, 0.16, "sine", 0.13, base * 1.5); }, 65);
    },
    clear: function () {
      [523, 659, 784, 1046].forEach(function (f, i) {
        setTimeout(function () { tone(f, 0.14, "triangle", 0.12, f * 1.05); }, i * 48);
      });
    },
    powerup: function () {
      [392, 523, 659, 880].forEach(function (f, i) {
        setTimeout(function () { tone(f, 0.16, "sine", 0.14, f * 1.12); }, i * 55);
      });
    },
    gameover: function () {
      [392, 349, 311, 261].forEach(function (f, i) {
        setTimeout(function () { tone(f, 0.18, "sawtooth", 0.07, f * 0.92); }, i * 95);
      });
    }
  };

  // 首次交互自动上报 start + 解锁移动端音频
  function firstTouch() {
    ctx();
    if (!started) {
      started = true;
      post({ type: "start" });
    }
  }
  window.addEventListener("pointerdown", firstTouch, { passive: true });
  window.addEventListener("keydown", firstTouch, { passive: true });

  // 阻止手机端在画布内滑动触发外层页面下拉刷新
  document.addEventListener("touchmove", function (e) {
    if (e.target && e.target.tagName === "CANVAS") e.preventDefault();
  }, { passive: false });

  window.AIL_GAME = {
    slug: slug,
    getLang: function () { return curLang; },
    onLang: function (fn) { if (typeof fn === "function") { langCbs.push(fn); fn(curLang); } },
    ready: function (meta) { post({ type: "ready", meta: meta || {} }); },
    start: function () { if (!started) { started = true; post({ type: "start" }); } },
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
