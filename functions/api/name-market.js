// 域名市场在卖的名字（两个后缀 + .ailgns V1/V2 合并）：服务器一次批量读链，15 秒边缘缓存
// 以前每个访客自己读：每个挂单 2 次（名字、到期），70 个挂单就是 140 多次请求，很慢
// GET [?f=1 跳过缓存] → { list: [{ t, O, v, bf, sf, id, maker, expiry, tid, price, label, exp }] }（price 是 wei 字符串）
import { rpcFetchSlow } from "../../lib/rpcfetch.js";
import { RPCS } from "../../lib/teamlib.js";
import { banned } from "../../lib/ban.js";
import { isFlagged } from "../../lib/flagged.js";
import { isStolen } from "../../lib/stolen.js";

const SLOTS = [
  { t: "ailgns", O: "0x1d33577bcb069682968b080b235841daf58d7556", C: "0xbc408e9d7350967e7247c917a086cb4ece0ed988", v: 2, bf: 200, sf: 400 },
  { t: "ailgns", O: "0xcb3670db84ec9e9dd8c9f341e461c29e4e789a7e", C: "0xbc408e9d7350967e7247c917a086cb4ece0ed988", v: 1, bf: 300, sf: 0 },
  { t: "lgns",   O: "0x2894d4fe8788140ee7e48e6dcbaa2e8d987ef64d", C: "0x93af23fe74e5180f54f0996fa6bb6c157775f7f3", v: 1, bf: 300, sf: 0 },
];
const C_OF = { ailgns: "0xbc408e9d7350967e7247c917a086cb4ece0ed988", lgns: "0x93af23fe74e5180f54f0996fa6bb6c157775f7f3" };
const SEL = { oCount: "0x35daa731", oGet: "0x8f72fc77", labelOf: "0x36bf1f0c", expires: "0xcb52c823" };
const u256 = (n) => BigInt(n).toString(16).padStart(64, "0");
const word = (r, i) => r.slice(2 + i * 64, 2 + (i + 1) * 64);
function decStr(r) {
  const off = parseInt(word(r, 0), 16) / 32, len = parseInt(word(r, off), 16), h = r.slice(2 + (off + 1) * 64, 2 + (off + 1) * 64 + len * 2);
  return new TextDecoder().decode(new Uint8Array((h.match(/../g) || []).map((x) => parseInt(x, 16))));
}
// 批量 eth_call：一次 HTTP 请求带很多个调用
async function batch(calls, loose) { // loose=true：个别调用失败（比如名字已释放，labelOf 回滚）给 null，不整批报错
  let err;
  for (let k = 0; k < RPCS.length * 2; k++) {
    try {
      const body = calls.map((c, i) => ({ jsonrpc: "2.0", id: i, method: "eth_call", params: [{ to: c[0], data: c[1] }, "latest"] }));
      const r = await rpcFetchSlow(RPCS[k % RPCS.length], { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const j = await r.json(), out = [];
      if (!Array.isArray(j)) throw new Error("rpc");
      j.forEach((x) => { out[x.id] = x.result === undefined ? null : x.result; });
      for (let i = 0; i < calls.length; i++) if (out[i] === undefined) out[i] = null;
      if (!loose && out.some((x) => x === null)) throw new Error("rpc 缺结果");
      return out;
    } catch (e) { err = e; }
  }
  throw err;
}

async function build() {
  const now = Date.now() / 1000;
  const counts = await batch(SLOTS.map((s) => [s.O, SEL.oCount]));
  // 全部挂单都读（以前只读最近 200 张：早挂的单在市场里看不到，客户以为名字丢了）；每 200 张一页，一次批量请求
  const jobs = [];
  SLOTS.forEach((s, k) => { const n = Number(BigInt(counts[k])); for (let f = 0; f < n; f += 200) jobs.push([s, f, Math.min(200, n - f)]); });
  const pages = jobs.length ? await batch(jobs.map((j) => [j[0].O, SEL.oGet + u256(j[1]) + u256(j[2])])) : [];
  const list = [];
  jobs.forEach(([s, from], k) => {
    const w = pages[k].slice(2).match(/.{64}/g) || [], cnt = w.length > 1 ? Number(BigInt("0x" + w[1])) : 0;
    for (let i = 0; i < cnt; i++) {
      const o = w.slice(2 + i * 6, 8 + i * 6);
      const it = { t: s.t, O: s.O, v: s.v, bf: s.bf, sf: s.sf, id: from + i, maker: "0x" + o[0].slice(24), sell: o[1].slice(-1) === "1", open: o[2].slice(-1) === "1", expiry: Number(BigInt("0x" + o[3])), tid: o[4], price: BigInt("0x" + o[5]).toString() };
      if (it.sell && it.open) { it.expired = it.expiry <= now; delete it.sell; delete it.open; list.push(it); } // 2026-11-07：过期没取回的也给（带 expired），不然卖家找不到自己的单、取不回名字（工单 #31）
    }
  });
  if (list.length) {
    // 每批最多 400 个调用：节点对一次批量请求有上限，超过就整批丢结果（2026-11-07 挂单过 500 张后名字全读不到）
    const res = [];
    for (let s0 = 0; s0 < list.length; s0 += 200) res.push(...(await batch(list.slice(s0, s0 + 200).flatMap((it) => [[C_OF[it.t], SEL.labelOf + it.tid], [C_OF[it.t], SEL.expires + it.tid]]), true)));
    list.forEach((it, i) => {
      try { it.label = res[2 * i] ? decStr(res[2 * i]) : ""; } catch (e) { it.label = ""; }
      it.exp = res[2 * i + 1] ? Number(BigInt("0x" + word(res[2 * i + 1], 0))) : 0;
      if (!it.label) it.label = "名字已释放"; // 名字注册到期被释放了，但挂单还在合约里：只给卖家看、能取回
    });
  }
  return list.filter((it) => !banned(it.label) && !isFlagged(it.maker) && !isStolen(it.tid)); // 🚫 涉政名字不进市场；⚠️ 涉嫌盗号钱包的挂单不进市场（lib/flagged.js）
}

export async function onRequestGet(ctx) {
  const u = new URL(ctx.request.url), cache = caches.default, ck = new Request("https://ailgns.dev/api/name-market");
  if (!u.searchParams.get("f")) { const hit = await cache.match(ck); if (hit) return hit; }
  let list;
  try { list = await build(); } catch (e) { return Response.json({ error: "读链失败" }, { status: 502 }); }
  const res = new Response(JSON.stringify({ list, at: Date.now() }), { headers: { "content-type": "application/json", "cache-control": "public, max-age=15" } });
  ctx.waitUntil(cache.put(ck, res.clone()));
  return res;
}
