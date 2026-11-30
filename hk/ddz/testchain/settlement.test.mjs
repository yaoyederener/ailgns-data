import assert from "node:assert/strict";
import { once } from "node:events";
import { request as httpRequest } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { after, before, test } from "node:test";
import { Interface, hexlify, parseUnits, toUtf8Bytes, zeroPadValue } from "ethers";
import ganache from "ganache";
import { startChain } from "./chain.mjs";
import { createDdzServer } from "../server.mjs";

const erc20 = new Interface(["function balanceOf(address) view returns (uint256)", "function approve(address,uint256) returns (bool)"]);
const escrow = new Interface(["function fund(bytes32)", "function refund(bytes32)", "function settle(bytes32,uint8,uint8,uint256)"]);
const key = id => zeroPadValue("0x" + id, 32);
const zeroRoom = "0x" + "00".repeat(32);
let dir, chain, wallets, players;
const opts = () => ({dir: join(dir, "chain")});

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "ddz-test-settlement-"));
  chain = await startChain(opts());
  wallets = [];
  for (let seat = 0; seat < 3; seat++) wallets.push(await chain.wallets.createDemo());
  players = wallets.map(wallet => wallet.address);
});

after(async () => {
  try { await chain?.close(); } finally { if (dir) await rm(dir, {recursive: true, force: true}); }
});

async function balance(token, address) {
  const result = await chain.evm.request({method: "eth_call", params: [
    {to: token, data: erc20.encodeFunctionData("balanceOf", [address])}, "latest"
  ]});
  return BigInt(result);
}

function balances(symbol) {
  const {tokens, operator, escrow: vault} = chain.metadata;
  return Promise.all([...players, operator, vault].map(address => balance(tokens[symbol].address, address)));
}

async function transact(wallet, to, data) {
  const tx = {from: wallet.address, to, data, chainId: "0x7a69"};
  const hash = await chain.wallets.request(wallet.secret, {method: "eth_sendTransaction", params: [tx]});
  const receipt = await chain.evm.request({method: "eth_getTransactionReceipt", params: [hash]});
  assert.equal(Number(receipt.status), 1);
  return receipt;
}

async function fund(id, symbol, collateral, seat) {
  const {escrow: vault, tokens} = chain.metadata;
  await transact(wallets[seat], tokens[symbol].address, erc20.encodeFunctionData("approve", [vault, collateral]));
  return transact(wallets[seat], vault, escrow.encodeFunctionData("fund", [key(id)]));
}

function readCall(wallet, name, args) {
  return chain.evm.request({method: "eth_call", params: [
    {from: wallet.address, to: chain.metadata.escrow, data: escrow.encodeFunctionData(name, args)}, "latest"
  ]});
}

async function localRoomService() {
  const server = createDdzServer({chain, stateDir: join(dir, "rooms"), roundSeconds: 2700});
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  return {
    close: () => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())),
    async call(path, body = undefined, secret = undefined, expected = 200) {
      const headers = {};
      if (secret) headers.Authorization = "Bearer " + secret;
      if (body !== undefined) headers["Content-Type"] = "application/json";
      const response = await fetch(origin + path, {
        method: body === undefined ? "GET" : "POST", headers, body: JSON.stringify(body)
      });
      const result = await response.json();
      assert.equal(response.status, expected, path + " " + JSON.stringify(result.error || result.err || ""));
      return result;
    }
  };
}

async function reserveSeats(service, token) {
  let id, path;
  const seats = [];
  for (const wallet of wallets) {
    const terms = id ? {roomId: id} : {token, collateral: "100"};
    const claim = {...terms, address: wallet.address};
    const challenge = await service.call("/testchain/seat-challenge", claim);
    const signature = await chain.wallets.request(wallet.secret, {method: "personal_sign", params: [
      hexlify(toUtf8Bytes(challenge.message)), wallet.address
    ]});
    const registration = {...(id ? {address: wallet.address} : claim), nonce: challenge.nonce, signature};
    const seat = await service.call(id ? path + "/join" : "/rooms", registration, undefined, 201);
    if (!id) { id = seat.roomId; path = "/rooms/" + id; }
    assert.equal(seat.roomId, id);
    assert.equal(seat.seat, seats.length);
    seats.push(seat);
  }
  return {id, path, seats};
}

