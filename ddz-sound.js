// Keep one media element so the player's first tap can also enable later computer turns.
(function () {
  "use strict";
  const preference = "ail.ddz.sound";
  const fallbackNotes = {
    select: [830], play: [650, 380], pass: [330], bid: [392, 587], turn: [740],
    bomb: [220, 105], rocket: [220, 785, 135], win: [523, 659, 784, 1047],
    lose: [370, 330, 247], test: [523, 659, 784]
  };
  let audible = true;
  try { audible = localStorage.getItem(preference) !== "off"; } catch (_) {}

  let media, context, request = 0;
  const scheduled = new Map();
  const voices = new Set();

  function stop() {
    request++;
    if (media) media.pause();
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
      }
    } catch (_) {}
    // Unlock this independent playback path in the same user gesture. It is used
    // only when the media element or sound asset fails.
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!context && AudioContextClass) context = new AudioContextClass();
      if (context && context.state !== "running") context.resume().catch(() => {});
    } catch (_) {}
  }

  function synthesize(name) {
    if (!context || context.state !== "running") return false;
    const duration = name === "test" ? .27 : .12;
    fallbackNotes[name].forEach((pitch, i) => {
      const start = context.currentTime + i * duration, end = start + duration;
      const voice = context.createOscillator(), gain = context.createGain();
      voice.type = "triangle";
      voice.frequency.value = pitch;
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(.34, start + .01);
      gain.gain.exponentialRampToValueAtTime(.025, end - .014);
      gain.gain.linearRampToValueAtTime(0, end);
      voice.connect(gain);
      gain.connect(context.destination);
      voices.add(voice);
      voice.onended = () => { voices.delete(voice); voice.disconnect(); gain.disconnect(); };
      voice.start(start);
      voice.stop(end);
    });
    return true;
  }

  async function start(name) {
    if (!audible || document.hidden) return false;
    const id = ++request;
    if (media) {
      try {
        media.src = "snd/ddz/" + name + ".wav";
        // play() must be called before the trusted click handler yields.
        await media.play();
        return id === request;
      } catch (_) {
        // A new cue, mute, or leaving the game may have canceled this request.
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

  function setEnabled(value) {
    audible = Boolean(value);
    if (!audible) stop();
    try { localStorage.setItem(preference, audible ? "on" : "off"); } catch (_) {}
  }

  document.addEventListener("visibilitychange", () => { if (document.hidden) stop(); });
  window.DdzSound = { enabled: () => audible, setEnabled, unlock, play, stop };
})();
