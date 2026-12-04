// 📷 预言家 & OTC 周榜领奖凭证（2026-12 升级：必须邀请 3 位好友加入 DeBox「Ailgns OTC2群」+ AI 看图核验，存疑或 3 次不过转工单后台人工复核）
//   POST JSON  { action: "shots", a, id, imgs: [dataURL…] }          中奖人交入群记录截图（最多 5 张，前端已压成 JPEG）→ AI 看图核验
//   POST 二进制 ?video=1&id=…&a=…   正文就是视频文件                    中奖人交录屏视频（最多 20MB）→ 转工单后台人工审核
//   POST JSON  { action: "view", key, id, n }  /  { action: "view", key, id, video: 1 }   后台看图 / 看视频（口令走正文，不进网址）
// 存 KV：or:proof:<奖项编号>:i0..i4（图片 dataURL）、or:proof:<奖项编号>:v（视频原文件）、or:ih:<截图哈希>（防同一张图领两份），留 60 天。
// 不要求钱包签名：奖只会发到中奖钱包，别人乱传也领不走钱；所有凭证均需 AI 核验通过或团队后台点「通过」才放行发奖（彻底关闭按文件大小盲目自动通过）。
import { needSay, payState, needBurn, payDue } from "../../lib/oracle.js";
import { pushInbox, OWNER } from "../../lib/inbox.js";
import { wkNeedSay, wkSayHas, wkState, loadPays, pinSet } from "../../lib/weekly.js";
import { clientIp, fromHK } from "../../lib/clientip.js";
import { inviteReview, PROOF_MAX_IMG, PROOF_AI_TRIES, sha256Hex, claimPrimaryOf, NEED_PRIMARY_ERR } from "../../lib/invitereview.js";

const KIND_CN = { king: "贡献王", closest: "天眼通", second: "地灵通", jackpot: "神算子大奖", daily: "每日前三" };
const TTL = 60 * 86400, MAX_IMG = PROOF_MAX_IMG, IMG_MAX = 1200000, IMG_MIN = 4000, VID_MAX = 20 * 1024 * 1024;
const VID_OK = /^video\/(mp4|quicktime|webm|x-m4v|3gpp)$/i;
const admOk = (env, k) => !!k && ((env.FEEDBACK_KEY && k === env.FEEDBACK_KEY) || (env.BACKUP_KEY && k === env.BACKUP_KEY));
const isAddr = (a) => /^0x[0-9a-f]{40}$/.test(a || "");
const json = (o, s) => Response.json(o, { status: s || 200, headers: { "cache-control": "no-store" } });

async function mine(kv, id, a, again) {
  if (/^wk:/.test(String(id))) {
    const pay = (await loadPays(kv)).pays, x = pay.find((p) => String(p.id) === String(id) && p.a === a);
    if (!x) return { err: json({ error: "没找到这笔奖，请刷新页面再试一次" }, 404) };
    const st = wkState(x);
    if (!wkNeedSay(x) || st === "paid" || st === "forfeit" || st === "sending") return { err: json({ error: "这笔奖不用再交了" }, 400) };
    if (x.ok) return { err: json({ error: "这笔奖已经审核通过，等机器人发奖就行" }, 400) };
    if (!again && !needBurn(x) && !x.ok && (!wkSayHas(x) || (x.ai && !x.ai.ok && !x.aiRv)) && Date.now() > payDue(x)) {
      return { err: json({ error: "已经过了上传截止时间，这笔奖按规则算放弃了，钱留在奖金钱包里滚到下一周" }, 400) };
    }
    return { pay, x, key: "wk:pay", wk: 1, st: () => wkState(x) };
  }
  const pay = (await kv.get("or:pay", "json")) || [], x = pay.find((p) => String(p.id) === String(id) && p.a === a);
  if (!x) return { err: json({ error: "没找到这笔奖。请确认连的是中奖的那个钱包，再刷新页面试一次" }, 404) };
  const st = payState(x);
  if (!needSay(x) || st === "paid" || st === "forfeit") return { err: json({ error: "这笔奖不用再交了" }, 400) };
  if (x.ok) return { err: json({ error: "这笔奖已经审核通过，等机器人发奖就行" }, 400) };
  return { pay, x, key: "or:pay", st: () => payState(x) };
}

