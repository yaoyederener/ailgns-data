// 🔔 作战台内部站内信与系统工单通知桥接接口（/api/cockpit-notify · L2 红蓝 6 核加固版）
// 核心加固：
//   1. HMAC 升级为 120s 时间窗 + D1 原子 Nonce（彻底消除同秒多通知 timestamp_replay 自锁！）；
//   2. 严格先投递成功再写 dedupeKey（若 OWNER 站内信或工单写入失败，返回 502 由 Worker 下轮安全重试）；
//   3. 复用与 feedback.js 同一套 CNH_DB 原子 tk_seq_alloc 自增分配器，彻底杜绝与客户工单撞号覆盖正文！

import { isAllowedCockpitHost, verifyMachineHmac, consumeMachineNonce, jsonNoStore } from "../../lib/cockpit-auth.js";
import { pushInbox, OWNER, OWNER_ALSO } from "../../lib/inbox.js";

async function allocAtomicTicketId(env, kv) {
  const db = env && env.CNH_DB ? env.CNH_DB : null;
  if (!db) return 0; // fail-closed：绝不在无原子分配器时裸改 KV tk:seq 撞客户工单号
  const kvCur = Number((await kv.get("tk:seq")) || "0") || 0;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const row = await db.prepare(
        "INSERT INTO tk_seq_alloc (k, val) VALUES ('seq', ?) " +
        "ON CONFLICT(k) DO UPDATE SET val = CASE WHEN tk_seq_alloc.val >= excluded.val THEN tk_seq_alloc.val + 1 ELSE excluded.val END " +
        "RETURNING val"
      ).bind(kvCur + 1).first();
      const id = Number(row && row.val);
      if (Number.isSafeInteger(id) && id > 0) {
        await kv.put("tk:seq", String(id)).catch(() => {});
        return id;
      }
    } catch (e) {
      // 如首次尚未建表，幂等建表后重试一次
      await db.prepare("CREATE TABLE IF NOT EXISTS tk_seq_alloc (k TEXT PRIMARY KEY, val INTEGER NOT NULL)").run().catch(() => {});
    }
  }
  return 0;
}

export async function onRequestPost({ request, env }) {
  if (!isAllowedCockpitHost(request)) {
    return jsonNoStore({ ok: false, error: "forbidden_host" }, 403);
  }
  const secret = env && env.COCKPIT_NOTIFY_SECRET ? String(env.COCKPIT_NOTIFY_SECRET) : "";
  const kv = env && (env.TEAM_KV || env.KV);
  const ckDb = env && env.COCKPIT_DB ? env.COCKPIT_DB : null;
  if (!secret || !kv || !ckDb) return jsonNoStore({ ok: false, error: "notify_unconfigured" }, 503);

  const bodyText = await request.text();
  if (bodyText.length > 16 * 1024) return jsonNoStore({ ok: false, error: "payload_too_large" }, 413);

  const v = await verifyMachineHmac({
    method: "POST",
    pathname: new URL(request.url).pathname,
    tsHeader: request.headers.get("x-ck-ts"),
    nonceHeader: request.headers.get("x-ck-nonce"),
    sigHeader: request.headers.get("x-ck-sig"),
    bodyText,
    secret,
  });
  if (!v.ok) return jsonNoStore({ ok: false, error: v.reason }, 401);

  const nc = await consumeMachineNonce(ckDb, "notify", v.nonce);
  if (!nc.ok) return jsonNoStore({ ok: false, error: nc.reason }, 401);

  let data;
  try {
    data = JSON.parse(bodyText);
  } catch (e) {
    return jsonNoStore({ ok: false, error: "invalid_json" }, 400);
  }

  const title = String(data.title || "🧭 作战台提醒").slice(0, 120);
  const body = String(data.body || "").slice(0, 800);
  const link = String(data.link || "#/admin").startsWith("#/") ? String(data.link) : "#/admin";
  const openTicket = !!data.openTicket;
  const dedupeKey = String(data.dedupeKey || "").slice(0, 96);

  const dk = dedupeKey ? "ck:ntf:" + dedupeKey : "";
  if (dk) {
    const prev = await kv.get(dk);
    if (prev) return jsonNoStore({ ok: true, deduped: true }, 200);
  }

  const msg = `${title}\n${body}`;
  // 1) 主接收人 OWNER 必须投递成功；失败直接返回 502（绝不写去重键，供 Worker 下轮重试！）
  try {
    await pushInbox(kv, OWNER, "sys", msg, link);
  } catch (e) {
    return jsonNoStore({ ok: false, error: "owner_inbox_failed" }, 502);
  }
  for (const addr of OWNER_ALSO) {
    await pushInbox(kv, addr, "sys", msg, link).catch(() => {});
  }

  // 2) 若需要开 0 级系统工单，通过与 feedback.js 共享的原子 D1 tk_seq_alloc 分配唯一编号
  let ticketId = 0;
  if (openTicket) {
    ticketId = await allocAtomicTicketId(env, kv);
    if (!ticketId) {
      return jsonNoStore({ ok: false, error: "ticket_seq_alloc_failed" }, 502);
    }
    try {
      await kv.put(
        "tk:" + ticketId,
        JSON.stringify({
          id: ticketId,
          a: "system",
          txt: msg,
          n: 0,
          t: Date.now(),
          st: "new",
          note: "",
          tri: { ok: true, lv: 0, cat: "资金", topic: "作战台P0", why: "作战台自动止血", dup: 0, ai: false },
        }),
        { expirationTtl: 180 * 86400 }
      );
      const list = ((await kv.get("tk:list", "json")) || []);
      if (!list.includes(ticketId)) list.push(ticketId);
      await kv.put("tk:list", JSON.stringify(list.slice(-1000)));
    } catch (e) {
      return jsonNoStore({ ok: false, error: "ticket_write_failed", ticketId }, 502);
    }
  }

  // 3) 仅在全部投递真正成功后才写入去重键
  if (dk) {
    await kv.put(dk, JSON.stringify({ at: Date.now(), ticketId }), { expirationTtl: 12 * 3600 }).catch(() => {});
  }

  return jsonNoStore({ ok: true, ticketId }, 200);
}
