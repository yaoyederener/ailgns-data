// AiLGNS 域名战斗竞技场 · 旗舰实时真人联机主控壳（4 大 3A 模式 + Durable Objects 真人匹配/好友房 + 零打断快选强化）
(function () {
  "use strict";

  var AR = window.ARENA;
  var MP = AR.MP;
  var cv = document.getElementById("arena-canvas");
  var ctx = cv.getContext("2d");
  var hudTop = document.getElementById("hud-top");
  var weaponBar = document.getElementById("weapon-bar");
  var attractBar = document.getElementById("attract-bar");
  var attractTitle = document.getElementById("attract-title");
  var attractDesc = document.getElementById("attract-desc");
  var onlineCountTxt = document.getElementById("online-count-txt");
  var openRoomsRow = document.getElementById("open-rooms-row");
  var matchCta = document.getElementById("match-cta");
  var createRoomCta = document.getElementById("create-room-cta");
  var roomCodeInp = document.getElementById("room-code-inp");
  var joinRoomCta = document.getElementById("join-room-cta");
  var playCta = document.getElementById("play-cta");
  var modeCta = document.getElementById("mode-cta");
  var mpErr = document.getElementById("mp-err");
  var mpPill = document.getElementById("mp-pill");
  var mpWaitBar = document.getElementById("mp-wait-bar");
  var mwCode = document.getElementById("mw-code");
  var mwModeTag = document.getElementById("mw-mode-tag");
  var mwCopyBtn = document.getElementById("mw-copy-btn");
  var mwLeaveBtn = document.getElementById("mw-leave-btn");
  var mwSeats = document.getElementById("mw-seats");
  var mwStatus = document.getElementById("mw-status");
  var mwStartBtn = document.getElementById("mw-start-btn");
  var mpCountdown = document.getElementById("mp-countdown");
  var mpCdNum = document.getElementById("mp-cd-num");
  var mpCdSub = document.getElementById("mp-cd-sub");
  var qpBar = document.getElementById("quick-perk-bar");
  var qpTitle = document.getElementById("qp-title");
  var qpList = document.getElementById("qp-list");
  var qpFill = document.getElementById("qp-bar-fill");
  var pickOverlay = document.getElementById("pick-overlay");
  var pickTitle = document.getElementById("pick-title");
  var pickSub = document.getElementById("pick-sub");
  var pickGrid = document.getElementById("pick-grid");
  var pickFt = document.getElementById("pick-ft");
  var resultOverlay = document.getElementById("result-overlay");
  var resBadge = document.getElementById("res-badge");
  var resTitle = document.getElementById("res-title");
  var resWho = document.getElementById("res-who");
  var resRank = document.getElementById("res-rank");
  var resStats = document.getElementById("res-stats");
  var resAgain = document.getElementById("res-again");
  var resNext = document.getElementById("res-next");
  var keysHint = document.getElementById("keys-hint");
  var touchLayer = document.getElementById("touch-layer");
  var sfxBtn = document.getElementById("sfx-btn");
  var spectateBtn = document.getElementById("spectate-btn");
  var rankPill = document.getElementById("rank-pill");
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

  var ORDER = ["duel", "smash", "sword", "survivor"];
  var MODE_LABEL = {
    duel: "1v1 孤影死斗",
    smash: "浮空神殿",
    sword: "巨刃无双",
    survivor: "六兵无双"
  };

  var curId = "duel";
  var curGame = null;
  var playing = false;
  var paused = false;
  var onlineMode = false;
  var lastResultOnline = false;
  var profile = { name: "发财.ailgns", tier: "vip", num: 1, color: "#f59e0b", cape: "#581c87" };

  // 非阻塞快捷强化状态
  var qpActive = null;
  var qpTimerId = null;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : c === '"' ? "&quot;" : "&#39;";
    });
  }

  function showErr(msg) {
    if (!mpErr) return;
    if (!msg) { mpErr.hidden = true; mpErr.textContent = ""; return; }
    mpErr.textContent = "⚠️ " + msg;
    mpErr.hidden = false;
  }

  function refreshRankUI() {
    if (!AR.STATS) return;
    var rk = AR.STATS.getRank();
    if (rankPill) {
      rankPill.textContent = rk.icon + " " + rk.title + " · " + rk.score;
      rankPill.style.borderColor = rk.color;
    }
    return rk;
  }

  function syncTouchVis() {
    var small = window.innerWidth <= 900 || ("ontouchstart" in window && navigator.maxTouchPoints > 0);
    var inActivePlay = playing && !paused && (!onlineMode || (MP && MP.getRoom() && MP.getRoom().phase === "playing" && !MP.isSpectator()));
    touchLayer.classList.toggle("show", inActivePlay && small);
    if (spectateBtn) spectateBtn.hidden = !(playing || onlineMode);
    if (keysHint) keysHint.hidden = !inActivePlay;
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

  function clamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }

  function hideQuickPerk() {
    if (qpTimerId) { clearTimeout(qpTimerId); qpTimerId = null; }
    qpActive = null;
    if (qpBar) qpBar.hidden = true;
  }

  function pickQuickPerk(idx) {
    if (!qpActive) return;
    var cfg = qpActive;
    var item = (cfg.items || [])[idx] || (cfg.items || [])[0];
    hideQuickPerk();
    if (item && cfg.onPick) cfg.onPick(item, idx);
  }

  function showQuickPerk(cfg) {
    hideQuickPerk();
    if (!cfg || !cfg.items || !cfg.items.length) return;
    qpActive = cfg;
    qpTitle.textContent = cfg.title || "⚡ 升级强化";
    qpList.innerHTML = "";
    cfg.items.forEach(function (it, idx) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "qp-btn";
      b.innerHTML = '<span class="qp-key">' + (idx + 1) + '</span><span>' + esc(it.icon || "✨") + '</span><span class="qp-nm">' + esc(it.name) + '</span>';
      b.addEventListener("click", function () { pickQuickPerk(idx); });
      qpList.appendChild(b);
    });
    var dur = Math.max(2500, cfg.timeout || 6500);
    qpFill.style.transition = "none";
    qpFill.style.transform = "scaleX(1)";
    qpBar.hidden = false;
    void qpFill.offsetWidth;
    qpFill.style.transition = "transform " + dur + "ms linear";
    qpFill.style.transform = "scaleX(0)";
    qpTimerId = setTimeout(function () { pickQuickPerk(0); }, dur);
  }

  window.addEventListener("keydown", function (e) {
    if (!qpActive) return;
    if (document.activeElement && document.activeElement.tagName === "INPUT") return;
    if (e.key === "1") pickQuickPerk(0);
    else if (e.key === "2") pickQuickPerk(1);
    else if (e.key === "3") pickQuickPerk(2);
  });

  var host = {
    getProfile: function () { return Object.assign({}, profile); },
    getSize: function () { return { w: W, h: H }; },
    input: input,
    setHud: function (html) { hudTop.innerHTML = html || ""; },
    setUltReady: function (ready) { btnUlt.classList.toggle("ready", !!ready); },
    setCooldowns: function (obj) {
      if (!obj) return;
      if (obj.alt !== undefined) btnAlt.style.setProperty("--cd", clamp01(obj.alt).toFixed(3));
      if (obj.dash !== undefined) btnDash.style.setProperty("--cd", clamp01(obj.dash).toFixed(3));
      if (obj.ult !== undefined) btnUlt.style.setProperty("--cd", clamp01(obj.ult).toFixed(3));
    },
    setWeaponBar: function (options, activeId, onSelect) {
      if (!options || !options.length) {
        weaponBar.hidden = true;
        weaponBar.innerHTML = "";
        return;
      }
      weaponBar.innerHTML = "";
      options.forEach(function (op) {
        var b = document.createElement("button");
        b.type = "button";
        b.className = "wb-btn" + (op.id === activeId ? " on" : "");
        b.textContent = (op.icon ? op.icon + " " : "") + op.label;
        b.addEventListener("click", function () {
          Array.prototype.forEach.call(weaponBar.querySelectorAll(".wb-btn"), function (x) {
            x.classList.toggle("on", x === b);
          });
          if (onSelect) onSelect(op.id);
        });
        weaponBar.appendChild(b);
      });
      weaponBar.hidden = false;
    },
    showQuickPerk: showQuickPerk,
    hideQuickPerk: hideQuickPerk,
    showPick: function (cfg) {
      // 联机模式严禁弹出全屏阻塞框
      if (onlineMode) return;
      paused = true;
      syncTouchVis();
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
          '<div class="po-foot"><span class="po-cost">' + (it.costText || "") + '</span></div>';
        if (it.onLock) {
          var lb = document.createElement("button");
          lb.type = "button";
          lb.className = "po-lock" + (it.locked ? " locked" : "");
          lb.textContent = it.lockLabel || (it.locked ? "🔒 已锁" : "🔓 锁格");
          lb.addEventListener("click", function (ev) {
            ev.stopPropagation();
            it.onLock(it, idx);
          });
          b.querySelector(".po-foot").appendChild(lb);
        }
        b.addEventListener("click", function () {
          if (b.disabled) return;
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
      hideQuickPerk();
      pickOverlay.hidden = true;
      paused = !res.online;
      playing = false;
      lastResultOnline = !!res.online;
      syncTouchVis();
      resBadge.textContent = res.badge || (res.win ? "🏆 胜利" : "💀 败北");
      resTitle.textContent = res.title || (res.win ? "制霸竞技场！" : "再来一局报仇！");
      resWho.textContent = AR.formatBadge(profile) + (res.note ? " · " + res.note : "");
      var rk = refreshRankUI();
      if (resRank && rk) {
        var prog = rk.nextScore > rk.score ? (" · 距下一段位差 " + (rk.nextScore - rk.score) + " 分") : " · 最高荣耀段位";
        resRank.textContent = rk.icon + " " + rk.title + "（" + rk.score + " 分" + prog + "）";
      }
      resStats.innerHTML = (res.stats || []).map(function (s) {
        var k = Array.isArray(s) ? s[0] : (s.label || s.k || "");
        var v = Array.isArray(s) ? s[1] : (s.value !== undefined ? s.value : (s.v !== undefined ? s.v : ""));
        return '<div class="res-stat"><span>' + esc(k) + '</span><b>' + esc(v) + '</b></div>';
      }).join("");
      if (lastResultOnline && MP && MP.isConnected()) {
        resAgain.disabled = false;
        resAgain.textContent = "⚔️ 再来一局（与对手再战）";
        resNext.textContent = "退出房间回大厅";
      } else {
        resAgain.disabled = false;
        resAgain.textContent = "⚔️ 再来一局";
        resNext.textContent = "换下一个模式 →";
      }
      resultOverlay.hidden = false;
    },
    hideOverlays: function () {
      hideQuickPerk();
      pickOverlay.hidden = true;
      resultOverlay.hidden = true;
      paused = false;
      syncTouchVis();
    }
  };

  function updateMpPill() {
    if (!mpPill) return;
    if (onlineMode && MP && MP.isConnected()) {
      var r = MP.getRoom();
      var cnt = r && r.players ? r.players.filter(function (p) { return !p.spectator; }).length : 1;
      var maxP = (r && r.maxPlayers) || 2;
      var rtt = MP.getRtt();
      mpPill.classList.add("in-room");
      mpPill.querySelector("span").textContent = "房 #" + (r ? r.code : "----") + " · " + cnt + "/" + maxP + (rtt ? " · " + rtt + "ms" : "");
    } else {
      var lob = MP ? MP.getLobby() : null;
      var tot = lob ? (lob.onlineTotal || 0) : 0;
      mpPill.classList.remove("in-room");
      mpPill.querySelector("span").textContent = tot > 0 ? ("在线 " + tot + " 真人") : "联机就绪";
    }
  }

  function renderLobbyBanner(lob) {
    if (!lob) return;
    var tot = lob.onlineTotal || 0;
    var modeCnt = (lob.byMode && lob.byMode[curId]) || 0;
    if (onlineCountTxt) {
      onlineCountTxt.textContent = tot > 0
        ? ("实时真人在线 " + tot + " 人 · 本模式 " + modeCnt + " 人")
        : "实时真人联机已就绪 · 匹配或开房秒开对决";
    }
    if (openRoomsRow) {
      var waiting = (lob.rooms || []).filter(function (r) {
        return r.players < r.maxPlayers && (r.phase === "waiting" || r.mode === "sword" || r.mode === "survivor");
      });
      if (waiting.length > 0 && !onlineMode) {
        openRoomsRow.innerHTML = waiting.slice(0, 4).map(function (r) {
          var mName = MODE_LABEL[r.mode] || r.mode;
          return '<button type="button" class="open-room-chip" data-join="' + esc(r.code) + '" data-mode="' + esc(r.mode) + '">' +
            '⚡ <b>#' + esc(r.code) + '</b> ' + esc(r.hostName || "真人") + ' · ' + esc(mName) + ' (' + r.players + '/' + r.maxPlayers + ') 点此秒进</button>';
        }).join("");
        openRoomsRow.hidden = false;
      } else {
        openRoomsRow.hidden = true;
        openRoomsRow.innerHTML = "";
      }
    }
    updateMpPill();
  }

  function renderWaitRoom(room) {
    if (!onlineMode || !room) {
      mpWaitBar.hidden = true;
      mpCountdown.hidden = true;
      return;
    }
    var active = (room.players || []).filter(function (p) { return !p.spectator; });
    var myPid = MP.getPid();
    mwCode.textContent = room.code || "----";
    mwModeTag.textContent = MODE_LABEL[room.mode] || room.mode;

    var seatsHtml = "";
    var totalSlots = Math.max(2, Math.min(4, room.maxPlayers || 2));
    for (var i = 0; i < Math.max(totalSlots, active.length); i++) {
      var p = active[i];
      if (p) {
        var ico = p.tier === "vip" ? "👑 " : (p.tier === "genesis" ? "🏅 " : "");
        var isMe = p.pid === myPid;
        seatsHtml += '<div class="mw-seat' + (isMe ? " me" : "") + '">' +
          '<div class="mw-seat-nm">' + ico + esc(p.name) + '</div>' +
          '<div class="mw-seat-sub">' + (isMe ? "我 · 真人" : "真人就位") + (p.pid === room.hostPid ? " · 房主" : "") + '</div></div>';
      } else {
        seatsHtml += '<div class="mw-seat empty">等待真人对手加入…</div>';
      }
    }
    mwSeats.innerHTML = seatsHtml;

    if (room.phase === "waiting") {
      attractBar.hidden = true;
      mpWaitBar.hidden = false;
      mpCountdown.hidden = true;
      mwStatus.textContent = active.length < 2
        ? "等待第 2 位真人加入（公开匹配中，也可点上方「复制约战链接」发给朋友秒开）"
        : "真人已集结完毕，准备开战！";
      mwStartBtn.hidden = !(MP.isHost() && active.length >= 2);
    } else if (room.phase === "countdown") {
      attractBar.hidden = true;
      mpWaitBar.hidden = false;
      mpCountdown.hidden = false;
      mwStartBtn.hidden = true;
      mwStatus.textContent = "🔥 真人对手已就位！即将开战，请准备操作！";
    } else if (room.phase === "playing" || room.phase === "round_break") {
      attractBar.hidden = true;
      mpWaitBar.hidden = true;
      mpCountdown.hidden = true;
      resultOverlay.hidden = true;
      playing = true;
      paused = false;
    } else if (room.phase === "ended") {
      mpWaitBar.hidden = true;
      mpCountdown.hidden = true;
      if (!resultOverlay.hidden && lastResultOnline) {
        var voted = active.filter(function (p) { return p.rematch; }).length;
        var meVoted = active.some(function (p) { return p.pid === myPid && p.rematch; });
        if (active.length < 2) {
          resAgain.disabled = true;
          resAgain.textContent = "对手已离场 · 请退回大厅重新匹配";
        } else if (meVoted) {
          resAgain.disabled = true;
          resAgain.textContent = "⏳ 已准备再来一局（" + voted + "/" + active.length + "）";
        } else if (voted > 0) {
          resAgain.disabled = false;
          resAgain.textContent = "⚔️ 对手发起再战！点此立刻开打";
        }
      }
    }
    updateMpPill();
    syncTouchVis();
  }

  function updateProfileStyle() {
    var raw = (nameInp.value || "").trim() || "发财.ailgns";
    if (raw.indexOf(".") < 0) raw += ".ailgns";
    profile.name = raw;
    if (profile.tier === "vip") { profile.num = 1; profile.color = "#f59e0b"; profile.cape = "#581c87"; }
    else if (profile.tier === "genesis") { profile.num = 520; profile.color = "#fbbf24"; profile.cape = "#7f1d1d"; }
    else { profile.num = 0; profile.color = "#38bdf8"; profile.cape = "#1e3a8a"; }
    if (curGame && curGame.onProfile) curGame.onProfile(host.getProfile());
    if (onlineMode && MP && MP.isConnected()) MP.sendProfile(host.getProfile());
  }

  function loadGame(id, autoStart, keepOnline) {
    var factory = AR.GAMES[id];
    if (!factory) return;
    if (!keepOnline && onlineMode && MP) {
      onlineMode = false;
      MP.leaveRoom(true);
      mpWaitBar.hidden = true;
      mpCountdown.hidden = true;
    }
    curId = id;
    Array.prototype.forEach.call(document.querySelectorAll(".lab-tab"), function (b) {
      b.classList.toggle("on", b.getAttribute("data-game") === id);
    });
    host.hideOverlays();
    host.setWeaponBar(null);
    host.setCooldowns({ alt: 0, dash: 0, ult: 0 });
    host.setUltReady(false);
    showErr("");
    playing = !!autoStart;
    curGame = factory(host);
    attractTitle.textContent = curGame.title || "";
    attractDesc.textContent = curGame.desc || "";
    keysHint.textContent = curGame.keysHint || "WASD 移动 · 左键/J 攻击 · 右键/K 弹反/重击 · Space 冲刺 · Q 奥义";
    setButtonLabels(curGame.touchLabels);
    if (curGame.modeToggleLabel && !keepOnline) {
      modeCta.hidden = false;
      modeCta.textContent = curGame.modeToggleLabel();
    } else {
      modeCta.hidden = true;
    }
    attractBar.hidden = playing || !!keepOnline;
    resize();
    if (!keepOnline) curGame.start(playing);
    syncTouchVis();
    updateMpPill();
    if (MP && !keepOnline) renderLobbyBanner(MP.getLobby());
    try {
      var rCode = keepOnline && MP && MP.getRoom() ? MP.getRoom().code : "";
      history.replaceState(null, "", "#" + id + (rCode ? "?room=" + rCode : ""));
    } catch (e) {}
  }

  function returnLobby() {
    if (onlineMode && MP) MP.leaveRoom(true);
    onlineMode = false;
    playing = false;
    host.hideOverlays();
    mpWaitBar.hidden = true;
    mpCountdown.hidden = true;
    attractBar.hidden = false;
    showErr("");
    if (curGame) curGame.start(false);
    updateMpPill();
    syncTouchVis();
    if (MP) MP.fetchLobby();
    try { history.replaceState(null, "", "#" + curId); } catch (e) {}
  }

  function setBusy(busy, label) {
    matchCta.disabled = busy;
    createRoomCta.disabled = busy;
    joinRoomCta.disabled = busy;
    matchCta.textContent = busy ? (label || "⏳ 连接实时对战房…") : "⚔️ 实时匹配真人";
  }

  function enterOnlinePromise(p, busyText) {
    showErr("");
    setBusy(true, busyText);
    return p.then(function (welcome) {
      setBusy(false);
      var room = welcome && welcome.room;
      onlineMode = true;
      if (room && room.mode && room.mode !== curId && AR.GAMES[room.mode]) {
        loadGame(room.mode, false, true);
      }
      if (curGame && curGame.onNetRoom) curGame.onNetRoom(room, welcome.pid, false);
      renderWaitRoom(room);
      try { history.replaceState(null, "", "#" + curId + "?room=" + room.code); } catch (e) {}
      return welcome;
    }).catch(function (err) {
      setBusy(false);
      onlineMode = false;
      showErr((err && err.message) || "联机失败，请稍后重试");
    });
  }

  function copyInviteLink() {
    var r = MP && MP.getRoom();
    if (!r || !r.code) return;
    var url = location.origin + location.pathname + "#" + (r.mode || curId) + "?room=" + r.code;
    var done = function () {
      var old = mwCopyBtn.textContent;
      mwCopyBtn.textContent = "✅ 已复制链接！发给好友点开即打";
      setTimeout(function () { mwCopyBtn.textContent = old; }, 2200);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(done).catch(function () { prompt("复制发给好友即可进房对打：", url); });
    } else {
      prompt("复制发给好友即可进房对打：", url);
    }
  }

  // ---------- 绑定实时联机事件 ----------
  if (MP) {
    MP.on("lobby", renderLobbyBanner);
    MP.on("rtt", updateMpPill);
    MP.on("room_state", function (room) {
      if (!onlineMode || !room) return;
      if (curGame && curGame.onNetRoom) curGame.onNetRoom(room, MP.getPid(), false);
      renderWaitRoom(room);
    });
    MP.on("match_start", function (msg) {
      if (!onlineMode) return;
      playing = true; paused = false;
      host.hideOverlays();
      mpWaitBar.hidden = true;
      mpCountdown.hidden = true;
      if (curGame && curGame.onNetMatchStart) curGame.onNetMatchStart(msg);
      renderWaitRoom(msg.room);
      AR.SFX.levelup();
    });
    MP.on("round_end", function (msg) {
      if (!onlineMode) return;
      if (curGame && curGame.onNetRoundEnd) curGame.onNetRoundEnd(msg);
      renderWaitRoom(msg.room);
    });
    MP.on("match_end", function (msg) {
      if (!onlineMode) return;
      playing = false;
      if (curGame && curGame.onNetMatchEnd) curGame.onNetMatchEnd(msg);
      renderWaitRoom(msg.room);
    });
    MP.on("state", function (msg) {
      if (onlineMode && curGame && curGame.onNetState) curGame.onNetState(msg);
    });
    MP.on("event", function (msg) {
      if (onlineMode && curGame && curGame.onNetEvent) curGame.onNetEvent(msg);
    });
    MP.on("disconnected", function () {
      if (!onlineMode) return;
      returnLobby();
      showErr("房间连接已断开，请重新匹配或加入房间");
    });
  }

  // ---------- UI 交互绑定 ----------
  document.getElementById("lab-tabs").addEventListener("click", function (e) {
    var b = e.target.closest(".lab-tab");
    if (!b) return;
    loadGame(b.getAttribute("data-game"), false, false);
  });

  document.getElementById("tier-seg").addEventListener("click", function (e) {
    var b = e.target.closest(".tier-btn");
    if (!b) return;
    profile.tier = b.getAttribute("data-tier");
    Array.prototype.forEach.call(document.querySelectorAll(".tier-btn"), function (x) {
      x.classList.toggle("on", x === b);
    });
    updateProfileStyle();
  });
  nameInp.addEventListener("input", updateProfileStyle);

  sfxBtn.addEventListener("click", function () {
    var m = AR.SFX.toggle();
    sfxBtn.textContent = m ? "🔇" : "🔊";
  });

  spectateBtn.addEventListener("click", returnLobby);
  mwLeaveBtn.addEventListener("click", returnLobby);
  mwCopyBtn.addEventListener("click", copyInviteLink);
  mwStartBtn.addEventListener("click", function () { if (MP) MP.sendStartNow(); });
  mpPill.addEventListener("click", function () {
    if (onlineMode && MP && MP.isConnected()) copyInviteLink();
    else if (MP) MP.fetchLobby();
  });

  matchCta.addEventListener("click", function () {
    if (!MP) return;
    enterOnlinePromise(MP.quickMatch(curId, host.getProfile(), "katana"), "⏳ 正在匹配真人对手…");
  });

  createRoomCta.addEventListener("click", function () {
    if (!MP) return;
    enterOnlinePromise(MP.createFriendRoom(curId, host.getProfile(), "katana"), "⏳ 正在创建好友房…");
  });

  joinRoomCta.addEventListener("click", function () {
    if (!MP) return;
    var code = (roomCodeInp.value || "").trim().toUpperCase().replace(/[^0-9A-Z]/g, "");
    if (code.length < 4) { showErr("请输入好友发给你的 4 位房号"); roomCodeInp.focus(); return; }
    enterOnlinePromise(MP.joinRoom(code, curId, host.getProfile(), "katana"), "⏳ 正在加入房间 #" + code + "…");
  });

  roomCodeInp.addEventListener("keydown", function (e) {
    if (e.key === "Enter") joinRoomCta.click();
  });

  openRoomsRow.addEventListener("click", function (e) {
    var btn = e.target.closest(".open-room-chip");
    if (!btn || !MP) return;
    var code = btn.getAttribute("data-join");
    var m = btn.getAttribute("data-mode") || curId;
    enterOnlinePromise(MP.joinRoom(code, m, host.getProfile(), "katana"), "⏳ 正在加入 #" + code + "…");
  });

  playCta.addEventListener("click", function () {
    if (onlineMode && MP) { MP.leaveRoom(true); onlineMode = false; }
    playing = true;
    attractBar.hidden = true;
    mpWaitBar.hidden = true;
    mpCountdown.hidden = true;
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
    if (lastResultOnline && onlineMode && MP && MP.isConnected()) {
      MP.sendRematch();
      resAgain.disabled = true;
      resAgain.textContent = "⏳ 已准备再来一局，等待对手确认…";
      return;
    }
    playing = true;
    host.hideOverlays();
    attractBar.hidden = true;
    if (curGame) curGame.start(true);
    syncTouchVis();
    AR.SFX.levelup();
  });

  resNext.addEventListener("click", function () {
    if (lastResultOnline) {
      returnLobby();
      return;
    }
    var idx = (ORDER.indexOf(curId) + 1) % ORDER.length;
    loadGame(ORDER[idx], false, false);
  });

  // 自动大厅人数刷新（每 8 秒，仅大厅页可见时）
  if (MP) {
    MP.fetchLobby();
    setInterval(function () {
      if (!document.hidden && !onlineMode) MP.fetchLobby();
    }, 8000);
  }

  // 主循环（含 3-2-1 精准实时倒计时渲染）
  var last = performance.now(), acc = 0, STEP = 1 / 60;
  function loop(now) {
    var dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    if (onlineMode && MP && MP.getRoom() && MP.getRoom().phase === "countdown") {
      var leftMs = Math.max(0, (MP.getRoom().countdownEndAt || 0) - Date.now());
      var sec = Math.max(1, Math.ceil(leftMs / 1000));
      if (mpCdNum.textContent !== String(sec)) {
        mpCdNum.textContent = String(sec);
        mpCdSub.textContent = "真人对手已就位 · 准备操作！";
      }
    }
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

  window.__ARENA_LAB__ = {
    loadGame: function (id, auto) { loadGame(id, auto, false); },
    startPlay: function () { playCta.click(); },
    startSolo: function () { playCta.click(); },
    quickMatch: function () { return enterOnlinePromise(MP.quickMatch(curId, host.getProfile(), "katana"), "⏳ 匹配中…"); },
    createRoom: function () { return enterOnlinePromise(MP.createFriendRoom(curId, host.getProfile(), "katana"), "⏳ 开房中…"); },
    joinRoom: function (code) { return enterOnlinePromise(MP.joinRoom(code, curId, host.getProfile(), "katana"), "⏳ 进房中…"); },
    leaveRoom: returnLobby,
    returnAttract: returnLobby,
    getGameId: function () { return curId; },
    isPlaying: function () { return playing; },
    isOnline: function () { return onlineMode; },
    isPaused: function () { return paused; },
    getProfile: function () { return host.getProfile(); },
    getMPState: function () {
      return MP ? { connected: MP.isConnected(), pid: MP.getPid(), slot: MP.getSlot(), rtt: MP.getRtt(), room: MP.getRoom() } : null;
    },
    getState: function () { return curGame && curGame.getState ? curGame.getState() : null; }
  };

  refreshRankUI();

  // 解析 URL hash 与 ?room=XXXX（支持 #duel?room=5821 或 ?room=5821）
  var rawHash = (location.hash || "").replace(/^#/, "");
  var hashParts = rawHash.split("?");
  var initMode = ORDER.indexOf(hashParts[0]) >= 0 ? hashParts[0] : "duel";
  var qParams = new URLSearchParams(hashParts[1] || location.search.replace(/^\?/, ""));
  var autoRoom = (qParams.get("room") || "").toUpperCase().replace(/[^0-9A-Z]/g, "");

  loadGame(initMode, false, false);
  if (autoRoom.length >= 4 && MP) {
    enterOnlinePromise(MP.joinRoom(autoRoom, initMode, host.getProfile(), "katana"), "⏳ 正在加入好友房 #" + autoRoom + "…");
  }

  requestAnimationFrame(loop);
})();
