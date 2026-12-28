// 🛡️ 封堵直接访问 ailgns-data.pages.dev 绕过主域名 Cloudflare WAF 与限流规则（仅拦截精确生产默认源的写/计算请求）
// 注意：放于 functions/api/_middleware.js（非根 functions/_middleware.js），确保 _routes.json 继续排除全部 32 个静态目录，0 额外 Workers 配额损耗；
// 同时放行预览分支（如 sig-preview.ailgns-data.pages.dev）及所有官方自定义域名（ailgns.dev / ailgnsotc.*）与只读 GET 探针。
export async function onRequest(context) {
  const req = context.request;
  const host = new URL(req.url).hostname.toLowerCase();
  const method = req.method.toUpperCase();
  if (host === "ailgns-data.pages.dev" && method !== "GET" && method !== "HEAD" && method !== "OPTIONS") {
    return new Response(
      JSON.stringify({ ok: false, error: "请通过官方主域名 https://ailgns.dev 访问此接口" }),
      {
        status: 403,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "no-store",
        },
      }
    );
  }
  return context.next();
}
