import { DurableObject } from "cloudflare:workers";

const VALID_MODES = new Set(["duel", "smash", "sword", "survivor"]);
const MODE_MAX = { duel: 2, smash: 4, sword: 8, survivor: 4 };
const ROOM_STALE_MS = 90_000;
const COUNTDOWN_MS = 3000;

function corsHeaders(req) {
  const origin = req.headers.get("Origin") || "*";
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Cache-Control": "no-store"
  };
}

function jsonResp(req, data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...corsHeaders(req) }
  });
}

function cleanStr(v, maxLen, fallback = "") {
  const s = String(v == null ? fallback : v).trim().replace(/[\r\n\t<>]/g, "");
  return s ? s.slice(0, maxLen) : fallback;
}

function cleanTier(v) {
  return v === "vip" || v === "genesis" || v === "normal" ? v : "normal";
}

function cleanMode(v) {
  return VALID_MODES.has(v) ? v : "duel";
}

function cleanCode(v) {
  const s = String(v || "").toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 8);
  return s.length >= 4 ? s : "";
}

function genRoomCode(existingSet) {
  for (let i = 0; i < 40; i++) {
    const n = 1000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 9000);
    const code = String(n);
    if (!existingSet.has(code)) return code;
  }
  return String(1000 + Math.floor(Math.random() * 9000));
}