async function limit(kv, ctx) {
  const ip = clientIp(ctx.request) || "x", k = "or:proof:rl:" + ip;
  if (Date.now() - Number((await kv.get(k)) || 0) < 8000) return json({ error: "交得太快了，请等 10 秒再试" }, 429);
  await kv.put(k, String(Date.now()), { expirationTtl: 60 });
  return null;
}

function labelOf(x) {
  return x.kind === "week"
    ? (x.name + " · " + x.cyc + " 周榜 · " + x.amt + " DAI")
    : (x.name + " · " + x.day + " · " + (KIND_CN[x.kind] || x.kind) + " · " + x.amt + " DAI");
}

function notifyAiPass(ctx, kv, x, why) {
  if (x.kind === "week") {
    ctx.waitUntil(kv.delete("wk:cache").catch(() => {}));
    const ready = wkState(x) === "ready";
    ctx.waitUntil(pushInbox(kv, OWNER, "oracle", "🤖 周榜领奖 AI 核验通过（已邀请满 3 人进二群）\n" + labelOf(x) + "\nAI：" + why + "\n" + (ready ? "机器人几分钟内发奖。" : "他销毁 1 枚创世名后机器人自动发。") + "如需抽查或撤回，请到工单后台最下面。", "#/feedback/admin").catch(() => {}));
    ctx.waitUntil(pushInbox(kv, x.a, "sys", "✅ 你的周榜邀请 3 人进群截图已通过 AI 核验（" + x.cyc + " 那一周）。" + (ready ? "机器人几分钟内把 AiLGNS 发到这个钱包。" : "销毁 1 枚创世名以后，机器人自动把 AiLGNS 发到这个钱包。") + "\n⚠️ 领奖全程自助，官方不会私聊你。", "#/weekly").catch(() => {}));
    return;
  }
  const ready = payState(x) === "ready";
  ctx.waitUntil(pushInbox(kv, OWNER, "oracle", "🤖 预言家领奖 AI 核验通过（已邀请满 3 人进二群）\n" + labelOf(x) + "\nAI：" + why + "\n" + (ready ? "机器人几分钟内发奖。" : "他名字烧够后机器人自动发。") + "如需抽查或撤回，请到工单后台最下面。", "#/feedback/admin").catch(() => {}));
  ctx.waitUntil(pushInbox(kv, x.a, "oracle", "✅ 你的邀请 3 人进群领奖截图已通过 AI 核验（" + x.day + " · " + (KIND_CN[x.kind] || x.kind) + "）。" + (ready ? "机器人几分钟内把 AiLGNS 发到这个钱包。" : "名字烧够以后，机器人自动把 AiLGNS 发到这个钱包。") + "\n⚠️ 领奖全程自助，不需要任何客服帮忙；有人私聊你「指导领奖」都是骗子。", "#/oracle").catch(() => {}));
}

function notifyManual(ctx, kv, x, reason) {
  if (x.kind === "week") ctx.waitUntil(kv.delete("wk:cache").catch(() => {}));
  ctx.waitUntil(pushInbox(kv, OWNER, "oracle", "🏆 领奖凭证待人工复核\n" + labelOf(x) + "\n" + reason + "\n请到工单后台「中奖待认证」核对是否邀请满 3 人进 Ailgns OTC2群，确认无误再点「通过」。", "#/feedback/admin").catch(() => {}));
}

