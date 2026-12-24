// 📚 知识库热同步与管理 API（/api/kb）
// 1. 站长口令（FEEDBACK_KEY / BACKUP_KEY）：增删查 kb:extra（手工补充），查看/精确按唯一 ID 清理 D1 单一真源中的 learned / meetings / tutorials；
// 2. Mac mini RSA-SHA256 签名（x-growth-signature，复用 Growth Hub 公钥，5 分钟窗口 + D1 单行原子版本快照 CAS 防重放，strict fail-closed）：
//    meetings 与 tutorials 经单条 SQL UPDATE 原子共发布（零部分发布、零租约过期水位倒退、与后台删除共用 ver 乐观锁防并发丢失）。
import { kbExtraReset } from "../../lib/chatbot.js";
import { hasBackendPrivacyLeak, hasPromptInjection } from "../../lib/privacy-guard.js";
import { maskSensitivePiiText } from "../../lib/pii.js";
import { fnvHash64 } from "../../lib/kb-select.js";
import { ensureKbD1Schema, readActiveLearnedItems, readMediaSnapshots, deleteLearnedItem } from "../../lib/group-learner.js";

const GROWTH_HUB_PUBLIC = "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA7Tb2RGh5FxLsRqgrO49nUH38O656O/iT+fvg50+fZ4pNRKDpJVPsn+hAuf1z31IeE5xqhJJsAri/tH/s3SS/AaFg+JL6s8EoG0M6RuVBdd+8yzjwMfdS+VHO5JqPYAgkceXJS3JP1eujeGhWr2uFzxH3BWgrekDDAWE5A8pNoPkSwAFKrJbAYNk7CAzS6tVo+kdUujjGLeDGk+Q8C4bSeY7RsaWgwUsMRcLNKSVntcHr72d8GFYDuVsNlexiw5rVahO4ON58G9M5IQRVrOz3IQbC60q3XUtgMZTNzL/n5qtp00fMh4h4PDXFND72B9mudOb44eb0qa8rwB2IfX90/QIDAQAB";
const VALID_SCOPES = new Set(["extra", "learned", "meetings", "tutorials"]);
const MAX_PAYLOAD_BYTES = 256 * 1024;
const json = (o, s) => Response.json(o, { status: s || 200, headers: { "cache-control": "no-store" } });
const b64 = (s) => Uint8Array.from(atob(s), (x) => x.charCodeAt(0));

function parseScope(raw) {
  if (raw === null || raw === undefined || raw === "") return "extra";
  return typeof raw === "string" && VALID_SCOPES.has(raw) ? raw : null;
}

// 恒定长度循环的恒定时间比对（无提前返回、不混淆 NUL 与缺位；超长位置用相同哨兵，由长度异或负责区分不等长）
function timingSafeEq(a, b) {
  const s1 = String(a || ""), s2 = String(b || "");
  if (!s1 || !s2) return false;
  const maxLen = Math.max(s1.length, s2.length, 64);
  let diff = s1.length ^ s2.length;
  for (let i = 0; i < maxLen; i++) {
    const c1 = i < s1.length ? s1.charCodeAt(i) : 0x10000;
    const c2 = i < s2.length ? s2.charCodeAt(i) : 0x10000;
    diff |= c1 ^ c2;
  }
  return diff === 0;
}

const ok = (env, k) => !!k && (timingSafeEq(k, env.FEEDBACK_KEY) || timingSafeEq(k, env.BACKUP_KEY));

async function verifyGrowthSig(bytes, sig) {
  if (!sig || !bytes || !bytes.byteLength) return false;
  try {
    const alg = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
    const key = await crypto.subtle.importKey("spki", b64(GROWTH_HUB_PUBLIC), alg, false, ["verify"]);
    return await crypto.subtle.verify(alg, key, b64(sig), bytes);
  } catch (_) {
    return false;
  }
}

