// 🔥 已销毁的创世/普通域名统计与销毁英雄榜（站长 2026-11-09 定；2026-12-18 升级批量销毁按块合并查询 + 创世精确通缩计数 + Top 10 销毁榜）
// 销毁 = 名字被转进黑洞地址 DEAD。记录从 /api/name-logs 的 Transfer 快照里挑 to = DEAD 的记录（零 RPC），
// 交易哈希和时间仅对尚未缓存的新区块按块合并查询（单块批量销毁 50 枚也仅 2 次 RPC），结果存 KV nm:burnmeta 永久复用。
//   GET → { n, genTotal, genBurned, genLeft, plainBurned, top: [{ a, n, g, p }], list: [{ id, label, no, from, blk, tx, t }], to, at }   边缘缓存 15 秒
import { rpcFetchSlow } from "../../lib/rpcfetch.js";
import { RPCS } from "../../lib/teamlib.js";

const NAMES = "0xbc408e9d7350967e7247c917a086cb4ece0ed988";
const DEAD = "0x000000000000000000000000000000000000dead";
const GENESIS = 10000;
const MISS_TTL_MS = 3600e3;
const T_XFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const T_REG = "0xa15b66031269f1c32be8db1e4353108dc76c84574a7c6697527e431ad921462a";
const pad = (a) => "0x" + String(a).slice(2).toLowerCase().padStart(64, "0");
const word = (r, i) => r.slice(2 + i * 64, 2 + (i + 1) * 64);
function decStr(r) { try { const off = parseInt(word(r, 0), 16) / 32, len = parseInt(word(r, off), 16), h = r.slice(2 + (off + 1) * 64, 2 + (off + 1) * 64 + len * 2); return new TextDecoder().decode(new Uint8Array((h.match(/../g) || []).map((x) => parseInt(x, 16)))); } catch (e) { return ""; } }
async function rpc(method, params) {
  let err;
  for (let k = 0; k < RPCS.length * 2; k++) {
    try { const r = await rpcFetchSlow(RPCS[k % RPCS.length], { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }); const j = await r.json(); if (j.result !== undefined) return j.result; err = new Error((j.error && j.error.message) || "rpc"); } catch (e) { err = e; }
  }
  throw err;
}

