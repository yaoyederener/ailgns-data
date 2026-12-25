// 🧪 后台「开发中…」接口（内部，口令和工单后台同一个）
//   GET  ?key=… (或 x-key)                    → { updated, items: [...], marks: { id: { approved, at, note } } }
//   POST { key, id, approved?: bool, note? }  → 保存站长验收状态 / 备注（KV labs:marks）
import { LABS } from "../../lib/labs.js";
import { adminKeyOk, readAdminKey, safeJsonBody } from "../../lib/sec.js";

const json = (o, s) => Response.json(o, { status: s || 200, headers: { "cache-control": "no-store" } });
const keyOk = (env, k) => adminKeyOk(env, k);

export async function onRequestGet(ctx) {
  const env = ctx.env, kv = env.TEAM_KV;
  const key = readAdminKey(ctx.request);
  if (!(await keyOk(env, key))) return json({ error: "口令不对" }, 403);
  const marks = (kv && (await kv.get("labs:marks", "json"))) || {};
  return json({ updated: LABS.updated, items: LABS.items, marks });
}

export async function onRequestPost(ctx) {
  const env = ctx.env, kv = env.TEAM_KV;
  const parsed = await safeJsonBody(ctx.request, 32768);
  if (!parsed.ok) return json({ error: "格式不对" }, 400);
  const b = parsed.body;
  const key = readAdminKey(ctx.request, b);
  if (!(await keyOk(env, key))) return json({ error: "口令不对" }, 403);
  if (!kv) return json({ error: "no kv" }, 503);
  const id = String(b.id || "");
  if (!LABS.items.some((x) => x.id === id)) return json({ error: "没有这一项" }, 404);
  const marks = (await kv.get("labs:marks", "json")) || {};
  const cur = marks[id] && typeof marks[id] === "object" ? { ...marks[id] } : {};
  if (typeof b.approved === "boolean") {
    cur.approved = b.approved;
    cur.at = Date.now();
  }
  if (typeof b.note === "string") {
    cur.note = b.note.trim().slice(0, 300);
    cur.noteAt = Date.now();
  }
  if (!cur.approved && !cur.note) delete marks[id];
  else marks[id] = cur;
  await kv.put("labs:marks", JSON.stringify(marks));
  return json({ ok: true, marks });
}
