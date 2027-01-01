// 🌏 访客的真实 IP（站长 2026-11-28 定：ailgns.dev 也要走香港中转机，大陆客户打开更快）
// 经过香港机进来的请求，Cloudflare 看到的 IP 是香港机自己（cf-connecting-ip = 香港机），所有客户会被当成同一个人：
// 按 IP 限流的地方（提交工单、报错上报、预言家交凭证）一个人点了，别人都要等。
// 香港机 nginx 把客户真实 IP 放在 X-Real-IP（X-Forwarded-For 第一个也是它）。只有请求确实是香港机发来的才信这个头，
// 其他人自己伪造 X-Real-IP 没用（他的 cf-connecting-ip 不是香港机）。
// 香港机出口：每台 IPv4 一个，IPv6 一段 /64（nginx 连 Cloudflare 常走 IPv6）。
// 2026-12-06 搬到大机器：新旧两台都认。第一个是旧机器（留作备用，到 2027-01-10），第二个是新机器。
// 2026-12-25 新增 Hetzner 新加坡节点 5.223.53.54（IPv6 2a01:4ff:2f0:1e0a::/64）作为跨服务商第三层零停机反代兜底。
// 2026-12-26 退机清理：移除已退掉的 DMIT 香港旧小机 140.235.99.27（2403:18c0:4:866::/64），防 IP 回收重分配后被仿冒 X-Real-IP。
// 2026-12-31 站长重新启用 DMIT 香港 Pro 大机 191.222.216.149（2403:18c0:4:979::/64）作纯无状态极速反代 + 秒切 Cloudflare 兜底，与新加坡 5.223.53.54 双机互认。
export const HK_IPS = ["191.222.216.149", "5.223.53.54"], HK_IP6_PREFIXES = ["2403:18c0:4:979:", "2a01:4ff:2f0:1e0a:"];

const relay = (ip) => HK_IPS.indexOf(ip) >= 0 || HK_IP6_PREFIXES.some(p => ip.startsWith(p)); // 中转机自己的地址
export function fromHK(request) {
  const ip = (request.headers.get("cf-connecting-ip") || "").toLowerCase();
  return !!ip && relay(ip);
}

// 2027-01-01 修：Cloudflare 在后台函数里自己占用 x-real-ip 这个名字，一律写成「连它的那台机器」，也就是中转机自己；
// 以前只看它，走中转的客户全被当成一个人：客服一天 150 次、工单一天 20 张，用完了谁都用不了。
// 所以中转机自己的地址一律跳过，再看 X-Forwarded-For：中转机只写客户的真实地址，后面可能跟着 Cloudflare 补上的中转机地址。
// 从后往前取：客户自己在前面塞一个假地址也没用。
export function clientIp(request) {
  const ip = request.headers.get("cf-connecting-ip") || "";
  if (!fromHK(request)) return ip;
  const list = [request.headers.get("x-real-ip") || "", ...(request.headers.get("x-forwarded-for") || "").split(",")].map(s => s.trim());
  return list.reverse().find(s => /^[0-9a-fA-F:.]{3,45}$/.test(s) && !relay(s.toLowerCase())) || ip;
}
