// 🚫 连接地区查询接口已下线（2026-12-18 站长定：全面停止 IP 与连接地区收集与展示）
const json = (o, s) => Response.json(o, { status: s || 200, headers: { "cache-control": "no-store" } });
export async function onRequestGet() {
  return json({ error: "连接地区与 IP 收集功能已下线", disabled: true, list: [] }, 410);
}
