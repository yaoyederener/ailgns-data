// 🔐 Cloudflare Access 统一登录回跳入口（/cockpit/enter）
// 解决 hash 路由 (#/admin) 不发到服务器的问题：Access 保护本实体路径，通过后 302 跳转回 /#/admin

import { isAllowedCockpitHost, verifyAccessJwt, NO_STORE_HEADERS } from "../../lib/cockpit-auth.js";

export async function onRequestGet({ request, env }) {
  if (!isAllowedCockpitHost(request)) {
    return new Response("Forbidden host", { status: 403, headers: NO_STORE_HEADERS });
  }
  const auth = await verifyAccessJwt(request, env);
  if (!auth.ok) {
    return new Response("Access authentication required: " + auth.reason, {
      status: 401,
      headers: NO_STORE_HEADERS,
    });
  }
  return new Response(null, {
    status: 302,
    headers: Object.assign({ location: "https://ailgns.dev/#/admin" }, NO_STORE_HEADERS),
  });
}
