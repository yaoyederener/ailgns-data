// 「抢算力」四个板块的战绩（站长 2026-12-30）。GET ?a=<钱包> → 每个板块成了几笔、一共多少、最近一场多少；写了钱包再加上它自己的。
// 数字全从链上来，怎么数的见 lib/wins.js。有人来看，就顺便接着往下数（一分钟最多一次）。全站的数 20 秒内不重读库，整点前人多也不给数据库添负担
import { isAddr, low, open } from "../../lib/bondauto.js";
import { count, own, wins } from "../../lib/wins.js";

const J = (o, s) => new Response(JSON.stringify(o), { status: s || 200, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
let hot = null, at = 0;
export async function onRequestGet(ctx) {
  const db = await open(ctx.env), a = low(new URL(ctx.request.url).searchParams.get("a"));
  if (!db) return J({ error: "db" }, 503);
  try {
    if (!hot || Date.now() - at > 20e3) { hot = await wins(db); at = Date.now(); ctx.waitUntil(count(db).catch(() => {})); }
    const me = isAddr(a) ? await own(db, a) : {}, o = {};
    for (const k in hot) o[k] = { ...hot[k], ...(me[k] || { mn: 0, mv: 0 }) };
    return J(o);
  } catch (e) { return J({ error: "db" }, 503); }
}