export class ArenaLobby extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS rooms (
          code TEXT PRIMARY KEY,
          mode TEXT NOT NULL,
          pub INTEGER NOT NULL DEFAULT 1,
          phase TEXT NOT NULL DEFAULT 'waiting',
          players INTEGER NOT NULL DEFAULT 0,
          max_players INTEGER NOT NULL DEFAULT 2,
          host_name TEXT NOT NULL DEFAULT '',
          host_tier TEXT NOT NULL DEFAULT 'normal',
          updated_at INTEGER NOT NULL
        )
      `);
    });
  }

  _prune() {
    const cutoff = Date.now() - ROOM_STALE_MS;
    this.ctx.storage.sql.exec("DELETE FROM rooms WHERE updated_at < ?", cutoff);
  }

  async reportRoom(code, info) {
    this._prune();
    if (!info || info.players <= 0) {
      this.ctx.storage.sql.exec("DELETE FROM rooms WHERE code = ?", code);
      return { ok: true };
    }
    this.ctx.storage.sql.exec(
      `INSERT INTO rooms (code, mode, pub, phase, players, max_players, host_name, host_tier, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(code) DO UPDATE SET
         mode = excluded.mode,
         pub = excluded.pub,
         phase = excluded.phase,
         players = excluded.players,
         max_players = excluded.max_players,
         host_name = excluded.host_name,
         host_tier = excluded.host_tier,
         updated_at = excluded.updated_at`,
      code,
      cleanMode(info.mode),
      info.pub ? 1 : 0,
      cleanStr(info.phase, 16, "waiting"),
      Math.max(0, Math.min(16, Number(info.players) || 0)),
      Math.max(2, Math.min(8, Number(info.maxPlayers) || 2)),
      cleanStr(info.hostName, 24, ""),
      cleanTier(info.hostTier),
      Date.now()
    );
    return { ok: true };
  }

  async getLobby(modeFilter) {
    this._prune();
    const rows = this.ctx.storage.sql
      .exec("SELECT code, mode, pub, phase, players, max_players, host_name, host_tier, updated_at FROM rooms ORDER BY players DESC, updated_at DESC")
      .toArray();
    const byMode = { duel: 0, smash: 0, sword: 0, survivor: 0 };
    let onlineTotal = 0;
    const publicRooms = [];
    for (const r of rows) {
      const p = Number(r.players) || 0;
      onlineTotal += p;
      if (byMode[r.mode] !== undefined) byMode[r.mode] += p;
      if (r.pub === 1 && p > 0 && (!modeFilter || r.mode === modeFilter)) {
        publicRooms.push({
          code: r.code,
          mode: r.mode,
          phase: r.phase,
          players: p,
          maxPlayers: Number(r.max_players) || 2,
          hostName: r.host_name || "",
          hostTier: r.host_tier || "normal"
        });
      }
    }
    return {
      ok: true,
      onlineTotal,
      byMode,
      rooms: publicRooms.slice(0, 20),
      ts: Date.now()
    };
  }

  async findOrCreateMatch(mode, reqMaxPlayers) {
    this._prune();
    const m = cleanMode(mode);
    const maxP = Math.max(2, Math.min(MODE_MAX[m] || 2, Number(reqMaxPlayers) || MODE_MAX[m] || 2));
    const now = Date.now();
    const allowInProgress = m === "sword" || m === "survivor";
    const rows = this.ctx.storage.sql
      .exec(
        `SELECT code, players, max_players, phase FROM rooms
         WHERE mode = ? AND pub = 1 AND players < max_players AND updated_at > ?
         ORDER BY CASE WHEN phase = 'waiting' THEN 0 ELSE 1 END, players DESC, updated_at DESC`,
        m,
        now - 60_000
      )
      .toArray();

    for (const r of rows) {
      if (r.phase === "waiting" || (r.phase === "ended" && Number(r.players) === 1) || (allowInProgress && r.phase === "playing")) {
        if (Number(r.players) > 0) {
          return { ok: true, roomCode: r.code, mode: m, created: false, pub: true };
        }
      }
    }

    const allCodes = new Set(
      this.ctx.storage.sql.exec("SELECT code FROM rooms").toArray().map((x) => x.code)
    );
    const roomCode = genRoomCode(allCodes);
    this.ctx.storage.sql.exec(
      `INSERT INTO rooms (code, mode, pub, phase, players, max_players, host_name, host_tier, updated_at)
       VALUES (?, ?, 1, 'waiting', 0, ?, '', 'normal', ?)`,
      roomCode,
      m,
      maxP,
      now
    );
    return { ok: true, roomCode, mode: m, created: true, pub: true };
  }

  async createPrivateRoom(mode, reqMaxPlayers) {
    this._prune();
    const m = cleanMode(mode);
    const maxP = Math.max(2, Math.min(MODE_MAX[m] || 2, Number(reqMaxPlayers) || MODE_MAX[m] || 2));
    const allCodes = new Set(
      this.ctx.storage.sql.exec("SELECT code FROM rooms").toArray().map((x) => x.code)
    );
    const roomCode = genRoomCode(allCodes);
    this.ctx.storage.sql.exec(
      `INSERT INTO rooms (code, mode, pub, phase, players, max_players, host_name, host_tier, updated_at)
       VALUES (?, ?, 0, 'waiting', 0, ?, '', 'normal', ?)`,
      roomCode,
      m,
      maxP,
      Date.now()
    );
    return { ok: true, roomCode, mode: m, created: true, pub: false };
  }
}

export class ArenaRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.meta = null;
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS kv (
          k TEXT PRIMARY KEY,
          v TEXT NOT NULL
        )
      `);
      const row = this.ctx.storage.sql.exec("SELECT v FROM kv WHERE k = 'meta'").toArray()[0];
      if (row) {
        try {
          this.meta = JSON.parse(row.v);
        } catch {
          this.meta = null;
        }
      }
    });
  }

  _saveMeta() {
    if (!this.meta) return;
    this.ctx.storage.sql.exec(
      "INSERT INTO kv (k, v) VALUES ('meta', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v",
      JSON.stringify(this.meta)
    );
  }

  _getSessions() {
    const list = [];
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment();
      if (att && att.pid) list.push({ ws, att });
    }
    list.sort((a, b) => (a.att.joinedAt || 0) - (b.att.joinedAt || 0));
    return list;
  }

  _activePlayers(sessions) {
    return sessions.filter((s) => !s.att.spectator);
  }

  _broadcast(payload, exceptWs = null) {
    const str = typeof payload === "string" ? payload : JSON.stringify(payload);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === exceptWs) continue;
      try {
        ws.send(str);
      } catch {
        // Ignore broken sockets; close handler cleans them up.
      }
    }
  }

  _send(ws, payload) {
    try {
      ws.send(typeof payload === "string" ? payload : JSON.stringify(payload));
    } catch {
      // Ignore send errors on closing sockets.
    }
  }

  _roomPayload(sessions) {
    const meta = this.meta || {};
    const players = sessions.map(({ att }) => ({
      pid: att.pid,
      slot: att.slot,
      spectator: !!att.spectator,
      name: att.name,
      tier: att.tier,
      num: att.num,
      color: att.color,
      cape: att.cape,
      weapon: att.weapon,
      wins: (meta.scores && meta.scores[att.pid]) || 0,
      rematch: !!(meta.rematchVotes && meta.rematchVotes[att.pid])
    }));
    return {
      code: meta.code || "",
      mode: meta.mode || "duel",
      pub: !!meta.pub,
      maxPlayers: meta.maxPlayers || 2,
      phase: meta.phase || "waiting",
      round: meta.round || 1,
      bo: meta.mode === "duel" ? 3 : 1,
      seed: meta.seed || 1,
      hostPid: meta.hostPid || (players[0] ? players[0].pid : ""),
      countdownEndAt: meta.countdownEndAt || 0,
      players,
      ts: Date.now()
    };
  }

  async _syncLobby(sessions) {
    if (!this.meta || !this.meta.code) return;
    const active = this._activePlayers(sessions);
    const host = active[0];
    try {
      const lobby = this.env.ARENA_LOBBY.getByName("global");
      await lobby.reportRoom(this.meta.code, {
        mode: this.meta.mode,
        pub: this.meta.pub,
        phase: this.meta.phase,
        players: active.length,
        maxPlayers: this.meta.maxPlayers,
        hostName: host ? host.att.name : "",
        hostTier: host ? host.att.tier : "normal"
      });
    } catch {
      // Non-fatal lobby reporting error.
    }
  }

  async _startCountdown(sessions, resetScores = false) {
    if (!this.meta) return;
    if (resetScores) {
      this.meta.scores = {};
      this.meta.round = 1;
    }
    this.meta.rematchVotes = {};
    this.meta.phase = "countdown";
    this.meta.seed = (crypto.getRandomValues(new Uint32Array(1))[0] % 900000) + 100000;
    this.meta.countdownEndAt = Date.now() + COUNTDOWN_MS;
    this._saveMeta();
    await this.ctx.storage.setAlarm(this.meta.countdownEndAt);
    this._broadcast({ t: "room_state", room: this._roomPayload(sessions) });
    await this._syncLobby(sessions);
  }

  async alarm() {
    const sessions = this._getSessions();
    const active = this._activePlayers(sessions);
    if (!this.meta) return;

    if (this.meta.phase === "countdown") {
      if (active.length < 2) {
        this.meta.phase = "waiting";
        this.meta.countdownEndAt = 0;
        this._saveMeta();
        this._broadcast({ t: "room_state", room: this._roomPayload(sessions) });
        await this._syncLobby(sessions);
        return;
      }
      this.meta.phase = "playing";
      this.meta.countdownEndAt = 0;
      this.meta.roundEnded = false;
      this.meta.matchStartAt = Date.now();
      this._saveMeta();
      const room = this._roomPayload(sessions);
      this._broadcast({ t: "match_start", room, ts: Date.now() });
      await this._syncLobby(sessions);
    } else if (this.meta.phase === "round_break") {
      if (active.length < 2) {
        this.meta.phase = "waiting";
        this._saveMeta();
        this._broadcast({ t: "room_state", room: this._roomPayload(sessions) });
        await this._syncLobby(sessions);
        return;
      }
      this.meta.round = (this.meta.round || 1) + 1;
      await this._startCountdown(sessions, false);
    }
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (request.headers.get("Upgrade") !== "websocket") {
      const sessions = this._getSessions();
      return jsonResp(request, { ok: true, room: this._roomPayload(sessions) });
    }

    const code = cleanCode(url.pathname.split("/").pop());
    const reqMode = cleanMode(url.searchParams.get("mode") || "duel");
    const reqPub = url.searchParams.get("pub") === "1";
    const reqMax = Number(url.searchParams.get("max")) || MODE_MAX[reqMode] || 2;

    const existing = this._getSessions();
    if (!this.meta || existing.length === 0) {
      this.meta = {
        code: code || "0000",
        mode: reqMode,
        pub: reqPub,
        maxPlayers: Math.max(2, Math.min(MODE_MAX[reqMode] || 2, reqMax)),
        phase: "waiting",
        round: 1,
        seed: (crypto.getRandomValues(new Uint32Array(1))[0] % 900000) + 100000,
        hostPid: "",
        countdownEndAt: 0,
        scores: {},
        rematchVotes: {},
        roundEnded: false
      };
    }

    // Assign lowest free active slot, or spectator if full
    const usedSlots = new Set(existing.filter((s) => !s.att.spectator).map((s) => s.att.slot));
    let slot = -1;
    for (let i = 0; i < this.meta.maxPlayers; i++) {
      if (!usedSlots.has(i)) {
        slot = i;
        break;
      }
    }
    const spectator = slot < 0;
    const pid = "p" + crypto.randomUUID().slice(0, 6);
    const att = {
      pid,
      slot,
      spectator,
      name: cleanStr(url.searchParams.get("name"), 20, "侠客.ailgns"),
      tier: cleanTier(url.searchParams.get("tier")),
      num: Math.max(0, Math.min(99999, Number(url.searchParams.get("num")) || 0)),
      color: cleanStr(url.searchParams.get("color"), 16, "#38bdf8"),
      cape: cleanStr(url.searchParams.get("cape"), 16, "#1e3a8a"),
      weapon: cleanStr(url.searchParams.get("weapon"), 16, "katana"),
      joinedAt: Date.now()
    };

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(att);

    const sessions = this._getSessions();
    const active = this._activePlayers(sessions);
    if (!this.meta.hostPid || !active.some((s) => s.att.pid === this.meta.hostPid)) {
      this.meta.hostPid = active[0] ? active[0].att.pid : pid;
    }
    this._saveMeta();

    const roomData = this._roomPayload(sessions);
    this._send(server, { t: "welcome", pid, slot, spectator, room: roomData, ts: Date.now() });
    this._broadcast({ t: "room_state", room: roomData }, server);

    // Auto-start 3s countdown when >= 2 real players gather in a waiting/ended room
    if (!spectator && (this.meta.phase === "waiting" || this.meta.phase === "ended") && active.length >= 2) {
      await this._startCountdown(sessions, true);
    } else if (!spectator && this.meta.phase === "playing" && (this.meta.mode === "sword" || this.meta.mode === "survivor")) {
      // Mid-match drop-in for multi-player arena modes
      this._send(server, { t: "match_start", room: this._roomPayload(sessions), midJoin: true, ts: Date.now() });
      await this._syncLobby(sessions);
    } else {
      await this._syncLobby(sessions);
    }

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, raw) {
    if (typeof raw !== "string") return;
    if (raw === "ping") {
      this._send(ws, "pong");
      return;
    }
    if (raw.length > 4096) return;
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (!msg || typeof msg !== "object") return;
    const att = ws.deserializeAttachment();
    if (!att || !att.pid) return;

    const t = msg.t;
    if (t === "ping") {
      this._send(ws, { t: "pong", ts: Number(msg.ts) || Date.now(), srv: Date.now() });
      return;
    }

    // High-frequency state update relay (20Hz)
    if (t === "u") {
      if (att.spectator) return;
      msg.pid = att.pid;
      msg.slot = att.slot;
      this._broadcast(msg, ws);
      return;
    }

    // Combat & gameplay instant event relay
    if (t === "e") {
      if (att.spectator) return;
      const ev = String(msg.ev || "");
      msg.pid = att.pid;
      msg.slot = att.slot;
      msg.ts = Date.now();
      this._broadcast(msg, ws);

      if (ev === "ko" && this.meta && this.meta.phase === "playing") {
        await this._handleKo(msg);
      }
      return;
    }

    if (t === "profile") {
      att.name = cleanStr(msg.name, 20, att.name);
      att.tier = cleanTier(msg.tier);
      att.num = Math.max(0, Math.min(99999, Number(msg.num) || 0));
      att.color = cleanStr(msg.color, 16, att.color);
      att.cape = cleanStr(msg.cape, 16, att.cape);
      if (msg.weapon) att.weapon = cleanStr(msg.weapon, 16, att.weapon);
      ws.serializeAttachment(att);
      const sessions = this._getSessions();
      this._broadcast({ t: "room_state", room: this._roomPayload(sessions) });
      await this._syncLobby(sessions);
      return;
    }

    if (t === "rematch") {
      if (att.spectator || !this.meta) return;
      if (!this.meta.rematchVotes) this.meta.rematchVotes = {};
      this.meta.rematchVotes[att.pid] = true;
      this._saveMeta();
      const sessions = this._getSessions();
      const active = this._activePlayers(sessions);
      const allReady = active.length >= 2 && active.every((s) => this.meta.rematchVotes[s.att.pid]);
      if (allReady) {
        await this._startCountdown(sessions, true);
      } else {
        this._broadcast({ t: "room_state", room: this._roomPayload(sessions) });
      }
      return;
    }

    if (t === "start_now") {
      if (!this.meta || att.pid !== this.meta.hostPid) return;
      const sessions = this._getSessions();
      const active = this._activePlayers(sessions);
      if (active.length >= 2 && (this.meta.phase === "waiting" || this.meta.phase === "ended")) {
        await this._startCountdown(sessions, true);
      }
      return;
    }

    if (t === "hb") {
      const sessions = this._getSessions();
      await this._syncLobby(sessions);
    }
  }

  async _handleKo(msg) {
    if (!this.meta || this.meta.roundEnded) return;
    const sessions = this._getSessions();
    const active = this._activePlayers(sessions);
    const victimPid = cleanStr(msg.victim || msg.pid, 16, "");
    const killerPid = cleanStr(msg.killer, 16, "");

    if (this.meta.mode === "duel") {
      this.meta.roundEnded = true;
      const winner = active.find((s) => s.att.pid !== victimPid);
      const winPid = winner ? winner.att.pid : killerPid;
      if (!this.meta.scores) this.meta.scores = {};
      if (winPid) this.meta.scores[winPid] = (this.meta.scores[winPid] || 0) + 1;

      const winScore = winPid ? this.meta.scores[winPid] : 0;
      if (winScore >= 2) {
        this.meta.phase = "ended";
        this.meta.rematchVotes = {};
        this._saveMeta();
        this._broadcast({
          t: "match_end",
          winnerPid: winPid,
          reason: "bo3",
          room: this._roomPayload(sessions)
        });
        await this._syncLobby(sessions);
      } else {
        this.meta.phase = "round_break";
        this._saveMeta();
        this._broadcast({
          t: "round_end",
          winnerPid: winPid,
          round: this.meta.round,
          room: this._roomPayload(sessions)
        });
        await this.ctx.storage.setAlarm(Date.now() + 2100);
      }
      return;
    }

    // For smash / sword / survivor: match ends when client reports explicit final winner or last survivor
    if (msg.matchOver) {
      this.meta.roundEnded = true;
      this.meta.phase = "ended";
      this.meta.rematchVotes = {};
      const winPid = killerPid || (active.find((s) => s.att.pid !== victimPid)?.att.pid || "");
      if (winPid) {
        if (!this.meta.scores) this.meta.scores = {};
        this.meta.scores[winPid] = (this.meta.scores[winPid] || 0) + 1;
      }
      this._saveMeta();
      this._broadcast({
        t: "match_end",
        winnerPid: winPid,
        reason: msg.reason || "ko",
        room: this._roomPayload(sessions)
      });
      await this._syncLobby(sessions);
    }
  }

  async _onDisconnect(ws) {
    const att = ws.deserializeAttachment();
    try { ws.close(1000, "closed"); } catch {}
    const sessions = this._getSessions().filter((s) => s.ws !== ws);
    const active = this._activePlayers(sessions);

    if (!this.meta) return;
    if (att && att.pid) {
      this._broadcast({ t: "player_left", pid: att.pid, name: att.name });
    }
    if (active.length === 0) {
      this.meta.phase = "waiting";
      this.meta.hostPid = "";
      this.meta.countdownEndAt = 0;
      this.meta.scores = {};
      this.meta.rematchVotes = {};
      this._saveMeta();
      await this.ctx.storage.deleteAlarm();
      await this._syncLobby([]);
      return;
    }

    if (!active.some((s) => s.att.pid === this.meta.hostPid)) {
      this.meta.hostPid = active[0].att.pid;
    }
    if (this.meta.rematchVotes && att && att.pid) {
      delete this.meta.rematchVotes[att.pid];
    }

    if (active.length < 2 && (this.meta.phase === "countdown" || this.meta.phase === "round_break")) {
      this.meta.phase = "waiting";
      this.meta.countdownEndAt = 0;
      await this.ctx.storage.deleteAlarm();
    } else if (active.length < 2 && this.meta.phase === "playing") {
      this.meta.phase = "ended";
      this.meta.roundEnded = true;
      const survivor = active[0];
      if (!this.meta.scores) this.meta.scores = {};
      this.meta.scores[survivor.att.pid] = (this.meta.scores[survivor.att.pid] || 0) + 1;
      this._saveMeta();
      this._broadcast({
        t: "match_end",
        winnerPid: survivor.att.pid,
        reason: "opponent_left",
        room: this._roomPayload(sessions)
      });
      await this._syncLobby(sessions);
      return;
    }

    this._saveMeta();
    this._broadcast({ t: "room_state", room: this._roomPayload(sessions) });
    await this._syncLobby(sessions);
  }

  async webSocketClose(ws) {
    await this._onDisconnect(ws);
  }

  async webSocketError(ws) {
    await this._onDisconnect(ws);
  }
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(request) });
    }

    const url = new URL(request.url);
    const p = url.pathname;

    if (p === "/arena-ws/health" || p === "/health") {
      return jsonResp(request, { ok: true, service: "ailgns-arena-mp", ts: Date.now() });
    }

    if (p === "/arena-ws/lobby" && request.method === "GET") {
      const mode = url.searchParams.get("mode");
      const lobby = env.ARENA_LOBBY.getByName("global");
      const data = await lobby.getLobby(mode && VALID_MODES.has(mode) ? mode : "");
      return jsonResp(request, data);
    }

    if (p === "/arena-ws/match" && request.method === "POST") {
      let body = {};
      try { body = await request.json(); } catch {}
      const lobby = env.ARENA_LOBBY.getByName("global");
      const data = await lobby.findOrCreateMatch(body.mode, body.maxPlayers);
      return jsonResp(request, data);
    }

    if (p === "/arena-ws/create" && request.method === "POST") {
      let body = {};
      try { body = await request.json(); } catch {}
      const lobby = env.ARENA_LOBBY.getByName("global");
      const data = await lobby.createPrivateRoom(body.mode, body.maxPlayers);
      return jsonResp(request, data);
    }

    if (p.startsWith("/arena-ws/room/")) {
      const code = cleanCode(p.slice("/arena-ws/room/".length));
      if (!code) {
        return jsonResp(request, { ok: false, error: "invalid_room_code" }, 400);
      }
      const room = env.ARENA_ROOM.getByName("room-" + code);
      return room.fetch(request);
    }

    return jsonResp(request, { ok: false, error: "not_found" }, 404);
  }
};
