// 🌏 访客的真实 IP（站长 2026-11-28 定：ailgns.dev 也要走香港中转机，大陆客户打开更快）
// 经过香港机进来的请求，Cloudflare 看到的 IP 是香港机自己（cf-connecting-ip = 香港机），所有客户会被当成同一个人：
// 按 IP 限流的地方（提交工单、报错上报、预言家交凭证）一个人点了，别人都要等。
// 香港机 nginx 把客户真实 IP 放在 X-Real-IP（X-Forwarded-For 第一个也是它）。只有请求确实是香港机发来的才信这个头，
// 其他人自己伪造 X-Real-IP 没用（他的 cf-connecting-ip 不是香港机）。
export const HK_IP = "140.235.99.27", HK_IP6_PREFIX = "2403:18c0:4:866:"; // 香港机出口：IPv4 一个，IPv6 一段 /64（nginx 连 Cloudflare 常走 IPv6）

export function fromHK(request) {
  const ip = (request.headers.get("cf-connecting-ip") || "").toLowerCase();
  return ip === HK_IP || ip.startsWith(HK_IP6_PREFIX);
}

export function clientIp(request) {
  const ip = request.headers.get("cf-connecting-ip") || "";
  if (!fromHK(request)) return ip;
  const real = (request.headers.get("x-real-ip") || "").trim() || (request.headers.get("x-forwarded-for") || "").split(",")[0].trim();
  return /^[0-9a-fA-F:.]{3,45}$/.test(real) ? real : ip;
}
