import assert from "node:assert/strict";
import { once } from "node:events";
import { request as httpRequest } from "node:http";
import test from "node:test";
import { createDdzServer } from "./server.mjs";

async function openRoom(t) {
  const server = createDdzServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve, reject) =>
    server.close(error => error ? reject(error) : resolve())));
  const origin = "http://127.0.0.1:" + server.address().port;

  async function request(path, {method = "GET", body, secret} = {}) {
    const headers = {};
    if (secret) headers.Authorization = "Bearer " + secret;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const response = await fetch(origin + path, {method, headers, body: JSON.stringify(body)});
    return {status: response.status, value: await response.json()};
  }
  const created = await request("/rooms", {method: "POST", body: {}});
  assert.equal(created.status, 201);
  const {roomId, roomCode} = created.value;
  assert.match(roomId, /^[a-f0-9]{24}$/);
  assert.match(roomCode, /^[1-9]\d{2}$/);
  assert.equal(created.value.state.roomCode, roomCode);
  const path = "/rooms/" + roomId;
  const seats = [created.value];

  async function join(invite = roomCode) {
    const result = await request("/rooms/" + invite + "/join", {method: "POST", body: {}});
    if (result.status === 201) {
      assert.equal(result.value.roomId, roomId);
      assert.equal(result.value.roomCode, roomCode);
      seats.push(result.value);
    }
    return result;
  }
  const state = async seat => {
    const result = await request(path, {secret: seats[seat].secret});
    assert.equal(result.status, 200);
    return result.value;
  };
  const act = (seat, payload) => request(path + "/actions", {
    method: "POST", body: payload, secret: seats[seat].secret
  });
  const fill = async () => {
    assert.equal((await join()).status, 201);
    assert.equal((await join(roomId)).status, 201);
    return state(0);
  };
  return {origin, seats, path, request, join, fill, state, act};
}

test("room creation accepts its own origin and rejects foreign hosts and origins", async t => {
  const room = await openRoom(t);
  async function post(headers) {
    const req = httpRequest(room.origin + "/rooms", {method: "POST", headers});
    const pending = once(req, "response");
    req.end();
    const [response] = await pending;
    response.resume();
    return response.statusCode;
  }
  assert.equal(await post({Origin: room.origin}), 201);
  assert.equal(await post({Origin: "https://another-origin.invalid"}), 403);
  assert.equal(await post({Host: "another-host.invalid"}), 403);
});

test("concurrently created rooms have distinct three-digit codes that join the right room", async t => {
  const room = await openRoom(t);
  const created = await Promise.all(Array.from({length: 12}, () =>
    room.request("/rooms", {method: "POST", body: {}})));
  const codes = new Set([room.seats[0].roomCode]);
  for (const {status, value} of created) {
    assert.equal(status, 201);
    assert.match(value.roomCode, /^[1-9]\d{2}$/);
    assert.ok(!codes.has(value.roomCode));
    codes.add(value.roomCode);
    const joined = await room.request("/rooms/" + value.roomCode + "/join", {method: "POST", body: {}});
    assert.equal(joined.status, 201);
    assert.equal(joined.value.roomId, value.roomId);
  }
});

test("each seat sees only its own hand while bidding and the bottom stays hidden", async t => {
  const room = await openRoom(t);
  const waiting = await room.state(0);
  assert.equal(waiting.phase, "waiting");
  assert.deepEqual(waiting.hand, []);
  await room.fill();
  assert.equal((await room.join()).status, 409);
  assert.equal(new Set(room.seats.map(s => s.secret)).size, 3);
  assert.equal((await room.request(room.path)).status, 401);

  const views = await Promise.all([0, 1, 2].map(room.state));
  const publicFields = ["roomId", "roomCode", "revision", "seat", "seats", "phase", "turn", "turnLeft", "landlord",
    "winner", "hand", "counts", "bottom", "last", "display", "multiplier", "ready", "myReady"];
  for (const [seat, view] of views.entries()) {
    assert.deepEqual(Object.keys(view).sort(), publicFields.slice().sort());
    assert.equal(view.seat, seat);
    assert.equal(view.phase, "bidding");
    assert.equal(view.hand.length, 17);
    assert.deepEqual(view.bottom, []);
    assert.deepEqual(view.counts, [17, 17, 17]);
    assert.equal(view.landlord, null);
    assert.equal(view.winner, null);
    assert.equal(view.last, null);
    assert.equal(view.display, null);
    assert.equal(view.ready, 0);
    assert.equal(view.myReady, false);
    assert.equal(view.turn, views[0].turn);
    assert.equal(view.revision, views[0].revision);
  }
  const dealt = new Set(views.flatMap(v => v.hand));
  assert.equal(dealt.size, 51);
  const {turn, revision} = views[0];
  const bid = await room.act(turn, {revision, type: "bid", take: true});
  assert.equal(bid.status, 200);
  assert.equal(bid.value.phase, "playing");
  assert.equal(bid.value.hand.length, 20);
  assert.equal(bid.value.bottom.length, 3);
  assert.ok(bid.value.bottom.every(c => !dealt.has(c) && bid.value.hand.includes(c)));
  assert.equal(new Set([...dealt, ...bid.value.bottom]).size, 54);
  for (const seat of [0, 1, 2].filter(i => i !== turn)) {
    const other = await room.state(seat);
    assert.deepEqual(new Set(other.hand), new Set(views[seat].hand));
    assert.deepEqual(other.bottom, bid.value.bottom);
  }
});

