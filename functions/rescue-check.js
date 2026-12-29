// 🛡️ 隐藏预览直达短链：https://ailgns.dev/rescue-check → /#/rescue-check（兼容 GET 与 HEAD，安全透传合法 ?addr=）
const ADDR_RE = /^0x[0-9a-fA-F]{40}$/;

export async function onRequestGet({ request }) {
  const u = new URL(request.url);
  const addr = String(u.searchParams.get("addr") || "").trim();
  const suffix = ADDR_RE.test(addr) ? ("/" + addr) : "";
  return new Response(null, {
    status: 302,
    headers: {
      location: u.origin + "/#/rescue-check" + suffix,
      "cache-control": "no-store",
      "x-robots-tag": "noindex, nofollow",
    },
  });
}

export const onRequestHead = onRequestGet;
