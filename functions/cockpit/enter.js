// 🔐 作战台快捷跳转入口（/cockpit/enter）
// 兼容告警通知中的实体直达链接：统一安全跳转至 https://ailgns.dev/#/admin（由作战台专属 Key + HttpOnly 会话 Cookie 鉴权）

import { isAllowedCockpitHost, NO_STORE_HEADERS } from "../../lib/cockpit-auth.js";

export async function onRequestGet({ request }) {
  if (!isAllowedCockpitHost(request)) {
    return new Response("Forbidden host", { status: 403, headers: NO_STORE_HEADERS });
  }
  return new Response(null, {
    status: 302,
    headers: Object.assign({ location: "https://ailgns.dev/#/admin" }, NO_STORE_HEADERS),
  });
}