test("wallet-signed seats, restart and a full HTTP game settle exactly once on the devnet", async t => {
  let service = await localRoomService();
  t.after(() => service.close());
  const {id, path, seats} = await reserveSeats(service, "LGNS");
  const view = i => service.call(path, undefined, seats[i].secret);
  const sync = () => service.call(path + "/sync", {}, seats[0].secret);
  const act = (i, body) => service.call(path + "/actions", body, seats[i].secret);

  const initial = await balances("LGNS");
  const cap = parseUnits("100", 9);
  const base = parseUnits("10", 9);
  for (let i = 0; i < 3; i++) {
    const waiting = await sync();
    assert.equal(waiting.hand.length, 0, "no cards exposed before all three deposits");
    await fund(id, "LGNS", cap, i);
  }
  const bidding = await sync();
  assert.equal(bidding.phase, "bidding");
  assert.equal(bidding.funding.fundedMask, 7);
  const landlord = bidding.turn;
  let state = await act(landlord, {revision: bidding.revision, type: "bid", take: true});
  const allCards = state.hand.slice();
  assert.equal(allCards.length, 20);
  state = await act(landlord, {revision: state.revision, type: "play", cards: [allCards.shift()]});

  // Recreate both processes in place, preserving the contract deployment and the live seat credentials.
  await service.close();
  await chain.close();
  chain = await startChain(opts());
  service = await localRoomService();
  const restored = await view(landlord);
  assert.deepEqual(restored.hand, state.hand);
  assert.equal(restored.revision, state.revision);
  assert.equal(restored.turn, state.turn);
  assert.equal((await chain.status(id)).fundedMask, 7);
  state = restored;
  // Simulate a receipt read failing immediately after the transaction was mined.
  // The first retry after restart must recover the original transaction hash and payments.
  const settle = chain.settle, status = chain.status;
  let lostReceipt = false, signal;
  const minedButUnacknowledged = new Promise(resolve => { signal = resolve; });
  chain.settle = async (...args) => {
    await settle(...args);
    lostReceipt = true;
    signal();
    throw Error("RPC connection closed after mining");
  };
  chain.status = (...args) => {
    if (lostReceipt) throw Error("RPC not responding");
    return status(...args);
  };
  while (state.phase === "playing") {
    const actor = state.turn;
    const cards = actor === landlord ? [allCards.shift()] : [];
    state = await act(actor, {revision: state.revision, type: "play", cards});
  }
  assert.equal(state.winner, landlord);
  assert.equal(allCards.length, 0);
  await Promise.race([
    minedButUnacknowledged,
    new Promise((_, reject) => setTimeout(() => reject(Error("expected settlement was not mined")), 12000).unref())
  ]);
  const mined = await status(id);
  assert.equal(mined.status, 2);
  await service.close();
  await chain.close();
  chain = await startChain(opts());
  service = await localRoomService();
  const terminal = await sync();
  assert.equal(terminal.funding.txHash, mined.txHash);
  assert.equal(terminal.funding.status, "settled");
  assert.equal((await chain.status(id)).status, 2);
  // Both farmers passed every turn in this deterministic round, triggering Spring (×2).
  const expectedMult = 2n;
  const pairLoss = expectedMult * base;
  const fee = 2n * pairLoss / 50n;
  const paid = await balances("LGNS");
  assert.deepEqual(paid.map((v, i) => v - initial[i]), [
    ...players.map((_, i) => i === landlord ? 2n * pairLoss - fee : -pairLoss), fee, 0n
  ]);
  await sync();
  assert.deepEqual(await balances("LGNS"), paid);
  assert.equal((await view(1)).funding.txHash, terminal.funding.txHash);
});

async function open(symbol, base, cap, duration = 900) {
  const id = randomBytes(12).toString("hex");
  const tip = await chain.evm.request({method: "eth_getBlockByNumber", params: ["latest", false]});
  await chain.open(id, symbol, players, base, cap, Number(tip.timestamp) + duration);
  return id;
}