test("three passes deal a fresh round without exposing the previous bottom", async t => {
  const room = await openRoom(t);
  let view = await room.fill();
  const bidders = new Set();
  for (let count = 0; count < 3; count++) {
    bidders.add(view.turn);
    const revision = view.revision;
    const pass = await room.act(view.turn, {revision, type: "bid", take: false});
    assert.equal(pass.status, 200);
    view = pass.value;
    assert.ok(view.revision > revision);
    assert.deepEqual(view.bottom, []);
  }
  assert.equal(bidders.size, 3);
  assert.equal(view.phase, "bidding");
  assert.equal(view.landlord, null);
  const hands = await Promise.all([0, 1, 2].map(room.state));
  assert.equal(new Set(hands.flatMap(v => v.hand)).size, 51);
  const bid = await room.act(view.turn, {revision: view.revision, type: "bid", take: true});
  assert.equal(bid.status, 200);
  assert.equal(bid.value.landlord, view.turn);
});

test("invalid, concurrent and stale actions cannot change or duplicate a move", async t => {
  const room = await openRoom(t);
  const bidding = await room.fill();
  const player = bidding.turn, next = (player + 1) % 3;
  const bid = {revision: bidding.revision, type: "bid", take: true};
  assert.equal((await room.act(next, bid)).status, 409);
  const accepted = await room.act(player, bid);
  assert.equal(accepted.status, 200);
  assert.equal((await room.act(player, bid)).status, 409);
  const before = await room.state(player);
  const other = await room.state(next);
  const card = before.hand[0];
  const move = {revision: before.revision, type: "play", cards: [card]};
  for (const invalid of [
    {...move, cards: []},
    {...move, cards: [card, card]},
    {...move, cards: [other.hand[0]]},
    {...move, winner: player},
    {revision: before.revision, type: "settle", winner: player}
  ]) {
    assert.equal((await room.act(player, invalid)).status, 400);
  }
  assert.equal((await room.act(next, {...move, cards: [other.hand[0]]})).status, 409);
  assert.deepEqual(await room.state(player), before);
  const concurrent = await Promise.all([room.act(player, move), room.act(player, move)]);
  assert.deepEqual(concurrent.map(x => x.status).sort(), [200, 409]);
  const after = await room.state(player);
  assert.equal(after.revision, before.revision + 1);
  assert.equal(after.turn, next);
  assert.equal(after.hand.length, before.hand.length - 1);
  assert.ok(!after.hand.includes(card));
  assert.equal(after.winner, null);
});

