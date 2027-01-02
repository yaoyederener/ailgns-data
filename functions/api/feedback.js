// 📮 客户问题反馈（工单）：客户在 #/feedback 提交「钱包地址 + 文字 + 截图」，站长在 #/feedback/admin 挨个处理
// POST 二进制 ?video=1&id=…&a=…  正文就是视频文件          → 给刚提交的工单附 1 个视频（站长 2026-11-17：客户录屏最能说明问题；最多 20MB，留 60 天）
// POST 二进制 ?video=1&id=…&a=…&i=<第几段>&n=<共几段>&size=<总字节>      → 分段上传视频（站长 2026-11-19「怎么方便客户怎么来」：苹果手机拍 10 秒就 20MB；
//      数据库单个值最多 25MB，所以每 8MB 存一段，总共最多 100MB，留 14 天）。老页面不带 i / n 的照旧走上面那条（一次传完，最多 20MB）
// GET  ?vid=<工单号>&key=…                                  → 站长后台看这个视频
// POST { a, txt, imgs: [dataURL…] }                 → 新工单（截图前端已压缩成 JPEG；最多 4 张）；DeBox 私信通知客服
// GET  ?mine=0x…                                    → 这个地址的工单进度（客户看：编号、时间、状态、回复，不含截图）
// GET  ?key=FEEDBACK_KEY&list=1[&st=new|doing|done]   → 工单列表（站长）
// GET  ?key=FEEDBACK_KEY&img=<id>:<n>                 → 一张截图
// POST { key, action: "set", id, st?, note? }       → 改状态 / 写回复（回复客户能在页面上看到）；st: "del" = 删除，只能删自己提交的（要签名，见 canDel）
// POST { key, action: "set", id, urg: 0 }           → 取消加急
// GET  ?urgok=1&a=0x…[&pa&pts&psig]                → 提交页问：这台设备能不能给工单「加急」（只给站长 / 产品优化员）
// GET  ?mine=0x…&tk=<编号>[&pa&pts&psig]           → 在这个地址自己的工单里按编号找（站长 2026-11-28）
// GET  ?key=…&tk=<编号>[&pa&pts&psig]              → 后台按编号找一张工单，很久以前、列表里翻不到的也能找到
// POST { action: "del", id, pa, pts, psig[, key][, undo: 1] } → 删除（放进回收站）/ 恢复自己提交的工单：只认提交这张工单的钱包签名，见 canDel
// POST { key, action: "ai_draft", sys, user, imgs? } → 云端全自动工单助手专用只读 AI 核查草稿（严格口令鉴权，不改任何数据）
// KV：tk:seq 编号；tk:list [id…]；tk:<id> 工单；tk:img:<id>:<n> 截图
import { sendDebox } from "../../lib/debox.js";
import { pushInbox, inboxText, AUTH_TTL, OWNER_ALSO } from "../../lib/inbox.js";
import { readOnlyCockpitKeyOk } from "../../lib/cockpit-auth.js";
import { recoverAddress } from "../../lib/evmsig.js";
import { triage, LV_NAME, hasObviousSecret, isSurvivalCriticalText } from "../../lib/triage.js";
import { SUPPORT_USER } from "../../lib/support.js";
import { reviewerOf } from "../../lib/reviewers.js";
import { clientIp } from "../../lib/clientip.js";
import { maskSensitivePiiText, maskTicketRecord } from "../../lib/pii.js";
import { resolveOpenAIModel, openaiHeaders, openaiUrl, isOpenAIReasoningModel, openaiReasoningEffort } from "../../lib/openai.js";
import { reserveOpenAiBudget, settleOpenAiBudget } from "../../lib/openai-budget.js";
import {
  eqSecret,
  adminKeyOk,
  readAdminKey,
  safeJsonBody,
  parsePositiveIntId,
  validateImageDataUrl,
  validateVideoMagic,
  normRateIp,
  isDummyAddress,
  looksLikeSecurityProbe,
  sha256Hex,
  randomHex,
  checkAtomicRateLimits,
  IMG_SERVE_HEADERS,
  VID_SERVE_HEADERS,
} from "../../lib/sec.js";
const OWNER = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6"; // 站长站内信（谷歌社交账号钱包）

// 后台口令（固定长度 SHA-256 常数时间校验）：FEEDBACK_KEY / BACKUP_KEY / TICKET_BOT_KEY
const keyOk = (env, k) => adminKeyOk(env, k, { allowBot: true });
const RTOK_RE = /^[0-9a-f]{32,128}$/i;
const clampLv = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n <= 3 ? n : 2;
};
const rtokHashOf = (addr, tok) => sha256Hex("fb:rt:" + addr + ":" + tok);
const rtokUpKey = (rtH) => "tk:up:rt:" + String(rtH || "").slice(0, 24);

// 优先通过 D1 单表原子自增分配唯一工单编号（防跨 PoP KV 并发撞号）；绑定了 CNH_DB 时遇异常重试一次后 fail-closed 返回 0（不回退滞后 KV 撞号）
let tkSeqSchemaReady = false;
async function nextTicketId(env, kv) {
  const kvCur = Number((await kv.get("tk:seq")) || "0") || 0;
  const db = env && env.CNH_DB ? env.CNH_DB : null;
  if (db) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        if (!tkSeqSchemaReady) {
          await db.prepare("CREATE TABLE IF NOT EXISTS tk_seq_alloc (k TEXT PRIMARY KEY, val INTEGER NOT NULL)").run();
          tkSeqSchemaReady = true;
        }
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
        tkSeqSchemaReady = false;
      }
    }
    return 0;
  }
  const id = kvCur + 1;
  await kv.put("tk:seq", String(id));
  return id;
}

const json = (o, s) => Response.json(o, { status: s || 200, headers: { "cache-control": "no-store" } });

// 后台工单列表双层版本号缓存（tk:seq + tk:mut）：空闲轮询仅读 2 个 KV 键，有新增或变更立即击穿刷新
let tkMem = null;
let tkSaltPromise = null;
let tkMutWriteAt = 0;
function tkCacheSalt(env) {
  if (!tkSaltPromise) {
    const seed = String((env && (env.FEEDBACK_KEY || env.BACKUP_KEY || env.TICKET_BOT_KEY)) || "tk-fallback");
    tkSaltPromise = sha256Hex("tkc:v1:" + seed).then((h) => h.slice(0, 20));
  }
  return tkSaltPromise;
}
async function bumpTkMut(kv, waitSafe) {
  tkMem = null;
  const now = Date.now();
  if (waitSafe && tkMutWriteAt && now - tkMutWriteAt < 1100) {
    await new Promise((r) => setTimeout(r, 1150 - (now - tkMutWriteAt)));
  }
  tkMutWriteAt = Date.now();
  try {
    await kv.put("tk:mut", String(tkMutWriteAt));
  } catch (e) {
    if (waitSafe) {
      await new Promise((r) => setTimeout(r, 1150));
      tkMutWriteAt = Date.now();
      await kv.put("tk:mut", String(tkMutWriteAt)).catch(() => {});
    }
  }
}
async function loadAdminTickets(ctx, kv) {
  const [seqRaw, mutRaw] = await Promise.all([kv.get("tk:seq"), kv.get("tk:mut")]);
  const ver = String(seqRaw || "0") + "_" + String(mutRaw || "0");
  const now = Date.now();
  if (tkMem && tkMem.ver === ver && now - tkMem.at < 180000) return tkMem.snap;
  let cache = null, ck = null;
  if (typeof caches !== "undefined" && typeof caches.open === "function") {
    try {
      cache = await caches.open("ailgns-adm-tk");
      const salt = await tkCacheSalt(ctx.env);
      ck = new Request("https://ailgns.dev/__tk_adm_v1/" + salt + "/" + encodeURIComponent(ver));
      const hit = await cache.match(ck);
      if (hit) {
        const snap = await hit.json();
        if (snap && Array.isArray(snap.ids) && Array.isArray(snap.ts)) {
          tkMem = { ver, at: now, snap };
          return snap;
        }
      }
    } catch (e) {}
  }
  const ids = ((await kv.get("tk:list", "json")) || []).slice(-300).reverse();
  const ts = (await Promise.all(ids.map((id) => kv.get("tk:" + id, "json")))).filter(Boolean).map(maskTicketRecord);
  const snap = { ids, ts };
  tkMem = { ver, at: now, snap };
  if (cache && ck) {
    try {
      ctx.waitUntil(
        cache.put(ck, new Response(JSON.stringify(snap), {
          headers: { "content-type": "application/json", "cache-control": "public, max-age=180" },
        })).catch(() => {})
      );
    } catch (e) {}
  }
  return snap;
}
const isAddr = (a) => /^0x[0-9a-f]{40}$/.test(a || "");
/* 🔓 私密工单锁定已取消（站长 2026-12-09：全部放权给自动化/后台处理；产品体验官仍保留星标置顶与优先采纳，不再锁在站长钱包签名下） */
const BOSS = [OWNER].concat(OWNER_ALSO);
const isPriv = () => false;
function signer(a, ts, sig) {
  a = String(a || "").toLowerCase(); ts = Number(ts);
  if (!isAddr(a) || !ts || !sig) return "";
  const now = Date.now();
  if (ts > now + 5 * 60e3 || now - ts > AUTH_TTL) return "";
  try { return recoverAddress(inboxText(a, ts), String(sig)) === a ? a : ""; } catch (e) { return ""; }
}
const signerOf = (p) => signer(p.get("pa"), p.get("pts"), p.get("psig"));
/* 🚨 加急（站长 2026-11-27，工单 #504）：提交工单时可以勾「加急」，后台排到最上面、马上私信通知。
   只给站长和产品优化员用（站长定的：普通客户看不到这个开关，免得人人都勾、加急就不灵了）。
   怎么认人：和私密工单一样，用「收件箱登录」的钱包签名（pa / pts / psig）；签名的钱包是站长或产品优化员才算，工单上填的地址可以是别人的（站长替客户提单）。 */
