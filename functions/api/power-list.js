// ⚡ 算力代抢 · 客户名单（站长 2026-12-02：代理自助加客户，服务器脚本每天拉名单去抢）
//   · 代理用 AGENT_KEY（新口令，和工单口令分开）在 #/power/agent 页加/停/删客户地址
//   · 服务器 keeper 脚本用 BACKUP_KEY 拉「在抢」的名单（on=1 的）
//   · 这里只存地址，不存私钥；地址是公开信息。够不够资格、Gas 够不够由脚本每天现查
//
//   GET  ?key=AGENT_KEY&list=1            → 全部客户 [{a, on, added, by, note}]（代理后台看）
//   GET  ?key=BACKUP_KEY&active=1         → 在抢的地址 [a…]（服务器脚本拉）
//   POST { key, action:"add",    a, note? }    → 加客户（on=1）
//   POST { key, action:"toggle", a, on }       → 暂停 / 恢复
//   POST { key, action:"remove", a }           → 移出名单
//   POST { key, action:"addmany", list:[a…] }  → 批量加（代理一次粘一批）
//   KV：pw:all [addr…] 索引；pw:<addr> { a, on, added, by, note }

const json = (o, s) => Response.json(o, { status: s || 200, headers: { "cache-control": "no-store" } });
const isAddr = (a) => /^0x[0-9a-f]{40}$/.test(a || "");
const norm = (a) => String(a || "").trim().toLowerCase();

// 两个口令各管一摊：AGENT_KEY 给代理增删改查，BACKUP_KEY 只让服务器脚本拉在抢名单
const agentOk = (env, k) => !!k && !!env.AGENT_KEY && k === env.AGENT_KEY;
const serverOk = (env, k) => !!k && !!env.BACKUP_KEY && k === env.BACKUP_KEY;

async function readAll(kv) {
  const idx = (await kv.get("pw:all", "json")) || [];
  const out = [];
  for (const a of idx) {
    const v = await kv.get("pw:" + a, "json");
    if (v) out.push(v);
  }
  return out;
}

export async function onRequestGet(ctx) {
  const kv = ctx.env.TEAM_KV;
  if (!kv) return json({ error: "no kv" }, 503);
  const q = new URL(ctx.request.url).searchParams;
  const key = q.get("key") || "";
  // 服务器脚本：只要在抢的地址
  if (q.get("active")) {
    if (!serverOk(ctx.env, key) && !agentOk(ctx.env, key)) return json({ error: "unauthorized" }, 401);
    const all = await readAll(kv);
    return json({ active: all.filter((x) => x.on).map((x) => x.a) });
  }
  // 代理后台：看全部
  if (q.get("list")) {
    if (!agentOk(ctx.env, key)) return json({ error: "unauthorized" }, 401);
    const all = await readAll(kv);
    all.sort((x, y) => (y.added || 0) - (x.added || 0));
    return json({ list: all });
  }
  return json({ error: "bad request" }, 400);
}

export async function onRequestPost(ctx) {
  const kv = ctx.env.TEAM_KV;
  if (!kv) return json({ error: "no kv" }, 503);
  let b = {};
  try { b = await ctx.request.json(); } catch (e) {}
  if (!agentOk(ctx.env, b.key)) return json({ error: "unauthorized" }, 401);
  const action = String(b.action || "");

  const putEntry = async (a, patch) => {
    const cur = (await kv.get("pw:" + a, "json")) || { a, added: Date.now(), by: "agent", on: true };
    const v = { ...cur, ...patch, a };
    await kv.put("pw:" + a, JSON.stringify(v));
    const idx = (await kv.get("pw:all", "json")) || [];
    if (!idx.includes(a)) { idx.push(a); await kv.put("pw:all", JSON.stringify(idx)); }
    return v;
  };

  if (action === "add" || action === "addmany") {
    const raw = action === "addmany" ? (Array.isArray(b.list) ? b.list : []) : [b.a];
    const addrs = [...new Set(raw.map(norm).filter(isAddr))].slice(0, 200);
    if (!addrs.length) return json({ error: "no valid address" }, 400);
    const added = [];
    for (const a of addrs) {
      const v = await putEntry(a, { on: true, note: String(b.note || "").slice(0, 60) });
      added.push(v);
    }
    return json({ ok: true, n: added.length, added });
  }

  if (action === "toggle") {
    const a = norm(b.a);
    if (!isAddr(a)) return json({ error: "bad addr" }, 400);
    const cur = await kv.get("pw:" + a, "json");
    if (!cur) return json({ error: "not found" }, 404);
    const v = await putEntry(a, { on: !!b.on });
    return json({ ok: true, entry: v });
  }

  if (action === "remove") {
    const a = norm(b.a);
    if (!isAddr(a)) return json({ error: "bad addr" }, 400);
    await kv.delete("pw:" + a);
    const idx = ((await kv.get("pw:all", "json")) || []).filter((x) => x !== a);
    await kv.put("pw:all", JSON.stringify(idx));
    return json({ ok: true });
  }

  return json({ error: "bad action" }, 400);
}
