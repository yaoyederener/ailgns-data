// 🛡️ 全站 /api/* 全局安全响应头中间件
// 说明：Cloudflare Pages 的 _headers 仅作用于静态资源，不覆盖 Pages Functions 动态响应；
// 本中间件为所有 /api/* 响应统一注入 nosniff、防点击劫持、防 Referrer 泄露及严格 CSP，彻底杜绝 MIME 嗅探与同源脚本执行。
export async function onRequest(ctx) {
  const res = await ctx.next();
  if (res.status === 101 || res.webSocket) return res;
  const h = new Headers(res.headers);
  const ct = String(h.get("content-type") || "").toLowerCase();

  if (!h.has("x-content-type-options")) h.set("x-content-type-options", "nosniff");
  if (!h.has("x-frame-options")) h.set("x-frame-options", "DENY");
  if (!h.has("referrer-policy")) h.set("referrer-policy", "no-referrer");
  if (!h.has("x-permitted-cross-domain-policies")) h.set("x-permitted-cross-domain-policies", "none");

  if (!h.has("content-security-policy")) {
    if (ct.startsWith("image/")) {
      h.set("content-security-policy", "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; script-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    } else if (ct.startsWith("video/") || ct.startsWith("audio/")) {
      h.set("content-security-policy", "default-src 'none'; media-src 'self'; style-src 'unsafe-inline'; script-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    } else {
      h.set("content-security-policy", "default-src 'none'; frame-ancestors 'none'");
    }
  }

  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers: h,
  });
}
