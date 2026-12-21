// 🤝 合伙人面板接口：GET ?key=<PARTNER_KEY 或 FEEDBACK_KEY> → 读 ops-watch 每 5 分钟算好的缓存 ptn:res2（2026-11-30 收入口径改了，从 ptn:res 换新钥匙）
// POST { key: FEEDBACK_KEY, cfg: { tech, sales } } 改分配比例；POST { key, plan: [ "..." ] } 改开发计划（只有站长口令能改，合伙人口令只能看）
import { build, transitOutgoingSince, isPartnerPrivateEntry, PARTNER_PRIVATE_ADDRS, weiToAil4 } from "../../lib/partner.js";
import { build as buildAdminStats } from "../../lib/adminstats.js";
import { pushInbox } from "../../lib/inbox.js";
const OWNER = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6"; // 谷歌社交账号钱包
const ALLOC_PENDING_KEY = "ptn:alloc:pending";
const bjDay = (t) => new Date((t || Date.now()) + 8 * 3600e3).toISOString().slice(0, 10);
const json = (o, s) => Response.json(o, { status: s || 200, headers: { "cache-control": "no-store" } });
async function sha256Hex(str) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(str || "")));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function eqSecret(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || !a || !b) return false;
  const te = new TextEncoder();
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest("SHA-256", te.encode(a)),
    crypto.subtle.digest("SHA-256", te.encode(b)),
  ]);
  const ua = new Uint8Array(ha), ub = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < ua.length; i++) diff |= ua[i] ^ ub[i];
  return diff === 0;
}
async function canRead(env, k) {
  if (!k) return false;
  return (await eqSecret(k, env.PARTNER_KEY)) || (await eqSecret(k, env.FEEDBACK_KEY)) || (await eqSecret(k, env.BACKUP_KEY));
}
async function canWrite(env, k) {
  if (!k) return false;
  return (await eqSecret(k, env.FEEDBACK_KEY)) || (await eqSecret(k, env.BACKUP_KEY));
}
const PARTNER_PRIV_PREFIX8 = [...PARTNER_PRIVATE_ADDRS].map((a) => a.slice(0, 8));
const PARTNER_PRIV_SHORT = [...PARTNER_PRIVATE_ADDRS].map((a) => a.slice(0, 6));
function textMentionsPrivatePartner(txt) {
  const s = String(txt || "").toLowerCase();
  if (!s) return false;
  if (/中转地址按比例拆|(?:运营费用|管理费用|技术费用)\s*\d+%|分账中转/.test(s)) return true;
  for (const a of PARTNER_PRIVATE_ADDRS) if (s.includes(a)) return true;
  for (const p of PARTNER_PRIV_PREFIX8) if (s.includes(p)) return true;
  for (const p of PARTNER_PRIV_SHORT) if (s.includes(p + "…") || s.includes(p + "...")) return true;
  return false;
}
// 合伙人只读视角严格白名单脱敏：显式挑选安全字段，绝不透传未知键，彻底隐藏个人比例、他人收益、分账中转地址/精确余额与个人钱包
function sanitizeForPartner(raw) {
  const src = raw || {};
  const sp = src.split || {};
  const tr = sp.transit || {};
  const safeRisks = Array.isArray(src.risks)
    ? src.risks
        .map((r) => {
          if (!r || typeof r !== "object") return null;
          if (textMentionsPrivatePartner(r.title) || textMentionsPrivatePartner(r.todo) || textMentionsPrivatePartner(r.who)) {
            return null;
          }
          if (/中转地址按比例拆|(?:运营费用|管理费用|技术费用)\s*\d+%/.test(String(r.why || ""))) {
            return { level: r.level, who: r.who, title: r.title, why: "当前收款钱包待分配余额可安排分账（具体比例与个人金额按隐私模式隐藏）", todo: r.todo };
          }
          if (textMentionsPrivatePartner(r.why)) {
            return null;
          }
          return { level: r.level, who: r.who, title: r.title, why: r.why, todo: r.todo };
        })
        .filter(Boolean)
    : [];
  const out = {
    revVer: src.revVer,
    at: src.at,
    today: src.today,
    flLag: src.flLag,
    flT: src.flT,
    price: src.price,
    pxNow: src.pxNow,
    cfg: null,
    alloc: [],
    split: {
      total: sp.total != null ? sp.total : 0,
      rawTotal: sp.rawTotal != null ? sp.rawTotal : (sp.total != null ? sp.total : 0),
      cnhPendingDai: sp.cnhPendingDai != null ? sp.cnhPendingDai : 0,
      cnhPendingAil: sp.cnhPendingAil != null ? sp.cnhPendingAil : 0,
      cnhPendingN: sp.cnhPendingN != null ? sp.cnhPendingN : 0,
      cnhPendingOk: sp.cnhPendingOk !== false,
      totalOk: sp.totalOk,
      parts: [],
      transit: {
        wait: tr.ail != null && Number(tr.ail) > 0.0001,
        ok: tr.ail != null,
      },
    },
    alloclog: (Array.isArray(src.alloclog) ? src.alloclog : []).map((x) => ({
      t: x && x.t,
      day: x && x.day,
    })),
    bal: src.bal,
    pool: src.pool,
    keeperAgeMin: src.keeperAgeMin,
    tk: src.tk,
    rows: src.rows,
    risks: safeRisks,
    traffic: src.traffic,
    cap: src.cap,
    addrs: (Array.isArray(src.addrs) ? src.addrs : []).filter((d) => !isPartnerPrivateEntry(d)),
    ddzLive: src.ddzLive,
    hkUse: src.hkUse,
    lpmTotal: src.lpmTotal,
    cnhLive: src.cnhLive,
    installs: src.installs,
    plan: src.plan,
    note: src.note,
    canWrite: false,
  };
  if (src.allocLogErr) out.allocLogErr = true;
  if (src.refreshErr) out.refreshErr = src.refreshErr;
  if (src.refreshTimedOut) out.refreshTimedOut = true;
  if (src.refreshBusy) out.refreshBusy = true;
  return out;
}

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

