/* Live Anubis Dou Dizhu view helpers & route entry (offline single-player removed). */
(function () {
  "use strict";
  const sound = window.DdzSound;
  const {faces, rank, beats, pattern} = window.DdzEngine;
  const suits = ["♠", "♥", "♣", "♦"];
  const face = card => (card < 52 ? suits[card % 4] : "") + faces[rank(card)];

  const LAND_KEY = "ail.ddz.orient.v2";
  const TIP_KEY = "ail.ddz.landtip.hide";
  let wantLandscape = false;
  let tipDismissed = false;
  try { wantLandscape = localStorage.getItem(LAND_KEY) === "landscape"; } catch (_) {}
  try { tipDismissed = sessionStorage.getItem(TIP_KEY) === "1"; } catch (_) {}

  function viewportMetrics() {
    const vv = window.visualViewport;
    const iw = window.innerWidth || document.documentElement.clientWidth || 390;
    const ih = window.innerHeight || document.documentElement.clientHeight || 740;
    const cw = document.documentElement.clientWidth || iw;
    const ch = document.documentElement.clientHeight || ih;
    const w = Math.max(240, Math.round(Math.min(iw, cw, vv ? vv.width : iw)));
    // Keep full WebView height when a mobile soft keyboard temporarily shrinks visualViewport.
    const vvh = vv && vv.height >= ih * 0.72 ? vv.height : ih;
    const h = Math.max(240, Math.round(Math.min(ih, ch, vvh)));
    const ox = Math.max(0, Math.round(vv && vv.height >= ih * 0.72 ? vv.offsetLeft : 0));
    const oy = Math.max(0, Math.round(vv && vv.height >= ih * 0.72 ? vv.offsetTop : 0));
    return {w, h, ox, oy};
  }
  function syncViewportMetrics() {
    const {w, h, ox, oy} = viewportMetrics();
    const root = document.documentElement.style;
    root.setProperty("--ddz-vw", w + "px");
    root.setProperty("--ddz-vh", h + "px");
    root.setProperty("--ddz-ox", ox + "px");
    root.setProperty("--ddz-oy", oy + "px");
  }
  function isPhone() {
    const {w, h} = viewportMetrics();
    return Math.min(w, h) <= 680;
  }
  function layoutClasses() {
    if (!isPhone()) return "";
    const {w, h} = viewportMetrics();
    if (w > h) return " ddz-land-native";
    return wantLandscape ? " ddz-land-rot" : "";
  }
  function canFullscreen() {
    const el = document.documentElement;
    return Boolean(document.fullscreenEnabled && el && (el.requestFullscreen || el.webkitRequestFullscreen));
  }
  function isFullscreen() {
    return Boolean(document.fullscreenElement || document.webkitFullscreenElement);
  }
  function layoutButton() {
    if (!isPhone()) return "";
    const {w, h} = viewportMetrics();
    if (w > h) return "";
    return '<button type="button" class="ddz-sound" data-room="orient">' + (wantLandscape ? '📱 切竖屏' : '📱 切横屏') + '</button>';
  }
  function landTipHtml() {
    if (!isPhone() || wantLandscape || tipDismissed) return "";
    const {w, h} = viewportMetrics();
    if (w > h) return "";
    return '<div class="ddz-orient-tip" role="note"><span>📱 建议横屏打牌，手牌一排铺开视野更大</span>' +
      '<button type="button" class="ddz-tip-go" data-room="orient">一键横屏</button>' +
      '<button type="button" class="ddz-tip-x" data-room="dismiss-tip" aria-label="关闭提示">×</button></div>';
  }
  function dismissLandTip(onUpdate) {
    tipDismissed = true;
    try { sessionStorage.setItem(TIP_KEY, "1"); } catch (_) {}
    if (onUpdate) onUpdate();
  }
  function fullscreenButton() {
    if (!canFullscreen()) return "";
    return '<button type="button" class="ddz-sound" data-room="fullscreen">' + (isFullscreen() ? '🗗 退出全屏' : '⛶ 全屏') + '</button>';
  }
  function toggleOrientation(onUpdate) {
    wantLandscape = !wantLandscape;
    try { localStorage.setItem(LAND_KEY, wantLandscape ? "landscape" : "portrait"); } catch (_) {}
    if (wantLandscape && screen.orientation && screen.orientation.lock) {
      screen.orientation.lock("landscape").catch(() => {});
    } else if (!wantLandscape && screen.orientation && screen.orientation.unlock) {
      try { screen.orientation.unlock(); } catch (_) {}
    }
    syncViewportMetrics();
    syncBodyLock();
    if (onUpdate) onUpdate();
  }
  function toggleFullscreen(onUpdate) {
    if (!canFullscreen()) return;
    const el = document.documentElement;
    const p = isFullscreen()
      ? (document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen && document.webkitExitFullscreen())
      : (el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen && el.webkitRequestFullscreen());
    Promise.resolve(p).then(() => {
      if (isFullscreen() && screen.orientation && screen.orientation.lock) {
        screen.orientation.lock("landscape").catch(() => {});
      }
      setTimeout(() => { syncViewportMetrics(); refreshLayoutClass(); if (onUpdate) onUpdate(); }, 100);
    }).catch(() => {});
  }
  function syncBodyLock() {
    syncViewportMetrics();
    const cls = layoutClasses();
    const lock = Boolean(cls && document.querySelector(".ddz-table"));
    document.body.classList.toggle("ddz-locked-view", lock);
    if (lock && (!document.activeElement || document.activeElement.tagName !== "INPUT")) {
      try { window.scrollTo(0, 0); } catch (_) {}
    }
  }
  function refreshLayoutClass() {
    syncViewportMetrics();
    const table = document.querySelector(".ddz-table");
    if (!table) { document.body.classList.remove("ddz-locked-view"); return; }
    const cls = layoutClasses();
    table.classList.toggle("ddz-land-native", cls.includes("ddz-land-native"));
    table.classList.toggle("ddz-land-rot", cls.includes("ddz-land-rot"));
    const lock = Boolean(cls);
    document.body.classList.toggle("ddz-locked-view", lock);
    if (lock && (!document.activeElement || document.activeElement.tagName !== "INPUT")) {
      try { window.scrollTo(0, 0); } catch (_) {}
    }
  }
  window.addEventListener("resize", refreshLayoutClass);
  window.addEventListener("orientationchange", () => {
    setTimeout(refreshLayoutClass, 80);
    setTimeout(refreshLayoutClass, 320);
  });
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", refreshLayoutClass);
    window.visualViewport.addEventListener("scroll", refreshLayoutClass);
  }

  function trackerHtml(myHand, playedCards) {
    const rem = [4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 1, 1];
    for (const c of (myHand || [])) rem[rank(c)] = Math.max(0, rem[rank(c)] - 1);
    for (const c of (playedCards || [])) rem[rank(c)] = Math.max(0, rem[rank(c)] - 1);
    const order = [14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0];
    const labels = ["3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A", "2", "小", "大"];
    return '<div class="ddz-tracker" aria-label="记牌器"><span class="ddz-tr-title">📊 记牌器</span>' +
      order.map(r => '<span class="ddz-tr-cell" data-left="' + rem[r] + '"' + (r < 13 && rem[r] === 4 ? ' data-quad="1"' : '') + '><span>' + labels[r] + '</span><b>' + rem[r] + '</b></span>').join('') +
      '</div>';
  }
  function doubleBadgesHtml(doubles, seat, isLandlord, openHand) {
    const f = doubles && doubles[seat];
    let tags = "";
    if (f === 2) tags += '<span class="ddz-dbl-badge x2">⚡ 加倍 ×2</span>';
    else if (f === 4) tags += '<span class="ddz-dbl-badge x4">🔥 超倍 ×4</span>';
    if (isLandlord && openHand) tags += '<span class="ddz-dbl-badge open">👁 明牌 ×2</span>';
    return tags ? '<div class="ddz-seat-tags">' + tags + '</div>' : "";
  }
  function openFanHtml(cards) {
    if (!Array.isArray(cards) || !cards.length) return "";
    return '<div class="ddz-open-fan">' + cards.slice().sort((a, b) => b - a).map(c => {
      const red = c === 56 || (c < 52 && [1, 3].includes(c % 4));
      const lbl = c === 56 ? "大王" : c === 52 ? "小王" : faces[rank(c)];
      return '<span class="ddz-open-chip' + (red ? " red" : "") + '">' + lbl + "</span>";
    }).join("") + "</div>";
  }
  function bombInfo(hand) {
    const byRank = Array.from({length: 15}, () => []);
    for (const c of hand) byRank[rank(c)].push(c);
    const groups = [];
    const set = new Set();
    for (let r = 0; r < 13; r++) {
      if (byRank[r].length === 4) {
        groups.push(byRank[r]);
        for (const c of byRank[r]) set.add(c);
      }
    }
    if (byRank[13].length && byRank[14].length) {
      const rocket = [byRank[13][0], byRank[14][0]];
      groups.push(rocket);
      set.add(rocket[0]); set.add(rocket[1]);
    }
    return {set, count: groups.length, groups};
  }
  function pickBomb(hand, last) {
    const {groups} = bombInfo(hand);
    for (const grp of groups) {
      if (beats(pattern(grp), last)) return grp;
    }
    return [];
  }
  function multHeat(mult) {
    const m = BigInt(mult || 1);
    return m >= 64n ? "god" : m >= 16n ? "hot" : m >= 4n ? "warm" : "";
  }
  function card(c, hand, selection, bombs = null) {
    const joker = c >= 52;
    const red = c === 56 || (!joker && [1, 3].includes(c % 4));
    const suit = joker ? "★" : suits[c % 4];
    const value = joker ? (c === 56 ? "大" : "小") : faces[rank(c)];
    const isBomb = Boolean(hand && bombs && bombs.has(c));
    const attrs = 'class="ddz-paper' + (red ? " red" : "") + (joker ? " joker" : "") + '"' + (isBomb ? ' data-bomb="1"' : "");
    const corner = '<span class="ddz-corner"><b>' + value + "</b><i>" + suit + "</i></span>";
    const mark = isBomb ? '<span class="ddz-bomb-mark" aria-hidden="true">炸</span>' : "";
    const faceArt = '<span class="ddz-pip" aria-hidden="true">' + (joker ? "王" : suit) + "</span>";
    return hand ? '<button type="button" ' + attrs + ' data-card="' + c + '" aria-label="' + face(c) + '" aria-pressed="' + (selection ? selection.has(c) : false) + '">' + corner + mark + faceArt + "</button>" : '<span ' + attrs + ' aria-label="' + face(c) + '">' + corner + faceArt + "</span>";
  }
  function selectCardButton(button, down, selection) {
    const c = Number(button.dataset.card);
    if (down) selection.add(c);
    else selection.delete(c);
    button.setAttribute("aria-pressed", String(down));
  }
  function bindHandDrag(hand, selection) {
    if (!hand || !window.PointerEvent) return;
    hand.style.touchAction = "none";
    hand.style.userSelect = "none";
    let drag = null, completed = false;
    hand.onpointerdown = e => {
      const button = e.target.closest("[data-card]");
      if (!button || !e.isPrimary || e.button !== 0) return;
      completed = false;
      drag = {id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, first: button,
        down: !selection.has(Number(button.dataset.card)),
        tiles: Array.from(hand.querySelectorAll("[data-card]"), b => ({b, rect: b.getBoundingClientRect()})).reverse()};
    };
    hand.onpointermove = e => {
      if (!drag || drag.id !== e.pointerId) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      const distance = Math.hypot(dx, dy);
      if (!drag.moved && distance < 6) return;
      if (!drag.moved) {
        hand.setPointerCapture(e.pointerId);
        selectCardButton(drag.first, drag.down, selection);
        drag.moved = true;
        sound.unlock();
        sound.play("select");
      }
      const steps = Math.max(1, Math.ceil(distance / 6));
      for (let i = 1; i <= steps; i++) {
        const x = drag.x + dx * i / steps, y = drag.y + dy * i / steps;
        const hit = drag.tiles.find(({rect}) => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom);
        if (hit) selectCardButton(hit.b, drag.down, selection);
      }
      drag.x = e.clientX; drag.y = e.clientY;
    };
    function finishDrag(e) {
      if (drag && e.pointerId === drag.id) {
        completed = drag.moved;
        drag = null;
      }
    }
    hand.onpointerup = hand.onpointercancel = finishDrag;
    hand.onlostpointercapture = e => {
      if (e.target === hand) finishDrag(e);
    };
    hand.addEventListener("click", e => {
      if (completed && e.detail !== 0) {
        completed = false;
        e.preventDefault(); e.stopPropagation();
      }
    }, true);
  }

  function isDdzHash() {
    const seg = location.hash.split("/")[1];
    return seg === "ddz";
  }
  const viewHelpers = {
    card, bindHandDrag, selectCardButton, bombInfo, pickBomb, multHeat,
    trackerHtml, doubleBadgesHtml, openFanHtml,
    layoutClasses, layoutButton, landTipHtml, dismissLandTip, fullscreenButton,
    toggleOrientation, toggleFullscreen, syncBodyLock, syncViewportMetrics
  };
  window.addEventListener("hashchange", function () {
    if (!isDdzHash() && window.DdzRoom) window.DdzRoom.leave();
  });
  window.addEventListener("pagehide", function () {
    sound.stop();
    if (window.DdzRoom) window.DdzRoom.leave();
  });
  window.addEventListener("pageshow", function (event) {
    if (event.persisted && isDdzHash() && window.AIL.pages.ddz) window.AIL.pages.ddz();
  });
  window.AIL.pages.ddz = function () {
    syncViewportMetrics();
    if (window.DdzRoom) window.DdzRoom.mount(viewHelpers);
  };
})();
