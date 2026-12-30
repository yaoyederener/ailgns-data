// 🛠️ 网站优化页接口：GET ?key=<FEEDBACK_KEY 或 BACKUP_KEY> → 安全清单 / 待优化 / 方案记录 / 最坏情况 + 当前风险（合伙人面板算好的）
import { OPS } from "../../lib/opsdoc.js";
import { adminKeyOk, readAdminKey } from "../../lib/sec.js";
const json = (o, s) => Response.json(o, { status: s || 200, headers: { "cache-control": "no-store" } });
export async function onRequestGet(ctx) {
  const env = ctx.env, kv = env.TEAM_KV, key = readAdminKey(ctx.request);
  if (!(await adminKeyOk(env, key))) return json({ error: "口令不对" }, 403);
  let risks = [], at = 0;
  try { const p = kv && (await kv.get("ptn:res2", "json")); if (p) { risks = p.risks || []; at = p.at || 0; } } catch (e) {}
  return json(Object.assign({ risks, risksAt: at }, OPS));
}
