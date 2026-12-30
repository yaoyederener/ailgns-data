// 服务器现在几点（毫秒）。flow.js 拿它给 0 点助手对时：手机的钟不准，也能在对的时刻弹钱包。不查链、不读库
export function onRequestGet() {
  return new Response(JSON.stringify({ now: Date.now() }), { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}