async function releaseLockIfOwned(kv, tok, keyName) {
  const k = keyName || "ptn:lock";
  try {
    const cur = await kv.get(k);
    if (cur === tok) await kv.delete(k);
  } catch (e) {}
}

export async function onRequestGet(ctx) {
  const env = ctx.env, kv = env.TEAM_KV, u = new URL(ctx.request.url), key = u.searchParams.get("key");
  if (u.searchParams.get("health")) {
    const [r, err] = kv ? await Promise.all([kv.get("ptn:res2", "json").catch(() => null), kv.get("ptn:err", "json").catch(() => null)]) : [null, null];
    const authed = await canRead(env, key);
    const baseHealth = { ok: !!r, at: r ? r.at : 0, ageSec: r && r.at ? Math.round((Date.now() - r.at) / 1000) : null, hasErr: !!err, errAt: err ? err.at : 0 };
    if (!authed) return json(baseHealth);
    const isOwnerHealth = await canWrite(env, key);
    const visibleAddrs = r && Array.isArray(r.addrs) ? (isOwnerHealth ? r.addrs : r.addrs.filter((d) => !isPartnerPrivateEntry(d))) : null;
    const visibleRisks = r ? (isOwnerHealth ? (Array.isArray(r.risks) ? r.risks.length : 0) : sanitizeForPartner(r).risks.length) : 0;
    return json({ ...baseHealth, errKind: err ? (err.kind || "error") : null, ...(isOwnerHealth ? { lastErr: err } : {}), risks: visibleRisks, traffic: r ? r.traffic : null, cap: r ? r.cap : null, addrs: visibleAddrs ? visibleAddrs.length : -1, addrsBad: visibleAddrs ? visibleAddrs.filter((d) => d.st !== "✅").length : -1, addrsBadKinds: visibleAddrs ? visibleAddrs.filter((d) => d.st !== "✅").map((d) => d.c + ":" + d.e + ":" + d.st.slice(0, 1)) : [] });
  }
  if (!(await canRead(env, key))) return json({ error: "口令不对" }, 403);
  if (!kv) return json({ error: "no kv" }, 503);
  const wantFresh = u.searchParams.get("fresh") === "1" || !!u.searchParams.get("rebuild");
  let out = await kv.get("ptn:res2", "json").catch(() => null);
  const age = out ? (Date.now() - (out.at || 0)) : Infinity;
  // 节流 + 归属 token 短锁（首次冷启动无缓存也遵循锁防并发撞车；KV 锁为尽力节流，底层扫描已独立按块水位幂等防重）
  const shouldSyncBuild = !out || out.revVer !== 3 || age > 5 * 60e3 || (wantFresh && age > 15e3);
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
  const isOwner = await canWrite(env, key);
  out.canWrite = isOwner;
  return json(isOwner ? out : sanitizeForPartner(out));
}