export async function onRequestGet(ctx) {
  const kv = ctx.env.TEAM_KV, u = new URL(ctx.request.url);
  if (!kv) return new Response("no kv", { status: 503 });
  const cache = caches.default, ck = new Request("https://ailgns.dev/api/name-burns");
  const hit = await cache.match(ck);
  if (hit) return hit;
  const get = (p) => fetch(u.origin + p).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const [xf, rg, gen] = await Promise.all([get("/api/name-logs?a=" + NAMES + "&t=" + T_XFER), get("/api/name-logs?a=" + NAMES + "&t=" + T_REG), get("/api/name-genesis")]);
  if (!xf || !xf.l) return new Response("no data", { status: 503 });
  const dead = pad(DEAD), label = {}, g = Object.assign({}, (gen && gen.g) || {}, (gen && gen.x) || {}); // 烧过的编号在 x 里
  ((rg && rg.l) || []).forEach((l) => { if (l[1] && l[1][1]) label[l[1][1].toLowerCase()] = decStr(l[2]); });

  // 按 (blk, id) 严格去重，避免快照重试产生重复事件放大总数与排行榜
  const seenEvt = new Set(), burns = [];
  for (const l of xf.l) {
    if (!l[1] || !l[1][2] || l[1][2].toLowerCase() !== dead || !l[1][3]) continue;
    const idFull = l[1][3].toLowerCase(), id = idFull.slice(2), blk = Number(l[0]) || 0;
    const ek = blk + ":" + id;
    if (seenEvt.has(ek)) continue;
    seenEvt.add(ek);
    burns.push({ id, label: label[idFull] || "", no: g[id] || 0, from: "0x" + l[1][1].slice(26).toLowerCase(), blk });
  }

  // 统一口径统计：创世按 tokenId 去重、普通按 tokenId 去重、英雄榜按 (addr, id) 去重
  const genIds = new Set(), plainIds = new Set(), byAddr = {}, addrSeen = new Set();
  for (const b of burns) {
    if (b.no > 0) genIds.add(b.id);
    else plainIds.add(b.id);
    if (b.from && b.from !== DEAD) {
      const ak = b.from + ":" + b.id;
      if (!addrSeen.has(ak)) {
        addrSeen.add(ak);
        const row = byAddr[b.from] || (byAddr[b.from] = { a: b.from, n: 0, g: 0, p: 0 });
        row.n++;
        if (b.no > 0) row.g++;
        else row.p++;
      }
    }
  }
  const hasGen = !!(gen && typeof gen.n === "number" && gen.n >= 0);
  const genTotal = hasGen ? Math.min(GENESIS, gen.n) : null;
  const genBurned = genIds.size;
  const genLeft = genTotal !== null ? Math.max(0, genTotal - genBurned) : null;
  const plainBurned = plainIds.size;
  const top = Object.values(byAddr).sort((x, y) => (y.g - x.g) || (y.n - x.n)).slice(0, 10);

  // 按区块合并补交易哈希 + 时间（单块批量销毁 50 枚仅 2 次 RPC；仅缓存完整有效的 tx+ts，空块写 1 小时负缓存防饿死旧块）
  const metaKey = "nm:burnmeta", meta = (await kv.get(metaKey, "json")) || {};
  const nowMs = Date.now(), missBlks = [], missSeen = new Set();
  const sorted = burns.slice().sort((p, q) => q.blk - p.blk);
  for (const b of sorted) {
    const k = b.blk + ":" + b.id, cur = meta[k];
    const hasFull = !!(cur && cur.tx && cur.t > 0);
    const negFresh = !!(cur && cur.miss && nowMs - cur.miss < MISS_TTL_MS);
    if (!hasFull && !negFresh && !missSeen.has(b.blk)) {
      missSeen.add(b.blk);
      missBlks.push(b.blk);
      if (missBlks.length >= 12) break;
    }
  }
  let dirty = false;
  for (const blkNum of missBlks) {
    try {
      const hex = "0x" + blkNum.toString(16);
      const [logs, blk] = await Promise.all([
        rpc("eth_getLogs", [{ address: NAMES, fromBlock: hex, toBlock: hex, topics: [T_XFER, null, dead] }]),
        rpc("eth_getBlockByNumber", [hex, false]),
      ]);
      const ts = blk && blk.timestamp ? parseInt(blk.timestamp, 16) * 1000 : 0;
      const hitIds = new Set();
      if (ts > 0 && Array.isArray(logs)) {
        logs.forEach((lg) => {
          const tid = lg && lg.topics && lg.topics[3] ? lg.topics[3].toLowerCase().slice(2) : "";
          const txh = (lg && lg.transactionHash) || "";
          if (tid && txh) {
            meta[blkNum + ":" + tid] = { tx: txh, t: ts };
            hitIds.add(tid);
            dirty = true;
          }
        });
      }
      // 本块 RPC 成功但个别目标未命中（节点裁剪/快照偏差）：写 1 小时负缓存防反复重试阻塞后续块
      if (blk && Array.isArray(logs)) {
        for (const b of sorted) {
          if (b.blk === blkNum && !hitIds.has(b.id)) {
            const k = blkNum + ":" + b.id;
            if (!(meta[k] && meta[k].tx && meta[k].t > 0)) {
              meta[k] = { tx: "", t: 0, miss: nowMs };
              dirty = true;
            }
          }
        }
      }
    } catch (e) { /* 节点临时异常：不写负缓存，下次请求自动重试 */ }
  }
  for (const b of sorted) {
    const m = meta[b.blk + ":" + b.id];
    b.tx = (m && m.tx) || "";
    b.t = (m && m.t) || 0;
  }
  if (dirty) ctx.waitUntil(kv.put(metaKey, JSON.stringify(meta)).catch(() => {}));
  const list = sorted.slice(0, 200);
  const res = Response.json({
    n: genBurned + plainBurned,
    events: burns.length,
    genTotal,
    genBurned,
    genLeft,
    plainBurned,
    top,
    list,
    to: xf.to,
    at: nowMs,
  }, { headers: { "cache-control": "public, max-age=15" } });
  ctx.waitUntil(cache.put(ck, res.clone()));
  return res;
}
