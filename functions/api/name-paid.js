// 按付款钱包查注册 / 续费记录：合约每次收钱都发 Paid(payer, token, amount, costDai)，同一笔交易里有 NameRegistered / NameRenewed
// 客户说「注册了但查不到」：多半是帮别的地址注册了，或者注册后转走了。这里按付款记录查出名字和它现在在哪个钱包
// GET ?a=<付款地址> → { list: [{ t, label, kind: "reg"|"renew", to, owner, primary, tx, block }] }
//
// 🚑 2026-12-22 重写（站长：「付款注册记录一直显示查询中，查不出来，比较慢」）
// 以前：每个钱包每次查询都从部署区块 18161697 开始，按节点允许的最大 5000 块一段，把两个域名合约的 Paid 日志从头扫到最新
//   （约 1678 段，节点 topic 过滤也绕不过 5000 块上限），全部扫完要 80 多秒，Cloudflare 早就把请求掐断，页面一直停在「查询中…」。
// 现在：历史 Paid 记录（连同同一笔交易里的注册 / 续费事件：名字、tokenId、注册给谁）预先整理成一份静态快照 lib/name-paid-snap.json
//   （按付款钱包分组），本机房缓存一份；快照之后的新块只按 5000 块一段往前补，补到的存 KV nmpaid:delta（和 name-logs 一样用 TEAM_KV）。
//   全程有时间上限：补新块 / 读当前持有人超时就先用手上的数据回答，绝不一直挂着。
import { RPCS } from "../../lib/teamlib.js";

const C = { ailgns: ["0xbc408e9d7350967e7247c917a086cb4ece0ed988", 18161697], lgns: ["0x93af23fe74e5180f54f0996fa6bb6c157775f7f3", 18161710] };
const PAID = "0x26c4308021cef5cdbc618fee8b61faf9de6b8f7e4e49fac43869dc1a26756408";
const REG = "0xa15b66031269f1c32be8db1e4353108dc76c84574a7c6697527e431ad921462a";
const RENEW = "0xe03473f0a48e80b9c5a43d80af578cc6d82504d52c8239b1699e3d281b280b56";
const STEP = 5000, MAX_RANGES = 12; // 每次最多往前补 12 段（6 万块），落后再多就分几次请求补齐
const SNAP_URL = "https://ailgns.dev/lib/name-paid-snap.json", DELTA_KEY = "nmpaid:delta";
const RPC_MS = 4000, DELTA_FRESH = 60, BUDGET_MS = 6000;

const withTimeout = (p, ms, fallback) => Promise.race([p, new Promise((res) => setTimeout(() => res(fallback), ms))]);

async function rpcBatch(calls) {
  let err;
  for (let k = 0; k < RPCS.length; k++) {
    try {
      // 直接 fetch + 4 秒上限（rpcFetchSlow 的上限是 30 秒，太宽）
      const r = await fetch(RPCS[k % RPCS.length], { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(calls.map((c, i) => ({ jsonrpc: "2.0", id: i, method: c[0], params: c[1] }))), signal: AbortSignal.timeout(RPC_MS) });
      const j = await r.json(), out = [];
      if (!Array.isArray(j)) throw new Error("rpc");
      j.forEach((x) => { if (x.error) throw new Error(x.error.message); out[x.id] = x.result; });
      if (out.length !== calls.length || out.some((x) => x === undefined)) throw new Error("rpc 缺结果");
      return out;
    } catch (e) { err = e; }
  }
  throw err;
}
async function many(calls) { // 分批，每批 20 个，各批并行
  const parts = [];
  for (let i = 0; i < calls.length; i += 20) parts.push(calls.slice(i, i + 20));
  return (await Promise.all(parts.map(rpcBatch))).flat();
}
function decStr(data, wordIdx) { // data 里第 wordIdx 个字是字符串偏移
  const h = data.slice(2), w = (i) => h.slice(i * 64, i * 64 + 64), off = parseInt(w(wordIdx), 16) / 32, len = parseInt(w(off), 16);
  const s = h.slice((off + 1) * 64, (off + 1) * 64 + len * 2);
  return new TextDecoder().decode(new Uint8Array((s.match(/../g) || []).map((x) => parseInt(x, 16))));
}

