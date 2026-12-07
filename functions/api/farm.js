// 开心农场接口（POST { a: "recharge", tx } 核对 LGNS 充值，不用签名：金币加给付款地址）：GET ?u=地址 看某人的农场（串门 / 偷菜前看）；GET ?list=1&me=地址 好友列表和金币榜；POST { a, addr, day, sig, ... } 种菜、收菜、养鸡、偷菜（规则见 lib/farm.js）
import { CHAINS } from "../../lib/pixel.js";
import { act, load, view, neighbors, recharge, grant, FARM_PAY, PACKS, ROBOT_PRICE, ROBOT_TIME, ROBOT_WAIT, DOG_PRICE, DOG_TIME, DOG_BITE, COP_PRICE, COP_TIME, COP_FINE, COP_NAP, COP_TAKE, DOG_CATCH, DOG_TAKE, STEAL_RATE, TREE_STEAL_RATE, COP_DUTY, COP_WALK, COP_DUTY_TAKE, COP_WALK_TAKE, GOLD_HEN, COW, DECOR, CHIVE_SELF, CHIVE_BASE, CHIVE_TIERS, BOOST, DAILY, DAILY_VIP, KING, TAG, CROPS, HEN_PRICE, MAX_HENS, FEED_COST, FEED_TIME, EGG_TIME, EGG_PRICE, MAX_EGGS, START_PLOTS, MAX_PLOTS, plotPrice, STEAL_SHARE, STEAL_DAY, BAODI_DAY } from "../../lib/farm.js";

const NO_STORE = { headers: { "cache-control": "no-store" } };

export async function onRequestGet(ctx) {
  const kv = ctx.env.TEAM_KV;
  if (!kv) return new Response("no kv", { status: 503 });
  const q = new URL(ctx.request.url).searchParams;
  if (q.get("diag")) { // 🔎 站长口令：看某个钱包的名字门槛每一步是怎么判的
    const k = String(ctx.request.headers.get("x-key") || ""); // 口令走请求头，不放网址里
    if (!k || !ctx.env.FEEDBACK_KEY || k !== ctx.env.FEEDBACK_KEY) return Response.json({ error: "口令不对" }, { status: 403 });
    const { selfRegDiag } = await import("../../lib/oracle.js");
    return Response.json(await selfRegDiag(kv, String(q.get("diag")).toLowerCase()), NO_STORE);
  }
  if (q.get("list")) return Response.json(await neighbors(kv, String(q.get("me") || "").toLowerCase()), NO_STORE);
  if (q.get("rules")) {
    const plots = []; for (let n = START_PLOTS; n < MAX_PLOTS; n++) plots.push(plotPrice(n));
    return Response.json({ crops: CROPS, hen: { price: HEN_PRICE, max: MAX_HENS, feed: FEED_COST, feedTime: FEED_TIME, eggTime: EGG_TIME, egg: EGG_PRICE, maxEggs: MAX_EGGS }, plots, stealShare: STEAL_SHARE, stealDay: STEAL_DAY, baodi: BAODI_DAY,
      packs: PACKS, pay: { token: CHAINS.anubis.lgns, payTo: FARM_PAY, tag: TAG }, stealRate: Math.round(STEAL_RATE * 1000) / 10, treeStealRate: Math.round(TREE_STEAL_RATE * 1000) / 10, robot: { price: ROBOT_PRICE, days: ROBOT_TIME / 86400, wait: ROBOT_WAIT / 3600 }, dog: { price: DOG_PRICE, days: DOG_TIME / 86400, bite: DOG_BITE, take: Math.round(DOG_TAKE * 1000) / 10, hit: Math.round(DOG_CATCH * 100) }, cop: { price: COP_PRICE, days: COP_TIME / 86400, fine: COP_FINE, nap: Math.round(COP_NAP * 100), take: Math.round(COP_TAKE * 1000) / 10, duty: Math.round(COP_DUTY * 100), walk: Math.round(COP_WALK * 100), dutyTake: Math.round(COP_DUTY_TAKE * 1000) / 10, walkTake: Math.round(COP_WALK_TAKE * 1000) / 10 }, goldHen: GOLD_HEN, cow: COW, decor: DECOR, chiveSelf: CHIVE_SELF, chive: { base: CHIVE_BASE, tiers: CHIVE_TIERS }, boost: BOOST, daily: DAILY, dailyVip: DAILY_VIP, king: KING }, NO_STORE);
  }
  const u = String(q.get("u") || "").toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(u)) return Response.json({ error: "地址格式不对" }, { status: 400 });
  const f = await load(kv, u);
  if (!f) return Response.json({ none: true }, NO_STORE);
  // 2026-11-12 站长：规则说「别人看不出谁家有狗、有警察」，公开接口不能带 dog / cop；动态里也有「狗咬了谁」，一起藏。农场主自己看走 POST（带签名）照常有
  const { dog, cop, log, ...pub } = view(f);
  return Response.json(pub, NO_STORE);
}

export async function onRequestPost(ctx) {
  const kv = ctx.env.TEAM_KV;
  if (!kv) return new Response("no kv", { status: 503 });
  let body;
  try { body = await ctx.request.json(); } catch (e) { return Response.json({ error: "数据格式不对" }, { status: 400 }); }
  if (body.a === "grant") { /* 站长发奖励金币：只认站长口令，口令不对直接拒 */
    const k = String(body.key || "");
    if (!k || !ctx.env.FEEDBACK_KEY || k !== ctx.env.FEEDBACK_KEY) return Response.json({ error: "口令不对" }, { status: 403 });
    try { return Response.json(await grant(kv, body.to, body.coins, body.why), NO_STORE); } catch (e) { return Response.json({ error: String((e && e.message) || e) }, { status: 400 }); }
  }
  try {
    return Response.json(body.a === "recharge" ? await recharge(kv, body.tx) : await act(kv, body), NO_STORE);
  } catch (e) {
    return Response.json({ error: String((e && e.message) || e) }, { status: 400 });
  }
}