const canUrg = (a) => !!a && (BOSS.includes(a) || !!reviewerOf(a));
/* 🗑 删除只能删自己提交的（站长 2026-11-28：「去掉删除别的工单的功能……只让产品体验官快速识别自己的工单并删除自己的工单，无法删除别人的工单」，
   站长自己也一样：别人的工单只能标「无效」）。认人靠签名：签名的钱包 = 工单上填的地址，才算「自己的」。
   在哪删：工单后台（拿口令的人，删自己提交的）；「我的反馈进度」（没有口令，只给站长 / 产品优化员；普通客户那里不显示删除） */
const canDel = (me, t, viaKey) => !!me && !!t && me === t.a && !t.nosig && (viaKey || canUrg(me)); // nosig：填的是站长 / 产品优化员的地址、提交时却没有这个钱包的签名（可能是别人冒填的）——不算本人提交的，不能删
// 站长 2026-11-27：「后台工单加一个删除功能」（2026-11-28 起只能删自己提交的，见 canDel）→ 删除 = 放进回收站（状态 del）：后台各栏、客户自己的「我的反馈进度」都不再显示，
// 但东西还在，回收站里能恢复（恢复时回到删除前的状态 st0，不会再给客户发一遍通知）。和其它工单一样 180 天后自动清掉。不做「永久删除」：删错了找不回来。
const ST = { new: "待处理", doing: "处理中", done: "已解决", skip: "无效", del: "回收站" };
const cmpTicket = (x, y) => ((y.urg ? 1 : 0) - (x.urg ? 1 : 0)) || ((y.vip && !y.nosig ? 1 : 0) - (x.vip && !x.nosig ? 1 : 0)) || ((y.src === "inbox" ? 1 : 0) - (x.src === "inbox" ? 1 : 0)) || ((x.tri ? x.tri.lv : 2) - (y.tri ? y.tri.lv : 2)) || (y.t - x.t);
const pub = (t) => ({ id: t.id, t: t.t, up: t.up || 0, st: t.st === "skip" ? "done" : t.st, txt: maskSensitivePiiText(t.txt || "").slice(0, 200), note: maskSensitivePiiText(t.note || ""), bot: maskSensitivePiiText(t.bot || ""), n: t.n, rn: t.rn || 0, urg: t.urg ? 1 : 0, nosig: t.nosig ? 1 : 0 });
// 分诊一张工单：写 tri / bot / st；同主题 7 天内多人反复问 → 升到 1 级记录 dup；2026-12-18 站长定：常规问题交由云端工单助手秒结单，仅 0 级生死存亡/凭据泄露才推人工告警（且敏感原文强制脱敏）
async function runTriage(ctx, kv, t, rawInputTxt) {
  const rawTxt = String(rawInputTxt !== undefined ? rawInputTxt : (t.txt || ""));
  const secLeak = hasObviousSecret(rawTxt);
  const inbParts = rawTxt.split(/\n\s*——\s*回复的是[:：]/);
  const scanHead = (t.src === "inbox" && inbParts.length > 1) ? inbParts.slice(0, -1).join("\n—— 回复的是：") : rawTxt;
  const survHit = isSurvivalCriticalText(scanHead);
  const safeSnip = (n) => secLeak
    ? "[疑似含敏感凭据已隐藏，请赴后台核查]"
    : (maskSensitivePiiText(rawTxt)
      .replace(/(?<![0-9a-fA-F])(?:0x)?[0-9a-fA-F]{64,}(?![0-9a-fA-F])/g, "<REDACTED_HEX64>")
      .replace(/(?<![0-9a-fA-F])(?:0x)?[0-9a-fA-F](?:[\s\-_.:/]{0,3}[0-9a-fA-F]){63,}/g, "<REDACTED_HEX64>")
      .slice(0, n) || "（只有截图）");
  if (t.src === "inbox") { // 💬 客户在站内信里「回复站长」：常规回复由云端工单助手秒级核查结单；仅生死存亡或明文凭据泄露才推站长收件箱
    const fresh = (await kv.get("tk:" + t.id, "json")) || t;
    fresh.tri = { ok: true, lv: (secLeak || survHit) ? 0 : 2, cat: (secLeak || survHit) ? "资金安全" : "reply", topic: (secLeak || survHit) ? "🚨 高危站内信" : "💬 回复站内信", why: (secLeak || survHit) ? "命中生死存亡/凭据泄露红线" : "客户回复站内信，由云端工单助手秒处理", dup: 0 };
    await kv.put("tk:" + fresh.id, JSON.stringify(fresh), { expirationTtl: 180 * 86400 });
    await bumpTkMut(kv, true);
    if (secLeak || survHit) {
      await pushInbox(kv, OWNER, "ticket", "🚨 高危站内信回复 #" + fresh.id + "\n" + safeSnip(300), "#/feedback/admin/" + fresh.id).catch(() => {});
    }
    return fresh;
  }
  if (t.vip) { // ⭐ 产品优化员反馈：常规建议由云端工单助手秒回复并归档；仅冒填/凭据泄露/生死存亡级才推站长收件箱
    const fresh = (await kv.get("tk:" + t.id, "json")) || t;
    fresh.tri = { ok: true, lv: (secLeak || survHit) ? 0 : 2, cat: (secLeak || survHit) ? "资金安全" : "review", topic: "⭐ " + fresh.vip + "反馈", why: fresh.nosig ? "没有本人签名，可能是冒填，请核对" : ((secLeak || survHit) ? "命中生死存亡/凭据泄露红线" : "由云端工单助手秒回复并归档"), dup: 0 };
    await kv.put("tk:" + fresh.id, JSON.stringify(fresh), { expirationTtl: 180 * 86400 });
    await bumpTkMut(kv, true);
    if (fresh.nosig || secLeak || survHit) {
      const head = fresh.nosig ? "⚠️ 没有本人签名（可能是冒填）· " + fresh.vip + "地址的新反馈 #" + fresh.id + "，请到后台核对" // 冒填的不带正文：免得冒填的话术、链接直接出现在站长手机上
        : "🚨 生死存亡/高危 · ⭐ " + fresh.vip + "反馈 #" + fresh.id + "\n" + safeSnip(200);
      await pushInbox(kv, OWNER, "ticket", head, "#/feedback/admin/" + fresh.id).catch(() => {});
    }
    return fresh;
  }
  const tri = await triage(ctx.env, maskSensitivePiiText(t.txt), t.n, ctx.request.headers.get("cf-ipcountry") || "", (p) => ctx.waitUntil(p));
  if (tri.topic && tri.ai !== false) { // 分诊没成的（主题都是「未分类」）不算「同一问题」——以前会把每张都标成「已有 40 位客户反馈」、顶到最高级（2026-11-22 修）

    const ids = ((await kv.get("tk:list", "json")) || []).slice(-100).filter((x) => x !== t.id);
    const others = (await Promise.all(ids.map((id) => kv.get("tk:" + id, "json")))).filter((x) => x && x.tri && x.tri.topic === tri.topic && x.a !== t.a && Date.now() - x.t < 7 * 86400e3);
    if (others.length >= 1 && tri.ok && tri.lv > 1) { tri.lv = 1; tri.dup = others.length + 1; tri.why = "同一问题已有 " + (others.length + 1) + " 位客户反馈：" + tri.why; }
    else if (others.length) tri.dup = others.length + 1;
  }
  if (t.urg) { tri.ok = true; delete tri.reply; } // 🚨 加急的：AI 不许判无效、不自动答复，交云端助手优先核查
  // 写回前重读最新工单快照，仅合并分诊字段，避免覆盖并发完成的视频上传或客服修改
  const fresh = (await kv.get("tk:" + t.id, "json")) || t;
  fresh.tri = { ok: tri.ok, lv: clampLv(tri.lv), cat: tri.cat, topic: tri.topic, why: tri.why, dup: tri.dup || 0, ai: tri.ai, ...(tri.err ? { err: tri.err } : {}) };
  if (!tri.ok && fresh.st === "new") fresh.st = "skip";
  if (tri.ok && fresh.tri.lv === 3 && tri.reply && !fresh.note) fresh.bot = tri.reply;
  await kv.put("tk:" + fresh.id, JSON.stringify(fresh), { expirationTtl: 180 * 86400 });
  await bumpTkMut(kv, true);
  // 极严人工推送门禁：仅 0 级生死存亡/凭据泄露（绝不因常规 lv=1 或普通加急打扰人工）；若含疑似明文私钥/助记词强制脱敏不外发 DeBox
  if (tri.ok && fresh.tri.lv === 0) {
    const msg = LV_NAME[0] + " 工单 #" + fresh.id + (tri.dup ? "（" + tri.dup + " 人反馈同一问题）" : "") + "\n主题：" + tri.topic + "\n钱包：" + fresh.a + "\n内容：" + safeSnip(300) + "\n\n处理 👉 https://ailgns.dev/#/feedback/admin/" + fresh.id;
    await sendDebox(ctx.env, SUPPORT_USER, msg, "private").catch(() => {});
  }
  return fresh;
}