let SNAP = null; // 同一个实例里只解析一次快照
async function loadSnap(cache) {
  if (SNAP) return SNAP;
  const req = new Request(SNAP_URL);
  let r = null; try { r = await cache.match(req); } catch (e) { r = null; }
  if (!r) {
    r = await fetch(req, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error("snap " + r.status);
    const body = await r.text();
    try { await cache.put(req, new Response(body, { headers: { "content-type": "application/json", "cache-control": "public, max-age=86400" } })); } catch (e) { /* 放不上缓存不影响 */ }
    r = new Response(body);
  }
  const s = await r.json();
  if (!s || !s.to || !s.logs) throw new Error("snap bad");
  SNAP = s;
  return s;
}

// 快照之后新块里的付款记录：{ to, at, logs: { ailgns: { payer: [[block, id, label, kind, to?], …] }, lgns: {…} } }
async function catchUp(delta) {
  const latest = parseInt((await rpcBatch([["eth_blockNumber", []]]))[0], 16);
  const ranges = [];
  for (let b = delta.to + 1; b <= latest && ranges.length < MAX_RANGES; b += STEP) ranges.push([b, Math.min(latest, b + STEP - 1)]);
  if (!ranges.length) { delta.at = Date.now(); return false; }
  const jobs = [];
  for (const t of Object.keys(C)) for (const r of ranges) jobs.push([t, r]);
  const got = await Promise.all(jobs.map(([t, r]) => rpcBatch([["eth_getLogs", [{ address: C[t][0], fromBlock: "0x" + r[0].toString(16), toBlock: "0x" + r[1].toString(16), topics: [PAID] }]]]).then((x) => [t, x[0] || []])));
  const paid = [];
  got.forEach(([t, ls]) => ls.forEach((l) => paid.push({ t, h: l.transactionHash, block: parseInt(l.blockNumber, 16), li: parseInt(l.logIndex, 16), payer: l.topics[1].slice(26).toLowerCase() })));
  paid.sort((x, y) => x.block - y.block || x.li - y.li);
  const hs = [...new Set(paid.map((p) => p.h))];
  const recs = hs.length ? await many(hs.map((h) => ["eth_getTransactionReceipt", [h]])) : [];
  const byTx = {}; recs.forEach((r, i) => { byTx[hs[i]] = r; });
  paid.forEach((p) => {
    const r = byTx[p.h], addr = C[p.t][0], g = (delta.logs[p.t] = delta.logs[p.t] || {});
    ((r && r.logs) || []).forEach((l) => {
      if (l.address.toLowerCase() !== addr) return;
      const arr = (g[p.payer] = g[p.payer] || []);
      if (l.topics[0] === REG) arr.push([p.block, l.topics[1].slice(2), decStr(l.data, 0), 0, l.topics[2].slice(26).toLowerCase()]);
      else if (l.topics[0] === RENEW) arr.push([p.block, l.topics[1].slice(2), decStr(l.data, 0), 1]);
    });
  });
  delta.to = ranges[ranges.length - 1][1]; delta.at = Date.now();
  return true;
}

export async function onRequestGet(ctx) {
  const a = (new URL(ctx.request.url).searchParams.get("a") || "").toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(a)) return Response.json({ error: "地址格式不对" }, { status: 400 });
  const cache = caches.default, ck = new Request("https://ailgns.dev/api/name-paid?a=" + a);
  const hit = await cache.match(ck); if (hit) return hit;
  const started = Date.now(), kv = ctx.env.TEAM_KV, payer = a.slice(2);
  try {
    const snap = await loadSnap(cache);
    const dk = new Request("https://ailgns.dev/api/name-paid?_delta=1");
    let delta = null;
    try { const d = await cache.match(dk); if (d) delta = await d.json(); } catch (e) { delta = null; }
    if (!delta && kv) { try { delta = await withTimeout(kv.get(DELTA_KEY, "json"), 1500, null); } catch (e) { delta = null; } }
    if (!delta || !(delta.to >= snap.to)) delta = { to: snap.to, at: 0, logs: {} };
    // 往前补新块：最多等一会儿，超时就先用已有的记录回答，补的工作放到后台继续
    if (Date.now() - (delta.at || 0) > DELTA_FRESH * 1000) {
      const work = (async () => {
        const d2 = JSON.parse(JSON.stringify(delta));
        await catchUp(d2);
        try { await cache.put(dk, new Response(JSON.stringify(d2), { headers: { "content-type": "application/json", "cache-control": "public, max-age=600" } })); } catch (e) { /* 忽略 */ }
        if (kv && d2.to > delta.to) { try { await kv.put(DELTA_KEY, JSON.stringify(d2)); } catch (e) { /* 忽略 */ } }
        return d2;
      })().catch(() => null);
      const left = Math.max(500, BUDGET_MS - (Date.now() - started) - 2000);
      const d2 = await withTimeout(work, left, undefined);
      if (d2 === undefined) ctx.waitUntil(work);
      else if (d2) delta = d2;
    }
    const list = [];
    for (const t of Object.keys(C)) {
      const rows = (((snap.logs[t] || {})[payer]) || []).concat((((delta.logs || {})[t] || {})[payer]) || []);
      rows.forEach((r) => { const x = { t, id: r[1], label: r[2], kind: r[3] === 1 ? "renew" : "reg", block: r[0] }; if (r[3] !== 1) x.to = "0x" + (r[4] || ""); list.push(x); });
    }
    // 现在的持有人 + 持有人的主名字（读不到就先不标，记录照样显示）
    if (list.length) {
      const left = Math.max(1000, BUDGET_MS + 2000 - (Date.now() - started));
      try {
        // ownerOf 失败（名字已过期被释放）节点会报错：逐个单独问，失败的那个记 null，不连累其它
        const own = await withTimeout(Promise.all(list.map((x) => rpcBatch([["eth_call", [{ to: C[x.t][0], data: "0x6352211e" + x.id }, "latest"]]]).then((r) => r[0], () => "0x"))), left, null);
        if (own) {
          list.forEach((x, i) => { x.owner = own[i] && own[i].length >= 66 ? "0x" + own[i].slice(-40) : null; });
          const pri = await withTimeout(Promise.all(list.map((x) => rpcBatch([["eth_call", [{ to: C[x.t][0], data: "0xf5c57382" + (x.owner || "0x0").slice(2).padStart(64, "0") }, "latest"]]]).then((r) => r[0], () => "0x"))), Math.max(800, BUDGET_MS + 2000 - (Date.now() - started)), null);
          list.forEach((x, i) => { try { x.primary = pri && pri[i] && pri[i].length > 130 ? decStr(pri[i], 0) : ""; } catch (e) { x.primary = ""; } });
        }
      } catch (e) { /* 持有人读不到不影响记录本身 */ }
    }
    list.forEach((x) => { delete x.id; });
    list.sort((x, y) => y.block - x.block);
    const out = new Response(JSON.stringify({ list, to: delta.to }), { headers: { "content-type": "application/json", "cache-control": "public, max-age=60" } });
    ctx.waitUntil(cache.put(ck, out.clone()));
    return out;
  } catch (e) {
    return Response.json({ error: "读链失败，请稍后再试" }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