function sanitizeMediaItem(it, idx, baseMs, scope) {
  if (!it || typeof it !== "object" || Array.isArray(it)) return null;
  // 严格校验原始字段类型，杜绝对象/数组经 String() 变成 "[object Object]" 绕过长度校验覆盖有效快照
  if (typeof it.q !== "string" || typeof it.a !== "string") return null;
  const q = maskSensitivePiiText(it.q.replace(/\s+/g, " ").trim()).slice(0, 60);
  const a = maskSensitivePiiText(it.a.replace(/\*\*/g, "").replace(/\s+/g, " ").trim()).slice(0, 260);
  if (q.length < 4 || a.length < 8) return null;
  if (hasBackendPrivacyLeak(q + " " + a) || hasPromptInjection(q + " " + a)) return null;
  const rawDate = typeof it.date === "string" ? it.date : "";
  const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : "";
  const rawTitle = typeof it.title === "string" ? it.title : "";
  const title = maskSensitivePiiText(rawTitle.replace(/\s+/g, " ").trim()).slice(0, 60);
  const rawMid = typeof it.mid === "string" ? it.mid : (typeof it.id === "string" ? it.id : "");
  const mid = rawMid.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24);
  const tags = Array.isArray(it.tags)
    ? it.tags
      .filter((x) => typeof x === "string")
      .map((x) => x.trim().slice(0, 18))
      .filter((x) => x && !hasBackendPrivacyLeak(x) && !hasPromptInjection(x))
      .slice(0, 6)
    : [];
  const id = (scope === "meetings" ? "mt_" : "tt_") + fnvHash64(scope + ":" + mid + ":" + q.toLowerCase()).slice(0, 12);
  return { id, t: baseMs + idx, mid, date, title, q, a, tags };
}

function cleanMediaBatch(rawList, scope, limit, baseMs) {
  const cleaned = [];
  const seenQ = new Set();
  let filtered = 0;
  for (let i = 0; i < rawList.length; i++) {
    const c = sanitizeMediaItem(rawList[i], cleaned.length, baseMs, scope);
    if (!c) { filtered++; continue; }
    const qk = c.q.toLowerCase();
    if (seenQ.has(qk)) continue;
    seenQ.add(qk);
    cleaned.push(c);
    if (cleaned.length >= limit) break;
  }
  return { cleaned, filtered };
}

// 乐观锁 CAS 删除 meetings / tutorials（与 sync-media-kb 共用 kb_media_snapshots.ver，并发冲突自动重试最多 3 轮，绝不覆盖新同步内容）
async function deleteMediaItemCas(db, scope, { delId, delTs }) {
  await ensureKbD1Schema(db);
  for (let attempt = 0; attempt < 3; attempt++) {
    const snap = await readMediaSnapshots(db);
    const curList = scope === "meetings" ? snap.meetings : snap.tutorials;
    let nextList;
    if (delId) {
      nextList = curList.filter((x) => !(x && typeof x.id === "string" && x.id === delId));
    } else {
      const matches = curList.filter((x) => Number(x && x.t) === delTs);
      if (matches.length > 1) return { ok: false, status: 409, error: "存在多条同时间戳记录，请改用唯一 ID 删除" };
      nextList = curList.filter((x) => Number(x && x.t) !== delTs);
    }
    if (snap.ver === 0 && !curList.length) return { ok: true, list: [] };
    const col = scope === "meetings" ? "meetings_json" : "tutorials_json";
    const r = await db.prepare(
      `UPDATE kb_media_snapshots SET ${col} = ?, ver = ver + 1, updated_at = ? WHERE k = 'active' AND ver = ?`
    ).bind(JSON.stringify(nextList), Date.now(), snap.ver).run();
    if (r && r.meta && r.meta.changes > 0) return { ok: true, list: nextList };
  }
  return { ok: false, status: 409, error: "并发更新冲突，请重试" };
}

export async function onRequestGet(ctx) {
  const kv = ctx.env.TEAM_KV;
  const db = ctx.env.CNH_DB || null;
  const u = new URL(ctx.request.url);
  const k = ctx.request.headers.get("x-key") || u.searchParams.get("key") || "";
  if (!kv) return json({ error: "数据库没连上" }, 503);
  if (!ok(ctx.env, k)) return json({ error: "口令不对" }, 403);
  const scope = parseScope(u.searchParams.get("scope"));
  if (!scope) return json({ error: "无效分组" }, 400);

  let list = [];
  if (scope === "extra") {
    const raw = await kv.get("kb:extra", "json");
    list = Array.isArray(raw) ? raw : [];
  } else {
    if (!db) return json({ error: "数据库没连上" }, 503);
    if (scope === "learned") {
      list = await readActiveLearnedItems(db);
    } else {
      const snap = await readMediaSnapshots(db);
      list = scope === "meetings" ? snap.meetings : snap.tutorials;
    }
  }
  return json({ scope, list, max: scope === "meetings" ? 80 : scope === "learned" ? 60 : 40, len: 300 });
}

