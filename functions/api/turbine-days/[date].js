// 🌀 新生态涡轮（Helix 涡轮 0xe884…9bad）每日紧凑二进制业绩索引：
// 从新加坡核心服（经 Cloudflare 橙云 svc.ailgns.dev）增量索引取文件并在 Cloudflare 边缘缓存（已结束的日子缓存 24 小时，当天缓存 2 分钟），所有域名与手机端秒开
const SOURCE = "https://svc.ailgns.dev/hk/turbine/";
const MAGIC = 0x41495442; // "AITB"

export async function onRequestGet(ctx) {
  const raw = String(ctx.params.date || "").replace(/\.(bin|json)$/, "");
  const cache = caches.default;

  if (raw === "meta") {
    const key = new Request(new URL(ctx.request.url).origin + "/api/turbine-days/meta?v=1");
    const hit = await cache.match(key);
    if (hit) return hit;
    const up = await fetch(SOURCE + "meta.json", {
      headers: { "user-agent": "ailgns-turbine-edge" },
      cf: { cacheTtl: 60, cacheEverything: true },
    });
    if (!up.ok) return Response.json({ error: "not ready" }, { status: 404, headers: { "cache-control": "no-store" } });
    const body = await up.text();
    const res = new Response(body, {
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=60" },
    });
    ctx.waitUntil(cache.put(key, res.clone()));
    return res;
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return new Response("bad date", { status: 400 });
  const key = new Request(new URL(ctx.request.url).origin + "/api/turbine-days/" + raw + "?v=1");
  const hit = await cache.match(key);
  if (hit) return hit;

  const up = await fetch(SOURCE + raw + ".bin", {
    headers: { "user-agent": "ailgns-turbine-edge" },
    cf: { cacheTtl: 120, cacheEverything: true },
  });
  if (!up.ok) return Response.json({ error: "not found" }, { status: 404, headers: { "cache-control": "no-store" } });

  const buf = await up.arrayBuffer();
  if (buf.byteLength < 24) return Response.json({ error: "bad file" }, { status: 502 });
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== MAGIC) return Response.json({ error: "bad magic" }, { status: 502 });
  const isFinal = (dv.getUint32(16, true) & 1) === 1;
  const maxAge = isFinal ? 86400 : 120;

  const res = new Response(buf, {
    headers: {
      "content-type": "application/octet-stream",
      "cache-control": "public, max-age=" + maxAge,
      "x-turbine-final": isFinal ? "1" : "0",
    },
  });
  ctx.waitUntil(cache.put(key, res.clone()));
  return res;
}
