import { DOMAINS, pushDomains } from "../../lib/domains.js";
import { sendDebox } from "../../lib/debox.js";
import { pushInbox } from "../../lib/inbox.js";
import { pushGroup } from "../../lib/group.js";
export async function onRequestGet(ctx) {
  const u = new URL(ctx.request.url), key = u.searchParams.get("key"), env = ctx.env;
  // ?push=1&key=工单口令：网页端也能一键群发新网址（DeBox 也被封时用）
  if (u.searchParams.get("push") === "1") {
    const ok = key && ((env.FEEDBACK_KEY && key === env.FEEDBACK_KEY) || (env.BACKUP_KEY && key === env.BACKUP_KEY));
    if (!ok) return Response.json({ error: "口令不对" }, { status: 403 });
    if (!env.TEAM_KV) return Response.json({ error: "no kv" }, { status: 503 });
    return Response.json(await pushDomains(env, env.TEAM_KV, sendDebox, pushInbox));
  }
  return Response.json({ list: DOMAINS, at: Date.now() }, { headers: { "cache-control": "public, max-age=300", "access-control-allow-origin": "*" } });
}
// 📣 群发「新群」通知（站长 2026-12-02：「全站群消息群发下，通知客户加新群」）。口令放在 POST 正文里，不进网址。
//   POST { action: "group", key: 工单口令, dry: 1 只看不发, n: 这次发几个 }；一次发一段，反复调到 done 为止（lib/group.js pushGroup）
export async function onRequestPost(ctx) {
  const env = ctx.env; let b = {};
  try { b = await ctx.request.json(); } catch (e) {}
  if (!b || b.action !== "group") return Response.json({ error: "bad action" }, { status: 400 });
  const key = String(b.key || "");
  const ok = key && ((env.FEEDBACK_KEY && key === env.FEEDBACK_KEY) || (env.BACKUP_KEY && key === env.BACKUP_KEY));
  if (!ok) return Response.json({ error: "口令不对" }, { status: 403 });
  if (!env.TEAM_KV) return Response.json({ error: "no kv" }, { status: 503 });
  const gids = env.DEBOX_GROUP_ID ? String(env.DEBOX_GROUP_ID).split(",").map((g) => g.trim()).filter(Boolean) : []; // 播报群如果在后台变量里改过，也一起通知
  try { return Response.json(await pushGroup(env, env.TEAM_KV, sendDebox, pushInbox, { dry: !!b.dry, n: b.n, gids })); }
  catch (e) { return Response.json({ error: String((e && e.message) || e).slice(0, 300) }, { status: 500 }); }
}