test("all three tokens conserve principal, cap losses, and charge each actual winner", async () => {
  assert.equal(chain.metadata.chainId, 31337);
  for (const [symbol, decimals] of [["LGNS", 9], ["DAI", 18], ["AiLGNS", 18]]) {
    assert.equal(chain.metadata.tokens[symbol].decimals, decimals);
    const unit = 10n ** BigInt(decimals);
    const cap = 11n * unit + 1n;
    const base = 10n * unit;
    const id = await open(symbol, base, cap);
    const prior = await balances(symbol);
    for (let i = 0; i < 3; i++) await fund(id, symbol, cap, i);
    await assert.rejects(readCall(wallets[2], "fund", [key(id)]));
    await assert.rejects(readCall(wallets[0], "settle", [key(id), 1, 2, 4]));
    await assert.rejects(readCall(wallets[2], "refund", [key(id)]));
    await chain.settle(id, 1, 2, 1n << 255n);
    const high = cap / 2n + 1n, low = cap / 2n;
    const delta = [high - high / 50n, -cap, low - low / 50n, high / 50n + low / 50n, 0n];
    const end = await balances(symbol);
    assert.deepEqual(end.map((v, i) => v - prior[i]), delta);
    const saved = await chain.status(id);
    assert.equal(saved.status, 2);
    assert.deepEqual(saved.receipt.payouts.map(BigInt), [cap + delta[0], 0n, cap + delta[2]]);
    assert.equal(BigInt(saved.receipt.fee), delta[3]);
  }
});

test("the room refunds a partially funded table after restart and expiry", async t => {
  let service = await localRoomService();
  t.after(() => service.close());
  const {id, path, seats} = await reserveSeats(service, "AiLGNS");
  const sync = () => service.call(path + "/sync", {}, seats[0].secret);
  assert.equal((await sync()).funding.status, "funding");
  const start = await balances("AiLGNS");
  await fund(id, "AiLGNS", parseUnits("100", 18), 1);
  assert.equal((await sync()).funding.fundedMask, 2);
  await service.close();
  await chain.evm.request({method: "evm_increaseTime", params: [2800]});
  await chain.evm.request({method: "evm_mine", params: []});
  service = await localRoomService();
  const returned = await sync();
  assert.equal(returned.phase, "cancelled");
  assert.equal(returned.funding.status, "refunded");
  assert.deepEqual(returned.funding.receipt.payouts.map(BigInt), [0n, parseUnits("100", 18), 0n]);
  assert.equal(returned.funding.receipt.fee, "0");
  assert.equal((await sync()).funding.txHash, returned.funding.txHash);
  assert.deepEqual(await balances("AiLGNS"), start);
});

test("deadline returns exact principal to every funded seat and no fee to the operator", async () => {
  for (const funded of [1, 2, 3]) {
    const unit = 10n ** 18n, id = await open("DAI", unit, 10n * unit, 30);
    const prior = await balances("DAI");
    for (let i = 0; i < funded; i++) await fund(id, "DAI", 10n * unit, i);
    await chain.evm.request({method: "evm_increaseTime", params: [40]});
    await chain.evm.request({method: "evm_mine", params: []});
    await chain.refund(id);
    assert.equal((await chain.status(id)).status, 3);
    assert.deepEqual(await balances("DAI"), prior);
    await assert.rejects(readCall(wallets[2], "refund", [key(id)]));
  }
});

test("the fixture's runtime rejects calls on a different chain ID", async () => {
  // Copy the local runtime to a throwaway EVM without external RPC or real token balances.
  const other = ganache.provider({chain: {chainId: 6714}, logging: {quiet: true}});
  try {
    const address = chain.metadata.escrow;
    const code = await chain.evm.request({method: "eth_getCode", params: [address, "latest"]});
    await other.request({method: "evm_setAccountCode", params: [address, code]});
    await assert.rejects(other.request({method: "eth_call", params: [
      {to: address, data: escrow.encodeFunctionData("refund", [zeroRoom])}, "latest"
    ]}), /LOCAL_ONLY/);
  } finally { await other.disconnect(); }
});

