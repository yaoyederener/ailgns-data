// 🤝 合伙人面板接口：GET ?key=<PARTNER_KEY 或 FEEDBACK_KEY> → 读 ops-watch 每 5 分钟算好的缓存 ptn:res2（2026-11-30 收入口径改了，从 ptn:res 换新钥匙）
// POST { key: FEEDBACK_KEY, cfg: { tech, sales } } 改分配比例；POST { key, plan: [ "..." ] } 改开发计划（只有站长口令能改，合伙人口令只能看）
import { build } from "../../lib/partner.js";
import { build as buildAdminStats } from "../../lib/adminstats.js";
import { pushInbox } from "../../lib/inbox.js";
const OWNER = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6"; // 谷歌社交账号钱包
const bjDay = (t) => new Date((t || Date.now()) + 8 * 3600e3).toISOString().slice(0, 10);
const json = (o, s) => Response.json(o, { status: s || 200, headers: { "cache-control": "no-store" } });
const canRead = (env, k) => !!k && ((env.PARTNER_KEY && k === env.PARTNER_KEY) || (env.FEEDBACK_KEY && k === env.FEEDBACK_KEY) || (env.BACKUP_KEY && k === env.BACKUP_KEY));
const canWrite = (env, k) => !!k && ((env.FEEDBACK_KEY && k === env.FEEDBACK_KEY) || (env.BACKUP_KEY && k === env.BACKUP_KEY));

async function runBuild(env, kv, ctx, forceToday, prevOut) {
  const buildDl = Date.now() + 21000;
  let admErr = "";
  try {
    if (forceToday) {
      const adm = await kv.get("adm:res", "json").catch(() => null);
      if (!adm || Date.now() - (adm.at || 0) > 25e3) {
        try {
          await buildAdminStats(env, kv, ctx, { forceToday: true, deadline: Math.min(buildDl - 14000, Date.now() + 7000) });
        } catch (ae) {
          admErr = "今日基础统计刷新失败：" + String((ae && ae.message) || ae).slice(0, 120);
        }
      }
    }
    const o = await build(env, kv, ctx, { deadline: buildDl, prevRes: prevOut || null });
    if (admErr) {
      o.refreshErr = admErr;
      await kv.put("ptn:err", JSON.stringify({ at: Date.now(), kind: "admin_stats", msg: admErr }), { expirationTtl: 86400 }).catch(() => {});
    } else {
      await kv.delete("ptn:err").catch(() => {});
    }
    return o;
  } catch (e) {
    await kv.put("ptn:err", JSON.stringify({ at: Date.now(), kind: e && e.code === "CORE_BAL_TIMEOUT" ? "timeout" : "partner_build", msg: String((e && e.message) || e).slice(0, 400) }), { expirationTtl: 86400 }).catch(() => {});
    throw e;
  }
}

async function releaseLockIfOwned(kv, tok) {
  try {
    const cur = await kv.get("ptn:lock");
    if (cur === tok) await kv.delete("ptn:lock");
  } catch (e) {}
}

export async function onRequestGet(ctx) {
  const env = ctx.env, kv = env.TEAM_KV, u = new URL(ctx.request.url), key = u.searchParams.get("key");
  if (u.searchParams.get("health")) {
    const [r, err] = kv ? await Promise.all([kv.get("ptn:res2", "json").catch(() => null), kv.get("ptn:err", "json").catch(() => null)]) : [null, null];
    const authed = canRead(env, key);
    const baseHealth = { ok: !!r, at: r ? r.at : 0, ageSec: r && r.at ? Math.round((Date.now() - r.at) / 1000) : null, hasErr: !!err, errAt: err ? err.at : 0 };
    if (!authed) return json(baseHealth);
    return json({ ...baseHealth, errKind: err ? (err.kind || "error") : null, lastErr: err, risks: r ? r.risks.length : 0, traffic: r ? r.traffic : null, cap: r ? r.cap : null, addrs: r && r.addrs ? r.addrs.length : -1, addrsBad: r && r.addrs ? r.addrs.filter((d) => d.st !== "✅").length : -1, addrsBadKinds: r && r.addrs ? r.addrs.filter((d) => d.st !== "✅").map((d) => d.c + ":" + d.e + ":" + d.st.slice(0, 1)) : [] });
  }
  if (!canRead(env, key)) return json({ error: "口令不对" }, 403);
  if (!kv) return json({ error: "no kv" }, 503);
  const wantFresh = u.searchParams.get("fresh") === "1" || !!u.searchParams.get("rebuild");
  let out = await kv.get("ptn:res2", "json").catch(() => null);
  const age = out ? (Date.now() - (out.at || 0)) : Infinity;
  // 节流 + 归属 token 短锁（首次冷启动无缓存也遵循锁防并发撞车；KV 锁为尽力节流，底层扫描已独立按块水位幂等防重）
  const shouldSyncBuild = !out || out.revVer !== 2 || age > 5 * 60e3 || (wantFresh && age > 15e3);
  if (shouldSyncBuild) {
    const locked = await kv.get("ptn:lock").catch(() => null);
    if (locked) {
      if (!out) return json({ error: "面板正在初始化计算中，请 5 秒后重试", refreshBusy: true }, 503);
      if (wantFresh) out.refreshBusy = true;
    } else {
      const lockTok = Date.now() + ":" + Math.random().toString(36).slice(2, 10);
      await kv.put("ptn:lock", lockTok, { expirationTtl: 60 }).catch(() => {});
      try {
        out = await runBuild(env, kv, ctx, wantFresh, out);
      } catch (e) {
        if (!out) return json({ error: "面板实时重算出错：" + String((e && e.message) || e).slice(0, 300) }, 500);
        out.refreshErr = String((e && e.message) || e).slice(0, 200);
        if (e && e.code === "CORE_BAL_TIMEOUT") out.refreshTimedOut = true;
      } finally {
        await releaseLockIfOwned(kv, lockTok);
      }
    }
  } else if (age > 60e3) {
    // 缓存 1~5 分钟：先秒开，同时加归属 token 短锁在后台静默刷新
    ctx.waitUntil((async () => {
      if (await kv.get("ptn:lock").catch(() => null)) return;
      const lockTok = Date.now() + ":" + Math.random().toString(36).slice(2, 10);
      await kv.put("ptn:lock", lockTok, { expirationTtl: 60 }).catch(() => {});
      try { await runBuild(env, kv, ctx, false, out); } catch (e) {} finally { await releaseLockIfOwned(kv, lockTok); }
    })());
  }
  let allocLogErr = false;
  const al = await kv.get("ptn:alloclog", "json").catch(() => { allocLogErr = true; return null; });
  out.alloclog = Array.isArray(al) ? al : []; // 💼 分配记录（站长点「我已分配」时记）
  if (allocLogErr) out.allocLogErr = true;
  out.today = out.today || bjDay();
  out.canWrite = canWrite(env, key);
  return json(out);
}

