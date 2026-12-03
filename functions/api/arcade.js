// 🎮 全站 AI 小游戏乐园币与三币（DAI / AiLGNS / LGNS）充值接口
// GET  /api/arcade?u=<addr>&g=<slug>   → 查余额、充值套餐、实时币价、游戏全球榜与统计
// POST /api/arcade { act: "login" | "quote" | "recharge" | "buy" | "score", ... }
import { getState, loginUser, quotePack, verifyRecharge, buyItem, submitScore, saveProgress } from "../../lib/arcade-coin.js";

const NO_STORE = { headers: { "cache-control": "no-store" } };

export async function onRequestGet(ctx) {
  const kv = ctx.env.TEAM_KV;
  if (!kv) return new Response("no kv", { status: 503 });
  const q = new URL(ctx.request.url).searchParams;
  const addr = String(q.get("u") || "").toLowerCase();
  const game = String(q.get("g") || "").toLowerCase();
  try {
    return Response.json(await getState(kv, addr, game), NO_STORE);
  } catch (e) {
    return Response.json({ error: String((e && e.message) || e) }, { status: 500, ...NO_STORE });
  }
}

export async function onRequestPost(ctx) {
  const kv = ctx.env.TEAM_KV;
  if (!kv) return new Response("no kv", { status: 503 });
  let b;
  try { b = await ctx.request.json(); } catch (e) { return Response.json({ error: "数据格式不对" }, { status: 400, ...NO_STORE }); }
  try {
    const act = String((b && b.act) || "");
    if (act === "login") return Response.json(await loginUser(kv, b), NO_STORE);
    if (act === "quote") return Response.json(await quotePack(ctx.env, String(b.pack || ""), String(b.tk || "")), NO_STORE);
    if (act === "recharge") return Response.json(await verifyRecharge(kv, ctx.env, b.tx), NO_STORE);
    if (act === "buy") return Response.json(await buyItem(kv, b), NO_STORE);
    if (act === "score") return Response.json(await submitScore(kv, b), NO_STORE);
    if (act === "save") return Response.json(await saveProgress(kv, b), NO_STORE);
    return Response.json({ error: "不支持的操作" }, { status: 400, ...NO_STORE });
  } catch (e) {
    return Response.json({ error: String((e && e.message) || e) }, { status: 400, ...NO_STORE });
  }
}
