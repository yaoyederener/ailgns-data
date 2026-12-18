// 🚫 连接地区打点接口已下线（2026-12-18 站长定：全面停止 IP 与连接地区收集）
// 仅保留空 204 响应以兼容旧缓存页面，不读取也不写入任何 IP / 地区 / 运营商数据。
export async function onRequestPost() {
  return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
}