export async function onRequestGet(ctx) {
  const kv = ctx.env.TEAM_KV, u = new URL(ctx.request.url);
  if (!kv) return new Response("no kv", { status: 503 });
  const reqKey = readAdminKey(ctx.request);
  const reqRtok = String(ctx.request.headers.get("x-rtok") || u.searchParams.get("rt") || "").trim();
  const mine = (u.searchParams.get("mine") || "").toLowerCase();
  // 客服回复里的图 & 客户自己当初提交的截图：严格单据级防越权（本人签名 / 后台口令看全地址；仅持 rtok 严限本人当次提交且 rtH 匹配的工单，彻底阻断冒名提单读取他人工单）
  const mimg = u.searchParams.get("mimg"), rimg = u.searchParams.get("rimg") || mimg, ra = (u.searchParams.get("a") || "").toLowerCase();
  if (rimg && isAddr(ra)) {
    const m0 = rimg.match(/^(\d{1,9}):([0-3])$/); if (!m0) return new Response("bad", { status: 400 });
    const signed = signerOf(u.searchParams) === ra;
    const isAdm = !signed && await keyOk(ctx.env, reqKey);
    const rtHash = (!signed && !isAdm && RTOK_RE.test(reqRtok)) ? await rtokHashOf(ra, reqRtok) : "";
    if (!signed && !isAdm && !rtHash) return new Response("forbidden", { status: 403, headers: { "cache-control": "no-store" } });
    const t0 = await kv.get("tk:" + m0[1], "json");
    if (!t0 || t0.a !== ra) return new Response("not found", { status: 404 });
    if (!signed && !isAdm) {
      if (isPriv(t0) || t0.st === "del" || !t0.rtH || !(await eqSecret(rtHash, t0.rtH))) {
        return new Response("forbidden", { status: 403, headers: { "cache-control": "no-store" } });
      }
      const ids0 = (await kv.get("tk:a:" + ra, "json")) || [];
      if (!ids0.slice(-20).map(Number).includes(Number(m0[1]))) return new Response("not found", { status: 404 });
    }
    const d = await kv.get("tk:img:" + m0[1] + ":" + (mimg ? "" : "r") + m0[2]);
    const v = d ? validateImageDataUrl(d, { maxLen: 2e6, minBytes: 32 }) : { ok: false };
    if (!v.ok) return new Response("not found", { status: 404, headers: { "cache-control": "no-store" } });
    return new Response(v.bytes, { headers: Object.assign({ "content-type": v.mime, "cache-control": "private, max-age=300" }, IMG_SERVE_HEADERS) });
  }
  if (isAddr(mine)) {
    const signed = signerOf(u.searchParams) === mine;
    const isAdm = !signed && await keyOk(ctx.env, reqKey);
    const rtHash = (!signed && !isAdm && RTOK_RE.test(reqRtok)) ? await rtokHashOf(mine, reqRtok) : "";
    const rtOwns = async (t) => Boolean(rtHash && t && t.a === mine && t.st !== "del" && !isPriv(t) && typeof t.rtH === "string" && (await eqSecret(rtHash, t.rtH)));
    if (u.searchParams.get("peek")) {
      if (!signed && !isAdm) {
        if (!rtHash) return json({ up: 0, lock: 1 });
        const rv = await kv.get(rtokUpKey(rtHash));
        return json({ up: Number(rv) || 0 });
      }
      const v = await kv.get("tk:up:" + mine);
      if (v !== null) return json({ up: Number(v) || 0 });
      const ids = (await kv.get("tk:a:" + mine, "json")) || [];
      const ts = ids.length ? (await Promise.all(ids.slice(-20).map((id) => kv.get("tk:" + id, "json")))).filter((t) => t && t.a === mine && t.st !== "del" && t.note) : [];
      const up = ts.reduce((m, t) => Math.max(m, t.up || 0), 0);
      ctx.waitUntil(kv.put("tk:up:" + mine, String(up), { expirationTtl: 180 * 86400 }).catch(() => {}));
      return json({ up });
    }
    const del = canDel(signerOf(u.searchParams), { a: mine }, false) ? 1 : 0;
    const q = parsePositiveIntId(u.searchParams.get("tk"));
    if (!signed && !isAdm && !rtHash) {
      if (q) return json({ list: [], lock: 1, none: 1, del: 0, sign: 1 });
      return json({ list: [], lock: 1, del: 0 });
    }
    if (q) {
      if (!signed && !isAdm) {
        const ids0 = (await kv.get("tk:a:" + mine, "json")) || [];
        if (!ids0.slice(-20).map(Number).includes(q)) return json({ list: [], none: 1, del, sign: 1 });
      }
      const t = await kv.get("tk:" + q, "json");
      if (!t || t.a !== mine || (t.st === "del" && !del && !isAdm)) return json({ list: [], none: 1, del, sign: signed ? 0 : 1 });
      if (!signed && !isAdm && !(await rtOwns(t))) return json({ list: [], lock: 1, none: 1, del: 0, sign: 1 });
      return json({ list: [pub(t)], del });
    }
    const ids = (await kv.get("tk:a:" + mine, "json")) || [];
    const rawTs = (await Promise.all(ids.slice(-20).map((id) => kv.get("tk:" + id, "json")))).filter((t) => t && t.a === mine && t.st !== "del").reverse();
    if (signed || isAdm) return json({ list: rawTs.map(pub), del });
    const owned = [];
    for (const t of rawTs) {
      if (await rtOwns(t)) owned.push(t);
    }
    if (!owned.length) return json({ list: [], lock: 1, del: 0 });
    return json({ list: owned.map(pub), del: 0, partial: rawTs.length > owned.length ? 1 : 0 });
  }
  // 后台铃铛与总控台待处理计数：严格要求后台口令、作战台只读密钥或站长钱包签名，且保持纯只读（严禁 GET 触发付费 AI 分诊）
  if (u.searchParams.get("pending")) {
    const seeAll = BOSS.includes(signerOf(u.searchParams)) || (await keyOk(ctx.env, reqKey)) || (await readOnlyCockpitKeyOk(ctx.request, ctx.env));
    if (!seeAll) return json({ error: "口令不对" }, 403);
    const snap = await loadAdminTickets(ctx, kv);
    const ids = snap.ids.slice(0, 100);
    const idSet = new Set(ids);
    const ts = snap.ts.filter((t) => t && idSet.has(t.id));
    const open = ts.filter((t) => t.st === "new" || t.st === "doing"), lv = [0, 0, 0, 0];
    open.forEach((t) => { lv[clampLv(t.tri ? t.tri.lv : 2)]++; });
    const top = open.slice().sort(cmpTicket)[0];
    const openIds = open.filter((t) => t.st === "new" || t.urg).map((t) => Number(t.id)).filter((x) => Number.isSafeInteger(x) && x > 0).sort((a, b) => a - b);
    const allOpenIds = open.map((t) => Number(t.id)).filter((x) => Number.isSafeInteger(x) && x > 0).sort((a, b) => a - b);
    const openTruncated = ids.length >= 100 && allOpenIds.length >= 100;
    return json({ n: open.filter((t) => t.st === "new").length, doing: open.filter((t) => t.st === "doing").length, lv, urg: open.filter((t) => t.urg).length, openIds, allOpenIds, openTruncated, top: top ? { id: top.id, st: top.st, lv: clampLv(top.tri ? top.tri.lv : 2), topic: top.tri ? top.tri.topic : "", dup: top.tri ? top.tri.dup : 0, urg: top.urg ? 1 : 0 } : null, latest: open.length ? Math.max(...open.map((t) => t.t || 0)) : 0, scope: ids.length }, 200);
  }
  // 🚨 提交页问「能不能加急」：can = 签名者具加急权；sign/priv = 填的是站长或体验官地址但尚未签名（前端提示签名以标记本人）
  if (u.searchParams.get("urgok")) {
    const can = canUrg(signerOf(u.searchParams));
    const pa0 = canUrg(String(u.searchParams.get("a") || "").toLowerCase());
    return json({ can: can ? 1 : 0, sign: !can && pa0 ? 1 : 0, priv: pa0 ? 1 : 0 });
  }
  if (!(await keyOk(ctx.env, reqKey))) return json({ error: "口令不对" }, 403);
  const me = signerOf(u.searchParams), boss = true;
  const vid = u.searchParams.get("vid");
  if (vid) {
    const vidId = parsePositiveIntId(vid);
    if (!vidId) return new Response("bad", { status: 400 });
    const vt = await kv.get("tk:" + vidId, "json");
    if (isPriv(vt) && !boss && vt.a !== me) return new Response("not found", { status: 404 });
    if (vt && vt.vn) return videoParts(ctx, kv, vt.id, vt);
    const r = await kv.getWithMetadata("tk:vid:" + vidId, "arrayBuffer");
    if (!r || !r.value) return new Response("视频没找到（可能已过期：视频只留 14 天，11-19 之前传的留 60 天）", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
    const rawMime = (r.metadata && r.metadata.type) || "video/mp4";
    const safeMime = VID_OK.test(rawMime) ? rawMime : "video/mp4";
    return new Response(r.value, { headers: Object.assign({ "content-type": safeMime, "cache-control": "private, max-age=300" }, VID_SERVE_HEADERS) });
  }
  const img = u.searchParams.get("img");
  if (img) {
    const im = /^(\d{1,9}):(r?[0-3])$/.exec(img);
    if (!im) return new Response("bad", { status: 400 });
    if (!boss) { const it = await kv.get("tk:" + im[1], "json"); if (isPriv(it) && it.a !== me) return new Response("not found", { status: 404 }); }
    const d = await kv.get("tk:img:" + im[1] + ":" + im[2]);
    if (!d) return new Response("not found", { status: 404 });
    const v = validateImageDataUrl(d, { maxLen: 2e6, minBytes: 32 });
    if (!v.ok) return new Response("invalid image", { status: 404, headers: { "cache-control": "no-store" } });
    return new Response(v.bytes, { headers: Object.assign({ "content-type": v.mime, "cache-control": "private, max-age=300" }, IMG_SERVE_HEADERS) });
  }
  // 🔎 按编号找（站长 2026-11-28）
  const q = parsePositiveIntId(u.searchParams.get("tk"));
  if (q) {
    const t = await kv.get("tk:" + q, "json");
    if (!t || (isPriv(t) && !boss && t.a !== me)) return json({ none: 1, seq: Number(await kv.get("tk:seq")) || 0, boss, me });
    return json({ t: maskTicketRecord(t), boss, me });
  }
  const st = u.searchParams.get("st") || "";
  const snap = await loadAdminTickets(ctx, kv);
  let ts = snap.ts.filter((t) => t && (boss || !isPriv(t) || t.a === me)); // 🔒 私密工单只给站长钱包，和发单人自己
  const cnt = { new: 0, doing: 0, done: 0, skip: 0, del: 0 };
  ts.forEach((t) => { cnt[t.st] = (cnt[t.st] || 0) + 1; });
  const own = me ? ts.filter((t) => t.a === me && !t.nosig && t.st !== "del").sort((x, y) => y.t - x.t) : []; // 🙋 签名的这个钱包自己提交的（各栏都算，回收站除外），页面上单独标出来（站长 2026-11-28）
  if (st) ts = ts.filter((t) => t.st === st);
  else ts = ts.filter((t) => t.st !== "del"); // 不分栏看全部时，不带回收站里的
  if (st === "done" || st === "skip") ts.sort((x, y) => ((y.up || y.t) - (x.up || x.t))); // 已解决 / 无效：最近处理的在前（站长 2026-11-08：之前按级别排，老单子一直占着第一条）
  else ts.sort(cmpTicket); // 🚨 加急 > ⭐ 已签名体验官 > 💬 站内信回复 > 级别高的在前 > 同级新的在前
  return json({ list: ts, cnt, boss, me, own });
}

const VID_OK = /^video\/(mp4|quicktime|webm|x-m4v|3gpp)$/i, VID_MAX = 20 * 1024 * 1024;
const VID_PART = 8 * 1024 * 1024, VID_TOTAL = 100 * 1024 * 1024, VID_TTL = 14 * 86400; /* 分段：每段 8MB、总共最多 100MB、留 14 天 */
// 分段存的视频拿出来看：支持「只要其中一段」（Range），苹果的播放器必须有这个才肯播
function videoParts(ctx, kv, id, t) {
  const total = Number(t.vs) || 0, type = t.vt || "video/mp4";
  let start = 0, end = total - 1, partial = false;
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(ctx.request.headers.get("range") || "").trim());
  if (m && (m[1] || m[2])) {
    partial = true;
    if (m[1] === "") start = Math.max(0, total - Number(m[2]));
    else { start = Number(m[1]); if (m[2] !== "") end = Math.min(end, Number(m[2])); }
    if (!(start <= end) || start >= total) return new Response(null, { status: 416, headers: { "content-range": "bytes */" + total } });
  }
  const first = Math.floor(start / VID_PART), last = Math.floor(end / VID_PART);
  const { readable, writable } = new FixedLengthStream(end - start + 1);
  ctx.waitUntil((async () => {
    const w = writable.getWriter();
    try {
      for (let i = first; i <= last; i++) {
        const buf = await kv.get("tk:vid:" + id + ":" + i, "arrayBuffer");
        if (!buf) throw new Error("missing part " + i);
        const off = i * VID_PART, a = Math.max(start, off) - off, b = Math.min(end, off + buf.byteLength - 1) - off + 1;
        await w.write(new Uint8Array(buf, a, b - a));
      }
      await w.close();
    } catch (e) { try { await w.abort(e); } catch (x) { /* 客户端已经断开 */ } }
  })());
  const safeType = VID_OK.test(type) ? type : "video/mp4";
  const h = Object.assign({ "content-type": safeType, "accept-ranges": "bytes", "cache-control": "private, no-store" }, VID_SERVE_HEADERS);
  if (partial) h["content-range"] = "bytes " + start + "-" + end + "/" + total;
  return new Response(readable, { status: partial ? 206 : 200, headers: h });
}
async function putVideo(ctx, kv, u) {
  const a = String(u.searchParams.get("a") || "").trim().toLowerCase(), id = parsePositiveIntId(u.searchParams.get("id"));
  const type = String(ctx.request.headers.get("content-type") || "").split(";")[0].trim();
  const vtok = String(ctx.request.headers.get("x-vtok") || u.searchParams.get("vtok") || "").trim();
  const big = "视频太大了（最多 20MB）。请录短一点（30 秒以内），或者改传截图";
  if (!isAddr(a) || !id) return json({ error: "缺少工单号或钱包地址" }, 400);
  if (!VID_OK.test(type)) return json({ error: "这个文件不是常见的视频格式，请用手机直接录的视频 / 录屏，或者改传截图" }, 400);
  const verifyUploadTok = async (t) => {
    if (!t || !t.vtH) return false;
    if (!vtok || vtok.length < 16 || vtok.length > 128) return false;
    const h = await sha256Hex("fb:vt:" + id + ":" + a + ":" + vtok);
    return eqSecret(h, t.vtH);
  };
  const checkVidRl = async () => {
    const ipHash = await sha256Hex("vrl:" + normRateIp(clientIp(ctx.request)));
    const rl = await checkAtomicRateLimits(ctx.env, kv, ctx, [
      { name: "vid_10m", key: "fbv:10m:" + ipHash.slice(0, 16), ttlMs: 600e3, limit: 60 },
    ]);
    return rl.allowed ? null : json({ error: "视频上传太频繁，请稍后再试", retry: 1 }, 429);
  };
  const parts = u.searchParams.has("n");
  if (parts) {
    const i = Number(u.searchParams.get("i")), n = Number(u.searchParams.get("n")), size = Number(u.searchParams.get("size"));
    const tooBig = "视频太大了（最多 100MB）。请录短一点，或者用手机自带的「录屏」（比用另一台手机拍小很多）";
    if (!(size > 0) || !Number.isInteger(size)) return json({ error: "视频是空的，请重新选一次" }, 400);
    if (size > VID_TOTAL) return json({ error: tooBig }, 400);
    if (!Number.isInteger(n) || !Number.isInteger(i) || n !== Math.ceil(size / VID_PART) || i < 0 || i >= n) return json({ error: "视频分段不对，请刷新页面重新选一次视频" }, 400);
    const want = i < n - 1 ? VID_PART : size - (n - 1) * VID_PART;
    if (Number(ctx.request.headers.get("content-length") || 0) > VID_PART) return json({ error: "视频分段不对，请刷新页面重新选一次视频" }, 400);
    const pt = await kv.get("tk:" + id, "json");
    if (!pt || pt.a !== a) return json({ error: "没有这个工单" }, 404);
    if (!(await verifyUploadTok(pt))) return json({ error: "视频上传凭证失效，请刷新页面重新提交工单并上传视频" }, 403);
    // 末段弱网响应丢失后的幂等重试：凭证与参数完全一致直接返回 done: true，绝不误报失败诱导重复建单
    if (pt.v) {
      if (i === n - 1 && pt.vn === n && pt.vs === size && pt.vt === type) return json({ ok: true, i, done: true });
      return json({ error: "这张工单已经有视频了" }, 409);
    }
    if (!pt.vp) return json({ error: "这张工单未开启视频上传" }, 400);
    if (Date.now() - pt.t > 90 * 60e3) return json({ error: "这张工单提交太久了，视频请重新提一张工单一起传" }, 400);
    const rlErr = await checkVidRl();
    if (rlErr) return rlErr;
    const sessKey = "tk:vup:" + id;
    if (i > 0) {
      const sess = await kv.get(sessKey, "json");
      if (!sess || !sess.m0 || sess.a !== a || sess.n !== n || sess.size !== size || sess.type !== type) {
        return json({ error: "视频首段尚未校验完成或参数已变化，请从头重新上传", retry: 1 }, 400);
      }
    }
    const pb = await ctx.request.arrayBuffer();
    if (pb.byteLength !== want) return json({ error: "这一段没传完整（网络断了），请再传一次", retry: 1 }, 400);
    if (i === 0) {
      const vm = validateVideoMagic(pb, type);
      if (!vm.ok) return json({ error: vm.error }, 400);
    }
    await kv.put("tk:vid:" + id + ":" + i, pb, { expirationTtl: VID_TTL, metadata: { size: pb.byteLength, m0: i === 0 ? 1 : 0 } });
    if (i === 0) {
      await kv.put(sessKey, JSON.stringify({ a, n, size, type, m0: 1 }), { expirationTtl: 7200 });
    }
    if (i < n - 1) return json({ ok: true, i, done: false });
    // 收口前强制逐片轻量核验 0..n-2 全部分片在 KV 中存在、元数据长度精确匹配且第 0 片已过魔数校验（stream 模式零内存缓冲，避免大视频 OOM）
    if (n > 1) {
      for (let k = 0; k < n - 1; k++) {
        const c = await kv.getWithMetadata("tk:vid:" + id + ":" + k, "stream");
        if (c && c.value && typeof c.value.cancel === "function") {
          await c.value.cancel().catch(() => {});
        }
        const metaSz = c && c.metadata ? Number(c.metadata.size) : 0;
        if (!c || !c.value || metaSz !== VID_PART || (k === 0 && !(c.metadata && c.metadata.m0 === 1))) {
          return json({ error: "存在未传完的视频分段，请重新上传", retry: 1 }, 400);
        }
      }
    }
    // 落盘后重读最新工单快照，仅合并视频字段（保留 vtH 支撑幂等重试，绝不覆盖并发分诊或客服回复）
    const fresh = await kv.get("tk:" + id, "json");
    if (!fresh || fresh.a !== a) return json({ error: "没有这个工单" }, 404);
    fresh.v = 1; fresh.vs = size; fresh.vn = n; fresh.vt = type;
    delete fresh.vp;
    await kv.put("tk:" + id, JSON.stringify(fresh), { expirationTtl: 180 * 86400 });
    await bumpTkMut(kv);
    await kv.delete(sessKey).catch(() => {});
    return json({ ok: true, i, done: true });
  }
  if (Number(ctx.request.headers.get("content-length") || 0) > VID_MAX) return json({ error: big }, 400);
  const t = await kv.get("tk:" + id, "json");
  if (!t || t.a !== a) return json({ error: "没有这个工单" }, 404);
  if (!(await verifyUploadTok(t))) return json({ error: "视频上传凭证失效，请刷新页面重新提交工单并上传视频" }, 403);
  if (t.v) {
    const cl = Number(ctx.request.headers.get("content-length") || 0);
    if (cl && cl === t.vs) return json({ ok: true });
    return json({ error: "这张工单已经有视频了" }, 409);
  }
  if (!t.vp) return json({ error: "这张工单未开启视频上传" }, 400);
  if (Date.now() - t.t > 30 * 60e3) return json({ error: "这张工单提交太久了，视频请重新提一张工单一起传" }, 400);
  const rlErr = await checkVidRl();
  if (rlErr) return rlErr;
  const buf = await ctx.request.arrayBuffer();
  if (!buf.byteLength) return json({ error: "视频是空的，请重新选一次" }, 400);
  if (buf.byteLength > VID_MAX) return json({ error: big }, 400);
  const vm = validateVideoMagic(buf, type);
  if (!vm.ok) return json({ error: vm.error }, 400);
  await kv.put("tk:vid:" + id, buf, { expirationTtl: VID_TTL, metadata: { type, size: buf.byteLength } });
  const fresh = await kv.get("tk:" + id, "json");
  if (!fresh || fresh.a !== a) return json({ error: "没有这个工单" }, 404);
  fresh.v = 1; fresh.vs = buf.byteLength;
  delete fresh.vp;
  await kv.put("tk:" + id, JSON.stringify(fresh), { expirationTtl: 180 * 86400 });
  await bumpTkMut(kv);
  return json({ ok: true });
}