async function playRound(room) {
  const bidding = await room.fill();
  const landlord = bidding.turn;
  const bid = await room.act(landlord, {revision: bidding.revision, type: "bid", take: true});
  assert.equal(bid.status, 200);
  const counts = bid.value.counts.slice();
  const cards = bid.value.hand.slice();
  const playedCards = [];
  let view = bid.value;
  assert.equal((await room.act(landlord, {revision: view.revision, type: "next"})).status, 409);
  // A deterministic legal game. Each farmer passes and the landlord leads the next single.
  while (view.phase !== "finished") {
    assert.equal(view.phase, "playing");
    const actor = view.turn, move = actor === landlord ? [cards.shift()] : [];
    assert.ok(move.every(Number.isInteger));
    const revision = view.revision;
    const played = await room.act(actor, {revision, type: "play", cards: move});
    assert.equal(played.status, 200);
    playedCards.push(...move);
    view = played.value;
    counts[actor] -= move.length;
    assert.deepEqual(view.counts, counts);
    assert.equal(view.hand.length, counts[actor]);
    assert.equal(view.revision, revision + 1);
    assert.equal(view.winner, counts[actor] === 0 ? actor : null);
  }
  assert.equal(view.winner, landlord);
  assert.equal(cards.length, 0);
  const finalViews = await Promise.all([0, 1, 2].map(room.state));
  for (const final of finalViews) {
    assert.equal(final.phase, "finished");
    assert.equal(final.winner, landlord);
    assert.deepEqual(final.counts, counts);
  }
  assert.equal((await room.act(landlord, {revision: view.revision, type: "play", cards: []})).status, 409);
  return {firstBidder: bidding.turn, finalViews, playedCards};
}

test("the server declares a winner only after the last card is played", async t => {
  const room = await openRoom(t);
  await playRound(room);
  for (const route of ["/deposit", "/settle", "/withdraw"]) {
    const result = await room.request(room.path + route, {method: "POST", body: {}, secret: room.seats[0].secret});
    assert.equal(result.status, 404);
  }
});

test("three distinct seats must agree before the next deal cuts the actual collected deck", async t => {
  const room = await openRoom(t);
  const {firstBidder, finalViews, playedCards} = await playRound(room);
  const collected = playedCards.concat(...finalViews.map(v => v.hand));
  assert.equal(new Set(collected).size, 54);
  let revision = finalViews[0].revision;

  for (const seat of [0, 1]) {
    const vote = await room.act(seat, {revision, type: "next"});
    assert.equal(vote.status, 200);
    assert.equal(vote.value.myReady, true);
    assert.equal(vote.value.ready, seat + 1);
    assert.equal(vote.value.phase, "finished");
    revision = vote.value.revision;
    const repeat = await room.act(seat, {revision, type: "next"});
    assert.equal(repeat.status, 409);
    assert.deepEqual(await room.state(seat), vote.value);
    const pending = await room.state(2);
    assert.equal(pending.myReady, false);
    assert.equal(pending.ready, seat + 1);
  }
  const lastVote = await room.act(2, {revision, type: "next"});
  assert.equal(lastVote.status, 200);
  const views = await Promise.all([0, 1, 2].map(room.state));
  for (const view of views) {
    assert.equal(view.ready, 0);
    assert.equal(view.myReady, false);
    assert.equal(view.phase, "bidding");
    assert.equal(view.winner, null);
    assert.equal(view.turn, (firstBidder + 1) % 3);
    assert.deepEqual(view.counts, [17, 17, 17]);
    assert.deepEqual(view.bottom, []);
  }
  const bidder = views[0].turn;
  const nextBid = await room.act(bidder, {revision: views[0].revision, type: "bid", take: true});
  assert.equal(nextBid.status, 200);
  const nextDeck = views.flatMap(v => v.hand).concat(nextBid.value.bottom);
  const cut = collected.indexOf(nextDeck[0]);
  assert.notEqual(cut, -1);
  assert.deepEqual(nextDeck, collected.slice(cut).concat(collected.slice(0, cut)));
});

test("a public origin accepts only its own https host and rate-limits room creation", async t => {
  const server = createDdzServer({publicOrigin: "https://ddz.example.test"});
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve, reject) =>
    server.close(error => error ? reject(error) : resolve())));
  const port = server.address().port;
  function post(headers) {
    const req = httpRequest({host: "127.0.0.1", port, path: "/rooms", method: "POST",
      headers: {"Content-Type": "application/json", ...headers}});
    const pending = once(req, "response");
    req.end("{}");
    return pending.then(([response]) => {
      response.resume();
      return response.statusCode;
    });
  }
  assert.equal(await post({Host: "ddz.example.test", Origin: "https://ddz.example.test"}), 201);
  assert.equal(await post({Host: "ddz.example.test", Origin: "https://evil.example.test"}), 403);
  assert.equal(await post({Host: "evil.example.test", Origin: "https://ddz.example.test"}), 403);
  for (let i = 0; i < 19; i++) {
    assert.equal(await post({Host: "ddz.example.test", Origin: "https://ddz.example.test"}), 201);
  }
  assert.equal(await post({Host: "ddz.example.test", Origin: "https://ddz.example.test"}), 429);
});