export async function onRequestPost(ctx) {
  const kv = ctx.env.TEAM_KV;
  const db = ctx.env.CNH_DB || null;
  if (!kv) return json({ error: "数据库没连上" }, 503);

  const cl = Number(ctx.request.headers.get("content-length") || 0);
  if (Number.isFinite(cl) && cl > MAX_PAYLOAD_BYTES) return json({ error: "payload too large" }, 413);

  const rawBytes = new Uint8Array(await ctx.request.arrayBuffer());
  if (rawBytes.byteLength > MAX_PAYLOAD_BYTES) return json({ error: "payload too large" }, 413);
  let b = null;
  try { b = JSON.parse(new TextDecoder().decode(rawBytes)); } catch (e) { return json({ error: "bad json" }, 400); }
  if (!b || typeof b !== "object" || Array.isArray(b)) return json({ error: "bad json" }, 400);

  // ── 通道 A：Mac mini RSA-SHA256 签名原子同步每日会议与视频教程（单条 D1 SQL CAS 共发布，零部分写入、零水位倒退） ──
  const gSig = ctx.request.headers.get("x-growth-signature") || "";
  if (gSig && b.action === "sync-media-kb") {
    const sigOk = await verifyGrowthSig(rawBytes, gSig);
    if (!sigOk) return json({ error: "invalid signature" }, 403);
    if (!db) return json({ error: "storage unavailable" }, 503);

    const stamp = String(b.updated || "");
    if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(stamp)) return json({ error: "bad updated stamp" }, 422);
    const ts = Date.parse(stamp.replace(" ", "T") + "+08:00");
    if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > 300000) return json({ error: "stale timestamp" }, 422);

    const baseMs = Date.now();
    const hasMeetingsField = Object.hasOwn(b, "meetings") && b.meetings !== undefined;
    const hasTutorialsField = Object.hasOwn(b, "tutorials") && b.tutorials !== undefined;
    if ((hasMeetingsField && !Array.isArray(b.meetings)) || (hasTutorialsField && !Array.isArray(b.tutorials))) {
      return json({ error: "invalid media array" }, 422);
    }
    const mRes = hasMeetingsField ? cleanMediaBatch(b.meetings, "meetings", 80, baseMs) : null;
    const tRes = hasTutorialsField ? cleanMediaBatch(b.tutorials, "tutorials", 40, baseMs + 1000) : null;
    // 仅当原始数组本身为空且 allowEmpty===true 时才允许主动清空；非空数组全部过滤无效时必须整体返回 422
    const writeM = hasMeetingsField && (mRes.cleaned.length > 0 || (b.allowEmpty === true && b.meetings.length === 0));
    const writeT = hasTutorialsField && (tRes.cleaned.length > 0 || (b.allowEmpty === true && b.tutorials.length === 0));
    // 严禁双分组部分发布：凡明确提交的分组必须全部通过非空校验（或显式 allowEmpty=true），任一分组未通过则整体返回 422 且不推进 last_ts
    if (
      (!hasMeetingsField && !hasTutorialsField) ||
      (hasMeetingsField && !writeM) ||
      (hasTutorialsField && !writeT)
    ) {
      return json({ error: "nothing valid to sync", filtered: { meetings: mRes ? mRes.filtered : 0, tutorials: tRes ? tRes.filtered : 0 } }, 422);
    }

    await ensureKbD1Schema(db);
    const now = Date.now();
    await db.prepare(
      "INSERT OR IGNORE INTO kb_media_snapshots (k, meetings_json, tutorials_json, last_ts, ver, updated_at) VALUES ('active', '[]', '[]', 0, 0, ?)"
    ).bind(now).run();

    // 单条 SQLite 原子 CAS：同时更新 meetings_json + tutorials_json + last_ts + ver（保证严格单调且零部分发布）
    const upd = await db.prepare(
      "UPDATE kb_media_snapshots SET " +
      "meetings_json = CASE WHEN ? = 1 THEN ? ELSE meetings_json END, " +
      "tutorials_json = CASE WHEN ? = 1 THEN ? ELSE tutorials_json END, " +
      "last_ts = ?, ver = ver + 1, updated_at = ? " +
      "WHERE k = 'active' AND last_ts < ?"
    ).bind(
      writeM ? 1 : 0, writeM ? JSON.stringify(mRes.cleaned) : "[]",
      writeT ? 1 : 0, writeT ? JSON.stringify(tRes.cleaned) : "[]",
      ts, now, ts
    ).run();

    if (!(upd && upd.meta && upd.meta.changes > 0)) {
      return json({ error: "replayed timestamp" }, 409);
    }

    kbExtraReset();
    return json({
      ok: true,
      updated: stamp,
      written: { meetings: writeM ? mRes.cleaned.length : undefined, tutorials: writeT ? tRes.cleaned.length : undefined },
      filtered: { meetings: mRes ? mRes.filtered : 0, tutorials: tRes ? tRes.filtered : 0 },
    });
  }

  // ── 通道 B：站长口令手工维护 ──
  const adminKey = ctx.request.headers.get("x-key") || (typeof b.key === "string" ? b.key : "");
  if (!ok(ctx.env, adminKey)) return json({ error: "口令不对" }, 403);
  const scope = parseScope(b.scope);
  if (!scope) return json({ error: "无效分组" }, 400);

  const delId = typeof b.delId === "string" ? b.delId.trim() : (typeof b.del === "string" && !/^\d+$/.test(b.del.trim()) ? b.del.trim() : "");
  const delTs = !delId && b.del ? Number(b.del) : 0;

  if (delId || delTs) {
    if (scope === "learned") {
      const dr = await deleteLearnedItem(ctx.env, { id: delId, t: delTs });
      if (!dr.ok) return json({ error: dr.error }, dr.status || 400);
      kbExtraReset();
      return json({ ok: true, scope, list: dr.list });
    }
    if (scope === "meetings" || scope === "tutorials") {
      if (!db) return json({ error: "数据库没连上" }, 503);
      const dm = await deleteMediaItemCas(db, scope, { delId, delTs });
      if (!dm.ok) return json({ error: dm.error }, dm.status || 409);
      kbExtraReset();
      return json({ ok: true, scope, list: dm.list });
    }
    // extra
    const curRaw = await kv.get("kb:extra", "json");
    if (curRaw !== null && !Array.isArray(curRaw)) return json({ error: "知识库数据结构异常" }, 500);
    let list = Array.isArray(curRaw) ? curRaw : [];
    if (delId) {
      list = list.filter((x) => !(x && typeof x.id === "string" && x.id === delId));
    } else {
      const matches = list.filter((x) => Number(x && x.t) === delTs);
      if (matches.length > 1) return json({ error: "存在多条同时间戳记录，请改用唯一 ID 删除" }, 409);
      list = list.filter((x) => Number(x && x.t) !== delTs);
    }
    await kv.put("kb:extra", JSON.stringify(list));
    kbExtraReset();
    return json({ ok: true, scope, list });
  }

  if (scope === "extra") {
    const curRaw = await kv.get("kb:extra", "json");
    if (curRaw !== null && !Array.isArray(curRaw)) return json({ error: "知识库数据结构异常" }, 500);
    const list = Array.isArray(curRaw) ? curRaw : [];
    const text = maskSensitivePiiText(String(b.add || "").replace(/\s+/g, " ").trim()).slice(0, 300);
    if (text.length < 4) return json({ error: "写得太短了，至少 4 个字" }, 400);
    if (hasBackendPrivacyLeak(text) || hasPromptInjection(text)) return json({ error: "包含敏感后台隐私或异常指令字段，禁止写入公开客服知识库" }, 400);
    if (list.some((x) => x && x.text === text)) return json({ error: "这一条已经有了" }, 400);
    if (list.length >= 40) return json({ error: "已经 40 条了，先删掉过时的再加" }, 400);
    const now = Date.now();
    const id = "ex_" + fnvHash64(now + ":" + text).slice(0, 12);
    list.unshift({ id, t: now, text });
    await kv.put("kb:extra", JSON.stringify(list));
    kbExtraReset();
    return json({ ok: true, scope, list });
  }

  return json({ error: "该分组仅支持查看或按唯一 ID 删除" }, 400);
}