export async function onRequestPost(ctx) {
  const kv = ctx.env.TEAM_KV;
  if (!kv) return json({ error: "数据库没连上" }, 503);
  const u = new URL(ctx.request.url);

  // —— 视频：始终转工单后台人工核验，绝不盲目自动通过 ——
  if (u.searchParams.get("video")) {
    const a = String(u.searchParams.get("a") || "").toLowerCase(), id = String(u.searchParams.get("id") || "");
    const type = String(ctx.request.headers.get("content-type") || "").split(";")[0].trim();
    if (!isAddr(a)) return json({ error: "请先连接钱包" }, 400);
    if (!VID_OK.test(type)) return json({ error: "这个文件不是常见的视频格式，请换成手机直接录的视频，或者改传截图" }, 400);
    if (Number(ctx.request.headers.get("content-length") || 0) > VID_MAX) return json({ error: "视频太大了（最多 20MB）。请录短一点（20 秒以内），或者改传截图" }, 400);
    const m = await mine(kv, id, a); if (m.err) return m.err;
    const pri = await claimPrimaryOf(a);
    if (pri.ok === false) return json({ error: NEED_PRIMARY_ERR }, 400);
    if (pri.ok === null) return json({ error: "暂时未能核对主域名状态，请稍后再试一次" }, 503);
    const rl = await limit(kv, ctx); if (rl) return rl;
    const buf = await ctx.request.arrayBuffer();
    if (!buf.byteLength) return json({ error: "视频是空的，请重新选一次" }, 400);
    if (buf.byteLength > VID_MAX) return json({ error: "视频太大了（最多 20MB）。请录短一点（20 秒以内），或者改传截图" }, 400);
    await kv.put("or:proof:" + id + ":v", buf, { expirationTtl: TTL, metadata: { type, size: buf.byteLength } });
    const m2 = await mine(kv, id, a, true); if (m2.err) return m2.err;
    m2.x.say = Object.assign({}, m2.x.say || {}, { v: 1, vt: type, at: Date.now() });
    m2.x.aiRv = 1;
    notifyManual(ctx, kv, m2.x, "客户上传了邀请进群录屏视频，请人工核对。");
    await kv.put(m2.key, JSON.stringify(m2.pay));
    if (m2.wk) { try { await pinSet(kv, m2.x.id, { say: m2.x.say, aiRv: 1 }); } catch (e) {} }
    return json({ ok: true, st: m2.st(), rv: true });
  }

  let b = {};
  try { b = await ctx.request.json(); } catch (e) { return json({ error: "格式不对" }, 400); }

  // —— 截图：最多 5 张 → 去重校验 → AI 看图核验邀请满 3 人进 DeBox 二群 → 通过秒放行，存疑或 3 次不过转工单后台人工复核 ——
  if (b.action === "shots") {
    const a = String(b.a || "").toLowerCase(), id = String(b.id || "");
    const imgs = (Array.isArray(b.imgs) ? b.imgs : []).filter((s) => typeof s === "string" && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s)).slice(0, MAX_IMG);
    if (!isAddr(a)) return json({ error: "请先连接钱包" }, 400);
    if (!imgs.length) return json({ error: "没收到图片，请重新选一次截图" }, 400);
    if (imgs.some((s) => s.length > IMG_MAX)) return json({ error: "有一张截图太大了，请换一张手机截图再试" }, 400);
    if (imgs.some((s) => s.length < IMG_MIN)) return json({ error: "有截图太小（可能是白图），请重新截一张再试" }, 400);
    const m = await mine(kv, id, a); if (m.err) return m.err;
    const pri = await claimPrimaryOf(a);
    if (pri.ok === false) return json({ error: NEED_PRIMARY_ERR }, 400);
    if (pri.ok === null) return json({ error: "暂时未能核对主域名状态，请稍后再试一次" }, 503);
    const rl = await limit(kv, ctx); if (rl) return rl;

    // 截图哈希防重：防止把同一张邀请截图拿去领两笔奖
    const hs = [];
    for (const s of imgs) hs.push(await sha256Hex(s));
    for (const h of hs) {
      const usedBy = await kv.get("or:ih:" + h);
      if (usedBy && usedBy !== id) {
        return json({ error: "这张截图别的中奖钱包已经用过了，同一张邀请截图不能重复领奖。请上传你自己邀请 3 位好友进 DeBox 二群的新截图" }, 400);
      }
    }
    if (m.x.ai && !m.x.ai.ok && !m.x.aiRv && Array.isArray(m.x.lastH) && m.x.lastH.length === hs.length && hs.every((h) => m.x.lastH.includes(h))) {
      return json({ ok: true, st: m.st(), same: 1, ai: m.x.ai, tries: m.x.tries || 0, maxTries: PROOF_AI_TRIES, rv: false });
    }

    for (let i = 0; i < imgs.length; i++) await kv.put("or:proof:" + id + ":i" + i, imgs[i], { expirationTtl: TTL });
    for (const h of hs) await kv.put("or:ih:" + h, id, { expirationTtl: TTL });

    // 已经转人工复核的，补传替换截图直接通知人工看，不再重复调用 AI
    if (m.x.aiRv) {
      const m2 = await mine(kv, id, a, true); if (m2.err) return m2.err;
      m2.x.say = Object.assign({}, m2.x.say || {}, { n: imgs.length, at: Date.now() });
      m2.x.lastH = hs;
      notifyManual(ctx, kv, m2.x, "客户重新上传了 " + imgs.length + " 张截图，请人工复核。");
      await kv.put(m2.key, JSON.stringify(m2.pay));
      if (m2.wk) { try { await pinSet(kv, m2.x.id, { say: m2.x.say, aiRv: 1, lastH: hs }); } catch (e) {} }
      return json({ ok: true, st: m2.st(), rv: true, ai: m2.x.ai || null });
    }

    const cc = String((ctx.request.cf && ctx.request.cf.country) || "");
    const cn = fromHK(ctx.request) || !cc || /^(CN|HK|MO)$/.test(cc) ? 1 : 0;
    const res = await inviteReview(ctx.env, imgs, cn);

    const m2 = await mine(kv, id, a, true); if (m2.err) return m2.err;
    const now = Date.now();
    m2.x.say = Object.assign({}, m2.x.say || {}, { n: imgs.length, at: now });
    m2.x.lastH = hs;

    if (res.err) {
      m2.x.aiRv = 1;
      m2.x.ai = { ok: 0, n: 0, why: "AI 暂时繁忙，已自动转站长人工复核（一般当天处理）", at: now, err: res.err };
      notifyManual(ctx, kv, m2.x, "AI 看图暂忙（" + res.err + "），已上传 " + imgs.length + " 张截图转人工复核。");
    } else if (res.ok) {
      m2.x.ai = { ok: 1, n: res.inviteCount, why: res.why, at: now };
      m2.x.ok = { at: now, ai: 1 };
      delete m2.x.aiRv;
      notifyAiPass(ctx, kv, m2.x, res.why);
    } else {
      m2.x.tries = (Number(m2.x.tries) || 0) + 1;
      m2.x.ai = { ok: 0, n: res.inviteCount, why: res.why, at: now };
      if (m2.x.tries >= PROOF_AI_TRIES) {
        m2.x.aiRv = 1;
        notifyManual(ctx, kv, m2.x, "AI 连续 " + m2.x.tries + " 次未通过，最后一次说：" + res.why);
      } else if (m2.wk) {
        ctx.waitUntil(kv.delete("wk:cache").catch(() => {}));
      }
    }

    await kv.put(m2.key, JSON.stringify(m2.pay));
    if (m2.wk) {
      try {
        await pinSet(kv, m2.x.id, {
          say: m2.x.say,
          ai: m2.x.ai,
          aiRv: m2.x.aiRv ? 1 : 0,
          tries: m2.x.tries || 0,
          lastH: hs,
          ok: m2.x.ok || undefined
        });
      } catch (e) {}
    }
    return json({ ok: true, st: m2.st(), ai: m2.x.ai, tries: m2.x.tries || 0, maxTries: PROOF_AI_TRIES, rv: !!m2.x.aiRv });
  }

  // —— 上传过程留痕 ——
  if (b.action === "log") {
    const a = String(b.a || "").toLowerCase(), id = String(b.id || "");
    if (!isAddr(a)) return json({ ok: false });
    const m = await mine(kv, id, a);
    if (m.err) return json({ ok: false });
    const L = (await kv.get("or:uplog", "json")) || [];
    L.push({ t: Date.now(), a, id, ev: String(b.ev || "").slice(0, 20), info: String(b.info || "").slice(0, 160), ua: String(ctx.request.headers.get("user-agent") || "").slice(0, 160) });
    await kv.put("or:uplog", JSON.stringify(L.slice(-200)), { expirationTtl: 30 * 86400 });
    return json({ ok: true });
  }
  if (b.action === "logs") {
    if (!admOk(ctx.env, b.key)) return json({ error: "口令不对" }, 403);
    return json({ list: (await kv.get("or:uplog", "json")) || [] });
  }

  // —— 后台看凭证 ——
  if (b.action === "view") {
    if (!admOk(ctx.env, b.key)) return json({ error: "口令不对" }, 403);
    const id = String(b.id || "");
    if (b.video) {
      const r = await kv.getWithMetadata("or:proof:" + id + ":v", "arrayBuffer");
      if (!r || !r.value) return json({ error: "视频没找到（可能已过期）" }, 404);
      return new Response(r.value, { headers: { "content-type": (r.metadata && r.metadata.type) || "video/mp4", "cache-control": "no-store" } });
    }
    const d = await kv.get("or:proof:" + id + ":i" + (Number(b.n) || 0));
    if (!d) return json({ error: "截图没找到（可能已过期）" }, 404);
    return json({ img: d });
  }
  return json({ error: "不认识的操作" }, 400);
}
