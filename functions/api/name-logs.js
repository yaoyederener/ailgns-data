// 域名页的链上记录快照：服务器把「注册 / 转让 / 市场成交」日志存在 KV 里，每次只补最新的几个块
// 新访客打开页面只要拉这一个文件，不用自己从部署区块开始一段一段读链（以前第一次打开要读几十次，很慢）
// GET ?a=<合约地址>&t=<事件 topic> → { to: 读到的区块, l: [[区块, topics, data], …] }（和 names.js 里 logs() 本地缓存同一格式）
import { RPCS } from "../../lib/teamlib.js";

const NAMES = {
  "0xbc408e9d7350967e7247c917a086cb4ece0ed988": 18161697,
  "0x34c0d64107c305944be39a980f954808793d357d": 21925378,
  "0x93af23fe74e5180f54f0996fa6bb6c157775f7f3": 18161710
};
const OTC = {
  "0xcb3670db84ec9e9dd8c9f341e461c29e4e789a7e": 18161697,
  "0xc72b68704225a62e5349ed0a97cbc1289e33a191": 21925379,
  "0x2894d4fe8788140ee7e48e6dcbaa2e8d987ef64d": 18161710
};
const NAME_SWEEP = "0xdcf7429615615d02bf77d30ea6fa2e19cdd03a8e", NAME_SWEEP_START = 21513929;
const T_REG = "0xa15b66031269f1c32be8db1e4353108dc76c84574a7c6697527e431ad921462a";
const T_XFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const T_FILL = "0xdef4cdb91e8c5e2777b0bf9645ce2c7e0b64a3b3fb94e37c6d78cde1043f80cb";
const T_CREATED = "0xabeda1aaf527ebcdd00999e25c2ae410eec4a6098fe233573eb8d956dd149bff"; // 挂单 Created(id, maker, sell, tokenId, price, expiry)：订单查询用来找卖家 / 买家
const T_NAME_BOUGHT = "0xe289b66243dd752e329230e70faee25e16a1a962b79df1ab216a90ccb71f8c02"; // 域名扫单路由 NameBought(market, orderId, buyer, tokenId, price, fee)：订单查询还原真实买家
const STEP = 5000, MAX_RANGES = 40;

function startOf(a, t) {
  if (NAMES[a] && (t === T_REG || t === T_XFER)) return NAMES[a];
  if (OTC[a] && (t === T_FILL || t === T_CREATED)) return OTC[a];
  if (a === NAME_SWEEP && t === T_NAME_BOUGHT) return NAME_SWEEP_START;
  return 0;
}
async function rpc(method, params) {
  let err;
  for (let k = 0; k < RPCS.length * 2; k++) {
    try {
      const r = await fetch(RPCS[k % RPCS.length], { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: (typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined) }); // 一个节点最多等 8 秒，不回话就换下一个
      const j = await r.json();
      if (j.result !== undefined) return j.result;
      err = new Error((j.error && j.error.message) || "rpc");
    } catch (e) { err = e; }
  }
  throw err;
}

/* 🚑 2026-11-30 晚重写（主站一阵一阵 502 / 「查我的资格」经香港超时）：
   以前：缓存 15 秒一过期，这时进来的每个请求都各自「读 KV 7MB → 读链 → 把 7MB 写回 KV（等它写完才回话）」。
   主站 11-29 改走香港后，所有客户的请求都落在香港这一个机房，人一多几十个请求同时这么干，互相挤死（同一条 KV 一秒只让写一次），
   靠这个接口的「查我的资格」「查名字」跟着一起卡到超时。
   现在：
     ① 新鲜的那份（FRESH 秒内）直接给；
     ② 过期了：先把「垫底的那份」（本机房留 KEEP 秒）马上给出去，同时只让一个请求在后台往前补（LOCK 秒的「正在补」标记）；
        往前补是从垫底那份接着读链，不再读 KV；补到了先放回本机房缓存，最后才写 KV，而且 KV_EVERY 毫秒最多写一次；
     ③ 本机房一份都没有（第一次 / 很久没人来）：才现读 KV 现补。
   代价：别的地方直接读 KV 那份快照的（每日预言家算资格、农场、荣耀榜）最多晚约 2 分钟看到新注册 / 新转账。 */
