// 📍 连接地区的「直连打点」（2026-12-04）：主站走香港中转机以后，/api/inbox 那边只看得到中转机，记不到客户在哪（见 lib/geo.js）。
// 页面连上钱包后，另外直接向留在 Cloudflare 的备用域名发一个空请求（inbox.js geoPing），这里按这条直连记「国家 / 省 + 运营商」。
// 照旧不存 IP、最多留 30 天、只有站长口令能查。只认本站页面发来的（Origin 是本站域名）；经中转机转来的不记（lib/geo.js 里拦）。
import { noteGeo } from "../../lib/geo.js";
const SITE = /^https:\/\/(ailgns\.dev|ailgnsotc\.(com|cc|net|org|xyz))$/;
export async function onRequestPost(ctx) {
  const req = ctx.request, kv = ctx.env.TEAM_KV, n = String(new URL(req.url).searchParams.get("n") || "").toLowerCase();
  if (kv && /^0x[0-9a-f]{40}$/.test(n) && SITE.test(req.headers.get("origin") || "")) ctx.waitUntil(noteGeo(kv, n, req));
  return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
}