export async function onRequestPost(ctx) {
  const env = ctx.env, kv = env.TEAM_KV;
  let b = {}; try { b = await ctx.request.json(); } catch (e) {}
  if (!canWrite(env, b.key)) return json({ error: "只有站长口令能改" }, 403);
  // 💼 站长点「我已分配」（2026-11-08）：记一笔分配记录，并站内信通知四个分配地址 + 站长自己
  if (b.action === "allocDone") {
    // 按链上实际转账算：先重算一遍，取「上次通知之后」中转地址转给四个地址的 AiLGNS
    const r = await build(env, kv, ctx), log = (await kv.get("ptn:alloclog", "json")) || [], since = (log[0] && log[0].t) || 0;
    const r4 = (v) => Math.round(v * 1e4) / 1e4;
    const parts = (r.alloc || []).map((x) => { const s = ((x.got && x.got.txs) || []).filter((t) => t.t > since).reduce((a, t) => a + t.v, 0); return { n: x.n, p: x.p, a: x.a, ail: r4(s), amt: Math.round(s * (r.price || 0) * 100) / 100 }; });
    if (!parts.some((x) => x.ail > 0)) return json({ error: "链上还没看到中转地址转给这四个地址的新转账（上次通知之后）。转完等 1 分钟再点" }, 400);
    const now = Date.now(), d = bjDay(now), tail = r4(parts.reduce((t, x) => t + x.ail, 0)), total = Math.round(parts.reduce((t, x) => t + x.amt, 0) * 100) / 100;
    log.unshift({ t: now, day: d, total, ail: tail, parts });
    await kv.put("ptn:alloclog", JSON.stringify(log.slice(0, 60)));
    const day = Number(d.slice(5, 7)) + "月" + Number(d.slice(8, 10)) + "日";
    for (const x of parts) if (x.ail > 0) await pushInbox(kv, x.a, "sys", "💼 " + day + " 运营分配已到账\n你的部分：" + x.n + " " + x.p + "% = " + x.ail + " AiLGNS（≈ " + Math.round(x.amt) + " DAI；本次合计 " + tail + " AiLGNS），请查收钱包。", "#/scan/" + x.a).catch(() => {});
    await pushInbox(kv, OWNER, "sys", "💼 " + day + " 运营分配已通知，合计 " + tail + " AiLGNS（≈ " + Math.round(total) + " DAI）\n" + parts.map((x) => x.n + " " + x.p + "% = " + x.ail + " AiLGNS").join("\n"), "#/partner").catch(() => {});
    return json({ ok: true, log: log.slice(0, 60) });
  }
  if (b.cfg) {
    const tech = Math.max(0, Math.min(100, Math.round(Number(b.cfg.tech) || 0)));
    await kv.put("ptn:cfg", JSON.stringify({ tech, sales: 100 - tech }));
  }
  if (Array.isArray(b.plan)) await kv.put("ptn:plan", JSON.stringify(b.plan.slice(0, 12).map((x) => ({ t: String(x.t || x).slice(0, 80), done: !!x.done }))));
  await kv.delete("ptn:res2"); // 下次打开重算
  return json({ ok: true });
}
