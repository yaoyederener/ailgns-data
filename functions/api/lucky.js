// 🎲 统一奖池「幸运随机空投」API（D1 原子状态机与引擎在 lib/lucky.js）
// 机器人全部走 POST + x-backup-key 请求头（彻底移除 URL query 密钥传递）
import { recoverAddress } from "../../lib/evmsig.js";
import { pushInbox, OWNER } from "../../lib/inbox.js";
import { clientIp, fromHK } from "../../lib/clientip.js";
import { eqSecret, adminKeyOk, readAdminKey, safeJsonBody, validateImageDataUrl, normRateIp } from "../../lib/sec.js";
import {
  AUTO_APPROVE_MAX_DAI, AI_MAX_TRIES, IMG_MIN, IMG_MAX, IMG_RE, CLAIM_DAYS, GRACE_MS, CLAIM_LEASE_MS, DRAW_MUTEX_MS, STUCK_MS,
  K_CFG, K_ROUND, K_DRAW, K_REG, K_APP, K_WIN, K_WIMG,
  NEED_AILGNS_JOIN_ERR, NEED_AILGNS_CLAIM_ERR, ailgnsPrimaryOf,
  isAddr, lc, sh, pidOf, sha256ImageDataUrl, ensureLuckySchema, acquireMutex, renewMutex, releaseMutex,
  joinSignText, appSignText, claimSignText, checkRecipientSafe, checkAilCoversDai, verifyLuckyPayoutTx, hasOnchainPayoutLog,
  wPut, mergeWinRow, pubW, readConservativePool, getCfg, roundOf, aiReviewDeboxPost,
  evalWallet, listRegistered, buildPoolSnapshot, drawTick, drawTickLocked, drawView, snapView,
} from "../../lib/lucky.js";

const json = (o, s) => Response.json(o, { status: s || 200, headers: { "cache-control": "no-store" } });
const admOk = (env, k) => adminKeyOk(env, k);
const botOk = (env, req) => eqSecret(req.headers.get("x-backup-key") || "", env.BACKUP_KEY);
const SIGN_TTL_MS = 10 * 60e3;
const CLAIM_SIGN_TTL_MS = 15 * 60e3;

function isCnReq(req) {
  try {
    if (fromHK(req)) return true;
    const cc = String((req.cf && req.cf.country) || "").toUpperCase();
    return cc === "CN" || cc === "HK" || cc === "MO";
  } catch (e) { return true; }
}

async function rateLimit(kv, req, prefix, ms) {
  const key = "lk:rl:" + prefix + ":" + normRateIp(clientIp(req));
  const now = Date.now();
  if (now - Number((await kv.get(key)) || 0) < ms) return false;
  await kv.put(key, String(now), { expirationTtl: 60 });
  return true;
}

async function cachedPublic(db, kv, round, ctx) {
  const cache = caches.default;
  const ck = new Request("https://ailgns.dev/api/lucky/_pub?r=" + round);
  try { const hit = await cache.match(ck); if (hit) return await hit.json(); } catch (e) {}
  const [dv, regs, cfg] = await Promise.all([drawView(db, kv, round), listRegistered(kv, true).catch(() => []), getCfg(kv)]);
  const out = {
    round, pool: dv.pool,
    cfg: { autoDraw: false, minDraw: cfg.minDraw, minManual: cfg.minManual, cooldownH: cfg.cooldownH, autoApproveMax: AUTO_APPROVE_MAX_DAI, claimDays: CLAIM_DAYS },
    stats: { registered: regs.length, eligibleReg: regs.filter((x) => Number((x.m && x.m.t) || 0) > 0).length, totalPaidCount: dv.totalPaidCount, totalPaidDai: dv.totalPaidDai },
    draws: dv.draws, paid: dv.paid, at: Date.now(),
  };
  try { ctx.waitUntil(cache.put(ck, Response.json(out, { headers: { "cache-control": "public, max-age=30" } }))); } catch (e) {}
  return out;
}

async function bustCache(round) {
  try { await caches.default.delete(new Request("https://ailgns.dev/api/lucky/_pub?r=" + round)); } catch (e) {}
}

export async function onRequestGet(ctx) {
  const kv = ctx.env.TEAM_KV, db = ctx.env.CNH_DB || null;
  if (!kv || !db) return json({ error: "随机空投数据服务暂不可用，请稍后再试" }, 503);
  const u = new URL(ctx.request.url);
  const now = Date.now();

  try {
    if (u.searchParams.get("snap")) {
      const v = await snapView(kv, Number(u.searchParams.get("snap")) || 0);
      return v ? json(v) : json({ error: "未找到该期抽签快照" }, 404);
    }
    const round = await roundOf(kv);
    const pub = await cachedPublic(db, kv, round, ctx);
    const a = lc(u.searchParams.get("a") || "");
    if (isAddr(a)) {
      if (!(await rateLimit(kv, ctx.request, "me", 1500))) return json({ ...pub, me: null, rateLimited: true });
      await ensureLuckySchema(db);
      const [me, myRowsQ] = await Promise.all([
        evalWallet(db, kv, a, now),
        db.prepare("SELECT * FROM lucky_wins WHERE a = ? AND st != 'staging' ORDER BY r DESC LIMIT 25").bind(a).all(),
      ]);
      const d1Rows = (myRowsQ && myRowsQ.results) || [];
      const kvObjs = await Promise.all(d1Rows.map((x) => kv.get(K_WIN(x.r, a), "json").catch(() => null)));
      return json({ ...pub, me: me ? { ...me, wins: d1Rows.map((x, idx) => pubW(mergeWinRow(x, kvObjs[idx]))) } : null });
    }
    return json(pub);
  } catch (e) {
    return json({ error: "空投数据加载失败，请稍后刷新" }, 503);
  }
}

