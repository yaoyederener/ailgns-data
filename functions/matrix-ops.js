// 📡 8 站矩阵运营追踪隐藏直达短链：https://ailgns.dev/matrix-ops → /#/matrix-ops（严格 noindex, nofollow 防搜索引擎收录）
export async function onRequestGet({ request }) {
  const u = new URL(request.url);
  return new Response(null, {
    status: 302,
    headers: {
      location: u.origin + "/#/matrix-ops",
      "cache-control": "no-store",
      "x-robots-tag": "noindex, nofollow",
    },
  });
}

export const onRequestHead = onRequestGet;
