import http from "node:http";
import { randomBytes, randomInt } from "node:crypto";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { servePreview } from "./preview.mjs";
import { openRoomStore, finishedFunding, reconcile } from "./chain-rooms.mjs";

const require = createRequire(import.meta.url);
const { noShuffleDeck, collectDeck, cutAndDeal, assignLandlord, applyDouble, applyOpenHand, applyMove } = require("../../ddz-engine.js");

const ROOM_TTL = 90 * 60_000;
const ROOM_LIMIT = 128;
const BODY_LIMIT = 2048;
const DEFAULT_TURN_TIMEOUT_MS = 30_000;
const FAST_AUTO_MS = 3_000;
const LOOPBACK = /^(localhost|127\.0\.0\.1|\[::1\])(?::[0-9]{1,5})?$/i;

function parsePublicOrigins(value) {
  if (!value) return [];
  const items = Array.isArray(value) ? value : String(value).split(",");
  return items.filter(Boolean).map(item => {
    let url;
    try { url = new URL(String(item).trim()); } catch { throw new Error("DDZ_PUBLIC_ORIGINS 无效。"); }
    if (!["http:", "https:"].includes(url.protocol) || url.pathname !== "/" || url.search || url.hash ||
        url.username || url.password) throw new Error("DDZ_PUBLIC_ORIGINS 必须是不带路径的 http(s) 地址。");
    return {origin: url.origin, host: url.host};
  });
}
function siteOrigin(host, sites) {
  const site = sites.find(item => item.host === host);
  return site ? site.origin : "http://" + host;
}
function clientAddress(req) {
  const remote = String(req.socket.remoteAddress || "").replace(/^::ffff:/, "");
  const forwarded = req.headers["x-forwarded-for"];
  // Only nginx on this loopback host may supply the client address.
  if (LOOPBACK.test(remote) && typeof forwarded === "string") return forwarded.split(",")[0].trim().slice(0, 64);
  return remote;
}
function makeLimiter() {
  const buckets = new Map();
  return function limit(req, name, max, windowMs) {
    const now = Date.now(), key = name + "|" + clientAddress(req);
    let bucket = buckets.get(key);
    if (!bucket || now - bucket.start >= windowMs) buckets.set(key, bucket = {start: now, count: 0});
    if (++bucket.count > max) fail(429, "操作太频繁，请稍后再试。");
    if (buckets.size > 5000) for (const [name, item] of buckets) if (now - item.start >= windowMs) buckets.delete(name);
  };
}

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
function checkOrigin(req, sites) {
  const host = req.headers.host || "";
  const site = sites.find(item => item.host === host);
  const expected = LOOPBACK.test(host) ? "http://" + host : site ? site.origin : null;
  if (!expected) fail(403, "此房间服务仅限本机或测试站访问。");
  const origin = req.headers.origin;
  if (origin !== undefined && origin !== expected) fail(403, "请求来源无效。");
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

function resetTurnClock(room, turnTimeoutMs = DEFAULT_TURN_TIMEOUT_MS) {
  const g = room.game;
  if (!g || g.winner !== null) { room.turnDeadline = null; return; }
  const seat = g.turn;
  const consecutive = room.timeouts?.[seat] || 0;
  const delay = consecutive >= 2 ? Math.min(FAST_AUTO_MS, turnTimeoutMs) : turnTimeoutMs;
  room.turnDeadline = Date.now() + delay;
}

function deal(room, deck = noShuffleDeck(randomInt), turnTimeoutMs = DEFAULT_TURN_TIMEOUT_MS) {
  room.game = cutAndDeal(deck, randomInt);
  room.ready.clear();
  room.firstBidder = room.firstBidder === null ? randomInt(3) : (room.firstBidder + 1) % 3;
  room.game.turn = room.firstBidder;
  room.bidsPassed = 0;
  room.timeouts = [0, 0, 0];
  resetTurnClock(room, turnTimeoutMs);
}

function phase(game) {
  if (!game) return "waiting";
  if (game.winner !== null) return "finished";
  return game.landlord === null ? "bidding" : "playing";
}
function snapshot(room, seat) {
  const g = room.game;
  let stage = phase(g);
  if (room.funding) {
    if (["refunded", "refunding", "expired"].includes(room.funding.status)) stage = "cancelled";
    else if (!g && room.secrets.length === 3) stage = "funding";
  }
  const postBid = Boolean(g && g.landlord !== null);
  const turnLeft = g && g.winner === null && stage !== "cancelled" && room.turnDeadline
    ? Math.max(0, Math.ceil((room.turnDeadline - Date.now()) / 1000))
    : null;
  return {
    ...(room.funding ? {funding: room.funding} : {}),
    ...(room.isPublic ? {isPublic: true} : {}),
    roomId: room.id, roomCode: room.roomCode ?? null, revision: room.revision, seat, seats: room.secrets.length,
    ready: room.ready.size, myReady: room.ready.has(seat),
    phase: stage, turn: g && g.winner === null && stage !== "cancelled" ? g.turn : null,
    turnLeft,
    landlord: g ? g.landlord : null, winner: g ? g.winner : null,
    hand: g ? g.hands[seat] : [], counts: g ? g.hands.map(hand => hand.length) : [0, 0, 0],
    bottom: postBid ? g.bottom : [],
    last: g ? g.last : null, display: g?.display || null, multiplier: String(g?.mult ?? 1),
    ...(postBid ? {
      doubles: g.doubles || [0, 0, 0],
      openHand: Boolean(g.openHand),
      landlordHand: g.openHand ? g.hands[g.landlord] : null,
      canDouble: stage === "playing" && g.played.length === 0 && (g.doubles ? g.doubles[seat] === 0 : true),
      spring: g.spring || null,
      bombsPlayed: g.bombsPlayed || 0,
      played: g.played || [],
      autoSeats: (room.timeouts || [0, 0, 0]).map(n => n >= 2)
    } : {})
  };
}

function addSeat(room, turnTimeoutMs = DEFAULT_TURN_TIMEOUT_MS) {
  const secret = randomBytes(32).toString("base64url");
  const seat = room.secrets.push(secret) - 1;
  if (room.secrets.length === 3 && !room.funding) deal(room, undefined, turnTimeoutMs);
  touch(room);
  return { roomId: room.id, roomCode: room.roomCode ?? null, seat, secret, state: snapshot(room, seat) };
}
function touch(room) {
  room.revision++;
  room.expires = Date.now() + ROOM_TTL;
}
function applyAction(room, seat, action, turnTimeoutMs = DEFAULT_TURN_TIMEOUT_MS) {
  if (action.type === "bid") {
    onlyFields(action, ["revision", "type", "take"]);
    if (typeof action.take !== "boolean") fail(400, "叫地主选择无效。");
  } else if (action.type === "play") {
    onlyFields(action, ["revision", "type", "cards"]);
    if (!Array.isArray(action.cards) || action.cards.length > 20 ||
        action.cards.some(id => !Number.isInteger(id) || id < 0 || (id > 52 && id !== 56))) {
      fail(400, "出牌内容无效。");
    }
  } else if (action.type === "double") {
    onlyFields(action, ["revision", "type", "factor"]);
    if (![1, 2, 4].includes(action.factor)) fail(400, "加倍倍数无效。");
  } else if (action.type === "open") {
    onlyFields(action, ["revision", "type"]);
  } else if (action.type === "next") {
    onlyFields(action, ["revision", "type"]);
  } else fail(400, "未知操作。");
  if (!Number.isSafeInteger(action.revision)) fail(400, "牌局版本无效。");
  if (action.revision !== room.revision) fail(409, "牌局已经更新，请刷新。");
  const g = room.game, stage = phase(g);
  if (action.type === "next") {
    if (stage !== "finished" || room.ready.has(seat)) fail(409, "当前无法确认续局。");
    room.ready.add(seat);
    if (room.ready.size === 3) deal(room, collectDeck(g), turnTimeoutMs);
    touch(room);
    return;
  }
  if (action.type === "double") {
    if (stage !== "playing" || !applyDouble(g, seat, action.factor)) fail(409, "当前无法加倍。");
    touch(room);
    return;
  }
  if (action.type === "open") {
    if (stage !== "playing" || !applyOpenHand(g, seat)) fail(409, "当前无法明牌。");
    touch(room);
    return;
  }
  if ((action.type === "bid" && stage !== "bidding") || (action.type === "play" && stage !== "playing")) {
    fail(409, "当前阶段无法执行此操作。");
  }
  if (g.turn !== seat) fail(409, "请等待你的回合。");
  if (!room.timeouts) room.timeouts = [0, 0, 0];
  room.timeouts[seat] = 0;
  room.idlePasses = 0;
  if (action.type === "bid") {
    if (action.take) assignLandlord(g, seat);
    else if (++room.bidsPassed === 3) deal(room, undefined, turnTimeoutMs);
    else g.turn = (seat + 1) % 3;
  } else if (!applyMove(g, action.cards)) fail(400, "无效出牌。");
  resetTurnClock(room, turnTimeoutMs);
  touch(room);
}

function applyTimeout(room, turnTimeoutMs = DEFAULT_TURN_TIMEOUT_MS) {
  const g = room.game, stage = phase(g);
  if (stage !== "bidding" && stage !== "playing") return false;
  if (room.funding && (room.funding.status !== "locked" || room.funding.error || Date.now() >= room.funding.deadline * 1000)) return false;
  if (!room.turnDeadline || Date.now() < room.turnDeadline) return false;
  const seat = g.turn;
  if (!room.timeouts) room.timeouts = [0, 0, 0];
  room.timeouts[seat] = (room.timeouts[seat] || 0) + 1;
  if (stage === "bidding") {
    if (++room.bidsPassed === 3) {
      room.idlePasses = (room.idlePasses || 0) + 1;
      if (!room.funding && room.idlePasses >= 2) {
        room.expires = 0;
        room.revision++;
        return true;
      }
      deal(room, undefined, turnTimeoutMs);
    } else g.turn = (seat + 1) % 3;
  } else {
    const cards = g.last ? [] : [Math.min(...g.hands[seat])];
    if (!applyMove(g, cards)) return false;
  }
  resetTurnClock(room, turnTimeoutMs);
  room.revision++;
  return true;
}

function checkedAddress(address) {
  if (typeof address !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(address) || /^0x0{40}$/i.test(address)) {
    fail(400, "钱包地址无效。");
  }
  return address.toLowerCase();
}
function formatUnitsSimple(raw, decimals) {
  const s = String(raw || "0").padStart(decimals + 1, "0");
  const frac = s.slice(-decimals).replace(/0+$/, "");
  return s.slice(0, -decimals) + (frac ? "." + frac : "");
}
function shortAddr(addr) {
  return typeof addr === "string" && addr.length >= 10 ? addr.slice(0, 6) + "…" + addr.slice(-4) : "";
}
function fundingTerms(chain, token, collateral) {
  if (!["LGNS","DAI","AiLGNS"].includes(token) || !chain.metadata.tokens[token]) fail(400, "请选择代币。");
  const asset = chain.metadata.tokens[token], minimum = token === "LGNS" ? 10n : 1n;
  if (typeof collateral !== "string" || !/^[1-9][0-9]{0,60}$/.test(collateral)) fail(400, "每席限额须为正整数。");
  const scale = 10n ** BigInt(asset.decimals);
  const cap = BigInt(collateral) * scale;
  if (cap > (2n ** 256n - 1n) / 3n || BigInt(collateral) < minimum) fail(400, "每席限额超出范围。");
  return {
    token, collateral: String(cap), base: String(minimum * scale), decimals: asset.decimals,
    tokenAddress: asset.address, chainId: Number(chain.metadata.chainId), escrow: chain.metadata.escrow,
    operator: chain.metadata.operator, wallets: [], deadline: 0, status: "waiting", fundedMask: 0,
    txHash: null, receipt: null, error: null
  };
}

export function createDdzServer({chain = null, stateDir, roundSeconds = 2700, turnTimeoutMs = DEFAULT_TURN_TIMEOUT_MS, publicOrigin = null, publicOrigins = []} = {}) {
  const publicSites = parsePublicOrigins(publicOrigins && publicOrigins.length ? publicOrigins : publicOrigin);
  const limit = makeLimiter();
  if (chain && (!Number.isSafeInteger(roundSeconds) || roundSeconds < 1 || roundSeconds > 86400)) {
    throw new Error("测试局期限无效。");
  }
  if (!Number.isSafeInteger(turnTimeoutMs) || turnTimeoutMs < 50 || turnTimeoutMs > 300_000) {
    throw new Error("单步超时时间无效。");
  }
  const store = chain ? openRoomStore(stateDir, chain.metadata) : null;
  const rooms = new Map(), challenges = new Map(), locks = new Map(), syncing = new Map();
  let stopping = false, sweepCursor = 0;
  function purge() {
    const now = Date.now();
    for (const [id, room] of rooms) if (room.expires <= now) rooms.delete(id);
    for (const [id, c] of challenges) if (c.expires <= now) challenges.delete(id);
    store?.prune();
  }
  // Mutations and reconciliation for one room are ordered. Only persisted intents can reach the chain.
  function exclusive(id, fn) {
    if (stopping) fail(503, "服务正在重启。");
    const prev = locks.get(id) || Promise.resolve();
    const work = prev.catch(() => {}).then(fn);
    locks.set(id, work);
    return work.finally(() => { if (locks.get(id) === work) locks.delete(id); });
  }
  function load(id) {
    const room = rooms.get(id) || store?.get(id);
    if (!room || (!room.funding && room.expires <= Date.now())) fail(404, "房间不存在或已过期。");
    return room;
  }
  function idForCode(code) {
    for (const room of rooms.values()) {
      if (room.roomCode === code && room.expires > Date.now()) return room.id;
    }
    return store?.idForCode(code);
  }
  function allocateCode() {
    const start = randomInt(900);
    for (let offset = 0; offset < 900; offset++) {
      const code = String(100 + (start + offset) % 900);
      if (!idForCode(code)) return code;
    }
    fail(503, "房间已满，请稍后重试。");
  }
  function joinId(reference) {
    if (reference.length === 24) return reference;
    return idForCode(reference) ?? fail(404, "房间不存在或已过期。");
  }
  function save(room, prior) {
    if (room.funding) store.save(room, prior);
    else rooms.set(room.id, room);
  }
  function sync(id) {
    if (syncing.has(id)) return syncing.get(id);
    const work = exclusive(id, async () => {
      const room = store.get(id);
      if (!room || finishedFunding(room.funding)) return;
      const prior = room.revision, oldFunding = JSON.stringify(room.funding);
      try { await reconcile(room, chain, r => deal(r, undefined, turnTimeoutMs)); }
      catch { room.funding.error = "链上状态暂未确认，将自动重试。"; }
      if (oldFunding !== JSON.stringify(room.funding)) {
        touch(room);
        save(room, prior);
      }
    }).finally(() => syncing.delete(id));
    syncing.set(id, work);
    return work;
  }
  function queueSync(id) { sync(id).catch(() => {}); }
  function sweep() {
    if (stopping) return;
    const ids = store.live();
    for (let i = 0; i < Math.min(ids.length, 4) && syncing.size < 4; i++) {
      const id = ids[(sweepCursor + i) % ids.length];
      if (!locks.has(id)) queueSync(id);
    }
    if (ids.length) sweepCursor = (sweepCursor + 4) % ids.length;
  }
  function challengeDetails(origin, body, reference, room, intentOverride = null) {
    const address = checkedAddress(body.address);
    let f;
    if (reference) {
      f = room?.funding;
      if (!f) fail(404, "代币资金房间不存在。");
    } else { f = fundingTerms(chain, body.token, body.collateral); }
    const chainId = Number(chain.metadata.chainId);
    const title = chainId === 6714 ? "AiLGNS DDZ Anubis seat" : "AiLGNS DDZ local test seat";
    const intent = intentOverride || (reference ? "join " + reference : "create");
    return [title, "Origin: " + origin, "Chain: " + chainId, "Escrow: " + f.escrow,
      "Intent: " + intent, "Wallet: " + address,
      "Token: " + f.token + " " + f.tokenAddress, "Maximum loss (base units): " + f.collateral].join("\n");
  }
  async function verifyProof(origin, body, reference, room = null, intentOverride = null) {
    if (typeof body.nonce !== "string" || !/^[0-9a-f]{32}$/.test(body.nonce)) fail(401, "请重新验证钱包。");
    const c = challenges.get(body.nonce);
    if (!c || c.expires <= Date.now() || c.roomId !== (room?.id ?? null) ||
        c.details !== challengeDetails(origin, body, reference, room, intentOverride)) fail(401, "钱包验证信息已失效。");
    if (typeof body.signature !== "string" || !/^0x[0-9a-fA-F]{130}$/.test(body.signature)) fail(401, "签名格式无效。");
    const {recoverAddress} = await import("../../lib/evmsig.js");
    if (challenges.get(body.nonce) !== c || c.expires <= Date.now() ||
        recoverAddress(c.message, body.signature) !== checkedAddress(body.address)) fail(401, "钱包身份验证失败。");
    challenges.delete(body.nonce);
  }
  function listLiveRooms() {
    const now = Date.now(), list = [];
    for (const room of rooms.values()) {
      if (room.expires > now) list.push(room);
    }
    if (store) {
      for (const id of store.live()) {
        const room = store.get(id);
        if (room && room.funding && !finishedFunding(room.funding) && (room.funding.status !== "waiting" || room.expires > now)) {
          list.push(room);
        }
      }
    }
    return list;
  }
  function lobbySummary() {
    const live = chain ? listLiveRooms().filter(room => Boolean(room.funding)) : listLiveRooms();
    let onlinePlayers = 0, activeTables = 0;
    const waitingTables = [], tierCounts = {};
    for (const room of live) {
      const f = room.funding;
      const isWaiting = f ? f.status === "waiting" : !room.game;
      if (isWaiting && room.secrets.length > 0 && room.secrets.length < 3) {
        onlinePlayers += room.secrets.length;
        if (room.isPublic) {
          const capDisp = f ? formatUnitsSimple(f.collateral, f.decimals) : null;
          if (f) {
            const key = f.token + ":" + capDisp;
            tierCounts[key] = (tierCounts[key] || 0) + room.secrets.length;
          }
          waitingTables.push({
            roomId: room.id,
            roomCode: room.roomCode,
            token: f ? f.token : null,
            collateral: f ? f.collateral : null,
            collateralDisplay: capDisp,
            base: f ? f.base : null,
            decimals: f ? f.decimals : null,
            seats: room.secrets.length,
            maxSeats: 3,
            createdAt: room.createdAt || (room.expires - ROOM_TTL),
            players: f ? f.wallets.map(shortAddr) : []
          });
        }
      } else if (room.secrets.length === 3) {
        onlinePlayers += 3;
        activeTables++;
      }
    }
    waitingTables.sort((a, b) => (b.seats - a.seats) || (a.createdAt - b.createdAt));
    return { onlinePlayers, activeTables, waitingTables, tierCounts };
  }
  async function handle(req, res) {
    checkOrigin(req, publicSites);
    if (chain && req.url === "/testchain/demo" && req.method === "POST") limit(req, "demo", 300, 10 * 60_000);
    if (chain && req.url === "/testchain/rpc" && req.method === "POST") limit(req, "rpc", 240, 60_000);
    if (chain && ["/testchain/demo", "/testchain/rpc", "/testchain/sandbox-wallet.js"].includes(req.url) &&
        await chain.handleRequest?.(req, res)) return;
    if (servePreview(req, res)) return;
    if (req.method === "GET" && req.url === "/lobby") {
      limit(req, "lobby", 360, 60_000);
      purge();
      return send(res, 200, lobbySummary());
    }
    if (chain && req.method === "GET" && (req.url === "/testchain" || req.url === "/chain"))
      return send(res, 200, publicSites.length ? {...chain.metadata, publicOrigins: publicSites.map(site => site.origin)} : chain.metadata);
    if (chain && req.method === "POST" && (req.url === "/testchain/seat-challenge" || req.url === "/chain/seat-challenge")) {
      limit(req, "challenge", 60, 10 * 60_000);
      const body = await readBody(req), joining = Object.hasOwn(body, "roomId"), matching = Object.hasOwn(body, "match");
      if (joining && matching) fail(400, "操作字段无效。");
      onlyFields(body, joining ? ["roomId","address"] : matching ? ["match","token","collateral","address"] : ["token","collateral","address"]);
      if (matching && body.match !== true) fail(400, "匹配参数无效。");
      if (joining && (typeof body.roomId !== "string" || !/^(?:[0-9a-f]{24}|[1-9][0-9]{2})$/.test(body.roomId))) fail(400, "房号无效。");
      purge();
      if (challenges.size >= 1024) fail(429, "钱包验证请求太多，请稍后重试。");
      const room = joining ? load(joinId(body.roomId)) : null;
      const details = challengeDetails(siteOrigin(req.headers.host, publicSites), body, joining ? body.roomId : null, room, matching ? "match" : null);
      const nonce = randomBytes(16).toString("hex"), expires = Date.now() + 120000;
      const message = details + "\nNonce: " + nonce + "\nExpires: " + new Date(expires).toISOString();
      challenges.set(nonce, {details, message, expires, roomId: room?.id ?? null});
      return send(res, 200, {nonce, message, expires});
    }
    if (req.method === "POST" && req.url === "/rooms/match") {
      limit(req, "match", 40, 10 * 60_000);
      const body = await readBody(req), funded = Object.keys(body).length > 0;
      onlyFields(body, funded && chain ? ["address","token","collateral","nonce","signature"] : []);
      if (funded) await verifyProof(siteOrigin(req.headers.host, publicSites), body, null, null, "match");
      let openingId = null;
      const outcome = await exclusive("__match__", async () => {
        purge();
        const terms = funded ? fundingTerms(chain, body.token, body.collateral) : null;
        const address = funded ? checkedAddress(body.address) : null;
        const now = Date.now();
        // Clean up any stale solo 1/3 public waiting room left behind by this same wallet.
        if (funded && store) {
          for (const existingId of store.live()) {
            const existing = store.get(existingId);
            if (existing && existing.isPublic && existing.funding?.status === "waiting" &&
                existing.funding.wallets.length === 1 && existing.funding.wallets[0] === address) {
              await exclusive(existingId, () => {
                const latest = store.get(existingId);
                if (latest && latest.isPublic && latest.funding?.status === "waiting" &&
                    latest.funding.wallets.length === 1 && latest.funding.wallets[0] === address) {
                  const prior = latest.revision;
                  latest.secrets = [];
                  latest.funding.wallets = [];
                  latest.funding.status = "expired";
                  latest.revision++;
                  latest.expires = Date.now();
                  save(latest, prior);
                }
              });
            }
          }
        }
        // Look for an open public table with matching token & collateral (prefer 2/3 over 1/3).
        const candidates = listLiveRooms().filter(room => {
          if (!room.isPublic || room.expires <= now || room.secrets.length === 0 || room.secrets.length >= 3) return false;
          if (funded) {
            const f = room.funding;
            return Boolean(f && f.status === "waiting" && f.token === terms.token &&
              f.collateral === terms.collateral && !f.wallets.includes(address));
          }
          return !room.funding && !room.game;
        }).sort((a, b) => (b.secrets.length - a.secrets.length) || ((a.createdAt || 0) - (b.createdAt || 0)));
        for (const cand of candidates) {
          const joined = await exclusive(cand.id, async () => {
            const room = rooms.get(cand.id) || store?.get(cand.id);
            if (!room || !room.isPublic || room.expires <= Date.now() || room.secrets.length >= 3) return null;
            const f = room.funding, prior = room.revision;
            if (funded) {
              if (!f || f.status !== "waiting" || f.token !== terms.token || f.collateral !== terms.collateral || f.wallets.includes(address)) return null;
              f.wallets.push(address);
              if (f.wallets.length === 3) {
                let clock;
                try { clock = (await chain.status(cand.id)).now; }
                catch { fail(503, "暂时无法确认链上时间，请重新匹配。"); }
                f.status = "opening";
                f.deadline = Math.max(Math.floor(Date.now() / 1000), Number(clock || 0)) + roundSeconds;
              }
            } else if (f || room.game) {
              return null;
            }
            const resSeat = addSeat(room, turnTimeoutMs);
            save(room, prior);
            if (room.funding?.status === "opening") openingId = cand.id;
            return {...resSeat, matched: true};
          });
          if (joined) return joined;
        }
        if (rooms.size + (store?.count() || 0) >= ROOM_LIMIT) fail(503, "大厅牌桌已满，请稍后重试。");
        const id = randomBytes(12).toString("hex");
        const room = {id, roomCode: allocateCode(), isPublic: true, createdAt: now, revision: 0, firstBidder: null, bidsPassed: 0, game: null, secrets: [], ready: new Set()};
        if (funded) {
          room.funding = terms;
          room.funding.wallets.push(address);
        }
        const created = addSeat(room, turnTimeoutMs);
        save(room, null);
        return {...created, matched: false};
      });
      if (openingId) queueSync(openingId);
      return send(res, 201, outcome);
    }
    if (req.method === "POST" && req.url === "/rooms") {
      limit(req, "create", 20, 10 * 60_000);
      const body = await readBody(req), funded = Object.keys(body).length > 0;
      onlyFields(body, funded && chain ? ["address","token","collateral","nonce","signature"] : []);
      if (funded) await verifyProof(siteOrigin(req.headers.host, publicSites), body, null);
      purge();
      if (rooms.size + (store?.count() || 0) >= ROOM_LIMIT) fail(503, "房间已满，请稍后重试。");
      const id = randomBytes(12).toString("hex");
      const room = {id, roomCode: allocateCode(), createdAt: Date.now(), revision: 0, firstBidder: null, bidsPassed: 0, game: null, secrets: [], ready: new Set()};
      if (funded) {
        room.funding = fundingTerms(chain, body.token, body.collateral);
        room.funding.wallets.push(checkedAddress(body.address));
      }
      const created = addSeat(room, turnTimeoutMs);
      save(room, null);
      return send(res, 201, created);
    }
    const route = /^\/rooms\/([0-9a-f]{24}|[1-9][0-9]{2})(?:\/(join|actions|sync|leave))?$/.exec(req.url);
    if (!route || (route[1].length === 3 && route[2] !== "join") ||
        (route[2] ? req.method !== "POST" : req.method !== "GET")) fail(404, "未找到此接口。");
    const body = req.method === "POST" ? await readBody(req) : null;
    const [,reference,op] = route;
    if (op === "join") {
      limit(req, "join", 60, 10 * 60_000);
      const id = joinId(reference);
      const result = await exclusive(id, async () => {
        // Wallet verification is asynchronous. Read the room inside the lock.
        const room = load(id), f = room.funding, prior = room.revision;
        onlyFields(body, f ? ["address","nonce","signature"] : []);
        if (req.headers.authorization) fail(409, "加入新座位无需现有座位凭据。");
        if (f) {
          await verifyProof(siteOrigin(req.headers.host, publicSites), body, reference, room);
          const address = checkedAddress(body.address);
          if (f.wallets.includes(address)) fail(409, "这个钱包已经入座。");
          if (f.status !== "waiting" || room.expires <= Date.now()) fail(409, "当前无法加入。");
          f.wallets.push(address);
          if (f.wallets.length === 3) {
            // Local EVM time may be ahead of wall time after a refund drill.
            let clock;
            try { clock = (await chain.status(id)).now; }
            catch { fail(503, "暂时无法确认链上时间，请重新加入。"); }
            f.status = "opening";
            f.deadline = Math.max(Math.floor(Date.now() / 1000), Number(clock || 0)) + roundSeconds;
          }
        }
        if (room.secrets.length === 3) fail(409, "房间已满。");
        const result = addSeat(room, turnTimeoutMs);
        save(room, prior);
        return result;
      });
      if (result.state.funding?.status === "opening") queueSync(id);
      return send(res, 201, result);
    }
    // Reject unauthorized requests before scheduling any writes or chain RPCs.
    function seatFor(room) {
      const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.authorization || "");
      const seat = match ? room.secrets.indexOf(match[1]) : -1;
      if (seat < 0) fail(401, "座位凭据无效。");
      return seat;
    }
    const id = reference, initial = load(id), seat = seatFor(initial);
    if (req.method === "POST") limit(req, "action", 600, 10 * 60_000);
    if (op === "leave") {
      onlyFields(body, []);
      await exclusive(id, () => {
        const room = load(id), f = room.funding, prior = room.revision;
        const currentSeat = seatFor(room);
        const canLeave = f ? (f.status === "waiting" && room.secrets.length < 3) : (!room.game && room.secrets.length < 3);
        if (!canLeave) fail(409, "牌局已满员或已开始，无法直接退出。");
        room.secrets.splice(currentSeat, 1);
        if (f) f.wallets.splice(currentSeat, 1);
        if (room.secrets.length === 0) {
          if (f) {
            f.status = "expired";
            room.revision++;
            room.expires = Date.now();
            save(room, prior);
          } else {
            rooms.delete(room.id);
          }
        } else {
          touch(room);
          save(room, prior);
        }
      });
      return send(res, 200, {left: true});
    }
    if (op === "sync") {
      if (!initial.funding) fail(404, "未找到此接口。");
      onlyFields(body, []);
      await sync(id);
    } else if (op === "actions") {
      const settle = await exclusive(id, () => {
        const room = load(id), f = room.funding, prior = room.revision;
        if (f && (f.status !== "locked" || f.error || Date.now() >= f.deadline * 1000 || body.type === "next")) {
          fail(409, "当前资金状态不接受出牌或续局。");
        }
        applyAction(room, seat, body, turnTimeoutMs);
        const settle = Boolean(f && room.game?.winner != null);
        if (settle) f.status = "settling";
        save(room, prior);
        return settle;
      });
      if (settle) queueSync(id);
    }
    return send(res, 200, snapshot(load(id), seat));
  }
  const server = http.createServer({ maxHeaderSize: 8192, headersTimeout: 6000, requestTimeout: 35000 }, (req, res) => {
    handle(req, res).catch(err => {
      if (!res.destroyed && !res.headersSent) {
        send(res, err instanceof RequestError ? err.status : 500, { error: err instanceof RequestError ? err.message : "房间服务异常。" });
      }
    });
  });
  function checkTimeout(id) {
    if (stopping || locks.has(id)) return;
    exclusive(id, () => {
      const room = rooms.get(id) || store?.get(id);
      if (!room) return false;
      const prior = room.revision;
      if (!applyTimeout(room, turnTimeoutMs)) return false;
      const settle = Boolean(room.funding && room.game?.winner != null);
      if (settle) room.funding.status = "settling";
      save(room, prior);
      return settle;
    }).then(settle => { if (settle) queueSync(id); }).catch(() => {});
  }
  function tickTimeouts() {
    if (stopping) return;
    const now = Date.now();
    for (const [id, room] of rooms) {
      if (room.turnDeadline && now >= room.turnDeadline) checkTimeout(id);
    }
    if (store) {
      for (const id of store.live()) {
        const room = store.get(id);
        if (room && room.turnDeadline && now >= room.turnDeadline) checkTimeout(id);
      }
    }
  }
  const cleanup = setInterval(purge, 60_000);
  cleanup.unref();
  const timer = store ? setInterval(sweep, 1500) : null;
  timer?.unref();
  const turnTimer = setInterval(tickTimeouts, Math.min(1000, Math.max(40, Math.floor(turnTimeoutMs / 3))));
  turnTimer.unref();
  let drained;
  server.once("close", () => {
    stopping = true;
    clearInterval(cleanup); clearInterval(timer); clearInterval(turnTimer);
    rooms.clear(); challenges.clear();
    drained = Promise.allSettled([...locks.values()]).then(() => store?.close());
  });
  // Wait for any in-flight chain receipt and DB commit before the owner stops its RPC provider.
  const closeHttp = server.close.bind(server);
  server.close = function (callback) {
    if (callback) return closeHttp(err => Promise.resolve(drained).then(() => callback(err), callback));
    return closeHttp();
  };
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.DDZ_PORT || 18766);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("无效的 DDZ_PORT");
  const server = createDdzServer({ publicOrigins: process.env.DDZ_PUBLIC_ORIGINS || process.env.DDZ_PUBLIC_ORIGIN || "" });
  const host = process.env.DDZ_HOST || "127.0.0.1";
  server.listen(port, host, () => console.log("斗地主测试桌 http://" + host + ":" + server.address().port));
}
