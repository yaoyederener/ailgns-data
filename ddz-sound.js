// Studio-mastered sound effects, acoustic guzheng/pipa teahouse BGM,
// and authentic Sichuanese Mandarin (川普) voice calls for all three seats.
(function () {
  "use strict";
  const preference = "ail.ddz.sound";
  const bgmPref = "ail.ddz.bgm.v2";
  const ASSET_VER = "sc20261130";
  const SFX_NAMES = new Set([
    "select", "play", "pass", "bid", "turn", "bomb", "rocket",
    "double", "superdouble", "openhand", "spring", "alarm", "combo",
    "win", "lose", "test"
  ]);
  const cast = ["player", "male", "female"];
  function callUrl(text, seat) {
    return "/snd/ddz/table-voices/" + (cast[seat] || cast[0]) + "/" + encodeURIComponent(text) + ".wav?v=" + ASSET_VER;
  }
  function sfxUrl(name) {
    return "/snd/ddz/" + name + ".wav?v=" + ASSET_VER;
  }
  let audible = true;
  let bgmOn = true;
  try { audible = localStorage.getItem(preference) !== "off"; } catch (_) {}
  try { bgmOn = localStorage.getItem(bgmPref) !== "off"; } catch (_) {}

  let media, speech, bgmEl, context, request = 0;
  const callQueue = [];
  let currentCall;
  const scheduled = new Map();
  const sfxCache = new Map();
  const activeSources = new Set();

  function syncBgm() {
    if (!bgmEl) return;
    if (audible && bgmOn && !document.hidden) {
      bgmEl.volume = currentCall ? 0.1 : 0.24;
      if (bgmEl.paused) {
        const p = bgmEl.play();
        if (p && p.catch) p.catch(() => {});
      }
    } else if (!bgmEl.paused) {
      bgmEl.pause();
    }
  }

  function stop() {
    request++;
    if (media) media.pause();
    if (bgmEl && !bgmEl.paused) bgmEl.pause();
    callQueue.splice(0).forEach(call => call.resolve(false));
    if (currentCall) currentCall.finish(false);
    for (const [timer, resolve] of scheduled) {
      clearTimeout(timer);
      resolve(false);
    }
    scheduled.clear();
    for (const src of activeSources) {
      try { src.stop(); } catch (_) {}
      try { src.disconnect(); } catch (_) {}
    }
    activeSources.clear();
  }

  function unlock() {
    if (!audible) return;
    try {
      if (!media && window.Audio) {
        media = new Audio();
        media.preload = "auto";
        media.setAttribute("playsinline", "");
        speech = new Audio();
        speech.preload = "auto";
        speech.setAttribute("playsinline", "");
        bgmEl = new Audio("/snd/ddz/bgm.wav?v=" + ASSET_VER);
        bgmEl.loop = true;
        bgmEl.preload = "auto";
        bgmEl.volume = 0.24;
        bgmEl.setAttribute("playsinline", "");
      }
    } catch (_) {}
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!context && AudioContextClass) context = new AudioContextClass();
      if (context && context.state !== "running") context.resume().catch(() => {});
    } catch (_) {}
    syncBgm();
  }

  async function playBuffered(url, vol = 0.9) {
    if (!context || context.state !== "running") return false;
    try {
      let buf = sfxCache.get(url);
      if (!buf) {
        const resp = await fetch(url);
        if (!resp.ok) return false;
        buf = await context.decodeAudioData(await resp.arrayBuffer());
        if (sfxCache.size < 40) sfxCache.set(url, buf);
      }
      if (!audible || document.hidden) return false;
      const src = context.createBufferSource();
      const gain = context.createGain();
      src.buffer = buf;
      gain.gain.value = vol;
      src.connect(gain);
      gain.connect(context.destination);
      activeSources.add(src);
      src.onended = () => {
        activeSources.delete(src);
        try { src.disconnect(); gain.disconnect(); } catch (_) {}
      };
      src.start();
      return true;
    } catch (_) {
      return false;
    }
  }

  async function start(name) {
    if (!audible || document.hidden) return false;
    const id = ++request;
    const url = sfxUrl(name);
    // Prefer low-latency polyphonic WebAudio decoding so card clicks and bombs never cut each other off.
    if (context && context.state === "running") {
      const ok = await playBuffered(url, currentCall ? 0.55 : 0.9);
      if (ok) return id === request;
    }
    if (media) {
      try {
        media.volume = currentCall ? 0.55 : 0.9;
        media.src = url;
        await media.play();
        return id === request;
      } catch (_) {
        if (id !== request || !audible || document.hidden) return false;
      }
    }
    return false;
  }

  function play(name, delaySeconds = 0) {
    if (!SFX_NAMES.has(name) || !audible || document.hidden) return Promise.resolve(false);
    if (delaySeconds <= 0) return start(name);
    return new Promise(resolve => {
      const timer = setTimeout(() => {
        scheduled.delete(timer);
        resolve(start(name));
      }, delaySeconds * 1000);
      scheduled.set(timer, resolve);
    });
  }

  function startNextCall() {
    if (currentCall || !callQueue.length) return;
    const call = callQueue.shift();
    currentCall = call;
    let bufferSource;
    let fallbackStarted = false;
    const url = callUrl(call.text, call.seat);
    const timeout = setTimeout(() => finish(false), 4500);
    if (bgmEl && !bgmEl.paused) bgmEl.volume = 0.1;

    function finish(played) {
      if (currentCall !== call) return;
      clearTimeout(timeout);
      if (speech) {
        speech.onended = speech.onerror = null;
        speech.pause();
      }
      if (bufferSource) {
        bufferSource.onended = null;
        try { bufferSource.stop(); } catch (_) {}
        try { bufferSource.disconnect(); } catch (_) {}
      }
      currentCall = null;
      if (media) media.volume = 0.9;
      if (bgmEl && !bgmEl.paused) bgmEl.volume = 0.24;
      call.resolve(played);
      startNextCall();
    }

    async function fallback() {
      if (currentCall !== call || fallbackStarted) return;
      fallbackStarted = true;
      if (!context || context.state !== "running") return finish(false);
      try {
        const response = await fetch(url);
        if (!response.ok) return finish(false);
        const buffer = await context.decodeAudioData(await response.arrayBuffer());
        if (currentCall !== call) return;
        bufferSource = context.createBufferSource();
        bufferSource.buffer = buffer;
        bufferSource.connect(context.destination);
        bufferSource.onended = () => finish(true);
        bufferSource.start();
      } catch (_) {
        finish(false);
      }
    }

    call.finish = finish;
    if (!speech) { fallback(); return; }
    if (media) media.volume = 0.5;
    speech.volume = 1;
    speech.onended = () => finish(true);
    speech.onerror = fallback;
    try {
      speech.src = url;
      const result = speech.play();
      if (result) result.catch(fallback);
    } catch (_) { fallback(); }
  }

  function say(text, seat = 0) {
    if (!text || !audible || document.hidden) return Promise.resolve(false);
    // Avoid huge voice queue backlog if multiple rapid events happen
    if (callQueue.length >= 2) {
      const dropped = callQueue.shift();
      if (dropped) dropped.resolve(false);
    }
    return new Promise(resolve => {
      callQueue.push({text, seat, resolve});
      startNextCall();
    });
  }

  function setEnabled(value) {
    audible = Boolean(value);
    if (!audible) stop();
    else { unlock(); syncBgm(); }
    try { localStorage.setItem(preference, audible ? "on" : "off"); } catch (_) {}
  }

  function setBgm(value) {
    bgmOn = Boolean(value);
    try { localStorage.setItem(bgmPref, bgmOn ? "on" : "off"); } catch (_) {}
    if (bgmOn && audible) { unlock(); syncBgm(); }
    else if (bgmEl && !bgmEl.paused) bgmEl.pause();
  }

  function autoStartOnGesture(e) {
    if (!audible || !bgmOn || document.hidden) return;
    if (!document.querySelector(".ddz-table")) return;
    if (e && e.target && e.target.closest && e.target.closest('[data-room="bgm"]')) return;
    if (!bgmEl || bgmEl.paused || !context || context.state !== "running") unlock();
  }
  for (const evt of ["pointerdown", "touchstart", "click", "keydown"]) {
    document.addEventListener(evt, autoStartOnGesture, {capture: true, passive: true});
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stop();
    else if (audible && bgmOn && document.querySelector(".ddz-table")) syncBgm();
  });

  window.DdzSound = {
    enabled: () => audible, setEnabled,
    bgmEnabled: () => bgmOn, setBgm,
    unlock, play, say, callUrl, stop
  };
})();