export async function onRequestPost(ctx) {
  const kv = ctx.env.TEAM_KV;
  if (!kv) return new Response("no kv", { status: 503 });
  const pu = new URL(ctx.request.url);
  if (pu.searchParams.get("video")) return putVideo(ctx, kv, pu);
  const parsed = await safeJsonBody(ctx.request, 8 * 1024 * 1024);
  if (!parsed.ok) return json({ error: "格式不对（截图太大的话请少传几张）" }, 400);
  const b = parsed.body;
  const reqKey = readAdminKey(ctx.request, b);
  if (b.action === "ai_draft") {
    if (!(await keyOk(ctx.env, reqKey))) return json({ error: "口令不对" }, 403);
    return handleAiDraft(ctx.env, b, ctx.request.headers.get("cf-ipcountry") || "", (p) => ctx.waitUntil(p));
  }
  if (b.action === "triage_backfill") {
    if (!(await keyOk(ctx.env, reqKey))) return json({ error: "口令不对" }, 403);
    const ids = ((await kv.get("tk:list", "json")) || []).slice(-100);
    const ts = (await Promise.all(ids.map((id) => kv.get("tk:" + id, "json")))).filter(Boolean);
    const todo = ts.filter((t) => !t.tri && t.st !== "done" && t.st !== "del").slice(0, 3);
    for (const t of todo) await runTriage(ctx, kv, t).catch(() => {});
    return json({ ok: true, processed: todo.map((t) => t.id) });
  }
  if (b.action === "del") { // 🗑 删除 / 恢复自己提交的工单（见 canDel）：放进回收站，不是真删；undo: 1 = 从回收站拿回来，回到删除前那一栏
    const delId = parsePositiveIntId(b.id);
    if (!delId) return json({ error: "没有这个工单" }, 404);
    const t = await kv.get("tk:" + delId, "json");
    if (!t) return json({ error: "没有这个工单" }, 404);
    const me = signer(b.pa, b.pts, b.psig);
    if (!me) return json({ error: "先用提交这张工单的钱包签个名（免费，不是交易，不花 Gas），认一下是你本人", sign: 1 }, 403);
    if (!canDel(me, t, await keyOk(ctx.env, reqKey))) return json({ error: t.nosig && me === t.a ? "这张提交时没有这个钱包的签名，不算你本人提交的，删不了；要处理请找站长（站长可以标「无效」）" : "只能删除你自己提交的工单。别人的工单可以标「无效」" }, 403);
    if (b.undo) { if (t.st === "del") { t.st = t.st0 && t.st0 !== "del" && Object.prototype.hasOwnProperty.call(ST, t.st0) ? t.st0 : "new"; delete t.st0; delete t.dl; } }
    else if (t.st !== "del") { t.st0 = t.st; t.st = "del"; t.dl = Date.now(); } // dl = 什么时候删的（回收站里看）
    await kv.put("tk:" + t.id, JSON.stringify(t), { expirationTtl: 180 * 86400 });
    await bumpTkMut(kv);
    return json({ ok: true, id: t.id, st: t.st });
  }
  if (b.action === "set") {
    if (!(await keyOk(ctx.env, reqKey))) return json({ error: "口令不对" }, 403);
    if (b.st !== undefined && !(typeof b.st === "string" && Object.prototype.hasOwnProperty.call(ST, b.st))) return json({ error: "状态不对" }, 400);
    const setId = parsePositiveIntId(b.id);
    if (!setId) return json({ error: "工单号不对" }, 400);
    const t = await kv.get("tk:" + setId, "json");
    if (!t) return json({ error: "没有这个工单" }, 404);
    const me = signer(b.pa, b.pts, b.psig);
    if (b.st === "del") { // 后台的「删除」按钮（老页面也是走这里）：一样只能删自己提交的（站长 2026-11-28，见 canDel）
      if (!me) return json({ error: "先用提交这张工单的钱包签个名（到 📬 收件箱用它登录一次，免费），再回来删", sign: 1 }, 403);
      if (!canDel(me, t, true)) return json({ error: t.nosig && me === t.a ? "这张提交时没有这个钱包的签名，不算你本人提交的，删不了；要处理请找站长（站长可以标「无效」）" : "只能删除你自己提交的工单。别人的工单可以标「无效」" }, 403);
      if (t.st !== "del") { t.st0 = t.st; t.st = "del"; t.dl = Date.now(); await kv.put("tk:" + t.id, JSON.stringify(t), { expirationTtl: 180 * 86400 }); await bumpTkMut(kv); }
      return json({ ok: true, t });
    }
    if (isPriv(t) && !BOSS.includes(me)) return t.a === me ? json({ error: t.nosig ? "这张提交时没有这个钱包的签名，不算你本人提交的，删不了；要处理请找站长（站长可以标「无效」）" : "这是你自己提交的工单，站长亲自处理：你这里只能删除，不能回复、改状态" }, 403) : json({ error: "没有这个工单" }, 404); // 🔒 私密工单只有站长钱包能回复 / 改状态
    if (typeof b.expectSt === "string" && (t.st || "new") !== b.expectSt) return json({ error: "工单状态已变更", conflict: 1 }, 409);
    if (b.expectUp !== undefined && String(t.up || 0) !== String(b.expectUp)) return json({ error: "工单已被更新", conflict: 1 }, 409);
    const wasDel = t.st === "del", prevSt = t.st, note0 = t.note || ""; // wasDel：从回收站恢复的，不再给客户发通知；prevSt + note0：同状态且回复未变时不重复通知
    if (b.st && ST[b.st]) t.st = b.st;
    if (wasDel && b.st) { delete t.st0; delete t.dl; } // 从回收站恢复
    if (b.st === "new" && t.tri && !t.tri.ok) t.tri.ok = true; // 从「无效」恢复
    if (typeof b.note === "string") t.note = maskSensitivePiiText(b.note).slice(0, 2000); // 上限 1000 → 2000 字 + 先脱敏后截断
    if (b.urg === 0) delete t.urg; // 🚨 取消加急（加急只能在提交时勾，后台只能取消）
    // 🧹 清理正文（站长 2026-11-24：#434 客户把助记词写进了工单）：站长口令 + redact:1 才能改正文，记下改过的时间
    if (b.redact === 1 && typeof b.txt === "string") { t.txt = maskSensitivePiiText(b.txt).slice(0, 4000); t.red = Date.now(); }
    // 客服回复附图（最多 4 张，严格魔数校验后存 KV）：覆盖式，重新保存就换新的一组
    let rimgsAdded = false;
    if (Array.isArray(b.rimgs)) {
      if (b.rimgs.length > 4) return json({ error: "回复附图最多 4 张" }, 400);
      const ri = [];
      for (const x of b.rimgs) {
        const v = validateImageDataUrl(x, { maxLen: 700000, minBytes: 32 });
        if (!v.ok) return json({ error: v.error }, 400);
        ri.push(v.dataUrl);
      }
      for (let i = 0; i < ri.length; i++) await kv.put("tk:img:" + t.id + ":r" + i, ri[i], { expirationTtl: 180 * 86400 });
      if (ri.length) { t.rn = ri.length; rimgsAdded = true; }
    }
    t.up = Date.now();
    await kv.put("tk:" + t.id, JSON.stringify(t), { expirationTtl: 180 * 86400 });
    await bumpTkMut(kv);
    if (t.note && t.st !== "del") {
      await kv.put("tk:up:" + t.a, String(t.up), { expirationTtl: 180 * 86400 }).catch(() => {});
      if (t.rtH) await kv.put(rtokUpKey(t.rtH), String(t.up), { expirationTtl: 180 * 86400 }).catch(() => {});
    }
    // 处理进展（doing）或已解决（done）：回复变化或状态向上推进时即时推站内信 + DeBox 私信（同状态同回复/降级防重不刷屏）
    const noteChanged = t.note !== note0 || rimgsAdded;
    const stPromoted = (prevSt === "new" && (t.st === "doing" || t.st === "done")) || (prevSt === "doing" && t.st === "done") || (prevSt === "skip" && (t.st === "doing" || t.st === "done"));
    if (!wasDel && !b.silent && (t.st === "done" || t.st === "doing") && t.note && (noteChanged || stPromoted)) {
      const users = (await kv.get("dbx:a:" + t.a, "json")) || [];
      let msg = "", kind = "ticket", link = "#/feedback";
      if (t.src === "inbox") {
        const orig = String(t.txt || "").replace(/^【回复站内信】\s*/, "").trim().slice(0, 120);
        msg = (t.st === "done" ? "📣 站长回复" : "📣 站长回复（处理中）") + "\n\n" + t.note + (t.rn ? "\n🖼️ 附有 " + t.rn + " 张图，可到工单页查看" : "") + (orig ? "\n\n—— 回复你的消息：" + orig : "") + "\n\n查看 👉 https://ailgns.dev（点右上角「🔔 消息」）";
        kind = "sys"; link = "#/inbox";
      } else {
        msg = (t.st === "done" ? "📮 你的反馈工单 #" + t.id + " 已处理" : "📮 你的反馈工单 #" + t.id + " 有新进展（处理中）") + "\n\n💬 客服回复：" + t.note + (t.rn ? "\n🖼️ 客服还附了 " + t.rn + " 张图，到网站反馈页看" : "") + "\n\n查看 👉 https://ailgns.dev（点顶部「工单」）";
      }
      await pushInbox(kv, t.a, kind, msg, link).catch(() => {}); // 🔔 站内信
      ctx.waitUntil(Promise.all(users.map((u) => sendDebox(ctx.env, u, msg, "private").catch(() => {}))));
    }
    return json({ ok: true, t });
  }
  if (b.action === "batch_set") {
    if (!(await keyOk(ctx.env, reqKey))) return json({ error: "口令不对" }, 403);
    const BATCH_ST = { new: 1, doing: 1, done: 1, skip: 1 };
    if (typeof b.st !== "string" || !Object.prototype.hasOwnProperty.call(BATCH_ST, b.st)) {
      return json({ error: "批量目标状态不对（仅支持 new / doing / done / skip）" }, 400);
    }
    const targetSt = b.st;
    const rawIds = Array.isArray(b.ids) ? b.ids : [];
    const seenIds = new Set();
    const ids = [];
    for (const x of rawIds) {
      let n = 0;
      if (typeof x === "number" && Number.isInteger(x)) n = x;
      else if (typeof x === "string" && /^\d{1,9}$/.test(x)) n = Number(x);
      if (n > 0 && n <= 1e9 && !seenIds.has(n)) {
        seenIds.add(n);
        ids.push(n);
        if (ids.length > 50) return json({ error: "单次最多批量处理 50 张工单" }, 400);
      }
    }
    if (!ids.length) return json({ error: "请先选择要批量处理的工单" }, 400);
    const expectSt = typeof b.expectSt === "string" && b.expectSt ? b.expectSt : "";
    if (expectSt && !Object.prototype.hasOwnProperty.call(BATCH_ST, expectSt)) {
      return json({ error: "预期状态参数不对" }, 400);
    }
    // Optional per-ticket optimistic version map { [id]: { st?, up? } } matching single-ticket `set` expectSt+expectUp on TEAM_KV
    const expectMap = (b.expectMap && typeof b.expectMap === "object" && !Array.isArray(b.expectMap)) ? b.expectMap : null;
    const me = signer(b.pa, b.pts, b.psig);
    const hasNote = typeof b.note === "string" && b.note.trim().length > 0;
    const note = hasNote ? maskSensitivePiiText(b.note.trim()).slice(0, 2000) : "";
    const silent = !!b.silent;
    const updated = [], conflicts = [], skipped = [], failed = [];
    const upByAddr = new Map();
    const upByRt = new Map();
    const inboxByAddr = new Map();
    const notifyJobs = [];
    const now0 = Date.now();
    for (let idx = 0; idx < ids.length; idx++) {
      const id = ids[idx];
      try {
        const t = await kv.get("tk:" + id, "json");
        if (!t || t.st === "del" || (isPriv(t) && !BOSS.includes(me))) {
          skipped.push(id);
          continue;
        }
        const prevSt = t.st || "new";
        const expEntry = (expectMap && Object.prototype.hasOwnProperty.call(expectMap, String(id))) ? expectMap[String(id)] : null;
        const wantSt = (expEntry && typeof expEntry.st === "string" && Object.prototype.hasOwnProperty.call(BATCH_ST, expEntry.st)) ? expEntry.st : expectSt;
        if (wantSt && prevSt !== wantSt) {
          conflicts.push(id);
          continue;
        }
        if (expEntry && expEntry.up !== undefined && String(t.up || 0) !== String(expEntry.up)) {
          conflicts.push(id);
          continue;
        }
        const note0 = t.note || "";
        t.st = targetSt;
        if (targetSt === "new" && t.tri && !t.tri.ok) t.tri.ok = true;
        if (hasNote && targetSt !== "new") t.note = note;
        // Strictly monotonic timestamp (> prev up) so cloud ticket agent fingerprint updates immediately on requeue
        t.up = Math.max(now0 + idx, (Number(t.up) || 0) + 1);
        await kv.put("tk:" + id, JSON.stringify(t), { expirationTtl: 180 * 86400 });
        updated.push(id);
        const noteChanged = t.note !== note0;
        const stPromoted = (prevSt === "new" && (t.st === "doing" || t.st === "done")) || (prevSt === "doing" && t.st === "done") || (prevSt === "skip" && (t.st === "doing" || t.st === "done"));
        // Respect `silent` strictly for both customer unread-bubble `tk:up:<addr>` and inbox/DeBox notifications!
        if (!silent && isAddr(t.a) && (t.st === "done" || t.st === "doing") && t.note && (noteChanged || stPromoted)) {
          upByAddr.set(t.a, Math.max(upByAddr.get(t.a) || 0, t.up));
          if (t.rtH) upByRt.set(rtokUpKey(t.rtH), Math.max(upByRt.get(rtokUpKey(t.rtH)) || 0, t.up));
          let msg = "", kind = "ticket", link = "#/feedback";
          if (t.src === "inbox") {
            const orig = String(t.txt || "").replace(/^【回复站内信】\s*/, "").trim().slice(0, 120);
            msg = (t.st === "done" ? "📣 站长回复" : "📣 站长回复（处理中）") + "\n\n" + t.note + (t.rn ? "\n🖼️ 附有 " + t.rn + " 张图，可到工单页查看" : "") + (orig ? "\n\n—— 回复你的消息：" + orig : "") + "\n\n查看 👉 https://ailgns.dev（点右上角「🔔 消息」）";
            kind = "sys"; link = "#/inbox";
          } else {
            msg = (t.st === "done" ? "📮 你的反馈工单 #" + id + " 已处理" : "📮 你的反馈工单 #" + id + " 有新进展（处理中）") + "\n\n💬 客服回复：" + t.note + (t.rn ? "\n🖼️ 客服还附了 " + t.rn + " 张图，到网站反馈页看" : "") + "\n\n查看 👉 https://ailgns.dev（点顶部「工单」）";
          }
          // Aggregate per address to stay strictly within Cloudflare KV's 1-write/sec/key limit
          const curIb = inboxByAddr.get(t.a);
          if (!curIb) inboxByAddr.set(t.a, { kind, link, msgs: [msg] });
          else curIb.msgs.push(msg);
          notifyJobs.push({ a: t.a, msg });
        }
      } catch (e) {
        failed.push(id);
      }
    }
    if (updated.length) await bumpTkMut(kv);
    for (const [addr, maxUp] of upByAddr.entries()) {
      await kv.put("tk:up:" + addr, String(maxUp), { expirationTtl: 180 * 86400 }).catch(() => {});
    }
    for (const [rk, maxUp] of upByRt.entries()) {
      await kv.put(rk, String(maxUp), { expirationTtl: 180 * 86400 }).catch(() => {});
    }
    for (const [addr, ib] of inboxByAddr.entries()) {
      const merged = ib.msgs.length === 1 ? ib.msgs[0] : ib.msgs.join("\n\n────────\n\n").slice(0, 1200);
      await pushInbox(kv, addr, ib.kind, merged, ib.link).catch(() => {});
    }
    if (notifyJobs.length) {
      ctx.waitUntil((async () => {
        const dbxCache = new Map();
        for (const job of notifyJobs) {
          let users = dbxCache.get(job.a);
          if (!users) {
            users = (await kv.get("dbx:a:" + job.a, "json")) || [];
            dbxCache.set(job.a, users);
          }
          await Promise.all(users.map((u) => sendDebox(ctx.env, u, job.msg, "private").catch(() => {})));
        }
      })());
    }
    return json({ ok: true, st: targetSt, updated, conflicts, skipped, failed });
  }
  const a = String(b.a || "").trim().toLowerCase(), rawTxt = String(b.txt || "").trim(), txt = maskSensitivePiiText(rawTxt);
  if (!isAddr(a)) return json({ error: "请填正确的钱包地址（0x 开头，42 位）" }, 400);
  if (isDummyAddress(a)) return json({ error: "请填写真实可用的个人钱包地址（不支持销毁地址或测试占位地址）" }, 400);
  const sg = signer(b.pa, b.pts, b.psig), urg = b.urg ? canUrg(sg) : false;
  const isPrivSigner = !!(sg && canUrg(sg));
  if (!isPrivSigner && looksLikeSecurityProbe(rawTxt)) return json({ error: "工单内容包含非法脚本或测试探测字符，请用正常文字描述遇到的问题" }, 400);
  const rawImgs = Array.isArray(b.imgs) ? b.imgs : [];
  if (rawImgs.length > 4) return json({ error: "截图最多 4 张" }, 400);
  const imgs = [];
  for (const x of rawImgs) {
    const v = validateImageDataUrl(x, { maxLen: 1.5e6, minBytes: 32 });
    if (!v.ok) return json({ error: v.error }, 400);
    imgs.push(v.dataUrl);
  }
  if (rawTxt.length < 2 && !imgs.length && !b.v) return json({ error: "请写一下遇到的问题，或者贴一张截图 / 传一个视频" }, 400);
  if (rawTxt.length > 2000) return json({ error: "文字太长了，2000 字以内" }, 400);
  if (b.urg && !urg) return json({ error: "「加急」只给站长和产品优化员用：请先用你的钱包签个名（免费，不花 Gas），或者去掉「加急」再提交" }, 400);
  if (canUrg(a) && sg !== a && !b.nosigOk) return json({ error: "这是站长 / 产品优化员的钱包地址，这次提交没有带上这个钱包的签名。请先用这个钱包签个名（到 📬 收件箱登录一次，免费）再点提交；还不行就刷新页面再试。不签名提交的不算你本人提交的，以后自己删不掉", sign: 1 }, 400);
  const normIp = normRateIp(clientIp(ctx.request));
  const ipHash = (await sha256Hex("fbrl:" + normIp)).slice(0, 16);
  // 钱包本人签名提交（含站内信回复）豁免未签名地址桶，防止攻击者冒填他人地址实施定向限流 DoS
  const rlBuckets = isPrivSigner
    ? [{ name: "priv_3s", key: "fb:p3:" + sg, ttlMs: 3000, limit: 1 }]
    : sg === a
      ? [
          { name: "ip_60s", key: "fb:60s:" + ipHash, ttlMs: 60000, limit: 1 },
          { name: "ip_15m", key: "fb:15m:" + ipHash, ttlMs: 900000, limit: 5 },
          { name: "ip_24h", key: "fb:24h:" + ipHash, ttlMs: 86400000, limit: 20 },
        ]
      : [
          { name: "ip_60s", key: "fb:60s:" + ipHash, ttlMs: 60000, limit: 1 },
          { name: "ip_15m", key: "fb:15m:" + ipHash, ttlMs: 900000, limit: 5 },
          { name: "ip_24h", key: "fb:24h:" + ipHash, ttlMs: 86400000, limit: 20 },
          { name: "uaddr_15m", key: "fb:ua15:" + ipHash + ":" + a.slice(2, 14), ttlMs: 900000, limit: 5 },
          { name: "uaddr_24h", key: "fb:ua24:" + a, ttlMs: 86400000, limit: 25 },
        ];
  const rl = await checkAtomicRateLimits(ctx.env, kv, ctx, rlBuckets);
  if (!rl.allowed) {
    const msg = rl.hit === "ip_60s" ? "提交太快了，请 1 分钟后再试" : "提交过于频繁，请稍等片刻再试";
    return json({ error: msg }, 429);
  }
  const id = await nextTicketId(ctx.env, kv);
  if (!id) return json({ error: "工单编号服务瞬时繁忙，请稍后再点一次提交" }, 503);
  const reqRtok = String(ctx.request.headers.get("x-rtok") || "").trim();
  const rtok = RTOK_RE.test(reqRtok) ? reqRtok.toLowerCase() : randomHex(16);
  const rtH = await rtokHashOf(a, rtok);
  const t = { id, a, txt, n: imgs.length, t: Date.now(), st: "new", note: "", rtH };
  let vtok = "";
  if (b.v) {
    vtok = randomHex(16);
    t.vp = 1;
    t.vtH = await sha256Hex("fb:vt:" + id + ":" + a + ":" + vtok);
  }
  if (b.src === "inbox" && sg === a) t.src = "inbox";
  const vip = reviewerOf(a); if (vip) t.vip = vip;
  if (urg) t.urg = Date.now();
  if (canUrg(a) && sg !== a) t.nosig = 1;
  for (let i = 0; i < imgs.length; i++) await kv.put("tk:img:" + id + ":" + i, imgs[i], { expirationTtl: 180 * 86400 });
  await kv.put("tk:" + id, JSON.stringify(t), { expirationTtl: 180 * 86400 });
  const list = ((await kv.get("tk:list", "json")) || []).concat(id).slice(-1000);
  await kv.put("tk:list", JSON.stringify(list));
  await bumpTkMut(kv);
  const mine = ((await kv.get("tk:a:" + a, "json")) || []).concat(id).slice(-50);
  await kv.put("tk:a:" + a, JSON.stringify(mine));
  ctx.waitUntil(runTriage(ctx, kv, t, rawTxt).catch(() => {})); // AI 分诊：明文仅做泄露告警检测，落盘与外发均用脱敏文本
  return json({ ok: true, id, urg: urg ? 1 : 0, rtok, ...(vtok ? { vtok } : {}) });
}

