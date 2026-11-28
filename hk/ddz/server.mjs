import http from "node:http";
import { randomBytes, randomInt } from "node:crypto";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { servePreview } from "./preview.mjs";

const require = createRequire(import.meta.url);
const { shuffledDeck, collectDeck, cutAndDeal, assignLandlord, applyMove } = require("../../ddz-engine.js");

const ROOM_TTL = 90 * 60_000;
const ROOM_LIMIT = 128;
const BODY_LIMIT = 2048;
const LOOPBACK = /^(localhost|127\.0\.0\.1|\[::1\])(?::[0-9]{1,5})?$/i;

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
function fail(status, message) {
  throw new RequestError(status, message);
}

function readBody(req) {
  if (Number(req.headers["content-length"]) > BODY_LIMIT) fail(413, "请求过大。");
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", chunk => {
      size += chunk.length;
      if (size > BODY_LIMIT) reject(new RequestError(413, "请求过大。"));
      else chunks.push(chunk);
    });
    req.on("error", reject);
    req.on("end", () => {
      if (!size) return resolve({});
      if (size > BODY_LIMIT) return;
      if (!/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"] || "")) {
        return reject(new RequestError(415, "请使用 JSON 请求。"));
      }
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if (body === null || typeof body !== "object" || Array.isArray(body)) fail(400, "请求应为 JSON 对象。");
        resolve(body);
      } catch (e) {
        reject(new RequestError(400, "无效的 JSON 对象。"));
      }
    });
  });
}

function onlyFields(body, names) {
  const fields = Object.keys(body);
  if (fields.length !== names.length || fields.some(key => !names.includes(key))) fail(400, "操作字段无效。");
}
function checkOrigin(req) {
  const host = req.headers.host || "";
  if (!LOOPBACK.test(host)) fail(403, "此练习服务仅供本机访问。");
  const origin = req.headers.origin;
  if (origin !== undefined && origin !== "http://" + host) fail(403, "请求来源无效。");
  if (req.headers["sec-fetch-site"] === "cross-site") {
    // An external preview link may navigate to the lobby; cross-site requests cannot use the API.
    const pageLink = req.method === "GET" && req.headers["sec-fetch-mode"] === "navigate" &&
      (req.url.split("?")[0] === "/" || req.url.split("?")[0] === "/index.html");
    if (!pageLink) fail(403, "请求来源无效。");
  }
}
function send(res, status, body) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    ...(status === 413 ? { connection: "close" } : {})
  });
  res.end(JSON.stringify(body));
}

function deal(room, deck = shuffledDeck(randomInt)) {
  room.game = cutAndDeal(deck, randomInt);
  room.ready.clear();
  room.firstBidder = room.firstBidder === null ? randomInt(3) : (room.firstBidder + 1) % 3;
  room.game.turn = room.firstBidder;
  room.bidsPassed = 0;
}

function phase(game) {
  if (!game) return "waiting";
  if (game.winner !== null) return "finished";
  return game.landlord === null ? "bidding" : "playing";
}
function snapshot(room, seat) {
  const g = room.game;
  return {
    roomId: room.id, revision: room.revision, seat, seats: room.secrets.length,
    ready: room.ready.size, myReady: room.ready.has(seat),
    phase: phase(g), turn: g && g.winner === null ? g.turn : null,
    landlord: g ? g.landlord : null, winner: g ? g.winner : null,
    hand: g ? g.hands[seat] : [], counts: g ? g.hands.map(hand => hand.length) : [0, 0, 0],
    bottom: g && g.landlord !== null ? g.bottom : [],
    last: g ? g.last : null, display: g?.display || null, multiplier: String(g?.mult ?? 1)
  };
}

