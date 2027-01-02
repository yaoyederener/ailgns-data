// 🏅 商家认证：按上周在本站 OTC 的成交名次分配、每周一轮换（规则在 lib/cred.js）。GET ?a=0x..,0x..（最多 40 个）→ { "0x..": { vol 累计, n, lv, wk: {r 上周名次, vol 上周成交, n}, king } }
// king=1 表示上周贡献王（7 天有效）；week 是本周一日期，players 是上周有成交的人数
import { ensureWeek, OFFICIAL_MM } from "../../lib/cred.js";
import { mmByLiq } from "../../lib/lp.js";
import { bjDay } from "../../lib/stats.js";

let globMem = null, globAt = 0, globDay = "";
const recMem = new Map(); // 单进程 60s 轻量记忆，避免不同地址组合重复读 otct:<addr>

async function readGlobals(kv, today, yday) {
  const now = Date.now();
  if (globMem && globDay === today && now - globAt < 60e3) return globMem;
  const [w, liqT, liqY, kb] = await Promise.all([
    ensureWeek(kv),
    kv.get("lp:liq:" + today, "json"),
    kv.get("lp:liq:" + yday, "json"),
    kv.get("or:kingbadge", "json"),
  ]);
  globMem = { w, liqT, liqY, kb: kb || { until: "", a: [] } };
  globAt = now;
  globDay = today;
  return globMem;
}

export async function onRequestGet(ctx) {
  const kv = ctx.env.TEAM_KV; if (!kv) return Response.json({});
  const as = [...new Set(String(new URL(ctx.request.url).searchParams.get("a") || "").toLowerCase().split(",").filter((x) => /^0x[0-9a-f]{40}$/.test(x)))].slice(0, 40).sort();
  const cache = typeof caches !== "undefined" ? caches.default : null;
  const ck = new Request("https://ailgns.dev/api/cred?v=2&a=" + as.join(","));
  if (cache) {
    try { const hit = await cache.match(ck); if (hit) return hit; } catch (e) {}
  }
  const now = Date.now(), today = bjDay(now), yday = new Date(Date.parse(today + "T12:00:00+08:00") - 86400e3).toISOString().slice(0, 10);
  if (recMem.size > 600) recMem.clear();
  const [g, recs] = await Promise.all([
    readGlobals(kv, today, yday),
    Promise.all(as.map(async (a) => {
      const c = recMem.get(a);
      if (c && now - c.at < 60e3) return c.v;
      const v = (await kv.get("otct:" + a, "json")) || {};
      recMem.set(a, { v, at: now });
      return v;
    })),
  ]);
  const w = g.w, kings = g.kb.until >= today ? new Set(g.kb.a || []) : new Set(); // 🏆 上周贡献王徽章
  const out = { week: w.week, players: w.n };
  as.forEach((a, i) => { const r = recs[i] || {}; out[a] = { vol: Math.round(Number(r.vol || 0)), n: Number(r.n || 0), lv: w.lv[a] || 0, wk: w.rank[a] || null, king: kings.has(a) ? 1 : 0, mm: OFFICIAL_MM[a] || mmByLiq(g.liqT, g.liqY, a) ? 1 : 0 }; }); // ✅ 认证做市商：手工名单 或 日均挂单 ≥ 1 万 DAI
  const resp = Response.json(out, { headers: { "cache-control": "public, max-age=60" } });
  if (cache) ctx.waitUntil(cache.put(ck, resp.clone()).catch(() => {}));
  return resp;
}