// 🤖 云端工单助手专用只读 AI 推理代理（仅持有效后台口令调用，严禁改动任何 KV / 业务数据，绝不回传密钥）
// 2026-12-23 全旗舰 + 控本升级：全面采用最先进旗舰模型（GPT-6.3 Astra [medium 推理 + prompt_cache_key] → Claude Opus 5.6 [ephemeral 缓存] → Gemini 4 Carbon → DeepSeek V4 Pro），绝不降级至轻量小模型。
async function handleAiDraft(env, b, reqCc, waitUntil) {
  const sys = String(b.sys || "").slice(0, 28000).trim();
  const user = maskSensitivePiiText(String(b.user || "")).slice(0, 12000).trim();
  if (!user) return json({ ok: false, error: "empty prompt" }, 400);
  const maxTokens = Math.max(128, Math.min(2400, Number(b.maxTokens) || 1400));
  const rawImgs = Array.isArray(b.imgs) ? b.imgs.slice(0, 4) : [];
  const imgs = [];
  for (const x of rawImgs) {
    const v = validateImageDataUrl(x, { maxLen: 1.5e6, minBytes: 32, allowGif: true });
    if (v.ok) {
      const idx = v.dataUrl.indexOf(",");
      imgs.push({ mime: v.mime, data: v.dataUrl.slice(idx + 1) });
    }
  }
  const hasImgs = imgs.length > 0;
  const prefer = String(b.prefer || "").toLowerCase();
  const openaiModel = resolveOpenAIModel(env, true);
  const bodyCc = String(b.cc || "").toUpperCase();
  const hdrCc = String(reqCc || "").toUpperCase();
  // 任一地区来源为 CN/HK 或显式 isCnHk=true 时，严格跳过 Anthropic（防请求体覆盖请求头绕过）
  const isCnHk = !!(b.isCnHk || bodyCc === "CN" || bodyCc === "HK" || hdrCc === "CN" || hdrCc === "HK");
  const avail = [];
  if (openaiModel) avail.push("openai");
  if (!isCnHk && env.ANTHROPIC_API_KEY) avail.push("claude");
  if (env.GEMINI_API_KEY) avail.push("gemini");
  if (env.DEEPSEEK_API_KEY) avail.push("deepseek");
  const order = avail.includes(prefer) ? [prefer, ...avail.filter((x) => x !== prefer)] : avail;
  const errs = [];
  for (let idx = 0; idx < order.length; idx++) {
    const eng = order[idx];
    try {
      if (eng === "openai" && openaiModel) {
        const model = openaiModel;
        const promptChars = (sys ? sys.length : 0) + user.length;
        const hasFallbackNext = idx < order.length - 1;
        const resv = await reserveOpenAiBudget(env, {
          tag: "draft",
          model,
          promptChars,
          maxCompletionTokens: maxTokens,
          imageCount: imgs.length,
          hasFallback: hasFallbackNext,
          waitUntil,
        });
        if (!resv.allowed) {
          errs.push("openai:" + resv.reason);
          continue;
        }
        let settled = false;
        const doSettle = async (opts) => {
          if (settled) return;
          settled = true;
          await settleOpenAiBudget(env, resv.reservation, { ...opts, imageCount: imgs.length, maxCompletionTokens: maxTokens }).catch(() => {});
        };
        const uContent = hasImgs
          ? [{ type: "text", text: user }, ...imgs.map((im) => ({ type: "image_url", image_url: { url: "data:" + im.mime + ";base64," + im.data } }))]
          : user;
        const sysRole = isOpenAIReasoningModel(model) ? "developer" : "system";
        const oaBody = {
          model,
          max_completion_tokens: maxTokens,
          stream: false,
          prompt_cache_key: "ailgns-draft-v4",
          messages: [...(sys ? [{ role: sysRole, content: sys }] : []), { role: "user", content: uContent }],
        };
        if (isOpenAIReasoningModel(model)) oaBody.reasoning_effort = openaiReasoningEffort("ticket_draft", env);
        try {
          const r = await fetch(openaiUrl(env), {
            method: "POST",
            headers: openaiHeaders(env),
            body: JSON.stringify(oaBody),
            signal: AbortSignal.timeout(55000),
          });
          if (r.ok) {
            const j = await r.json();
            const msg = (((j.choices || [])[0] || {}).message) || {};
            const text = String(msg.content || "").trim();
            await doSettle({ model, usage: j.usage, fallbackPromptChars: promptChars, fallbackOutChars: text.length });
            if (text && !msg.refusal) return json({ ok: true, text, engine: "openai:" + model, vision: hasImgs });
            errs.push(msg.refusal ? "openai:refusal" : "openai:empty");
          } else {
            const is4xx = r.status >= 400 && r.status < 500;
            const isGwTimeout = r.status === 502 || r.status === 504 || r.status === 522 || r.status === 524;
            await doSettle({
              model,
              failedBeforeSend: is4xx,
              timedOut: isGwTimeout,
              usage: (!is4xx && !isGwTimeout) ? { completion_tokens: 0 } : null,
              fallbackPromptChars: promptChars,
            });
            errs.push("openai:" + r.status);
          }
        } catch (oaErr) {
          await doSettle({ model, timedOut: true, fallbackPromptChars: promptChars });
          throw oaErr;
        }
      } else if (eng === "claude" && env.ANTHROPIC_API_KEY) {
        const content = [];
        for (const im of imgs) content.push({ type: "image", source: { type: "base64", media_type: im.mime, data: im.data } });
        content.push({ type: "text", text: user });
        const model = env.TICKET_CLAUDE_MODEL || env.CLAUDE_MODEL || "claude-opus-5-6";
        const clSys = sys ? (sys.length >= 1000 ? [{ type: "text", text: sys, cache_control: { type: "ephemeral" } }] : sys) : undefined;
        const r = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: { "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
          body: JSON.stringify({ model, max_tokens: maxTokens, ...(clSys ? { system: clSys } : {}), messages: [{ role: "user", content }] }),
          signal: AbortSignal.timeout(55000),
        });
        if (r.ok) {
          const j = await r.json();
          const text = (j.content || []).map((c) => c.text || "").join("").trim();
          if (text) return json({ ok: true, text, engine: "claude:" + model, vision: hasImgs });
          errs.push("claude:empty");
        } else errs.push("claude:" + r.status);
      } else if (eng === "gemini" && env.GEMINI_API_KEY) {
        const parts = [{ text: user }];
        for (const im of imgs) parts.push({ inlineData: { mimeType: im.mime, data: im.data } });
        const model = env.TICKET_GEMINI_MODEL || env.GEMINI_MODEL || "gemini-4-carbon";
        const genCfg = { maxOutputTokens: maxTokens, temperature: 0.2 };
        if (/^gemini-[34]/i.test(model)) genCfg.thinkingConfig = { thinkingLevel: "high" };
        const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent", {
          method: "POST",
          headers: { "content-type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
          body: JSON.stringify({
            ...(sys ? { systemInstruction: { parts: [{ text: sys }] } } : {}),
            contents: [{ role: "user", parts }],
            generationConfig: genCfg,
          }),
          signal: AbortSignal.timeout(50000),
        });
        if (r.ok) {
          const j = await r.json();
          const c0 = (j.candidates || [])[0];
          const text = ((c0 && c0.content && c0.content.parts) || []).map((p) => p.text || "").join("").trim();
          if (text) return json({ ok: true, text, engine: "gemini:" + model, vision: hasImgs });
          errs.push("gemini:empty");
        } else errs.push("gemini:" + r.status);
      } else if (eng === "deepseek" && env.DEEPSEEK_API_KEY) {
        const model = env.TICKET_DEEPSEEK_MODEL || "deepseek-v4-pro";
        const promptUser = hasImgs ? user + "\n\n（注：客户附带 " + imgs.length + " 张截图，当前降级文本通道无法看图；如必须看图才能判断，请直接归类为 T1/T3 标记 doing 并通知站长人工查看截图。）" : user;
        const r = await fetch("https://api.deepseek.com/chat/completions", {
          method: "POST",
          headers: { authorization: "Bearer " + env.DEEPSEEK_API_KEY, "content-type": "application/json" },
          body: JSON.stringify({ model, max_tokens: maxTokens, temperature: 0.2, stream: false, messages: [...(sys ? [{ role: "system", content: sys }] : []), { role: "user", content: promptUser }] }),
          signal: AbortSignal.timeout(50000),
        });
        if (r.ok) {
          const j = await r.json();
          const text = String((((j.choices || [])[0] || {}).message || {}).content || "").trim();
          if (text) return json({ ok: true, text, engine: "deepseek:" + model, vision: false });
          errs.push("deepseek:empty");
        } else errs.push("deepseek:" + r.status);
      }
    } catch (e) {
      errs.push(eng + ":" + String(e && e.name || e).slice(0, 40));
    }
  }
  return json({ ok: false, error: errs.join("; ") || "no ai provider configured" }, 502);
}
