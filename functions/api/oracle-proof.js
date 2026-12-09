// 📋 预言家 & OTC 周榜领奖申请（2026-12-04 升级：全部改为人工审核！填本人 DeBox 昵称 + 邀请的 3 位好友群昵称即可提交，截图/视频选传）
//   POST JSON  { action: "shots", a, id, dbx, inv, imgs?: [dataURL…] }   中奖人交好友名单与选传截图（0~5 张）→ 直接进工单后台人工审核
//   POST 二进制 ?video=1&id=…&a=…   正文就是视频文件                       中奖人交选传录屏视频（最多 20MB）→ 进工单后台人工审核
//   POST JSON  { action: "view", key, id, n }  /  { action: "view", key, id, video: 1 }   后台看图 / 看视频（口令走正文，不进网址）
// 存 KV：or:proof:<奖项编号>:i0..i4（图片 dataURL）、or:proof:<奖项编号>:v（视频原文件）、or:ih:<截图哈希>（防同一张图领两份），留 60 天。
// 不要求钱包签名：奖只会发到中奖钱包，别人乱传也领不走钱；全部由团队在工单后台核对后手动点「通过」才放行发奖。
import { needSay, payState, needBurn, payDue } from "../../lib/oracle.js";
import { pushInbox, OWNER } from "../../lib/inbox.js";
import { wkNeedSay, wkSayHas, wkState, loadPays, pinSet } from "../../lib/weekly.js";
import { clientIp } from "../../lib/clientip.js";
import { PROOF_MAX_IMG, sha256Hex, claimPrimaryOf, NEED_PRIMARY_ERR, evaluateRewardAutoPass } from "../../lib/invitereview.js";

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
    if (!again && !needBurn(x) && !x.ok && (!wkSayHas(x) || !!x.rej || (x.ai && !x.ai.ok && !x.aiRv)) && Date.now() > payDue(x)) {
      return { err: json({ error: "已经过了领奖截止时间，这笔奖按规则算放弃了，钱留在奖金钱包里滚到下一周" }, 400) };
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

function notifyManual(ctx, kv, x, detail) {
  if (x.kind === "week") ctx.waitUntil(kv.delete("wk:cache").catch(() => {}));
  ctx.waitUntil(pushInbox(kv, OWNER, "oracle", "🏆 领奖申请待人工审核\n" + labelOf(x) + "\n" + detail + "\n请到工单后台「中奖待认证」核对 DeBox「Ailgns OTC2群」确有 3 位受邀好友后点「通过」。", "#/feedback/admin").catch(() => {}));
}

export async function onRequestPost(ctx) {
  const kv = ctx.env.TEAM_KV;
  if (!kv) return json({ error: "数据库没连上" }, 503);
  const u = new URL(ctx.request.url);

  // —— 选传录屏视频：进工单后台人工审核 ——
  if (u.searchParams.get("video")) {
    const a = String(u.searchParams.get("a") || "").toLowerCase(), id = String(u.searchParams.get("id") || "");
    const dbx = String(u.searchParams.get("dbx") || "").trim().slice(0, 64);
    const inv = String(u.searchParams.get("inv") || "").trim().slice(0, 200);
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
    const now = Date.now();
    const hadRej = !!m2.x.rej;
    m2.x.say = Object.assign({}, m2.x.say || {}, { v: 1, vt: type, at: now }, dbx ? { dbx } : {}, inv ? { inv } : {});
    delete m2.x.rej;
    delete m2.x.ai;
    let verdict = null;
    if (m2.x.say.dbx && m2.x.say.inv) {
      verdict = await evaluateRewardAutoPass(kv, { id, a, amt: m2.x.amt, dbx: m2.x.say.dbx, inv: m2.x.say.inv, ip: clientIp(ctx.request) || "", hadRej });
    }
    if (verdict && verdict.pass) {
      m2.x.ok = { at: now, auto: 1, tier: verdict.tier, why: verdict.reason };
      delete m2.x.aiRv;
      delete m2.x.anom;
      if (m2.wk) ctx.waitUntil(kv.delete("wk:cache").catch(() => {}));
      await kv.put(m2.key, JSON.stringify(m2.pay));
      if (m2.wk) { try { await pinSet(kv, m2.x.id, { say: m2.x.say, ok: m2.x.ok, rejOff: now }); } catch (e) {} }
      const stNow = m2.st();
      const boxPg = m2.wk ? "#/weekly" : "#/oracle";
      const okTxt = stNow === "ready"
        ? "✅ 你的领奖资料已自动秒通过（" + labelOf(m2.x) + "）。机器人几分钟内把 AiLGNS 发到这个钱包。"
        : "✅ 你的领奖资料已自动秒通过（" + labelOf(m2.x) + "）。完成销毁名字后机器人立即自动把 AiLGNS 发到这个钱包。";
      ctx.waitUntil(pushInbox(kv, a, m2.wk ? "sys" : "oracle", okTxt, boxPg).catch(() => {}));
      return json({ ok: true, st: stNow, auto: true, rv: false, why: verdict.reason });
    }
    m2.x.aiRv = 1;
    if (verdict && verdict.anomalies && verdict.anomalies.length) m2.x.anom = verdict.anomalies;
    else delete m2.x.anom;
    delete m2.x.ok;
    const whoLine = (verdict && verdict.reason ? "⚠️ 大额异常拦截：" + verdict.reason + "\n" : "") + (m2.x.say.dbx ? "本人 DeBox：" + m2.x.say.dbx + "\n" : "") + (m2.x.say.inv ? "邀请昵称：" + m2.x.say.inv + "\n" : "");
    notifyManual(ctx, kv, m2.x, whoLine + "客户上传了补充录屏视频，请人工审核。");
    await kv.put(m2.key, JSON.stringify(m2.pay));
    if (m2.wk) { try { await pinSet(kv, m2.x.id, { say: m2.x.say, aiRv: 1, ...(m2.x.anom ? { anom: m2.x.anom } : {}), rejOff: now }); } catch (e) {} }
    return json({ ok: true, st: m2.st(), auto: false, rv: true, why: verdict ? verdict.reason : "" });
  }

  let b = {};
  try { b = await ctx.request.json(); } catch (e) { return json({ error: "格式不对" }, 400); }

  // —— 领奖申请（本人 DeBox 昵称 + 3 位受邀好友群昵称，截图 0~5 张选传）→ 全部直进工单后台人工审核 ——
  if (b.action === "shots") {
    const a = String(b.a || "").toLowerCase(), id = String(b.id || "");
    const dbx = String(b.dbx || "").trim().slice(0, 64);
    const inv = String(b.inv || "").trim().slice(0, 200);
    const imgs = (Array.isArray(b.imgs) ? b.imgs : []).filter((s) => typeof s === "string" && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s)).slice(0, MAX_IMG);
    if (!isAddr(a)) return json({ error: "请先连接钱包" }, 400);
    if (dbx.length < 2) return json({ error: "请填写你本人的 DeBox 昵称（至少 2 个字）" }, 400);
    if (inv.length < 2) return json({ error: "请填写邀请好友或邀请人的 DeBox 群昵称（至少 2 个字）" }, 400);
    if (imgs.some((s) => s.length > IMG_MAX)) return json({ error: "有一张截图太大了，请换一张手机截图再试" }, 400);
    if (imgs.some((s) => s.length < IMG_MIN)) return json({ error: "有截图太小（可能是白图），请重新截一张再试" }, 400);
    const m = await mine(kv, id, a); if (m.err) return m.err;
    const pri = await claimPrimaryOf(a);
    if (pri.ok === false) return json({ error: NEED_PRIMARY_ERR }, 400);
    if (pri.ok === null) return json({ error: "暂时未能核对主域名状态，请稍后再试一次" }, 503);
    const rl = await limit(kv, ctx); if (rl) return rl;

    // 选传截图哈希防重：防止把同一张截图拿去领两笔奖
    const hs = [];
    if (imgs.length) {
      for (const s of imgs) hs.push(await sha256Hex(s));
      for (const h of hs) {
        const usedBy = await kv.get("or:ih:" + h);
        if (usedBy && usedBy !== id) {
          return json({ error: "这张截图别的中奖钱包已经用过了，同一张截图不能重复领奖。可移除该图直接提交，或换新的截图" }, 400);
        }
      }
      for (let i = 0; i < imgs.length; i++) await kv.put("or:proof:" + id + ":i" + i, imgs[i], { expirationTtl: TTL });
      for (const h of hs) await kv.put("or:ih:" + h, id, { expirationTtl: TTL });
    }

    const m2 = await mine(kv, id, a, true); if (m2.err) return m2.err;
    const now = Date.now();
    const hadRej = !!m2.x.rej;
    const prevShots = (m2.x.say && m2.x.say.n) || 0;
    m2.x.say = Object.assign({}, m2.x.say || {}, { dbx, inv, n: imgs.length ? imgs.length : prevShots, at: now });
    if (imgs.length) m2.x.lastH = hs;
    delete m2.x.rej;
    delete m2.x.ai;

    const verdict = await evaluateRewardAutoPass(kv, { id, a, amt: m2.x.amt, dbx, inv, ip: clientIp(ctx.request) || "", hadRej });
    if (verdict.pass) {
      m2.x.ok = { at: now, auto: 1, tier: verdict.tier, why: verdict.reason };
      delete m2.x.aiRv;
      delete m2.x.anom;
      if (m2.wk) ctx.waitUntil(kv.delete("wk:cache").catch(() => {}));
      await kv.put(m2.key, JSON.stringify(m2.pay));
      if (m2.wk) {
        try {
          const patch = { say: m2.x.say, ok: m2.x.ok, rejOff: now };
          if (imgs.length) patch.lastH = hs;
          await pinSet(kv, m2.x.id, patch);
        } catch (e) {}
      }
      const stNow = m2.st();
      const boxPg = m2.wk ? "#/weekly" : "#/oracle";
      const okTxt = stNow === "ready"
        ? "✅ 你的领奖资料已自动秒通过（" + labelOf(m2.x) + "）。机器人几分钟内把 AiLGNS 发到这个钱包。"
        : "✅ 你的领奖资料已自动秒通过（" + labelOf(m2.x) + "）。完成销毁名字后机器人立即自动把 AiLGNS 发到这个钱包。";
      ctx.waitUntil(pushInbox(kv, a, m2.wk ? "sys" : "oracle", okTxt, boxPg).catch(() => {}));
      return json({ ok: true, st: stNow, auto: true, rv: false, why: verdict.reason });
    }

    m2.x.aiRv = 1;
    m2.x.anom = verdict.anomalies;
    delete m2.x.ok;

    notifyManual(ctx, kv, m2.x, "⚠️ 大额异常拦截：" + verdict.reason + "\n本人 DeBox：" + dbx + "\n邀请昵称：" + inv + (imgs.length ? "\n附带截图：" + imgs.length + " 张" : "\n（未附截图，直接在 DeBox 二群按昵称核对即可）"));
    await kv.put(m2.key, JSON.stringify(m2.pay));
    if (m2.wk) {
      try {
        const patch = { say: m2.x.say, aiRv: 1, anom: verdict.anomalies, rejOff: now };
        if (imgs.length) patch.lastH = hs;
        await pinSet(kv, m2.x.id, patch);
      } catch (e) {}
    }
    return json({ ok: true, st: m2.st(), auto: false, rv: true, why: verdict.reason });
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