export async function onRequestPost(ctx) {
  const env = ctx.env, kv = env.TEAM_KV;
  let b = {}; try { b = await ctx.request.json(); } catch (e) {}
  if (!(await canWrite(env, b.key))) return json({ error: "只有站长口令能改" }, 403);
  if (!kv) return json({ error: "no kv" }, 503);
  // 💼 站长点「我已分配，通知他们」（2026-12-18 隐私重构 + 确定性幂等收件箱 + 独立待补发队列）：
  // 注：Cloudflare Pages Functions 当前仅绑定 TEAM_KV（无 Durable Object），因此除 KV 互斥短锁外，
  // 每个收款人站内信均使用基于 (地址 + 链上转账事件键) 生成的确定性 dedupId，在收件箱层实现严格幂等，
  // 即使极端并发穿透或日志落盘失败后重试，也绝不会向同一成员发送重复「已分配」通知。
  if (b.action === "allocDone") {
    const allocLockKey = "ptn:alloc:lock";
    let existingLock;
    try {
      existingLock = await kv.get(allocLockKey);
    } catch (e) {
      return json({ error: "通知服务锁状态读取失败，请稍后重试" }, 503);
    }
    if (existingLock) return json({ error: "分账通知正在处理中，请稍候片刻再试" }, 409);
    const lockTok = Date.now() + ":" + Math.random().toString(36).slice(2, 10);
    try {
      await kv.put(allocLockKey, lockTok, { expirationTtl: 60 });
    } catch (e) {
      return json({ error: "通知互斥锁写入失败，请稍后重试" }, 503);
    }
    try {
      let rawLog, rawPending;
      try {
        [rawLog, rawPending] = await Promise.all([
          kv.get("ptn:alloclog", "json"),
          kv.get(ALLOC_PENDING_KEY, "json"),
        ]);
      } catch (e) {
        return json({ error: "历史分配日志暂时读取失败，为防止重复通知请稍后重试" }, 503);
      }
      if (rawLog != null && !Array.isArray(rawLog)) {
        return json({ error: "历史分配日志格式异常，请核查后重试" }, 500);
      }
      if (rawPending != null && !Array.isArray(rawPending)) {
        return json({ error: "待补发队列格式异常，请核查后重试" }, 500);
      }
      const log = Array.isArray(rawLog) ? rawLog : [];
      const pendingSaved = Array.isArray(rawPending) ? rawPending : [];
      const seenKeys = new Set();
      let legacyFloorMs = 0;
      let oldestNewLogMs = Infinity;
      let newLogCount = 0;
      for (const item of log) {
        if (!item || typeof item !== "object") continue;
        const keys = Array.isArray(item.eventKeys) ? item.eventKeys : (Array.isArray(item.txHashes) ? item.txHashes : null);
        if (keys) {
          newLogCount++;
          const ht = Number(item.t) || 0;
          if (ht > 0 && ht < oldestNewLogMs) oldestNewLogMs = ht;
          for (const k of keys) {
            if (typeof k === "string" && k.trim()) seenKeys.add(k.trim().toLowerCase());
          }
        } else {
          const lt = Number(item.t) || 0;
          if (lt > legacyFloorMs) legacyFloorMs = lt;
        }
      }
      const now = Date.now();
      let thresholdMs = 0;
      const latestHasKeys = !!(log[0] && (Array.isArray(log[0].eventKeys) || Array.isArray(log[0].txHashes)));
      if (!log.length) {
        thresholdMs = Math.max(0, now - 86400e3); // 首次无日志时仅扫最近 24 小时，避免误发远古转账
      } else if (latestHasKeys) {
        // 新版日志按事件键精确防重：从上次通知前 24 小时起扫，同时绝不越过旧格式记录时间线；
        // 仅当 60 条保留窗口已全部为新版记录（无旧记录）时，才启用 oldestNewLogMs 防止滚出窗口的远古事件被重发
        const lastT = Number(log[0].t) || 0;
        const retentionFloor = (legacyFloorMs === 0 && newLogCount >= 60 && Number.isFinite(oldestNewLogMs)) ? oldestNewLogMs : 0;
        thresholdMs = Math.max(legacyFloorMs, retentionFloor, lastT - 86400e3);
      } else {
        // 兼容旧格式日志首次升级：严格大于上次通知时间，绝不重发旧转账
        thresholdMs = Number(log[0] && log[0].t) || 0;
      }

      let scan;
      try {
        scan = await transitOutgoingSince({ thresholdMs, seenKeys, deadline: Date.now() + 14000 });
      } catch (e) {
        return json({ error: String((e && e.message) || e || "链上查询失败，请稍后重试") }, 502);
      }
      // 按 topic1=TRANSIT 仅扫转出日志（彻底隔离外部粉尘转入）；若单次 5 轮 5000 笔纯站长转出仍截断，无条件 fail-closed
      if (scan.truncated) {
        return json({ error: "近期中转地址转出记录超过单次扫描上限（5000 条），为防漏通知已停止推进，请先核对账本后再试" }, 502);
      }

      // 合并独立持久化的待补发队列（不受 24 小时或 60 条日志滚动窗口限制）与本次链上扫描结果（按 eventKey 精确去重累计）
      const merged = new Map();
      const upsertEvents = (addr, evs) => {
        const a = String(addr || "").toLowerCase();
        if (!/^0x[0-9a-f]{40}$/.test(a)) return;
        for (const ev of evs || []) {
          if (!ev || typeof ev !== "object") continue;
          const k = String(ev.k || "").trim().toLowerCase();
          const txPart = k.split(":")[0];
          if (!k || seenKeys.has(k) || (txPart && seenKeys.has(txPart))) continue;
          let rec = merged.get(a);
          if (!rec) {
            rec = { a, evMap: new Map(), lastT: 0 };
            merged.set(a, rec);
          }
          if (!rec.evMap.has(k)) {
            const w = /^\d+$/.test(String(ev.w || "")) ? BigInt(ev.w) : 0n;
            const t = Number(ev.t) || 0;
            rec.evMap.set(k, { k, w, t });
            if (t > rec.lastT) rec.lastT = t;
          }
        }
      };
      for (const p of pendingSaved) {
        if (!p || typeof p !== "object") continue;
        if (Array.isArray(p.events)) {
          upsertEvents(p.a, p.events);
        } else if (Array.isArray(p.eventKeys) && p.eventKeys.length) {
          const pWei = /^\d+$/.test(String(p.wei || "")) ? p.wei : "0";
          const pT = Number(p.lastT) || 0;
          upsertEvents(p.a, p.eventKeys.map((k, idx) => ({ k, w: idx === 0 ? pWei : "0", t: pT })));
        }
      }
      for (const rec of scan.recipients) {
        upsertEvents(rec.a, rec.events);
      }
      const targets = [...merged.values()]
        .map((r) => {
          const evList = [...r.evMap.values()].sort((x, y) => x.k.localeCompare(y.k));
          const wei = evList.reduce((acc, ev) => acc + ev.w, 0n);
          return { a: r.a, wei, events: evList, eventKeys: evList.map((ev) => ev.k), lastT: r.lastT };
        })
        .sort((p, q) => q.lastT - p.lastT || p.a.localeCompare(q.a));

      if (!targets.length) {
        return json({ error: "链上还没看到中转地址转出的新 AiLGNS 分账记录（上次通知之后）。转完等约 1 分钟再点" }, 400);
      }

      const d = bjDay(now);
      const day = Number(d.slice(5, 7)) + "月" + Number(d.slice(8, 10)) + "日";
      const msg = "💼 " + day + " 运营分配已分配，请查收钱包。";
      const sent = [], failed = [];
      for (let i = 0; i < targets.length; i += 6) {
        const batchList = targets.slice(i, i + 6);
        await Promise.all(batchList.map(async (rec) => {
          try {
            const dedupId = "alloc:" + (await sha256Hex(rec.a + "|" + rec.eventKeys.join(","))).slice(0, 24);
            // 收件箱完整事件子集幂等：只要所有 eventKey 已存在于该收件箱历史 dk 中即跳过写入与推送
            const pushRes = await pushInbox(kv, rec.a, "sys", msg, "#/scan/" + rec.a, { id: dedupId, keys: rec.eventKeys });
            if (!pushRes || (!pushRes.ok && !pushRes.duplicate)) throw new Error("inbox skipped");
            sent.push(rec);
          } catch (e) {
            failed.push(rec);
          }
        }));
      }

      // 状态守恒与两阶段提交顺序（彻底防部分补发漂移与事件丢失）：
      // 1) 提交汇总日志前：先将「原待补发队列 ∪ 本轮失败事件」的并集持久化到 ALLOC_PENDING_KEY（不删原待补发项！）；
      //    若此步失败，严禁推进 ptn:alloclog，直接报错返回！
      // 2) 提交汇总日志 ptn:alloclog；若日志失败，原待补发队列 + 本轮失败均完整留存，重试时已送达者靠收件箱事件键幂等跳过、对账 100% 补齐！
      // 3) 仅在 ptn:alloclog 成功提交后，再把 ALLOC_PENDING_KEY 清理为仅剩本轮失败（或清空）。
      const serializeRecs = (list) => list.map((rec) => ({
        a: rec.a,
        events: rec.events.map((ev) => ({ k: ev.k, w: ev.w.toString(), t: ev.t })),
        lastT: rec.lastT,
      }));
      const failedPending = serializeRecs(failed);
      if (failedPending.length) {
        // 合并原待补发队列中尚未落盘汇总日志的所有事件 + 本轮失败事件
        const preMap = new Map();
        const mergePre = (addr, evs) => {
          const a = String(addr || "").toLowerCase();
          if (!/^0x[0-9a-f]{40}$/.test(a)) return;
          for (const ev of evs || []) {
            if (!ev || typeof ev !== "object") continue;
            const k = String(ev.k || "").trim().toLowerCase();
            if (!k || seenKeys.has(k)) continue;
            let r0 = preMap.get(a);
            if (!r0) { r0 = { a, evMap: new Map(), lastT: 0 }; preMap.set(a, r0); }
            if (!r0.evMap.has(k)) {
              const w = /^\d+$/.test(String(ev.w || "")) ? String(ev.w) : "0";
              const t = Number(ev.t) || 0;
              r0.evMap.set(k, { k, w, t });
              if (t > r0.lastT) r0.lastT = t;
            }
          }
        };
        for (const p of pendingSaved) {
          if (p && typeof p === "object" && Array.isArray(p.events)) mergePre(p.a, p.events);
        }
        for (const f of failedPending) mergePre(f.a, f.events);
        const preCommitPending = [...preMap.values()].map((r0) => ({
          a: r0.a,
          events: [...r0.evMap.values()].sort((x, y) => x.k.localeCompare(y.k)),
          lastT: r0.lastT,
        }));
        try {
          await kv.put(ALLOC_PENDING_KEY, JSON.stringify(preCommitPending));
        } catch (e) {
          return json({
            error: sent.length
              ? "已向 " + sent.length + " 个地址幂等发送通知，但 " + failedPending.length + " 个失败地址写入待补发队列失败；为防漏通知未推进日志，请稍后重试"
              : "站内信写入失败且待补发队列暂存失败，请稍后重试",
          }, 500);
        }
      }

      if (!sent.length) {
        return json({ error: "站内信写入失败，尚未记录通知，全部 " + failedPending.length + " 个地址已保存至待补发队列，请稍后重试" }, 502);
      }
      const sentWei = sent.reduce((acc, rec) => acc + rec.wei, 0n);
      const sentAil = weiToAil4(sentWei);
      const sentEventKeys = sent.flatMap((rec) => rec.eventKeys);
      const nextLog = [{ t: now, day: d, count: sent.length, ail: sentAil, eventKeys: sentEventKeys, privacy: 1 }].concat(log).slice(0, 60);
      try {
        await kv.put("ptn:alloclog", JSON.stringify(nextLog));
      } catch (e) {
        return json({ error: "已向 " + sent.length + " 个收款地址幂等写入站内信，但汇总日志写入失败；请稍后重试（原待补发队列已完整保留且收件箱已按事件键幂等防重）" }, 500);
      }
      // 汇总日志已成功提交：现在安全将待补发队列收敛为仅剩本轮失败项（或彻底清空）
      if (failedPending.length) {
        await kv.put(ALLOC_PENDING_KEY, JSON.stringify(failedPending)).catch(() => {});
      } else if (pendingSaved.length) {
        await kv.delete(ALLOC_PENDING_KEY).catch(() => {});
      }
      const ownerDedupId = "alloc-own:" + (await sha256Hex(sentEventKeys.slice().sort().join(","))).slice(0, 24);
      const ownerMsg = "💼 " + day + " 运营分配已通知完成（共通知 " + sent.length + " 个收款地址，已隐藏比例与金额）" +
        (scan.skippedContracts ? "；已自动跳过 " + scan.skippedContracts + " 个合约地址" : "") +
        (failed.length ? "；另有 " + failed.length + " 个地址发送失败，已存入待补发队列，可稍后重按补发。" : "。");
      await pushInbox(kv, OWNER, "sys", ownerMsg, "#/partner", { id: ownerDedupId, keys: sentEventKeys }).catch(() => {});
      // 后台持锁静默刷新 ptn:res2 缓存（锁读写任一失败均直接跳过，避免并发覆盖或误删旧缓存）
      if (ctx && typeof ctx.waitUntil === "function") {
        ctx.waitUntil((async () => {
          let curLock;
          try { curLock = await kv.get("ptn:lock"); } catch (e) { return; }
          if (curLock) return;
          const bTok = Date.now() + ":" + Math.random().toString(36).slice(2, 10);
          try { await kv.put("ptn:lock", bTok, { expirationTtl: 60 }); } catch (e) { return; }
          try {
            const prevOut = await kv.get("ptn:res2", "json").catch(() => null);
            await runBuild(env, kv, ctx, false, prevOut);
          } catch (e) {} finally {
            await releaseLockIfOwned(kv, bTok, "ptn:lock");
          }
        })());
      }
      return json({
        ok: true,
        notifiedCount: sent.length,
        failedCount: failed.length,
        skippedContracts: scan.skippedContracts || 0,
        log: nextLog,
      });
    } finally {
      await releaseLockIfOwned(kv, lockTok, allocLockKey);
    }
  }
  if (b.cfg) {
    const tech = Math.max(0, Math.min(100, Math.round(Number(b.cfg.tech) || 0)));
    await kv.put("ptn:cfg", JSON.stringify({ tech, sales: 100 - tech }));
  }
  if (Array.isArray(b.plan)) await kv.put("ptn:plan", JSON.stringify(b.plan.slice(0, 12).map((x) => ({ t: String(x.t || x).slice(0, 80), done: !!x.done }))));
  await kv.delete("ptn:res2"); // 下次打开重算
  return json({ ok: true });
}