test("the public origin signs https into the wallet challenge and rejects foreign origins", async t => {
  const server = createDdzServer({chain, stateDir: join(dir, "public-rooms"), publicOrigin: "https://ddz.example.test"});
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve, reject) =>
    server.close(error => error ? reject(error) : resolve())));
  const port = server.address().port;
  function challenge(headers) {
    return new Promise((resolve, reject) => {
      const req = httpRequest({host: "127.0.0.1", port, path: "/testchain/seat-challenge", method: "POST",
        headers: {"Content-Type": "application/json", ...headers}}, response => {
        let data = "";
        response.setEncoding("utf8");
        response.on("data", chunk => data += chunk);
        response.on("end", () => resolve({status: response.statusCode, value: JSON.parse(data)}));
      });
      req.on("error", reject);
      req.end(JSON.stringify({address: players[0], token: "LGNS", collateral: "100"}));
    });
  }
  const ok = await challenge({Host: "ddz.example.test", Origin: "https://ddz.example.test"});
  assert.equal(ok.status, 200);
  assert.match(ok.value.message, /^Origin: https:\/\/ddz\.example\.test$/m);
  assert.equal((await challenge({Host: "ddz.example.test", Origin: "https://evil.example.test"})).status, 403);
  assert.equal((await challenge({Host: "evil.example.test", Origin: "https://ddz.example.test"})).status, 403);
});

test("live hall lists public waiting tables, auto-matches three wallets into escrow, and supports leaving before full", async t => {
  const service = await localRoomService();
  t.after(() => service.close());
  async function matchWallet(w, token, collateral) {
    const ch = await service.call("/testchain/seat-challenge", {match: true, token, collateral, address: w.address});
    assert.match(ch.message, /^Intent: match$/m);
    const signature = await chain.wallets.request(w.secret, {method: "personal_sign", params: [
      hexlify(toUtf8Bytes(ch.message)), w.address
    ]});
    return service.call("/rooms/match", {address: w.address, token, collateral, nonce: ch.nonce, signature}, undefined, 201);
  }
  // Wallet 0 starts matching 10 DAI, then leaves -> disappears from /lobby.
  const first = await matchWallet(wallets[0], "DAI", "10");
  assert.equal(first.matched, false);
  assert.equal(first.state.isPublic, true);
  let lobby = await service.call("/lobby");
  assert.equal(lobby.waitingTables.length, 1);
  assert.equal(lobby.waitingTables[0].roomCode, first.roomCode);
  assert.equal(lobby.tierCounts["DAI:10"], 1);
  await service.call("/rooms/" + first.roomId + "/leave", {}, first.secret, 200);
  lobby = await service.call("/lobby");
  assert.equal(lobby.waitingTables.length, 0);

  // Now all 3 wallets auto-match 10 DAI and get paired into one room, opening on-chain escrow automatically.
  const s0 = await matchWallet(wallets[0], "DAI", "10");
  assert.equal(s0.matched, false);
  const s1 = await matchWallet(wallets[1], "DAI", "10");
  assert.equal(s1.matched, true);
  assert.equal(s1.roomId, s0.roomId);
  lobby = await service.call("/lobby");
  assert.equal(lobby.waitingTables.length, 1);
  assert.equal(lobby.waitingTables[0].seats, 2);
  assert.equal(lobby.tierCounts["DAI:10"], 2);
  const s2 = await matchWallet(wallets[2], "DAI", "10");
  assert.equal(s2.matched, true);
  assert.equal(s2.roomId, s0.roomId);
  assert.equal(s2.state.phase, "funding");
  // Cannot leave once 3/3 matched and opening escrow.
  await service.call("/rooms/" + s0.roomId + "/leave", {}, s0.secret, 409);
  const synced = await service.call("/rooms/" + s0.roomId + "/sync", {}, s0.secret, 200);
  assert.equal(synced.funding.status, "funding");
  lobby = await service.call("/lobby");
  assert.equal(lobby.waitingTables.length, 0);
  assert.equal(lobby.activeTables >= 1, true);
});
