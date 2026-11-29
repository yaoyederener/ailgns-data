// ⚡ 代点进度（站长 2026-11-29「还有点慢呀」）：机器人 5 秒就注册完了，页面靠 /api/reg-order 问进度却要 55 秒才看到「完成」——
//   委托存在网站数据库（KV）里，机器人在新加坡那边改了状态，客户这边（香港机房）读到的那份要过一分钟左右才更新。
//   这里直接问新加坡服务器上的机器人「这一张做到哪了」（它自己记在内存里，实时），页面每秒问一次，做完那一刻就显示完成。
// GET ?id=委托编号 → { s: "working" | "done" | "unknown", n: 一共几个, done: [注册好的名字], fail: ["名字（原因）"] }
//   unknown = 机器人还没接到这一张，或者它刚重启过（只记在内存里）：页面照旧退回问 /api/reg-order
//   只读；名字注册了本来就在链上公开，这里不带客户地址
const json = (o) => Response.json(o, { headers: { "cache-control": "no-store" } });

export async function onRequestGet(ctx) {
  const id = new URL(ctx.request.url).searchParams.get("id") || "";
  if (!/^[0-9a-z]{6,24}$/.test(id)) return json({ s: "unknown" });
  try {
    const r = await fetch("https://rpc.ailgns.dev/regbot/status?id=" + id, Object.assign({ cf: { cacheTtl: 0 } }, typeof AbortSignal !== "undefined" && AbortSignal.timeout ? { signal: AbortSignal.timeout(3000) } : {}));
    if (!r.ok) return json({ s: "unknown" });
    const j = await r.json();
    if (!j || !["working", "done"].includes(j.s)) return json({ s: "unknown" });
    return json({ s: j.s, n: Number(j.n) || 0, done: Array.isArray(j.done) ? j.done.map(String).slice(0, 2000) : [], fail: Array.isArray(j.fail) ? j.fail.map(String).slice(0, 2000) : [] });
  } catch (e) {
    return json({ s: "unknown" });
  }
}
