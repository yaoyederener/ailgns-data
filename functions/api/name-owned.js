// 🔥 某个钱包现在手里有哪些 .ailgns 名（销毁领奖选名字用，站长 2026-11-09：「读取太慢，能不能快点」）
// 以前手机自己读链：拉几万条 Transfer 记录 + 每个候选名字查 ownerOf / labelOf / expires，公共节点一慢就「读链上记录失败」。
// 现在服务器直接用现成的日志快照算（/api/name-logs 的 Transfer + NameRegistered 快照，/api/name-genesis 的创世编号表），一次 RPC 都不用：
//   GET ?a=0x… → { a, list: [{ id, label, no, rb, rs }], to, at }   rb = 最近一次注册的区块，rs = 1 表示是注册给这个钱包的（不是别人转来的）；   owner = 每个 tokenId 最后一次 Transfer 的 to；挂在市场里的名字在市场合约名下，自然不在列表里
// 边缘缓存 10 秒。快照最多落后几个块：刚买 / 刚注册的名字等 1 分钟再点。
import { rpcFetch } from "../../lib/rpcfetch.js";
import { banned } from "../../lib/ban.js";
import { isStolen } from "../../lib/stolen.js";
import { RPCS } from "../../lib/teamlib.js";
const SEL_EXPIRES = "0xcb52c823";

const REGS = {
  ailgns: "0xbc408e9d7350967e7247c917a086cb4ece0ed988",
  anubis: "0x34c0d64107c305944be39a980f954808793d357d"
};
const T_XFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const T_REG = "0xa15b66031269f1c32be8db1e4353108dc76c84574a7c6697527e431ad921462a";
const word = (r, i) => r.slice(2 + i * 64, 2 + (i + 1) * 64);
function decStr(r) { try { const off = parseInt(word(r, 0), 16) / 32, len = parseInt(word(r, off), 16), h = r.slice(2 + (off + 1) * 64, 2 + (off + 1) * 64 + len * 2); return new TextDecoder().decode(new Uint8Array((h.match(/../g) || []).map((x) => parseInt(x, 16)))); } catch (e) { return ""; } }

async function loadOne(u, a, tld) {
  const addr = REGS[tld];
  const get = (p) => fetch(u.origin + p).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const [xf, rg, gen] = await Promise.all([
    get("/api/name-logs?a=" + addr + "&t=" + T_XFER),
    get("/api/name-logs?a=" + addr + "&t=" + T_REG),
    get("/api/name-genesis" + (tld === "ailgns" ? "" : "?t=" + tld))
  ]);
  if (!xf || !xf.l) return null;
  const owner = {};
  xf.l.slice().sort((p, q) => p[0] - q[0]).forEach((l) => { if (l[1] && l[1][3] && l[1][2]) owner[l[1][3].toLowerCase()] = "0x" + l[1][2].slice(26).toLowerCase(); });
  const label = {}, regB = {}, regTo = {};
  ((rg && rg.l) || []).forEach((l) => { if (l[1] && l[1][1]) { const id = l[1][1].toLowerCase(); label[id] = decStr(l[2]); if (l[1][2] && (Number(l[0]) || 0) >= (regB[id] || 0)) { regB[id] = Number(l[0]) || 0; regTo[id] = "0x" + l[1][2].slice(26).toLowerCase(); } } });
  const g = (gen && gen.g) || {};
  const list = Object.keys(owner).filter((id) => owner[id] === a)
    .map((id) => (isStolen(id) ? { t: tld, id: id.slice(2), label: label[id] || "", no: 0, exp: 0, stolen: 1 } : { t: tld, id: id.slice(2), label: label[id] || "", no: g[id.slice(2)] || 0, exp: 0, rb: regB[id] || 0, rs: regTo[id] === a ? 1 : 0 }))
    .filter((x) => x.label && !banned(x.label));
  if (list.length) {
    try {
      const calls = list.map((x, i) => ({ jsonrpc: "2.0", id: i, method: "eth_call", params: [{ to: addr, data: SEL_EXPIRES + x.id }, "latest"] }));
      const r = await rpcFetch(RPCS[0], { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(calls) }).then((r) => r.json());
      (Array.isArray(r) ? r : []).forEach((x) => { if (x && x.result && list[x.id]) list[x.id].exp = parseInt(x.result, 16) || 0; });
    } catch (e) { /* 读不到就不显示到期 */ }
  }
  const everIn = {};
  xf.l.forEach((l) => { if (l[1] && l[1][3] && l[1][2] && "0x" + l[1][2].slice(26).toLowerCase() === a) everIn[l[1][3].toLowerCase()] = 1; });
  const moved = Object.keys(everIn).filter((id) => owner[id] !== a && label[id] && !banned(label[id])).map((id) => ({ t: tld, label: label[id], to: owner[id] }));
  return { list, moved, gk: Object.keys(g).length ? 1 : 0, to: xf.to };
}

export async function onRequestGet(ctx) {
  const u = new URL(ctx.request.url), a = (u.searchParams.get("a") || "").toLowerCase();
  const tParam = (u.searchParams.get("t") || "ailgns").toLowerCase();
  const tlds = tParam === "all" ? ["ailgns", "anubis"] : (REGS[tParam] ? [tParam] : ["ailgns"]);
  if (!/^0x[0-9a-f]{40}$/.test(a)) return new Response("bad", { status: 400 });
  const cache = caches.default, ck = new Request("https://ailgns.dev/api/name-owned?a=" + a + "&t=" + tlds.join(","));
  const hit = await cache.match(ck);
  if (hit) return hit;
  const parts = await Promise.all(tlds.map((t) => loadOne(u, a, t)));
  if (!parts[0]) return new Response("no data", { status: 503 });
  const list = [], moved = [];
  let gk = 0, to = 0;
  parts.forEach((p, i) => {
    if (!p) return;
    list.push(...p.list);
    moved.push(...p.moved);
    if (tlds[i] === "ailgns" && p.gk) gk = 1;
    if (p.to > to) to = p.to;
  });
  list.sort((p, q) => (p.t === q.t ? 0 : p.t === "ailgns" ? -1 : 1) || (p.no || 1e9) - (q.no || 1e9));
  const res = Response.json({ a, list, moved, gk, to, at: Date.now() }, { headers: { "cache-control": "public, max-age=10" } });
  ctx.waitUntil(cache.put(ck, res.clone()));
  return res;
}
