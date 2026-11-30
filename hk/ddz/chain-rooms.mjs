// Durable state for local test-token rooms. Load SQLite only in the funded test service.
import { createRequire } from "node:module";
import { chmodSync, mkdirSync } from "node:fs";
import path from "node:path";
const require = createRequire(import.meta.url);

const terminal = new Set(["settled", "refunded", "expired"]);
export function finishedFunding(funding) { return terminal.has(funding.status); }

export function openRoomStore(stateDir, metadata) {
  const chainId = Number(metadata?.chainId);
  if (!stateDir || ![31337, 6714].includes(chainId)) throw new Error("资金房间需要专用数据目录和受支持的链（Anubis 6714 或本地测试链 31337）。");
  mkdirSync(stateDir, {recursive: true, mode: 0o700});
  const { DatabaseSync } = require("node:sqlite");
  const dbPath = path.join(stateDir, "rooms.sqlite");
  const db = new DatabaseSync(dbPath);
  try {
    chmodSync(dbPath, 0o600);
    db.exec("PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000");
    db.exec("CREATE TABLE IF NOT EXISTS config (id INTEGER PRIMARY KEY, deployment TEXT NOT NULL); CREATE TABLE IF NOT EXISTS rooms (id TEXT PRIMARY KEY, revision INTEGER NOT NULL, done INTEGER NOT NULL, expires INTEGER NOT NULL, state TEXT NOT NULL)");
    // Legacy rooms have no code. Completed rooms keep their receipts without reserving a number.
    db.exec("CREATE UNIQUE INDEX IF NOT EXISTS live_room_code ON rooms(json_extract(state, '$.roomCode')) WHERE done=0");
    const deployment = JSON.stringify([metadata.chainId, metadata.escrow, metadata.operator, ...Object.entries(metadata.tokens).sort().map(([k,v])=>[k,v.address,v.decimals])]);
    db.prepare("INSERT OR IGNORE INTO config VALUES(1,?)").run(deployment);
    if (db.prepare("SELECT deployment FROM config WHERE id=1").get().deployment !== deployment) throw new Error("测试房间目录属于另一个托管合约。");
  } catch (err) {
    db.close();
    throw err;
  }
  const one = db.prepare("SELECT state FROM rooms WHERE id=?");
  const byCode = db.prepare("SELECT id FROM rooms WHERE done=0 AND json_extract(state, '$.roomCode')=?");
  const insert = db.prepare("INSERT INTO rooms VALUES(?,?,?,?,?)");
  const update = db.prepare("UPDATE rooms SET revision=?,done=?,expires=?,state=? WHERE id=? AND revision=?");
  const count = db.prepare("SELECT COUNT(*) AS count FROM rooms WHERE done=0");
  const live = db.prepare("SELECT id FROM rooms WHERE done=0 ORDER BY id");
  // Keep confirmed on-chain receipts for subsequent reconciliation. Only unused expired rooms are pruned.
  const prune = db.prepare("DELETE FROM rooms WHERE done=2 AND expires<=?");
  return {
    idForCode: code => byCode.get(code)?.id,
    get(id) {
      const data = one.get(id);
      if (!data) return null;
      const room = JSON.parse(data.state);
      room.ready = new Set(room.ready);
      if (room.game) room.game.mult = BigInt(room.game.mult);
      return room;
    },
    save(room, prior) {
      const data = JSON.stringify({...room, ready: Array.from(room.ready)}, (_key,v) => typeof v === "bigint" ? String(v) : v);
      const done = room.funding.status === "expired" ? 2 : Number(finishedFunding(room.funding));
      const fields = [room.revision, done, room.expires, data];
      if (prior === null) insert.run(room.id, ...fields);
      else if (!update.run(...fields, room.id, prior).changes) throw new Error("房间版本已更新。");
    },
    count: () => count.get().count,
    live: () => live.all().map(row => row.id),
    prune: () => prune.run(Date.now()),
    close: () => db.close()
  };
}

// Advance one room from persisted intent and confirmed chain state. No client-supplied result.
export async function reconcile(room, chain, deal) {
  const f = room.funding;
  if (finishedFunding(f)) return;
  if (f.wallets.length < 3) {
    if (room.expires <= Date.now()) f.status = "expired";
    return;
  }
  let status = await chain.status(room.id);
  const clock = () => Math.max(Number(status.now || 0), Math.floor(Date.now() / 1000));
  if (Number(status.status) === 0) {
    // If a previously confirmed contract state disappears, never reopen or resume its game.
    if (f.status !== "opening") throw new Error("测试链上的房间记录已改变。");
    if (clock() >= f.deadline) { f.status = "expired"; return; }
    await chain.open(room.id, f.token, f.wallets, BigInt(f.base), BigInt(f.collateral), f.deadline);
    status = await chain.status(room.id);
  }
  if (Number(status.status) === 1) {
    f.fundedMask = Number(status.fundedMask);
    if (Number(status.expiry) !== f.deadline) throw new Error("测试链上的房间期限不匹配。");
    if (clock() >= f.deadline) {
      f.status = "refunding";
      const tx = await chain.refund(room.id);
      f.txHash = tx?.hash || tx?.transactionHash || (typeof tx === "string" ? tx : null);
      status = await chain.status(room.id);
    } else if (f.fundedMask === 7 && room.game?.winner != null) {
      f.status = "settling";
      const tx = await chain.settle(room.id, room.game.landlord, room.game.winner, room.game.mult);
      f.txHash = tx?.hash || tx?.transactionHash || (typeof tx === "string" ? tx : null);
      status = await chain.status(room.id);
    } else if (f.fundedMask === 7) {
      if (!room.game) deal(room);
      f.status = "locked";
    } else {
      if (room.game) throw new Error("测试链锁定记录已改变。");
      f.status = "funding";
    }
  }
  if (Number(status.status) === 2 || Number(status.status) === 3) {
    f.status = Number(status.status) === 2 ? "settled" : "refunded";
    f.fundedMask = Number(status.fundedMask);
    f.txHash = status.txHash || f.txHash;
    f.receipt = status.receipt || null;
  }
  f.error = null;
}
