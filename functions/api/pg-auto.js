// 「抢大 G」的页面接口和机器人接口（站长 2027-01-01）。规矩都在 lib/pgauto.js
// GET ?a=<钱包>                       → 名额、池子、最近几场、这个钱包约到哪一步了
// POST { act:"start", a, amt }          → 能不能约；箱子没建好的排给机器人建，建好了给出要签的数
// POST { act:"put", a, amt, dl, sig, k }   → 签好的授权字条
// POST { act:"cancel", a, h, t, sig } → 取消（钱包签一句话，证明是本人）
// POST { act:"team", add, del }      → 看 / 改内部名单，只认工单后台那个口令（请求头 x-key）
// POST { act:"bot", t, d, sig }      → 抢单机器人专用，只认它的签名
import { bot, cancel, open, put, start, status, team } from "../../lib/pgauto.js";
import { adminKeyOk, readAdminKey } from "../../lib/sec.js";
import { isAddr, low } from "../../lib/bondauto.js";
import { clientIp } from "../../lib/clientip.js";

const J = (o, s) => new Response(JSON.stringify(o), { status: s || 200, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
export async function onRequestGet(ctx) {
  const db = await open(ctx.env).catch(() => null), a = low(new URL(ctx.request.url).searchParams.get("a"));
  return db ? J(await status(db, isAddr(a) ? a : "")) : J({ e: "db" }, 503);
}
export async function onRequestPost(ctx) {
  const db = await open(ctx.env).catch(() => null), b = (await ctx.request.json().catch(() => null)) || {}, at = new URL(ctx.request.url).origin;
  if (!db) return J({ e: "db" }, 503);
  if (b.act === "bot") { const p = bot(ctx.env, db, b); ctx.waitUntil(p.catch(() => {})); return J(await p); } // 它断线了也做完
  if (b.act === "team") return await adminKeyOk(ctx.env, readAdminKey(ctx.request, null, { allowQuery: false })) ? J(await team(ctx.env, db, b)) : J({ e: "key" }, 403);
  if (!isAddr(low(b.a))) return J({ e: "a" }, 400);
  if (b.act === "start") return J(await start(ctx.env, db, at, low(b.a), clientIp(ctx.request), b.amt));
  if (b.act === "put") return J(await put(ctx.env, db, at, b));
  if (b.act === "cancel") return J(await cancel(db, b));
  return J({ e: "act" }, 400);
}