export async function onRequestPost(ctx) {
  const kv = ctx.env.TEAM_KV, db = ctx.env.CNH_DB || null;
  if (!kv || !db) return json({ error: "数据库暂未连接（fail-closed）" }, 503);
  const parsed = await safeJsonBody(ctx.request, 3 * 1024 * 1024);
  if (!parsed.ok) return json({ error: "请求格式不对" }, 400);
  const b = parsed.body;
  const reqKey = readAdminKey(ctx.request, b);
  const env = ctx.env, now = Date.now(), A = String((b && b.action) || "");

  try {
    await ensureLuckySchema(db);

    // ── 0. 机器人推进开奖（仅限 x-backup-key 请求头）─────────────────────────
    if (A === "draw_tick") {
      if (!(await botOk(env, ctx.request))) return new Response("forbidden", { status: 403 });
      const res = await drawTick(env, db, kv, now);
      if (res && res.round && Array.isArray(res.log) && res.log.length > 0) ctx.waitUntil(bustCache(res.round));
      return json(res);
    }

    // ── 1. 免费一键登记入池（0 Gas 签名 + D1 原子邀请绑定）──────────────────
    if (A === "join") {
      if (!(await rateLimit(kv, ctx.request, "join", 4000))) return json({ error: "操作太频繁，请稍候几秒再试" }, 429);
      const a = lc(b.a || ""), ref = isAddr(b.ref) && lc(b.ref) !== a ? lc(b.ref) : "", ts = Number(b.ts);
      if (!isAddr(a)) return json({ error: "钱包地址格式不对" }, 400);
      if (!(ts > 0) || Math.abs(now - ts) > SIGN_TTL_MS) return json({ error: "签名已过期，请重新点击登记" }, 400);
      let signer = "";
      try { signer = lc(recoverAddress(joinSignText(a, ts, ref), String(b.sig || ""))); } catch (e) {}
      if (signer !== a) return json({ error: "钱包签名核对失败，请用当前钱包重新签名" }, 400);

      const safe = await checkRecipientSafe(kv, a);
      if (!safe.ok) return json({ error: safe.reason }, 403);
      const ev = await evalWallet(db, kv, a, now);
      if (!ev || ev.primary === null) {
        return json({ error: (ev && ev.primaryErr) || "暂时未能核对链上 .ailgns 主域名，请稍后再试" }, 503);
      }
      if (!ev.weight.eligible) {
        const msg = ev.primaryReason === "stolen_domain" ? "当前绑定的主域名处于被盗名单中，无法参与幸运随机空投" : NEED_AILGNS_JOIN_ERR;
        return json({ error: msg, me: ev }, 400);
      }

      const prev = await kv.get(K_REG(a), "json");
      const findW = (k) => ev.weight.items.find((x) => x.k === k) || {};
      const genItem = findW("genesis"), otcItem = findW("otc"), vipItem = findW("vip"), lpItem = findW("lp");

      // 先落 D1 邀请关系再写 KV 登记，防止 D1 瞬时异常导致重试时因 prev 已存在永久丢失邀请权重
      if (ref && !prev) {
        const refSafe = await checkRecipientSafe(kv, ref);
        if (refSafe.ok) {
          const domName = lc(ev.primary || "");
          const domOnly = !(genItem.w || 0) && !(otcItem.w || 0) && !(vipItem.w || 0) && !(lpItem.w || 0) && !!domName;
          let allowBind = true;
          if (domOnly) {
            const dup = await db.prepare("SELECT referee FROM lucky_refs WHERE primary_domain = ? LIMIT 1").bind(domName).first();
            if (dup && lc(dup.referee) !== a) allowBind = false;
          }
          if (allowBind) {
            await db.prepare("INSERT OR IGNORE INTO lucky_refs (referee, referrer, primary_domain, created_at) VALUES (?, ?, ?, ?)").bind(a, ref, domName, now).run();
          }
        }
      }

      const rec = { a, at: (prev && prev.at) || now, upAt: now, t: ev.weight.total, tags: ev.weight.tags, gen: genItem.count || 0 };
      await kv.put(K_REG(a), JSON.stringify(rec), { metadata: { t: ev.weight.total, ov: otcItem.vol || 0, vt: vipItem.tier || 0, app: ev.hasApp ? 1 : 0 } });

      ctx.waitUntil(bustCache(await roundOf(kv)));
      return json({ ok: true, already: !!prev, me: { ...ev, registered: true, regAt: rec.at } });
    }

    // ── 2. App 打卡永久 +2 幸运签（仅允许已具备生态资格或已登记钱包写键，防空号灌爆 KV）──
    if (A === "app_checkin") {
      if (!(await rateLimit(kv, ctx.request, "app", 4000))) return json({ error: "操作太频繁，请稍后再试" }, 429);
      const a = lc(b.a || ""), ts = Number(b.ts);
      if (!isAddr(a)) return json({ error: "钱包地址格式不对" }, 400);
      if (!(ts > 0) || Math.abs(now - ts) > SIGN_TTL_MS) return json({ error: "签名已过期，请重新点击打卡" }, 400);
      let signer = "";
      try { signer = lc(recoverAddress(appSignText(a, ts), String(b.sig || ""))); } catch (e) {}
      if (signer !== a) return json({ error: "签名核对失败，请用当前钱包重新签名" }, 400);

      const safe = await checkRecipientSafe(kv, a);
      if (!safe.ok) return json({ error: safe.reason }, 403);
      const preEv = await evalWallet(db, kv, a, now);
      if (!preEv || preEv.primary === null) {
        return json({ error: (preEv && preEv.primaryErr) || "暂时未能核对链上 .ailgns 主域名，请稍后再试" }, 503);
      }
      if (!preEv.weight.eligible) {
        const msg = preEv.primaryReason === "stolen_domain" ? "当前绑定的主域名处于被盗名单中，无法打卡加签" : "请先注册并绑定有效的 .ailgns 主域名（设为我的主名字），再进行 App 打卡激活 +2 幸运签";
        return json({ error: msg, me: preEv }, 400);
      }

      const prev = await kv.get(K_APP(a), "json");
      if (!prev) await kv.put(K_APP(a), JSON.stringify({ a, at: now, ua: String(b.mode || "app").slice(0, 24) }));
      const ev = await evalWallet(db, kv, a, now);
      if (ev && ev.registered) {
        const findW = (k) => ev.weight.items.find((x) => x.k === k) || {};
        await kv.put(K_REG(a), JSON.stringify({ a, at: ev.regAt || now, upAt: now, t: ev.weight.total, tags: ev.weight.tags, gen: findW("genesis").count || 0 }), {
          metadata: { t: ev.weight.total, ov: findW("otc").vol || 0, vt: findW("vip").tier || 0, app: 1 },
        });
      }
      return json({ ok: true, already: !!prev, me: ev });
    }

    // ── 3. 中奖人极简两步领奖（D1 原子 checking 租约 + 二进制图去重 + AI 审图）──
    if (A === "claim") {
      if (!(await rateLimit(kv, ctx.request, "claim", 8000))) return json({ error: "提交太频繁，请等 10 秒再试" }, 429);
      const a = lc(b.a || ""), r = Number(b.r), ts = Number(b.ts);
      if (!isAddr(a) || !(r >= 1)) return json({ error: "参数不对，请刷新页面再试" }, 400);
      if (!(ts > 0) || Math.abs(now - ts) > CLAIM_SIGN_TTL_MS) return json({ error: "领奖签名已过期，请重新点击提交" }, 400);
      let signer = "";
      try { signer = lc(recoverAddress(claimSignText(r, a, ts), String(b.sig || ""))); } catch (e) {}
      if (signer !== a) return json({ error: "签名核对失败，请用中奖钱包本人签名提交" }, 400);

      const rawImg = String(b.img || "");
      if (!rawImg || rawImg.length > IMG_MAX || !IMG_RE.test(rawImg)) return json({ error: "请上传 1 张清晰有效的 DeBox 宣传帖截图（JPG / PNG / WebP）" }, 400);
      if (rawImg.length < IMG_MIN) return json({ error: "截图太小或为空白图，请重新截一张上传" }, 400);
      const iv = validateImageDataUrl(rawImg.replace(/\s+/g, ""), { maxLen: IMG_MAX, minBytes: 128 });
      if (!iv.ok) return json({ error: iv.error }, 400);
      const img = iv.dataUrl;
      const imgHash = await sha256ImageDataUrl(img);
      if (!imgHash) return json({ error: "图片编码异常，请重新截屏上传" }, 400);

      const dbx = String(b.dbx || "").trim().slice(0, 64);
      const postUrl = String(b.postUrl || "").trim().slice(0, 200);
      if (postUrl && !/^https?:\/\//i.test(postUrl)) return json({ error: "帖子链接格式不对，请填 https:// 开头链接或留空" }, 400);

      // 确认该期已在 D1 lucky_rounds 正式发布（st === 'drawn'）且单据非 staging，杜绝分批落库中途提前领奖
      const d1Round = await db.prepare("SELECT st FROM lucky_rounds WHERE r = ?").bind(r).first();
      if (!d1Round || d1Round.st !== "drawn") return json({ error: "该期开奖尚未发布完毕，请稍候 1 分钟再领奖" }, 409);

      const myPid = "lk:" + r + ":" + a;
      const d1Pre = await db.prepare("SELECT * FROM lucky_wins WHERE pid = ?").bind(myPid).first();
      if (!d1Pre || d1Pre.st === "staging") return json({ error: "未找到该期已发布的中奖记录，请确认已连接中奖钱包" }, 404);
      if (d1Pre.st === "ok" || d1Pre.st === "lock" || d1Pre.st === "paid") return json({ error: "这笔空投已审核通过或已发放，无需重复提交" }, 400);
      if (d1Pre.st === "rv") return json({ error: "你的领奖截图正在等待站长复核，请耐心等候" }, 400);
      if (d1Pre.st === "checking" && Number(d1Pre.claim_exp || 0) > now) return json({ error: "你的截图正在 AI 审图中，请稍候几秒刷新查看" }, 409);
      if (d1Pre.st === "gone" || now > Number(d1Pre.due) + GRACE_MS) return json({ error: "已超过领奖截止时间，该笔奖金已作废滚回奖池" }, 400);
      if (ts <= Number(d1Pre.last_sig_at || 0)) return json({ error: "该领奖签名已使用过，请重新签名提交" }, 400);

      const pri = await ailgnsPrimaryOf(a);
      if (pri.ok === false) {
        return json({ error: pri.reason === "stolen_domain" ? "当前绑定的主域名在被盗名单中，无法领奖" : NEED_AILGNS_CLAIM_ERR }, 400);
      }
      if (pri.ok === null) return json({ error: pri.err || "暂时未能核对链上 .ailgns 主域名，请稍后再试" }, 503);
      const safe = await checkRecipientSafe(kv, a);
      if (!safe.ok) return json({ error: safe.reason }, 403);

      const prevSt = d1Pre.st === "bad" ? "bad" : "up";
      const claimNonce = crypto.randomUUID();
      const leaseNow = Date.now();
      const acq = await db
        .prepare(
          "UPDATE lucky_wins SET st = 'checking', claim_nonce = ?, claim_exp = ?, last_sig_at = ?, updated_at = ? " +
          "WHERE pid = ? AND (st IN ('up', 'bad') OR (st = 'checking' AND claim_exp <= ?)) AND ? <= due + ? AND ? > last_sig_at"
        )
        .bind(claimNonce, leaseNow + CLAIM_LEASE_MS, ts, leaseNow, myPid, leaseNow, now, GRACE_MS, ts)
        .run();
      if (!acq || !acq.meta || Number(acq.meta.changes) !== 1) return json({ error: "领奖状态刚已变动或正在审图中，请刷新重试" }, 409);

      await db.prepare("INSERT OR IGNORE INTO lucky_imghash (img_hash, pid, created_at) VALUES (?, ?, ?)").bind(imgHash, myPid, now).run();
      const imgOwner = await db.prepare("SELECT pid FROM lucky_imghash WHERE img_hash = ?").bind(imgHash).first();
      if (!imgOwner || imgOwner.pid !== myPid) {
        await db.prepare("UPDATE lucky_wins SET st = ?, claim_nonce = '', claim_exp = 0, updated_at = ? WHERE pid = ? AND st = 'checking' AND claim_nonce = ?").bind(prevSt, now, myPid, claimNonce).run();
        return json({ error: "这张截图已被其他钱包或期次领奖使用，请本人发 DeBox 宣传帖后重新截一张新图" }, 400);
      }

      await kv.put(K_WIMG(r, a), img, { expirationTtl: 60 * 86400 });
      const w = mergeWinRow(d1Pre, (await kv.get(K_WIN(r, a), "json")) || {});
      w.st = "checking"; w.lastSigAt = ts; w.dbx = dbx; w.postUrl = postUrl; w.shots = 1; w.imgHash = imgHash; w.primary = pri.name; w.upAt = now; w.rej = "";

      let ai;
      try { ai = await aiReviewDeboxPost(env, img, isCnReq(ctx.request)); } catch (e) { ai = { err: "AI 审图异常" }; }

      let nextSt = "bad", autoApproved = false, respWhy = "";
      if (ai.err) {
        w.errs = Number(w.errs || 0) + 1;
        w.ai = { ok: 0, why: "AI 暂未看图（" + ai.err + "），已自动转交站长复核", at: now };
        nextSt = "rv"; respWhy = w.ai.why;
      } else {
        w.ai = { ok: ai.ok ? 1 : 0, isDeboxPost: ai.isDeboxPost, mentionsBrand: ai.mentionsBrand, fake: ai.fake, why: ai.why, at: now };
        if (ai.ok) {
          if (Number(w.dai) <= AUTO_APPROVE_MAX_DAI) { nextSt = "ok"; autoApproved = true; w.ok = { at: now, by: "ai", why: ai.why }; respWhy = ai.why; }
          else { nextSt = "rv"; respWhy = "AI 初审已通过！本笔超过 " + AUTO_APPROVE_MAX_DAI + " DAI，已转站长一键复核放行。"; }
        } else {
          w.tries = Number(w.tries || 0) + 1;
          if (w.tries >= AI_MAX_TRIES) { nextSt = "rv"; respWhy = "已达 " + AI_MAX_TRIES + " 次审图，已自动转站长人工复核。"; }
          else { nextSt = "bad"; respWhy = ai.why; }
        }
      }

      const fin = await db
        .prepare("UPDATE lucky_wins SET st = ?, claim_nonce = '', claim_exp = 0, updated_at = ? WHERE pid = ? AND st = 'checking' AND claim_nonce = ?")
        .bind(nextSt, Date.now(), myPid, claimNonce)
        .run();
      if (!fin || !fin.meta || Number(fin.meta.changes) !== 1) return json({ error: "领奖状态已变更，请刷新查看最新状态" }, 409);

      w.st = nextSt;
      await wPut(kv, w);
      ctx.waitUntil(bustCache(await roundOf(kv)));
      if (autoApproved) {
        try { await pushInbox(kv, w.a, "sys", "✅ 幸运随机空投领奖已通过 AI 秒审（第 " + w.r + " 期，" + w.dai + " DAI），机器人几分钟内自动买成 AiLGNS 发到你的钱包。", "#/lucky"); } catch (e) {}
      } else if (nextSt === "rv") {
        try { await pushInbox(kv, OWNER, "sys", "🎲 幸运随机空投待复核：第 " + w.r + " 期 · " + (w.primary || sh(w.a)) + " · " + w.dai + " DAI（" + (ai.err || ai.why) + "）", "#/lucky/admin"); } catch (e) {}
      }
      return json({ ok: true, st: nextSt, auto: autoApproved, why: respWhy, me: pubW(w) });
    }

    // ── 4. 站长管理后台（FEEDBACK_KEY 或 BACKUP_KEY）────────────────────────
    if (["admin_list", "view", "approve", "reject", "config", "trigger_draw", "force_unlock", "settle_lock", "cancel_draw"].includes(A)) {
      if (!(await admOk(env, reqKey))) return json({ error: "后台口令不对" }, 403);
      const round = await roundOf(kv);

      if (A === "admin_list") {
        const [d1WinsQ, cfg, regs, dv] = await Promise.all([
          db.prepare("SELECT * FROM lucky_wins WHERE st != 'staging' ORDER BY CASE st WHEN 'rv' THEN 0 WHEN 'ok' THEN 1 WHEN 'lock' THEN 2 WHEN 'checking' THEN 3 WHEN 'bad' THEN 4 WHEN 'up' THEN 5 WHEN 'paid' THEN 6 ELSE 7 END, r DESC, dai DESC LIMIT 120").all(),
          getCfg(kv),
          listRegistered(kv, true).catch(() => []),
          drawView(db, kv, round),
        ]);
        const d1Rows = (d1WinsQ && d1WinsQ.results) || [];
        const kvMetas = await Promise.all(d1Rows.map((x) => kv.get(K_WIN(x.r, lc(x.a)), "json").catch(() => null)));
        const list = d1Rows.map((x, idx) => {
          const kvW = kvMetas[idx] || {};
          return { id: x.pid, r: Number(x.r), a: lc(x.a), tier: x.tier || "lucky", rank: Number(x.rank || 0), amt: Number(x.dai), ail: Number(x.ail || 0), st: x.st, due: Number(x.due), tx: x.tx_hash || "", dbx: kvW.dbx || "", postUrl: kvW.postUrl || "", auto: !!(kvW.ok && kvW.ok.by === "ai"), why: kvW.rej || (kvW.ai && kvW.ai.why) || "" };
        });
        return json({ ok: true, round, pool: dv.pool, cfg, registered: regs.length, eligibleReg: regs.filter((x) => Number((x.m && x.m.t) || 0) > 0).length, draws: dv.draws, list });
      }

      if (A === "view") {
        const p = pidOf(b.id);
        if (!p) return json({ error: "编号不对" }, 400);
        const img = await kv.get(K_WIMG(p.r, p.a));
        return img ? json({ ok: true, img }) : json({ error: "截图已过期或未上传" }, 404);
      }

      if (A === "config") {
        const cur = await getCfg(kv);
        const next = {
          autoDraw: false,
          minDraw: b.minDraw !== undefined ? Math.max(20, Math.min(100000, Number(b.minDraw) || cur.minDraw)) : cur.minDraw,
          minManual: b.minManual !== undefined ? Math.max(10, Math.min(10000, Number(b.minManual) || cur.minManual)) : cur.minManual,
          cooldownH: b.cooldownH !== undefined ? Math.max(1, Math.min(720, Number(b.cooldownH) || cur.cooldownH)) : cur.cooldownH,
          minParticipants: b.minParticipants !== undefined ? Math.max(1, Math.min(100, Number(b.minParticipants) || cur.minParticipants)) : cur.minParticipants,
        };
        await kv.put(K_CFG, JSON.stringify(next));
        await bustCache(round);
        return json({ ok: true, cfg: next });
      }

      // 卡死期次安全取消阀：禁止取消已发布期次；支持原子清理卡在 staging 的未发布行并同步标记 lucky_rounds='cancelled'
      if (A === "cancel_draw") {
        const mOwner = "cancel:" + crypto.randomUUID();
        if (!(await acquireMutex(db, "draw", mOwner, DRAW_MUTEX_MS, now))) return json({ error: "开奖状态机运行中，请稍候再试" }, 409);
        try {
          const targetR = Number(b.r) || (round - 1);
          const dr = targetR >= 1 ? await kv.get(K_DRAW(targetR), "json") : null;
          if (!dr || (dr.st !== "close" && dr.st !== "commit")) return json({ error: "仅支持取消未发布的 close/commit 期次" }, 400);
          const pubWins = await db.prepare("SELECT COUNT(*) AS n FROM lucky_wins WHERE r = ? AND st != 'staging'").bind(targetR).first();
          if (Number((pubWins && pubWins.n) || 0) > 0) return json({ error: "该期已公开发布中奖记录，禁止取消" }, 400);
          await db.batch([
            db.prepare("DELETE FROM lucky_wins WHERE r = ? AND st = 'staging'").bind(targetR),
            db.prepare("INSERT INTO lucky_rounds (r, st, snap_hash, seed_block, budget, updated_at) VALUES (?, 'cancelled', '', 0, 0, ?) ON CONFLICT(r) DO UPDATE SET st = 'cancelled', updated_at = excluded.updated_at WHERE lucky_rounds.st IN ('commit', 'staging')").bind(targetR, now),
          ]);
          dr.st = "cancelled"; dr.why = "站长后台手动取消卡住期次";
          await kv.put(K_DRAW(targetR), JSON.stringify(dr));
          await bustCache(round);
          return json({ ok: true, r: targetR });
        } finally { await releaseMutex(db, "draw", mOwner); }
      }

      // 管理员卡单安全解锁阀：严格要求链上零转出且锁超 STUCK_MS（若链上已存在任意带暗号转出则硬拦截，必须走 settle_lock 核销严禁全额重发）
      if (A === "force_unlock") {
        const p = pidOf(b.id);
        if (!p) return json({ error: "编号不对" }, 400);
        const myPid = "lk:" + p.r + ":" + p.a;
        const d1Row = await db.prepare("SELECT * FROM lucky_wins WHERE pid = ?").bind(myPid).first();
        if (!d1Row || d1Row.st !== "lock" || d1Row.tx_hash) return json({ error: "仅支持解锁未记 tx 的 lock 卡单" }, 400);
        if (now - Number(d1Row.lock_at || 0) < STUCK_MS) return json({ error: "锁定未满 30 分钟，暂不可强制解锁" }, 400);
        const d1Round = await db.prepare("SELECT seed_block FROM lucky_rounds WHERE r = ?").bind(p.r).first();
        const dr = await kv.get(K_DRAW(p.r), "json");
        const scan = await hasOnchainPayoutLog(p.a, myPid, (d1Round && d1Round.seed_block) || (dr && dr.seedBlock));
        if (scan.found === null) return json({ error: scan.err || "链上状态暂不可核实" }, 503);
        if (scan.found === true) return json({ error: "链上已存在带本笔暗号的转出（共 " + scan.count + " 笔，累计 " + scan.totalAil + " AiLGNS，末笔 " + scan.lastTx + "），禁止解锁全额重发！核对补齐后请调用 settle_lock 核销" }, 409);
        const upd = await db
          .prepare("UPDATE lucky_wins SET st = 'ok', lock_id = '', lock_at = 0, updated_at = ? WHERE pid = ? AND st = 'lock' AND tx_hash = '' AND lock_at = ?")
          .bind(now, myPid, Number(d1Row.lock_at))
          .run();
        if (!upd || !upd.meta || Number(upd.meta.changes) !== 1) return json({ error: "状态刚已变更，请刷新" }, 409);
        const w = mergeWinRow({ ...d1Row, st: "ok", lock_at: 0 }, (await kv.get(K_WIN(p.r, p.a), "json")) || {});
        delete w.lockId;
        await wPut(kv, w);
        return json({ ok: true, st: "ok" });
      }

      // 管理员卡单链上核销阀：全区间实扫累计 totalVal+lastTx；若累计折算不足 60% 需显式传 confirmPartial:true 防止误销未补差单
      if (A === "settle_lock") {
        const p = pidOf(b.id);
        if (!p) return json({ error: "编号不对" }, 400);
        const myPid = "lk:" + p.r + ":" + p.a;
        const d1Row = await db.prepare("SELECT * FROM lucky_wins WHERE pid = ?").bind(myPid).first();
        if (!d1Row || d1Row.st !== "lock" || d1Row.tx_hash) return json({ error: "仅支持核销未记 tx 的 lock 卡单" }, 400);
        const d1Round = await db.prepare("SELECT seed_block FROM lucky_rounds WHERE r = ?").bind(p.r).first();
        const dr = await kv.get(K_DRAW(p.r), "json");
        const scan = await hasOnchainPayoutLog(p.a, myPid, (d1Round && d1Round.seed_block) || (dr && dr.seedBlock));
        if (scan.found === null) return json({ error: scan.err || "链上状态暂不可核实" }, 503);
        if (!scan.found || !scan.lastTx || !(scan.totalAil > 0)) return json({ error: "链上未查到带本笔暗号的 AiLGNS 转出记录，不可核销为已发" }, 400);
        const cov = await checkAilCoversDai(scan.totalVal, Number(d1Row.dai), scan.lastBlock);
        if (cov.ok === null && !b.confirmPartial) return json({ error: cov.err || "链上参考价暂不可读" }, 503);
        if (cov.ok === false && !b.confirmPartial) {
          return json({ error: "链上累计到账仅 " + scan.totalAil + " AiLGNS（共 " + scan.count + " 笔），低于应付 " + d1Row.dai + " DAI 的 60%；如已线下补齐或确认核销，请携带 confirmPartial:true 提交", partial: true, totalAil: scan.totalAil, count: scan.count, lastTx: scan.lastTx }, 400);
        }
        const upd = await db
          .prepare("UPDATE lucky_wins SET st = 'paid', tx_hash = ?, ail = ?, updated_at = ? WHERE pid = ? AND st = 'lock' AND tx_hash = ''")
          .bind(scan.lastTx, scan.totalAil, now, myPid)
          .run();
        if (!upd || !upd.meta || Number(upd.meta.changes) !== 1) return json({ error: "状态刚已变更，请刷新" }, 409);
        const w = mergeWinRow({ ...d1Row, st: "paid", tx_hash: scan.lastTx, ail: scan.totalAil }, (await kv.get(K_WIN(p.r, p.a), "json")) || {});
        w.paidAt = now; w.settledBy = "admin";
        await wPut(kv, w);
        await bustCache(round);
        try { await pushInbox(kv, w.a, "sys", "✅ 幸运随机空投奖金已核验到账！第 " + w.r + " 期共到账 " + scan.totalAil + " AiLGNS。", "#/scan/" + w.a); } catch (e) {}
        return json({ ok: true, st: "paid", tx: scan.lastTx, ail: scan.totalAil, count: scan.count });
      }

      if (A === "trigger_draw") {
        const mOwner = "manual:" + crypto.randomUUID();
        if (!(await acquireMutex(db, "draw", mOwner, DRAW_MUTEX_MS, now))) return json({ error: "开奖状态机正在运行中，请稍候几秒再试" }, 409);
        try {
          const curRound = await roundOf(kv);
          const cfg = await getCfg(kv);
          const activeD1 = await db.prepare("SELECT r, st FROM lucky_rounds WHERE st IN ('commit', 'staging') LIMIT 1").first();
          if (activeD1) return json({ error: "D1 第 " + activeD1.r + " 期仍在进行中（" + activeD1.st + "），请等待完成" }, 400);
          const prevDr = curRound > 1 ? await kv.get(K_DRAW(curRound - 1), "json") : null;
          if (curRound > 1 && !prevDr) return json({ error: "上期数据正在边缘同步中，请 1 分钟后重试" }, 503);
          if (prevDr && (prevDr.st === "close" || prevDr.st === "commit")) return json({ error: "第 " + prevDr.r + " 期正在开奖进行中，请等待完成" }, 400);
          if (prevDr && prevDr.st === "drawn" && Number(prevDr.told || 0) < (prevDr.list || []).length) return json({ error: "上期中奖站内信尚未发完，请稍候 1 分钟再开下一期" }, 400);
          if ((await kv.get(K_DRAW(curRound), "json")) || (await db.prepare("SELECT r FROM lucky_rounds WHERE r = ?").bind(curRound).first())) {
            return json({ error: "第 " + curRound + " 期已创建，请勿重复点击" }, 400);
          }

          // 严格保守核算顺序：先读 D1 负债 → 再读链上 DAI 余额（绝不并发，杜绝已付奖金重复计入可用预算）
          const { pool } = await readConservativePool(db, prevDr);
          if (pool.avail < cfg.minManual) return json({ error: "当前可用奖池 " + pool.avail + " DAI，需满 " + cfg.minManual + " DAI 才可手动开奖" }, 400);
          const snapPreview = await buildPoolSnapshot(db, kv, now);
          if (!(await renewMutex(db, "draw", mOwner, DRAW_MUTEX_MS))) return json({ error: "开奖互斥锁已超时，请重试" }, 409);
          if (snapPreview.length < cfg.minParticipants) return json({ error: "合格钱包仅 " + snapPreview.length + "/" + cfg.minParticipants + " 人，未达开奖门槛" }, 400);
          // 快照结束后再保守复核一次余额，确保最新 avail 覆盖预算
          const { pool: pool2 } = await readConservativePool(db, prevDr);
          if (pool2.avail < cfg.minManual) return json({ error: "最新可用奖池 " + pool2.avail + " DAI，不足手动开奖门槛" }, 400);

          const nextDr = { r: curRound, st: "close", manual: true, closeAt: now, bal: pool2.bal, owed: pool2.owed, avail: pool2.avail, drawBudget: pool2.avail };
          await kv.put(K_DRAW(curRound), JSON.stringify(nextDr));
          await kv.put(K_ROUND, JSON.stringify({ no: curRound + 1 }));
          const tick = await drawTickLocked(env, db, kv, now, mOwner);
          await bustCache(curRound);
          await bustCache(curRound + 1);
          return json({ ok: true, round: curRound, pool, tick });
        } finally { await releaseMutex(db, "draw", mOwner); }
      }

      if (A === "approve" || A === "reject") {
        const p = pidOf(b.id);
        if (!p) return json({ error: "没有这一笔中奖记录" }, 404);
        const myPid = "lk:" + p.r + ":" + p.a;
        const d1Row = await db.prepare("SELECT * FROM lucky_wins WHERE pid = ?").bind(myPid).first();
        if (!d1Row || d1Row.st === "staging") return json({ error: "没有这一笔已发布的中奖记录" }, 404);
        if (d1Row.st === "paid" || d1Row.st === "lock") return json({ error: "这笔已经发出或正在自动发币中，不能修改" }, 400);
        if (d1Row.st === "gone") return json({ error: "该笔奖金已过期滚回奖池，严禁复活" }, 400);
        if (d1Row.st === "checking" && Number(d1Row.claim_exp || 0) > now) return json({ error: "该笔正在 AI 审图中，请稍候再操作" }, 409);

        const w = mergeWinRow(d1Row, (await kv.get(K_WIN(p.r, p.a), "json")) || {});

        if (A === "reject") {
          const why = String(b.why || "截图未满足 DeBox 宣传帖要求，请发帖后重新截图上传").trim().slice(0, 140);
          // 临近或超过截止后被人工退回的 rv / ok 单，统一给 24 小时补传窗口防误杀
          const nextDue = (d1Row.st === "rv" || d1Row.st === "ok") ? Math.max(Number(d1Row.due), now + 24 * 3600e3) : Number(d1Row.due);
          const upd = await db
            .prepare("UPDATE lucky_wins SET st = 'bad', due = ?, claim_nonce = '', claim_exp = 0, updated_at = ? WHERE pid = ? AND (st IN ('up', 'bad', 'rv', 'ok') OR (st = 'checking' AND claim_exp <= ?))")
            .bind(nextDue, now, myPid, now)
            .run();
          if (!upd || !upd.meta || Number(upd.meta.changes) !== 1) return json({ error: "状态刚已变更，请刷新" }, 409);
          w.st = "bad"; w.due = nextDue; w.rej = why; delete w.ok;
          await wPut(kv, w);
          await bustCache(round);
          try { await pushInbox(kv, w.a, "sys", "❌ 幸运随机空投截图暂未通过复核（第 " + w.r + " 期，" + w.dai + " DAI）：" + why + "。请在截止前重传清晰 DeBox 宣传帖截图。", "#/lucky"); } catch (e) {}
          return json({ ok: true, st: w.st });
        }

        if (b.ok === false) {
          const upd = await db.prepare("UPDATE lucky_wins SET st = 'rv', updated_at = ? WHERE pid = ? AND st IN ('ok', 'rv')").bind(now, myPid).run();
          if (!upd || !upd.meta || Number(upd.meta.changes) !== 1) return json({ error: "状态已变更，请刷新" }, 409);
          w.st = "rv"; delete w.ok;
        } else {
          if (d1Row.st !== "rv" && now > Number(d1Row.due) + GRACE_MS) return json({ error: "该笔已超领奖截止时间，不可放行" }, 400);
          const safe = await checkRecipientSafe(kv, w.a);
          if (!safe.ok) return json({ error: "风控拦截，不可放行：" + safe.reason }, 403);
          const pri = await ailgnsPrimaryOf(w.a);
          if (!pri.ok) return json({ error: pri.ok === false ? (pri.reason === "stolen_domain" ? "该钱包主域名在被盗名单中，禁止放行" : "该钱包未绑定名下有效的 .ailgns 主域名，暂不可放行") : (pri.err || "链上 .ailgns 主域名暂未核实，请稍后重试") }, pri.ok === false ? 400 : 503);
          const upd = await db
            .prepare("UPDATE lucky_wins SET st = 'ok', claim_nonce = '', claim_exp = 0, updated_at = ? WHERE pid = ? AND (st = 'rv' OR ((st IN ('up', 'bad') OR (st = 'checking' AND claim_exp <= ?)) AND ? <= due + ?))")
            .bind(now, myPid, now, now, GRACE_MS)
            .run();
          if (!upd || !upd.meta || Number(upd.meta.changes) !== 1) return json({ error: "状态刚已变更，请刷新" }, 409);
          w.st = "ok"; w.rej = ""; w.ok = { at: now, by: "admin" };
        }
        await wPut(kv, w);
        await bustCache(round);
        if (w.st === "ok") {
          try { await pushInbox(kv, w.a, "sys", "✅ 幸运随机空投领奖已通过站长复核（第 " + w.r + " 期，" + w.dai + " DAI），机器人几分钟内自动买成 AiLGNS 发到你的钱包。", "#/lucky"); } catch (e) {}
        }
        return json({ ok: true, st: w.st });
      }
    }

    // ── 5. 发奖机器人强一致原子接口（x-backup-key + D1 lockId CAS + 链上实核）──
    if (A === "lock" || A === "unlock" || A === "paid") {
      if (!(await botOk(env, ctx.request))) return new Response("forbidden", { status: 403 });
      const p = pidOf(b.id);
      if (!p) return json({ error: "没有这笔" }, 404);
      const myPid = "lk:" + p.r + ":" + p.a;
      const d1Row = await db.prepare("SELECT * FROM lucky_wins WHERE pid = ?").bind(myPid).first();
      if (!d1Row) return json({ error: "没有这笔" }, 404);

      if (A === "lock") {
        if (d1Row.st !== "ok" || d1Row.tx_hash) return json({ ok: false, st: d1Row.st });
        const pri = await ailgnsPrimaryOf(p.a);
        if (pri.ok === null) return json({ ok: false, st: "rpc_retry" });
        if (!pri.ok) return json({ ok: false, st: "no_primary" });
        const safe = await checkRecipientSafe(kv, p.a);
        if (!safe.ok) return json({ ok: false, st: "blocked", reason: safe.reason });

        const lockId = crypto.randomUUID();
        const upd = await db
          .prepare("UPDATE lucky_wins SET st = 'lock', lock_id = ?, lock_at = ?, updated_at = ? WHERE pid = ? AND st = 'ok' AND tx_hash = ''")
          .bind(lockId, now, now, myPid)
          .run();
        if (!upd || !upd.meta || Number(upd.meta.changes) !== 1) {
          const cur = await db.prepare("SELECT st FROM lucky_wins WHERE pid = ?").bind(myPid).first();
          return json({ ok: false, st: (cur && cur.st) || "conflict" });
        }
        try {
          const w = mergeWinRow({ ...d1Row, st: "lock", lock_at: now }, (await kv.get(K_WIN(p.r, p.a), "json")) || {});
          w.lockId = lockId;
          await wPut(kv, w);
        } catch (e) {
          await db.prepare("UPDATE lucky_wins SET st = 'ok', lock_id = '', lock_at = 0, updated_at = ? WHERE pid = ? AND st = 'lock' AND lock_id = ? AND tx_hash = ''").bind(Date.now(), myPid, lockId).run().catch(() => {});
          return json({ error: "状态镜像写入失败，已自动回滚锁" }, 503);
        }
        return json({ ok: true, lockId, a: lc(d1Row.a), amt: Number(d1Row.dai) });
      }

      if (A === "unlock") {
        const lockId = String(b.lockId || "").trim();
        if (!lockId) return json({ ok: false, error: "缺少 lockId" }, 400);
        if (d1Row.st !== "lock" || d1Row.lock_id !== lockId || d1Row.tx_hash) return json({ ok: false });
        // 统一「已发」定义：服务端 unlock 前同样强制链上复扫，一旦链上已存在任意带暗号转出即严禁回到 ok 全额重发
        const d1Round = await db.prepare("SELECT seed_block FROM lucky_rounds WHERE r = ?").bind(p.r).first();
        const dr = await kv.get(K_DRAW(p.r), "json");
        const scan = await hasOnchainPayoutLog(p.a, myPid, (d1Round && d1Round.seed_block) || (dr && dr.seedBlock));
        if (scan.found === null) return json({ ok: false, error: scan.err || "链上核验暂不可用，保持锁单" }, 503);
        if (scan.found === true) return json({ ok: false, error: "链上已存在带暗号转出（" + scan.lastTx + "），严禁解锁重发" }, 409);
        const upd = await db
          .prepare("UPDATE lucky_wins SET st = 'ok', lock_id = '', lock_at = 0, updated_at = ? WHERE pid = ? AND st = 'lock' AND lock_id = ? AND tx_hash = ''")
          .bind(now, myPid, lockId)
          .run();
        if (!upd || !upd.meta || Number(upd.meta.changes) !== 1) return json({ ok: false });
        const w = mergeWinRow({ ...d1Row, st: "ok", lock_at: 0 }, (await kv.get(K_WIN(p.r, p.a), "json")) || {});
        delete w.lockId;
        await wPut(kv, w);
        return json({ ok: true });
      }

      const txHash = lc(b.tx || "");
      if (!/^0x[0-9a-f]{64}$/.test(txHash)) return json({ error: "交易哈希不对" }, 400);
      if (d1Row.st === "paid" && d1Row.tx_hash) {
        return lc(d1Row.tx_hash) === txHash ? json({ ok: true, already: true }) : json({ error: "该笔已登记不同交易哈希，拒绝覆盖" }, 409);
      }
      const lockId = String(b.lockId || "").trim(), isReconcile = !!b.reconcile;
      if (!isReconcile) {
        if (d1Row.st !== "lock" || !lockId || d1Row.lock_id !== lockId) return json({ error: "仅允许持有效 lockId 的已锁单记账" }, 409);
      } else if (d1Row.st !== "lock" && d1Row.st !== "ok") {
        return json({ error: "当前状态不可对账记为已发（" + d1Row.st + "）" }, 409);
      }

      const ver = await verifyLuckyPayoutTx(txHash, p.a, myPid, Number(d1Row.dai));
      if (ver.ok === null) return json({ error: ver.err || "链上回执暂未可读，请下轮重试" }, 503);
      if (!ver.ok) return json({ error: "链上发奖核验失败：" + ver.err }, 400);

      const upd = !isReconcile
        ? await db.prepare("UPDATE lucky_wins SET st = 'paid', tx_hash = ?, ail = ?, updated_at = ? WHERE pid = ? AND st = 'lock' AND lock_id = ? AND tx_hash = ''").bind(txHash, ver.ail, now, myPid, lockId).run()
        : await db.prepare("UPDATE lucky_wins SET st = 'paid', tx_hash = ?, ail = ?, updated_at = ? WHERE pid = ? AND st IN ('lock', 'ok') AND tx_hash = ''").bind(txHash, ver.ail, now, myPid).run();
      if (!upd || !upd.meta || Number(upd.meta.changes) !== 1) {
        const cur = await db.prepare("SELECT st, tx_hash FROM lucky_wins WHERE pid = ?").bind(myPid).first();
        if (cur && cur.st === "paid" && lc(cur.tx_hash) === txHash) return json({ ok: true, already: true });
        return json({ error: "记账状态冲突，请核查" }, 409);
      }

      const w = mergeWinRow({ ...d1Row, st: "paid", tx_hash: txHash, ail: ver.ail }, (await kv.get(K_WIN(p.r, p.a), "json")) || {});
      w.paidAt = now;
      await wPut(kv, w);
      ctx.waitUntil(bustCache(await roundOf(kv)));
      try { await pushInbox(kv, w.a, "sys", "✅ 幸运随机空投已到账！第 " + w.r + " 期 " + w.dai + " DAI 已自动买成 " + ver.ail + " AiLGNS 转入你的钱包。", "#/scan/" + w.a); } catch (e) {}
      return json({ ok: true, ail: ver.ail });
    }

    return json({ error: "不认识的操作" }, 400);
  } catch (e) {
    return json({ error: "处理失败，请稍后重试" }, 503);
  }
}