function addSeat(room) {
  const secret = randomBytes(32).toString("base64url");
  const seat = room.secrets.push(secret) - 1;
  if (room.secrets.length === 3) deal(room);
  touch(room);
  return { roomId: room.id, seat, secret, state: snapshot(room, seat) };
}
function touch(room) {
  room.revision++;
  room.expires = Date.now() + ROOM_TTL;
}
function applyAction(room, seat, action) {
  if (action.type === "bid") {
    onlyFields(action, ["revision", "type", "take"]);
    if (typeof action.take !== "boolean") fail(400, "叫地主选择无效。");
  } else if (action.type === "play") {
    onlyFields(action, ["revision", "type", "cards"]);
    if (!Array.isArray(action.cards) || action.cards.length > 20 ||
        action.cards.some(id => !Number.isInteger(id) || id < 0 || (id > 52 && id !== 56))) {
      fail(400, "出牌内容无效。");
    }
  } else if (action.type === "next") {
    onlyFields(action, ["revision", "type"]);
  } else fail(400, "未知操作。");
  if (!Number.isSafeInteger(action.revision)) fail(400, "牌局版本无效。");
  if (action.revision !== room.revision) fail(409, "牌局已经更新，请刷新。");
  const g = room.game, stage = phase(g);
  if (action.type === "next") {
    if (stage !== "finished" || room.ready.has(seat)) fail(409, "当前无法确认续局。");
    room.ready.add(seat);
    if (room.ready.size === 3) deal(room, collectDeck(g));
    touch(room);
    return;
  }
  if ((action.type === "bid" && stage !== "bidding") || (action.type === "play" && stage !== "playing")) {
    fail(409, "当前阶段无法执行此操作。");
  }
  if (g.turn !== seat) fail(409, "请等待你的回合。");
  if (action.type === "bid") {
    if (action.take) assignLandlord(g, seat);
    else if (++room.bidsPassed === 3) deal(room);
    else g.turn = (seat + 1) % 3;
  } else if (!applyMove(g, action.cards)) fail(400, "无效出牌。");
  touch(room);
}

export function createDdzServer() {
  const rooms = new Map();
  const purge = () => {
    for (const [id, room] of rooms) if (room.expires <= Date.now()) rooms.delete(id);
  };
  async function handle(req, res) {
    checkOrigin(req);
    if (servePreview(req, res)) return;
    if (req.method === "POST" && req.url === "/rooms") {
      const body = await readBody(req);
      onlyFields(body, []);
      purge();
      if (rooms.size >= ROOM_LIMIT) fail(503, "房间已满，请稍后重试。");
      const id = randomBytes(12).toString("hex");
      const room = { id, revision: 0, firstBidder: null, bidsPassed: 0, game: null, secrets: [], ready: new Set() };
      rooms.set(id, room);
      return send(res, 201, addSeat(room));
    }
    const route = /^\/rooms\/([0-9a-f]{24})(?:\/(join|actions))?$/.exec(req.url);
    if (!route || (route[2] ? req.method !== "POST" : req.method !== "GET")) fail(404, "未找到此接口。");
    const body = req.method === "POST" ? await readBody(req) : null;
    // Read and mutate together after the last await: stale or concurrent submissions cannot both apply.
    const room = rooms.get(route[1]);
    if (!room || room.expires <= Date.now()) {
      rooms.delete(route[1]);
      fail(404, "房间不存在或已过期。");
    }
    if (route[2] === "join") {
      onlyFields(body, []);
      if (req.headers.authorization) fail(409, "加入新座位无需现有座位凭据。");
      if (room.secrets.length === 3) fail(409, "房间已满。");
      return send(res, 201, addSeat(room));
    }
    const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.authorization || "");
    const seat = match ? room.secrets.indexOf(match[1]) : -1;
    if (seat < 0) fail(401, "座位凭据无效。");
    if (route[2] === "actions") applyAction(room, seat, body);
    send(res, 200, snapshot(room, seat));
  }
  const server = http.createServer({ maxHeaderSize: 8192, headersTimeout: 6000, requestTimeout: 12000 }, (req, res) => {
    handle(req, res).catch(err => {
      if (!res.destroyed && !res.headersSent) {
        send(res, err instanceof RequestError ? err.status : 500, { error: err instanceof RequestError ? err.message : "房间服务异常。" });
      }
    });
  });
  const cleanup = setInterval(purge, 60_000);
  cleanup.unref();
  server.once("close", () => { clearInterval(cleanup); rooms.clear(); });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.DDZ_PORT || 18766);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("无效的 DDZ_PORT");
  const server = createDdzServer();
  server.listen(port, "127.0.0.1", () => console.log("本机斗地主练习桌 http://127.0.0.1:" + server.address().port));
}
