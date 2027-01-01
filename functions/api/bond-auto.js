// 债券「自动领」、LGNS 销毁「自动抢」的页面接口和闹钟（站长 2026-12-30）。规矩都在 lib/bondauto.js；压单在 functions/api/rpc.js
// GET ?a=<钱包>[&g=1][&k=burn] → 闹钟在不在响、排了几个、它的预约到哪一步了；g=1 再查主名字是不是创世域名；k=burn 看销毁的，不写看债券的
// GET ?who=1&a=<钱包>        → 只查主名字是不是创世域名：0 点助手、LGNS 销毁开门用的（站长 2026-12-30：创世域名才能用）
// POST { act: "cancel", h, k } → 取消预约（k = 约的时候存在客户手机上的口令）
// POST { act: "put", a, raw, n } → TP 钱包签好、没发出去的取消单或预约，交给后台存着（别的一律不收，绝不转发）；{ act: "put", a, log } → 记下 TP 没照规矩来的时候怎么答的
// POST { act: "tick" }      → 手动敲一下闹钟，平时用不着（整点是 lib/bell.js 自己敲的）。不用口令：放不放、放哪几笔都由后台按时间和链上数据定，谁叫都一样
import { cancel, gate, handin, isAddr, isHash, low, open, status, tick } from "../../lib/bondauto.js";

const J = (o, s) => new Response(JSON.stringify(o), { status: s || 200, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
export async function onRequestGet(ctx) {
  const db = await open(ctx.env), q = new URL(ctx.request.url).searchParams, a = low(q.get("a"));
  if (q.has("who")) return isAddr(a) ? J({ gate: await gate(db, new URL(ctx.request.url).origin, a).catch(() => ({ err: 1 })) }) : J({ error: "a" }, 400);   // 数据库坏了也照样查
  if (!db) return J({ error: "db" }, 503);
  return J(await status(ctx, db, isAddr(a) ? a : "", q.has("g"), q.get("k") === "burn"));
}
export async function onRequestPost(ctx) {
  const db = await open(ctx.env), b = (await ctx.request.json().catch(() => null)) || {};
  if (!db) return J({ error: "db" }, 503);
  if (b.act === "cancel" && isHash(low(b.h)) && typeof b.k === "string" && b.k.length < 100) return J(await cancel(ctx, db, low(b.h), b.k));
  if (b.act === "put") return J(await handin(ctx, db, b).catch(() => ({ e: "please try again in a minute, nothing was sent" })));
  if (b.act === "tick") { const p = tick(ctx, db); ctx.waitUntil(p.catch(() => {})); return J(await p); } // 叫的人断线了也做完
  return J({ error: "act" }, 400);
}