const FRESH = 15, KEEP = 600, LOCK = 25, KV_EVERY = 30e3;
export async function onRequestGet(ctx) {
  const kv = ctx.env.TEAM_KV, u = new URL(ctx.request.url);
  const a = (u.searchParams.get("a") || "").toLowerCase(), t = (u.searchParams.get("t") || "").toLowerCase();
  const from = startOf(a, t);
  if (!from) return new Response("bad", { status: 400 });
  if (!kv) return new Response("no kv", { status: 503 });
  const poke = u.searchParams.get("poke") === "1"; // 只是来提醒「该往前补了」的（查资格的接口在后台叫）：照常补，但只回一个 ok，不回 7MB 正文
  const tiny = () => new Response("ok", { headers: { "cache-control": "no-store" } });
  const cache = caches.default, base = "https://ailgns.dev/api/name-logs?a=" + a + "&t=" + t;
  const ck = new Request(base), sk = new Request(base + "&_keep=1"), lk = new Request(base + "&_lock=1");
  const key = "nmlogs:" + a + ":" + t.slice(2, 10);
  const resp = (body, age) => new Response(body, { headers: { "content-type": "application/json", "cache-control": "public, max-age=" + age } });
  let hit = null; try { hit = await cache.match(ck); } catch (e) { hit = null; }
  if (hit) return poke ? tiny() : hit;
  let old = null, busy = false;
  try { old = await cache.match(sk); } catch (e) { old = null; }
  try { busy = !!(await cache.match(lk)); } catch (e) { busy = false; }
  const lock = () => cache.put(lk, resp("1", LOCK)).catch(() => {});
  // 从 c.to 往前补到最新。补完先放回本机房缓存（新鲜那份 + 垫底那份），最后才写 KV（不等它）
  const build = async (c) => {
    let moved = false;
    try {
      const latest = parseInt(await rpc("eth_blockNumber", []), 16), ranges = [];
      for (let b = c.to + 1; b <= latest && ranges.length < MAX_RANGES; b += STEP) ranges.push([b, Math.min(latest, b + STEP - 1)]);
      if (ranges.length) {
        const got = [];
        for (let i = 0; i < ranges.length; i += 4) {
          got.push(...(await Promise.all(ranges.slice(i, i + 4).map((r) => rpc("eth_getLogs", [{ address: a, fromBlock: "0x" + r[0].toString(16), toBlock: "0x" + r[1].toString(16), topics: [t] }])))));
        }
        got.forEach((x) => x.forEach((l) => c.l.push([parseInt(l.blockNumber, 16), l.topics, l.data])));
        c.to = ranges[ranges.length - 1][1]; moved = true;
      }
    } catch (e) { /* 读链失败就先给旧快照，前端会自己补最新的块 */ }
    const kvDue = moved && Date.now() - (c.w || 0) > KV_EVERY; // w = 上次写进 KV 的时间
    if (kvDue) c.w = Date.now();
    c.at = Date.now(); // 这一份是什么时候补的（lib/oracle.js 的 nmColo 只用补过不久的）
    const body = JSON.stringify(c);
    try { await Promise.all([cache.put(ck, resp(body, FRESH)), cache.put(sk, resp(body, KEEP))]); } catch (e) { /* 缓存放不上不影响这次回答 */ }
    if (kvDue) ctx.waitUntil(kv.put(key, body).catch(() => {}));
    return resp(body, FRESH);
  };
  if (old) { // 有垫底的：这次马上给它（对外只说能留 5 秒，免得中转和浏览器把旧的留很久）；没人在补就由我在后台补
    if (busy && poke) return tiny();
    const text = await old.text();
    if (!busy) {
      await lock();
      let c0 = null; try { c0 = JSON.parse(text); } catch (e) { c0 = null; }
      if (c0 && Array.isArray(c0.l) && c0.to >= from - 1) ctx.waitUntil(build(c0).catch(() => {}));
    }
    return poke ? tiny() : resp(text, 5);
  }
  await lock();
  const c = (await kv.get(key, "json")) || { to: from - 1, l: [] };
  const fresh = await build(c);
  return poke ? tiny() : fresh;
}
