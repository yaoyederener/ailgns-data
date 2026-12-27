// 🀄 麻将 / 掼蛋联机房间边缘反代（/mj/* -> https://svc.ailgns.dev/mj/*，全程 Cloudflare 橙云不暴露源站 IP）
const UPSTREAM = "https://svc.ailgns.dev";

export async function onRequest(ctx) {
  const req = ctx.request;
  const u = new URL(req.url);
  if (!u.pathname.startsWith("/mj/") || u.pathname.includes("..") || u.pathname.includes("\\") || /%2e|%2f|%5c/i.test(u.pathname)) {
    return new Response("Not Found", { status: 404 });
  }
  const targetUrl = new URL(u.pathname + u.search, UPSTREAM);
  if (targetUrl.origin !== UPSTREAM || !targetUrl.pathname.startsWith("/mj/")) {
    return new Response("Bad Request", { status: 400 });
  }
  const fwdHeaders = new Headers();
  const passList = ["content-type", "accept", "origin", "referer", "user-agent"];
  for (const k of passList) {
    const v = req.headers.get(k);
    if (v) fwdHeaders.set(k, v);
  }
  const ip = req.headers.get("cf-connecting-ip");
  if (ip) {
    fwdHeaders.set("x-real-ip", ip);
    fwdHeaders.set("x-forwarded-for", ip);
  }
  const init = {
    method: req.method,
    headers: fwdHeaders,
    redirect: "manual",
    signal: typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(25000) : undefined,
  };
  if (req.method !== "GET" && req.method !== "HEAD") {
    init.body = req.body;
  }
  try {
    const up = await fetch(targetUrl.toString(), init);
    const outHeaders = new Headers(up.headers);
    outHeaders.set("cache-control", "no-store");
    return new Response(up.body, { status: up.status, headers: outHeaders });
  } catch (e) {
    return Response.json({ err: "房间服务暂不可达，请稍后重试" }, { status: 502, headers: { "cache-control": "no-store" } });
  }
}
