// 🔐 让香港中转机提前拿到 ailgns.dev 的 HTTPS 证书（站长 2026-11-28 定：ailgns.dev 也走香港机，大陆打开更快）
// .dev 只能用 HTTPS，切到香港机那一刻证书必须已经在机器上，否则整站打不开。所以切换前先在香港机上申请：
// Let's Encrypt 来 http://ailgns.dev/.well-known/acme-challenge/<令牌> 取验证文件时，这里把它转到香港机（文件放在那台机器的 /var/www/acme），
// Let's Encrypt 会跟着跳转去取。只管 ailgns.dev 这一个域名，备用域名照旧不碰。
// 切到香港以后，这些请求直接到香港机，不再经过这里；回退到 Cloudflare 时它也不碍事。
export function onRequestGet(ctx) {
  const host = new URL(ctx.request.url).hostname, t = String(ctx.params.token || "");
  if (host !== "ailgns.dev" || !/^[A-Za-z0-9_-]{10,200}$/.test(t)) return ctx.next();
  return Response.redirect("http://ailgnsotc.cc/.well-known/acme-challenge/" + t, 302);
}