test("doubling, super-doubling, open-hand, and spring multiply by powers of two", async t => {
  const room = await openRoom(t);
  const bidding = await room.fill();
  const landlord = bidding.turn;
  const f1 = (landlord + 1) % 3, f2 = (landlord + 2) % 3;
  let view = (await room.act(landlord, {revision: bidding.revision, type: "bid", take: true})).value;
  assert.equal(view.multiplier, "1");
  // Landlord opens hand (x2) and super-doubles (x4); farmer 1 doubles (x2) => 1 * 2 * 4 * 2 = 16
  view = (await room.act(landlord, {revision: view.revision, type: "open"})).value;
  assert.equal(view.openHand, true);
  assert.equal(view.multiplier, "2");
  view = (await room.act(landlord, {revision: view.revision, type: "double", factor: 4})).value;
  assert.equal(view.multiplier, "8");
  // Duplicate double by same seat must be rejected
  assert.equal((await room.act(landlord, {revision: view.revision, type: "double", factor: 2})).status, 409);
  view = (await room.act(f1, {revision: view.revision, type: "double", factor: 2})).value;
  assert.equal(view.multiplier, "16");
  // Play out all landlord cards while farmers pass => Spring (x2) => 32
  const cards = (await room.state(landlord)).hand.slice();
  // Once first card is played, f2 can no longer double
  view = (await room.act(landlord, {revision: view.revision, type: "play", cards: [cards.shift()]})).value;
  assert.equal((await room.act(f2, {revision: view.revision, type: "double", factor: 2})).status, 409);
  while (view.phase === "playing") {
    const actor = view.turn;
    view = (await room.act(actor, {revision: view.revision, type: "play", cards: actor === landlord ? [cards.shift()] : []})).value;
  }
  assert.equal(view.winner, landlord);
  assert.equal(view.spring, "spring");
  assert.equal(view.multiplier, "32");
});

test("turn timeout auto-passes, leads smallest card, and escalates to fast auto-play", async t => {
  const server = createDdzServer({turnTimeoutMs: 120});
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve())));
  const origin = "http://127.0.0.1:" + server.address().port;
  async function api(path, {method = "GET", body, secret} = {}) {
    const headers = {};
    if (secret) headers.Authorization = "Bearer " + secret;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const res = await fetch(origin + path, {method, headers, body: JSON.stringify(body)});
    return {status: res.status, value: await res.json()};
  }
  const c = (await api("/rooms", {method: "POST", body: {}})).value;
  const s1 = (await api("/rooms/" + c.roomCode + "/join", {method: "POST", body: {}})).value;
  const s2 = (await api("/rooms/" + c.roomCode + "/join", {method: "POST", body: {}})).value;
  const seats = [c, s1, s2];
  const getState = i => api("/rooms/" + c.roomId, {secret: seats[i].secret}).then(r => r.value);
  const start = await getState(0);
  const firstTurn = start.turn;
  // Wait for first bidding seat to time out => auto-passes to next seat
  await new Promise(r => setTimeout(r, 220));
  const afterBidTimeout = await getState(0);
  assert.notEqual(afterBidTimeout.turn, firstTurn);
  // Current bidder takes landlord
  const landlord = afterBidTimeout.turn;
  const taken = (await api("/rooms/" + c.roomId + "/actions", {
    method: "POST", body: {revision: afterBidTimeout.revision, type: "bid", take: true}, secret: seats[landlord].secret
  })).value;
  assert.equal(taken.phase, "playing");
  const smallest = Math.min(...taken.hand);
  // Let landlord time out while leading => auto-plays smallest single card!
  await new Promise(r => setTimeout(r, 220));
  const afterLeadTimeout = await getState(landlord);
  assert.equal(afterLeadTimeout.counts[landlord], 19);
  assert.ok(!afterLeadTimeout.hand.includes(smallest));
  // Let farmers time out too so landlord gets turn back and times out a 2nd time => autoSeats[landlord] becomes true
  await new Promise(r => setTimeout(r, 550));
  const later = await getState(landlord);
  assert.ok(later.revision > afterLeadTimeout.revision);
  assert.ok(later.autoSeats.some(Boolean));
});
