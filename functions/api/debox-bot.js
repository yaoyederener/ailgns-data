// 给网页用：通知机器人的 UID 和名字（用 API Key 调 getMe 查出来，缓存 1 天），以及某个钱包是否已绑定
import { deboxCall } from "../../lib/debox.js";
import { adminKeyOk, readAdminKey } from "../../lib/sec.js";

let botMem = null, botAt = 0;

export async function onRequestGet(ctx) {
  const kv = ctx.env.TEAM_KV, u = new URL(ctx.request.url), addr = (u.searchParams.get("addr") || "").toLowerCase();
  const wantDebug = u.searchParams.get("debug") === "1";
  const debug = wantDebug && (await adminKeyOk(ctx.env, readAdminKey(ctx.request)));
  if (wantDebug && !debug) return Response.json({ error: "口令不对" }, { status: 403, headers: { "cache-control": "no-store" } });
  let bot = !debug && botMem && Date.now() - botAt < 1800e3 ? botMem : null, err = null;
  if (!bot && kv && !debug) {
    bot = await kv.get("dbx:bot2", "json");
    if (bot && bot.uid) { botMem = bot; botAt = Date.now(); }
  }
  if (!bot && ctx.env.DEBOX_API_KEY) {
    for (const method of ["POST", "GET"]) { // getMe 实测要用 POST，GET 留作备用
      try {
        const r = await deboxCall(ctx.env, "bot/getMe", {}, method);
        bot = { uid: r.user_id || r.id || r.uid || r.bot_id, name: r.name || r.first_name || r.username || r.nickname || "", address: r.address || "" };
        if (bot.uid) {
          botMem = bot; botAt = Date.now();
          if (kv) await kv.put("dbx:bot2", JSON.stringify(bot), { expirationTtl: 86400 });
        }
        break;
      } catch (e) { bot = null; err = String(e.message || e); }
    }
  }
  if (debug) return Response.json({ hasKey: !!ctx.env.DEBOX_API_KEY, bot, err }, { headers: { "cache-control": "no-store" } });
  const hasAddr = /^0x[0-9a-f]{40}$/.test(addr);
  let bound = null;
  if (kv && hasAddr) bound = ((await kv.get("dbx:a:" + addr, "json")) || []).length > 0;
  return Response.json({ ready: !!(bot && bot.uid), bot, bound }, { headers: { "cache-control": hasAddr ? "no-store" : "public, max-age=60, s-maxage=300" } });
}
