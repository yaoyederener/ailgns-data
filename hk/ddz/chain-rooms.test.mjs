import assert from "node:assert/strict";
import {once} from "node:events";
import {mkdtemp, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {DatabaseSync} from "node:sqlite";
import {test} from "node:test";
import {setTimeout as sleep} from "node:timers/promises";
import {keccak256, personalHash} from "../../lib/evmsig.js";
import {getPublicKey, signAsync, utils} from "../../lib/vendor/secp256k1.js";
import {createDdzServer} from "./server.mjs";

test("seat admission binds terms once; interrupted partial refund reconciles automatically after restart", async t => {
  const stateDir = await mkdtemp(join(tmpdir(), "ddz-state-"));
  const wallets = Array.from({length: 3}, () => {
    const key = utils.randomPrivateKey();
    const address = "0x" + Buffer.from(keccak256(getPublicKey(key, false).slice(1))).subarray(12).toString("hex");
    return {key, address};
  });
  const chainState = {status: 0, fundedMask: 0, expiry: 0, now: Math.floor(Date.now()/1000)};
  const receipts = {payouts:["20000000000", "0", "0"], fee:"0"};
  const chain = {
    metadata: {chainId:31337, escrow:"0x" + "1".repeat(40), operator:"0x" + "2".repeat(40),
      tokens:{LGNS:{address:"0x" + "3".repeat(40),decimals:9}}},
    status: async () => ({...chainState}),
    open: async (_id,_token,_seats,_base,cap,expiry) => {
      assert.equal(cap, 20000000000n);
      Object.assign(chainState,{expiry,status:1});
    },
    refund: async () => {
      assert.equal(chainState.status, 1);
      Object.assign(chainState,{status:3, receipt:receipts, txHash:"0x" + "a".repeat(64)});
      // The return message is lost after the EVM has finalized this particular refund.
      throw new Error("Dropped RPC response");
    }
  };
  let server, origin;
  async function start() {
    server = createDdzServer({chain, stateDir});
    server.listen(0,"127.0.0.1");
    await once(server,"listening");
    origin = "http://127.0.0.1:" + server.address().port;
  }
  const stop = () => new Promise((resolve,reject) => server.close(err => err ? reject(err) : resolve()));
  t.after(async () => { await stop(); await rm(stateDir,{recursive:true, force:true}); });
  await start();
  async function api(path, body, secret, code=200) {
    const headers = {"content-type":"application/json"};
    if (secret) headers.authorization = "Bearer " + secret;
    const res = await fetch(origin + path, {method: body ? "POST" : "GET", headers, body:JSON.stringify(body)});
    const json = await res.json();
    assert.equal(res.status,code,JSON.stringify(json));
    return json;
  }
  async function claim(i, roomId) {
    const account = wallets[i], body = {address:account.address};
    if (!roomId) Object.assign(body,{token:"LGNS",collateral:"20"});
    const challenge = await api("/testchain/seat-challenge",roomId ? {...body,roomId} : body);
    if (roomId) assert.ok(challenge.message.split("\n").includes("Intent: join " + roomId));
    const sig = await signAsync(personalHash(challenge.message),account.key);
    return {...body,nonce:challenge.nonce,signature:"0x" + sig.toCompactHex() + (27+sig.recovery).toString(16)};
  }

  const first = await claim(0);
  await api("/rooms",{...first, collateral:"30"},null,401);
  const a = await api("/rooms",first,null,201);
  await api("/rooms",first,null,401);
  const path = "/rooms/" + a.roomId;
  assert.match(a.roomCode, /^[1-9]\d{2}$/);
  const legacy = await api("/rooms",await claim(0),null,201);
  await stop();
  // Older SQLite saves predate the roomCode property.
  const db = new DatabaseSync(join(stateDir,"rooms.sqlite"));
  try {
    db.prepare("UPDATE rooms SET state=json_remove(state,'$.roomCode') WHERE id=?").run(legacy.roomId);
  } finally { db.close(); }
  await start();
  const oldSeat = await api("/rooms/"+legacy.roomId+"/join",await claim(1,legacy.roomId),null,201);
  assert.equal(oldSeat.roomId,legacy.roomId);
  assert.equal((await api(path,undefined,a.secret)).roomCode,a.roomCode);
  const invited = await api("/rooms/"+a.roomCode+"/join",await claim(1,a.roomCode),null,201);
  assert.equal(invited.roomId,a.roomId);
  assert.equal(invited.roomCode,a.roomCode);
  await api(path+"/join",await claim(2,a.roomId),null,201);
  const opened = await api(path+"/sync",{},a.secret);
  assert.equal(opened.funding.status,"funding");
  chainState.fundedMask = 1;
  const partial = await api(path+"/sync",{},a.secret);
  assert.equal(partial.funding.fundedMask,1);
  assert.deepEqual(partial.hand,[]);
  chainState.now = chainState.expiry;
  const interrupted = await api(path+"/sync",{},a.secret);
  assert.equal(interrupted.funding.status,"refunding");
  assert.equal(interrupted.phase,"cancelled");

  await stop();
  await start();
  // No client-driven sync is needed: the periodically retried worker reads the finalized receipt.
  const until = Date.now() + 5000;
  let terminal;
  do {
    terminal = await api(path,undefined,a.secret);
    if (terminal.funding.status === "refunded") break;
    await sleep(75);
  } while (Date.now() < until);
  assert.equal(terminal.funding.status,"refunded");
  assert.equal(terminal.funding.txHash,chainState.txHash);
  assert.deepEqual(terminal.funding.receipt,receipts);
  assert.deepEqual(terminal.hand,[]);
});
