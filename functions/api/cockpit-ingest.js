// 🛰️ 新加坡主控看门狗与全量服务资产上报接口（/api/cockpit-ingest · L2 红蓝 6 核加固版）
// 安全与不变量：
//   1. 使用专属 COCKPIT_INGEST_SECRET 的 HMAC-SHA256 + 120s 时间窗 + D1 原子 Nonce 防重放；
//   2. 仅在完整采集 complete === true 时累计已认领资产缺失计数（允许合法空清单，杜绝部分截断误报下线）；
//   3. 反向体检 SQL 内直接过滤所有「未确认或 15 分钟静音已到期」的活动 P0，彻底消除旧卡遮蔽新卡缺陷！

import {
  isAllowedCockpitHost,
  verifyMachineHmac,
  consumeMachineNonce,
  jsonNoStore,
} from "../../lib/cockpit-auth.js";
import {
  getMetaMap,
  setMeta,
  reconcileDiscoveredAssets,
} from "../../lib/cockpit-db.js";
import { P0_ACK_MUTE_MS } from "../../lib/cockpit-core.js";

export async function onRequestPost({ request, env }) {
  if (!isAllowedCockpitHost(request)) {
    return jsonNoStore({ ok: false, error: "forbidden_host" }, 403);
  }
  if (!env || !env.COCKPIT_DB || !env.COCKPIT_INGEST_SECRET) {
    return jsonNoStore({ ok: false, error: "ingest_unconfigured" }, 503);
  }

  const bodyText = await request.text();
  if (bodyText.length > 128 * 1024) {
    return jsonNoStore({ ok: false, error: "payload_too_large" }, 413);
  }

  const db = env.COCKPIT_DB;
  const v = await verifyMachineHmac({
    method: "POST",
    pathname: new URL(request.url).pathname,
    tsHeader: request.headers.get("x-ck-ts"),
    nonceHeader: request.headers.get("x-ck-nonce"),
    sigHeader: request.headers.get("x-ck-sig"),
    bodyText,
    secret: env.COCKPIT_INGEST_SECRET,
  });
  if (!v.ok) {
    return jsonNoStore({ ok: false, error: v.reason }, 401);
  }

  const nc = await consumeMachineNonce(db, "ingest", v.nonce);
  if (!nc.ok) {
    return jsonNoStore({ ok: false, error: nc.reason }, 401);
  }

  let data;
  try {
    data = JSON.parse(bodyText);
  } catch (e) {
    return jsonNoStore({ ok: false, error: "invalid_json" }, 400);
  }

  const nowMs = Date.now();
  await setMeta(db, "sg_last_seen_at", String(nowMs), nowMs);

  const isComplete = data && data.complete === true;
  const rawUnits = Array.isArray(data && data.units) ? data.units.slice(0, 300) : [];
  const cleanItems = [];
  const VALID_STATES = new Set(["active", "inactive", "failed", "activating", "deactivating", "waiting", "running", "dead"]);
  for (const u of rawUnits) {
    if (!u || typeof u !== "object") continue;
    const name = String(u.name || "").trim();
    if (!/^[a-zA-Z0-9@._-]{1,64}\.(service|timer)$/.test(name)) continue;
    const st = String(u.state || "").trim().toLowerCase();
    cleanItems.push({
      native_id: name,
      kind: name.endsWith(".timer") ? 4 : 3,
      state: VALID_STATES.has(st) ? st : "unknown",
      age_s: Math.max(0, Math.min(86400 * 365, Math.floor(Number(u.age_s || 0)))),
    });
  }

  const recon = await reconcileDiscoveredAssets(db, "sg_systemd", cleanItems, isComplete, nowMs);

  // SQL 内直接过滤所有「未确认或 15 分钟静音已到期」的活动 P0，取最早创建时间（杜绝已确认旧卡遮蔽新卡！）
  const meta = await getMetaMap(db);
  const lastTickAt = Number((meta.last_tick_at && meta.last_tick_at.v) || 0);
  const muteExpireBefore = nowMs - P0_ACK_MUTE_MS;
  const p0Row = await db.prepare(
    "SELECT s.id, s.created_at FROM ck_step s LEFT JOIN ck_signal sg ON s.signal_id = sg.id " +
    "WHERE s.lane = 'p0' AND s.status NOT IN ('done','expired','superseded') " +
    "AND (sg.acked_episode IS NULL OR sg.acked_episode < s.episode OR sg.acked_at = 0 OR sg.acked_at <= ?) " +
    "ORDER BY s.created_at ASC LIMIT 1"
  ).bind(muteExpireBefore).first();

  const unackedP0AgeSec = p0Row
    ? Math.max(0, Math.round((nowMs - Number(p0Row.created_at || nowMs)) / 1000))
    : 0;

  return jsonNoStore({
    ok: true,
    serverNowMs: nowMs,
    lastTickAt,
    tickAgeSec: lastTickAt ? Math.max(0, Math.round((nowMs - lastTickAt) / 1000)) : -1,
    unackedP0AgeSec,
    reconcile: recon,
  }, 200);
}
