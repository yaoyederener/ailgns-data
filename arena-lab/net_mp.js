// AiLGNS 域名战斗竞技场 · 实时真人联机 WebSocket 客户端（Cloudflare Durable Objects）
(function () {
  "use strict";
  var AR = window.ARENA = window.ARENA || {};

  function resolveOrigin() {
    if (window.__ARENA_WS_ORIGIN__) return String(window.__ARENA_WS_ORIGIN__).replace(/\/+$/, "");
    var h = location.hostname || "";
    if (h === "127.0.0.1" || h === "localhost" || h === "" || location.protocol === "file:") {
      return "https://ailgns.dev";
    }
    return location.origin;
  }

  function wsOriginFromHttp(httpOrigin) {
    return httpOrigin.replace(/^http:\/\//i, "ws://").replace(/^https:\/\//i, "wss://");
  }

  function createMP() {
    var ws = null;
    var state = {
      connected: false,
      connecting: false,
      pid: "",
      slot: -1,
      spectator: false,
      room: null,
      rtt: 0,
      lobby: { onlineTotal: 0, byMode: { duel: 0, smash: 0, sword: 0, survivor: 0 }, rooms: [] }
    };
    var listeners = Object.create(null);
    var pingTimer = null, hbTimer = null, lastStateAt = 0;

    function emit(name, payload) {
      var arr = listeners[name];
      if (!arr) return;
      for (var i = 0; i < arr.length; i++) {
        try { arr[i](payload); } catch (e) {}
      }
    }

    function on(name, fn) {
      if (!listeners[name]) listeners[name] = [];
      listeners[name].push(fn);
      return function () { off(name, fn); };
    }

    function off(name, fn) {
      var arr = listeners[name];
      if (!arr) return;
      var idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    }

    function clearTimers() {
      if (pingTimer) { clearInterval(pingTimer); pingTimer = null; }
      if (hbTimer) { clearInterval(hbTimer); hbTimer = null; }
    }

    function rawSend(obj) {
      if (!ws || ws.readyState !== 1) return false;
      try {
        ws.send(typeof obj === "string" ? obj : JSON.stringify(obj));
        return true;
      } catch (e) {
        return false;
      }
    }

    function leaveRoom(silent) {
      clearTimers();
      var old = ws;
      ws = null;
      state.connected = false;
      state.connecting = false;
      state.pid = "";
      state.slot = -1;
      state.spectator = false;
      state.room = null;
      state.rtt = 0;
      if (old) {
        old.onopen = old.onmessage = old.onerror = old.onclose = null;
        try { old.close(1000, "leave"); } catch (e) {}
      }
      if (!silent) emit("left", {});
    }

    function connectRoom(code, opts) {
      leaveRoom(true);
      var clean = String(code || "").toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 8);
      if (clean.length < 4) return Promise.reject(new Error("房号需至少 4 位"));

      opts = opts || {};
      var prof = opts.profile || {};
      var httpOrigin = resolveOrigin();
      var wsBase = wsOriginFromHttp(httpOrigin);
      var q = new URLSearchParams();
      q.set("mode", opts.mode || "duel");
      if (opts.pub) q.set("pub", "1");
      if (opts.maxPlayers) q.set("max", String(opts.maxPlayers));
      if (prof.name) q.set("name", prof.name);
      if (prof.tier) q.set("tier", prof.tier);
      if (prof.num !== undefined) q.set("num", String(prof.num || 0));
      if (prof.color) q.set("color", prof.color);
      if (prof.cape) q.set("cape", prof.cape);
      if (opts.weapon) q.set("weapon", opts.weapon);

      var url = wsBase + "/arena-ws/room/" + encodeURIComponent(clean) + "?" + q.toString();
      state.connecting = true;
      emit("status", { connecting: true, code: clean });

      return new Promise(function (resolve, reject) {
        var settled = false;
        var sock;
        try {
          sock = new WebSocket(url);
        } catch (err) {
          state.connecting = false;
          reject(err);
          return;
        }
        ws = sock;

        var timeoutId = setTimeout(function () {
          if (!settled) {
            settled = true;
            leaveRoom(true);
            reject(new Error("连接房间超时，请重试"));
          }
        }, 9000);

        sock.onopen = function () {
          clearTimers();
          pingTimer = setInterval(function () {
            rawSend({ t: "ping", ts: Date.now() });
          }, 4000);
          hbTimer = setInterval(function () {
            rawSend({ t: "hb" });
          }, 24000);
          rawSend({ t: "ping", ts: Date.now() });
        };

        sock.onmessage = function (ev) {
          if (ev.data === "pong") return;
          var msg;
          try { msg = JSON.parse(ev.data); } catch (e) { return; }
          if (!msg || typeof msg !== "object") return;

          if (msg.t === "pong") {
            var rtt = Math.max(1, Date.now() - (Number(msg.ts) || Date.now()));
            state.rtt = state.rtt ? Math.round(state.rtt * 0.6 + rtt * 0.4) : rtt;
            emit("rtt", state.rtt);
            return;
          }

          if (msg.t === "welcome") {
            state.connected = true;
            state.connecting = false;
            state.pid = msg.pid || "";
            state.slot = typeof msg.slot === "number" ? msg.slot : -1;
            state.spectator = !!msg.spectator;
            state.room = msg.room || null;
            clearTimeout(timeoutId);
            emit("welcome", msg);
            emit("room_state", state.room);
            if (!settled) { settled = true; resolve(msg); }
            return;
          }

          if (msg.t === "room_state") {
            state.room = msg.room || state.room;
            emit("room_state", state.room);
            return;
          }

          if (msg.t === "match_start") {
            if (msg.room) state.room = msg.room;
            emit("room_state", state.room);
            emit("match_start", msg);
            return;
          }

          if (msg.t === "round_end") {
            if (msg.room) state.room = msg.room;
            emit("room_state", state.room);
            emit("round_end", msg);
            return;
          }

          if (msg.t === "match_end") {
            if (msg.room) state.room = msg.room;
            emit("room_state", state.room);
            emit("match_end", msg);
            return;
          }

          if (msg.t === "player_left") {
            emit("player_left", msg);
            return;
          }

          if (msg.t === "u") {
            emit("state", msg);
            return;
          }

          if (msg.t === "e") {
            emit("event", msg);
          }
        };

        sock.onerror = function () {
          if (!settled) {
            settled = true;
            clearTimeout(timeoutId);
            leaveRoom(true);
            reject(new Error("实时联机连接失败"));
          }
        };

        sock.onclose = function () {
          clearTimers();
          if (ws !== sock) return;
          var wasConn = state.connected;
          ws = null;
          state.connected = false;
          state.connecting = false;
          state.room = null;
          if (!settled) {
            settled = true;
            clearTimeout(timeoutId);
            reject(new Error("房间连接已断开"));
          } else if (wasConn) {
            emit("disconnected", {});
          }
        };
      });
    }

    function fetchLobby(mode) {
      var httpOrigin = resolveOrigin();
      var url = httpOrigin + "/arena-ws/lobby" + (mode ? "?mode=" + encodeURIComponent(mode) : "");
      return fetch(url, { cache: "no-store" })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          if (d && d.ok) {
            state.lobby = d;
            emit("lobby", d);
          }
          return d;
        })
        .catch(function () { return state.lobby; });
    }

    function quickMatch(mode, profile, weapon, maxPlayers) {
      var httpOrigin = resolveOrigin();
      return fetch(httpOrigin + "/arena-ws/match", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: mode, maxPlayers: maxPlayers })
      })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          if (!d || !d.ok || !d.roomCode) throw new Error("匹配房间失败");
          return connectRoom(d.roomCode, {
            mode: d.mode || mode,
            pub: true,
            maxPlayers: maxPlayers,
            profile: profile,
            weapon: weapon
          });
        });
    }

    function createFriendRoom(mode, profile, weapon, maxPlayers) {
      var httpOrigin = resolveOrigin();
      return fetch(httpOrigin + "/arena-ws/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: mode, maxPlayers: maxPlayers })
      })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          if (!d || !d.ok || !d.roomCode) throw new Error("创建好友房失败");
          return connectRoom(d.roomCode, {
            mode: d.mode || mode,
            pub: false,
            maxPlayers: maxPlayers,
            profile: profile,
            weapon: weapon
          });
        });
    }

    function sendState(payload, force) {
      if (!state.connected || state.spectator) return false;
      var now = performance.now();
      if (!force && now - lastStateAt < 46) return false;
      lastStateAt = now;
      payload.t = "u";
      return rawSend(payload);
    }

    function sendEvent(ev, data) {
      if (!state.connected || state.spectator) return false;
      var msg = Object.assign({ t: "e", ev: ev }, data || {});
      return rawSend(msg);
    }

    function sendProfile(prof, weapon) {
      if (!state.connected) return false;
      return rawSend({
        t: "profile",
        name: prof && prof.name,
        tier: prof && prof.tier,
        num: prof && prof.num,
        color: prof && prof.color,
        cape: prof && prof.cape,
        weapon: weapon || ""
      });
    }

    function sendRematch() { return rawSend({ t: "rematch" }); }
    function sendStartNow() { return rawSend({ t: "start_now" }); }

    return {
      on: on,
      off: off,
      fetchLobby: fetchLobby,
      quickMatch: quickMatch,
      createFriendRoom: createFriendRoom,
      joinRoom: function (code, mode, profile, weapon) {
        return connectRoom(code, { mode: mode, pub: false, profile: profile, weapon: weapon });
      },
      leaveRoom: leaveRoom,
      sendState: sendState,
      sendEvent: sendEvent,
      sendProfile: sendProfile,
      sendRematch: sendRematch,
      sendStartNow: sendStartNow,
      isConnected: function () { return state.connected; },
      isConnecting: function () { return state.connecting; },
      isHost: function () { return !!(state.connected && state.room && state.room.hostPid === state.pid); },
      isSpectator: function () { return state.spectator; },
      getPid: function () { return state.pid; },
      getSlot: function () { return state.slot; },
      getRoom: function () { return state.room; },
      getRtt: function () { return state.rtt; },
      getLobby: function () { return state.lobby; }
    };
  }

  AR.MP = createMP();
})();
