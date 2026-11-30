// Keep one media element so the player's first tap can also enable later computer turns.
// Upgraded with layered WebAudio arcade FX (bomb, rocket, double, superdouble, spring, alarm, combo),
// Chinese Web Speech voice fallback for new callouts, and an optional cheerful pentatonic BGM loop.
(function () {
  "use strict";
  const preference = "ail.ddz.sound";
  const bgmPref = "ail.ddz.bgm";
  const fallbackNotes = {
    select: [830], play: [650, 380], pass: [330], bid: [392, 587], turn: [740],
    bomb: [220, 105], rocket: [220, 785, 135], win: [523, 659, 784, 1047],
    lose: [370, 330, 247], test: [523, 659, 784],
    double: [523, 659, 784, 1047],
    superdouble: [392, 523, 659, 784, 1047, 1319],
    spring: [523, 587, 659, 784, 880, 1047, 1319],
    alarm: [880, 660, 880, 660],
    combo: [587, 740, 880],
    openhand: [659, 831, 988, 1319]
  };
  const synthOnly = new Set(["double", "superdouble", "spring", "alarm", "combo", "openhand"]);
  const ttsOnly = new Set([
    "加倍", "超级加倍", "不加倍", "明牌", "春天", "反春天",
    "我就剩一张牌了", "我就剩两张牌了", "连炸"
  ]);
  const cast = ["player", "male", "female"];
  const seatPitch = [1.06, 0.85, 1.24];
  function callUrl(text, seat) {
    return "/snd/ddz/table-voices/" + (cast[seat] || cast[0]) + "/" + encodeURIComponent(text) + ".wav?v=fa09d23379";
  }
  let audible = true;
  let bgmOn = false;
  try { audible = localStorage.getItem(preference) !== "off"; } catch (_) {}
  try { bgmOn = localStorage.getItem(bgmPref) === "on"; } catch (_) {}

  let media, speech, context, request = 0;
  const callQueue = [];
  let currentCall;
  const scheduled = new Map();
  const voices = new Set();
  let bgmTimer = null, bgmStep = 0, noiseBuffer = null;

  function stopBgm() {
    if (bgmTimer) { clearInterval(bgmTimer); bgmTimer = null; }
  }

  function startBgm() {
    stopBgm();
    if (!audible || !bgmOn || document.hidden || !context || context.state !== "running") return;
    // Cheerful Chinese pentatonic Dou Dizhu-style loop (C major pentatonic)
    const melody = [
      523, 659, 784, 659, 880, 784, 659, 587,
      523, 587, 659, 784, 880, 0,   784, 659,
      1047, 880, 784, 659, 784, 659, 587, 523,
      587, 659, 587, 440, 523, 0,   659, 0
    ];
    const bass = [262, 0, 196, 0, 220, 0, 196, 0, 262, 0, 196, 0, 220, 0, 294, 0];
    bgmTimer = setInterval(() => {
      if (!audible || !bgmOn || document.hidden || !context || context.state !== "running") { stopBgm(); return; }
      const now = context.currentTime;
      const m = melody[bgmStep % melody.length];
      const b = bass[bgmStep % bass.length];
      bgmStep++;
      if (m) {
        const osc = context.createOscillator(), g = context.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(m, now);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.055, now + 0.015);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
        osc.connect(g); g.connect(context.destination);
        osc.start(now); osc.stop(now + 0.2);
      }
      if (b) {
        const osc = context.createOscillator(), g = context.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(b, now);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.045, now + 0.01);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.17);
        osc.connect(g); g.connect(context.destination);
        osc.start(now); osc.stop(now + 0.18);
      }
    }, 215);
  }

  function stop() {
    request++;
    stopBgm();
    if (media) media.pause();
    if (window.speechSynthesis) { try { window.speechSynthesis.cancel(); } catch (_) {} }
    callQueue.splice(0).forEach(call => call.resolve(false));
    if (currentCall) currentCall.finish(false);
    for (const [timer, resolve] of scheduled) {
      clearTimeout(timer);
      resolve(false);
    }
    scheduled.clear();
    for (const voice of voices) {
      voice.disconnect();
      try { voice.stop(); } catch (_) {}
    }
    voices.clear();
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
      }
    } catch (_) {}
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!context && AudioContextClass) context = new AudioContextClass();
      if (context && context.state !== "running") {
        context.resume().then(() => { if (bgmOn) startBgm(); }).catch(() => {});
      } else if (bgmOn && !bgmTimer) {
        startBgm();
      }
    } catch (_) {}
  }

  function getNoiseBuffer() {
    if (noiseBuffer || !context) return noiseBuffer;
    const len = Math.floor(context.sampleRate * 0.45);
    const buf = context.createBuffer(1, len, context.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.35));
    noiseBuffer = buf;
    return buf;
  }

  function playNoiseBurst(startTime, dur, freq, gainPeak) {
    const buf = getNoiseBuffer();
    if (!buf || !context) return;
    const src = context.createBufferSource();
    src.buffer = buf;
    const filter = context.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(freq, startTime);
    filter.frequency.exponentialRampToValueAtTime(120, startTime + dur);
    const g = context.createGain();
    g.gain.setValueAtTime(gainPeak, startTime);
    g.gain.exponentialRampToValueAtTime(0.001, startTime + dur);
    src.connect(filter); filter.connect(g); g.connect(context.destination);
    voices.add(src);
    src.onended = () => { voices.delete(src); src.disconnect(); filter.disconnect(); g.disconnect(); };
    src.start(startTime);
    src.stop(startTime + dur);
  }

  function playTone(startTime, dur, f0, f1, type, peak) {
    if (!context) return;
    const osc = context.createOscillator(), g = context.createGain();
    osc.type = type || "triangle";
    osc.frequency.setValueAtTime(f0, startTime);
    if (f1 && f1 !== f0) osc.frequency.exponentialRampToValueAtTime(f1, startTime + dur);
    g.gain.setValueAtTime(0.001, startTime);
    g.gain.linearRampToValueAtTime(peak, startTime + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, startTime + dur);
    osc.connect(g); g.connect(context.destination);
    voices.add(osc);
    osc.onended = () => { voices.delete(osc); osc.disconnect(); g.disconnect(); };
    osc.start(startTime);
    osc.stop(startTime + dur + 0.01);
  }

  function synthesize(name) {
    if (!context || context.state !== "running") return false;
    const now = context.currentTime;
    if (name === "bomb") {
      playTone(now, 0.42, 130, 32, "sawtooth", 0.36);
      playTone(now, 0.38, 95, 28, "sine", 0.48);
      playNoiseBurst(now, 0.42, 1600, 0.42);
      return true;
    }
    if (name === "rocket") {
      playTone(now, 0.24, 240, 1650, "sawtooth", 0.22);
      playNoiseBurst(now, 0.22, 2600, 0.18);
      playTone(now + 0.22, 0.48, 140, 28, "sine", 0.52);
      playTone(now + 0.24, 0.44, 180, 36, "sawtooth", 0.32);
      playNoiseBurst(now + 0.22, 0.45, 2200, 0.46);
      return true;
    }
    if (name === "double") {
      [523, 659, 784, 1047].forEach((f, i) => playTone(now + i * 0.065, 0.18, f, f * 1.02, "triangle", 0.28));
      return true;
    }
    if (name === "superdouble") {
      playTone(now, 0.25, 196, 130, "sawtooth", 0.2);
      [392, 523, 659, 784, 1047, 1319].forEach((f, i) => playTone(now + i * 0.055, 0.24, f, f * 1.03, "triangle", 0.3));
      return true;
    }
    if (name === "spring") {
      [523, 587, 659, 784, 880, 1047, 1175, 1319, 1568].forEach((f, i) => playTone(now + i * 0.055, 0.28, f, f, "sine", 0.24));
      return true;
    }
    if (name === "alarm") {
      [880, 660, 880, 660].forEach((f, i) => playTone(now + i * 0.09, 0.085, f, f, "square", 0.16));
      return true;
    }
    if (name === "combo") {
      playNoiseBurst(now, 0.12, 2800, 0.12);
      [587, 740, 880, 1175].forEach((f, i) => playTone(now + i * 0.05, 0.16, f, f, "triangle", 0.22));
      return true;
    }
    if (name === "openhand") {
      [659, 831, 988, 1319].forEach((f, i) => playTone(now + i * 0.06, 0.25, f, f * 1.01, "sine", 0.24));
      return true;
    }
    const duration = name === "test" ? .27 : .12;
    (fallbackNotes[name] || []).forEach((pitch, i) => {
      playTone(now + i * duration, duration, pitch, pitch, "triangle", 0.3);
    });
    return true;
  }

  async function start(name) {
    if (!audible || document.hidden) return false;
    const id = ++request;
    // Layer enhanced WebAudio shockwave for bomb/rocket & pure-synth cues immediately.
    if (synthOnly.has(name)) {
      try { return synthesize(name); } catch (_) { return false; }
    }
    if (name === "bomb" || name === "rocket") {
      try { synthesize(name); } catch (_) {}
    }
    if (media) {
      try {
        media.src = "snd/ddz/" + name + ".wav";
        await media.play();
        return id === request;
      } catch (_) {
        if (id !== request || !audible || document.hidden) return false;
      }
    }
    try { return synthesize(name); } catch (_) { return false; }
  }

  function play(name, delaySeconds = 0) {
    if (!Object.hasOwn(fallbackNotes, name) || !audible || document.hidden) return Promise.resolve(false);
    if (delaySeconds <= 0) return start(name);
    return new Promise(resolve => {
      const timer = setTimeout(() => {
        scheduled.delete(timer);
        resolve(start(name));
      }, delaySeconds * 1000);
      scheduled.set(timer, resolve);
    });
  }

  function speakTts(text, seat, done) {
    try {
      const synth = window.speechSynthesis;
      if (!synth || typeof SpeechSynthesisUtterance !== "function") { done(false); return; }
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "zh-CN";
      u.rate = 1.18;
      u.pitch = seatPitch[seat] || 1.05;
      u.volume = 0.95;
      const list = synth.getVoices ? synth.getVoices() : [];
      const zh = list.find(v => /^zh[-_]?CN/i.test(v.lang)) || list.find(v => /^zh/i.test(v.lang));
      if (zh) u.voice = zh;
      u.onend = () => done(true);
      u.onerror = () => done(false);
      synth.speak(u);
    } catch (_) {
      done(false);
    }
  }

  function startNextCall() {
    if (currentCall || !callQueue.length) return;
    const call = callQueue.shift();
    currentCall = call;
    let bufferSource;
    let fallbackStarted = false;
    const url = callUrl(call.text, call.seat);
    const timeout = setTimeout(() => finish(false), 3800);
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
        bufferSource.disconnect();
      }
      currentCall = null;
      if (media) media.volume = 1;
      call.resolve(played);
      startNextCall();
    }
    async function fallback() {
      if (currentCall !== call || fallbackStarted) return;
      fallbackStarted = true;
      if (!ttsOnly.has(call.text) && context && context.state === "running") {
        try {
          const response = await fetch(url);
          if (response.ok) {
            const buffer = await context.decodeAudioData(await response.arrayBuffer());
            if (currentCall !== call) return;
            bufferSource = context.createBufferSource();
            bufferSource.buffer = buffer;
            bufferSource.connect(context.destination);
            bufferSource.onended = () => finish(true);
            bufferSource.start();
            return;
          }
        } catch (_) {}
      }
      speakTts(call.text, call.seat, finish);
    }
    call.finish = finish;
    if (ttsOnly.has(call.text) || !speech) { fallback(); return; }
    if (media) media.volume = .35;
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
    return new Promise(resolve => {
      callQueue.push({text, seat, resolve});
      startNextCall();
    });
  }

  function setEnabled(value) {
    audible = Boolean(value);
    if (!audible) stop();
    else { unlock(); if (bgmOn) startBgm(); }
    try { localStorage.setItem(preference, audible ? "on" : "off"); } catch (_) {}
  }

  function setBgm(value) {
    bgmOn = Boolean(value);
    try { localStorage.setItem(bgmPref, bgmOn ? "on" : "off"); } catch (_) {}
    if (bgmOn && audible) { unlock(); startBgm(); }
    else stopBgm();
  }

  document.addEventListener("visibilitychange", () => { if (document.hidden) stop(); });
  window.DdzSound = {
    enabled: () => audible, setEnabled,
    bgmEnabled: () => bgmOn, setBgm,
    unlock, play, say, callUrl, stop
  };
})();
