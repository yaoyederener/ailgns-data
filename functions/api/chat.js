// 网站客服窗口的接口：POST { messages, a, ctx } → { answer, human, engine }。大脑在 lib/chatbot.js（DeBox 机器人共用）
import { groupStyleFor } from "../../lib/group-style.js";
import { preFilterGroupWithDeepseek, classifyGroupMessage } from "./debox-hook.js";
import { answer } from "../../lib/chatbot.js";
import { serviceModel } from "../../lib/openai.js";
import { clientIp } from "../../lib/clientip.js";
import { adminKeyOk, readAdminKey, safeJsonBody, validateImageDataUrl } from "../../lib/sec.js";
// GET ?key=FEEDBACK_KEY&log=1 → 最近 300 条问答（不含钱包地址），巡检机器人复核客服有没有答错用
const keyOk = (env, k) => adminKeyOk(env, k);
const RL_10M_LIMIT = 30;      // 单 IP 每 10 分钟最多 30 次咨询尝试（防脚本刷爆旗舰模型账单）
const RL_DAY_LIMIT = 150;     // 单 IP 每日（北京时间）最多 150 次咨询尝试
const RL_GLOBAL_DAY = 4000;   // 全站每日普通访客总咨询软上限（约正常流量 20 倍，防分布式代理池攻击烧账单）
let chatRlSchemaReady = false;

function normalizeRateLimitIp(ip) {
  const s = String(ip || "").trim().toLowerCase();
  if (!s) return "";
  // IPv4-mapped IPv6（::ffff:a.b.c.d）直接提取 IPv4 独立计桶，避免共桶误伤
  const v4m = s.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (v4m) return v4m[1];
  // 纯 IPv6 先完整展开 '::' 零压缩再按 /64 前缀归并，防止单 /64 内轮换主机位绕过单 IP 限额
  if (s.includes(":")) {
    const clean = s.split("%")[0];
    const halves = clean.split("::");
    if (halves.length <= 2) {
      const left = halves[0] ? halves[0].split(":").filter(Boolean) : [];
      const right = halves[1] ? halves[1].split(":").filter(Boolean) : [];
      const fill = Math.max(0, 8 - left.length - right.length);
      const full = left.concat(new Array(fill).fill("0"), right).slice(0, 8);
      if (full.length >= 4) {
        return full.slice(0, 4).map((seg) => seg.padStart(4, "0")).join(":") + "::/64";
      }
    }
    return clean.split(":").slice(0, 4).join(":") + "::/64";
  }
  return s;
}

async function ensureChatRlSchema(db) {
  if (!db) return false;
  if (chatRlSchemaReady) return true;
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS chat_ip_rl (k TEXT PRIMARY KEY, cnt INTEGER NOT NULL, expires_at INTEGER NOT NULL)"),
    db.prepare("CREATE INDEX IF NOT EXISTS idx_chat_rl_exp ON chat_ip_rl(expires_at)"),
  ]);
  chatRlSchemaReady = true;
  return true;
}

async function ipHash16(ip) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("chatrl:" + ip));
  return [...new Uint8Array(buf)].slice(0, 8).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function bumpRl(db, key, now, ttlMs, limit) {
  const exp = now + ttlMs;
  const r = await db.prepare(
    "INSERT INTO chat_ip_rl (k, cnt, expires_at) VALUES (?, 1, ?) " +
    "ON CONFLICT(k) DO UPDATE SET " +
    "cnt = CASE WHEN chat_ip_rl.expires_at <= ? THEN 1 ELSE chat_ip_rl.cnt + 1 END, " +
    "expires_at = CASE WHEN chat_ip_rl.expires_at <= ? THEN excluded.expires_at ELSE chat_ip_rl.expires_at END " +
    "WHERE chat_ip_rl.expires_at <= ? OR chat_ip_rl.cnt < ?"
  ).bind(key, exp, now, now, now, limit).run();
  return Boolean(r && r.meta && r.meta.changes > 0);
}

// 单 IP 原子防刷限流：D1 不可用时 fail-open 放行，绝不因限流表故障拦死正常客户
async function checkChatRateLimit(ctx, ip) {
  const db = ctx.env.CNH_DB;
  const normIp = normalizeRateLimitIp(ip);
  if (!db || !normIp) return true;
  try {
    await ensureChatRlSchema(db);
    const now = Date.now();
    const h = await ipHash16(normIp);
    const win10 = Math.floor(now / 600000);
    const day = new Date(now + 8 * 3600e3).toISOString().slice(0, 10);
    const ok10 = await bumpRl(db, "m10:" + win10 + ":" + h, now, 700000, RL_10M_LIMIT);
    if (!ok10) return false;
    const okDay = await bumpRl(db, "d1:" + day + ":" + h, now, 90000000, RL_DAY_LIMIT);
    if (!okDay) return false;
    const okGlobal = await bumpRl(db, "g1:" + day, now, 90000000, RL_GLOBAL_DAY);
    if (!okGlobal) return false;
    if (Math.random() < 0.01) {
      ctx.waitUntil(db.prepare("DELETE FROM chat_ip_rl WHERE expires_at < ?").bind(now - 3600000).run().catch(() => {}));
    }
    return true;
  } catch (e) {
    console.error("chat_rl_err", String((e && e.message) || e).slice(0, 120));
    return true;
  }
}

export async function onRequestGet(ctx) {
  const kv = ctx.env.TEAM_KV;
  if (!kv || !(await keyOk(ctx.env, readAdminKey(ctx.request)))) return Response.json({ error: "口令不对" }, { status: 403 });
  return Response.json({ list: (await kv.get("chat:recent", "json")) || [] }, { headers: { "cache-control": "no-store" } });
}

async function remember(kv, q, a, engine, err) { // 只存问题和回答，不存钱包地址；err = 旗舰模型异常原因（巡检查限流/过载用）
  try {
    const list = (await kv.get("chat:recent", "json")) || [];
    list.push({ t: Date.now(), q: String(q || "").slice(0, 300), a: String(a || "").slice(0, 600), e: engine || "", err: String(err || "").slice(0, 80) });
    await kv.put("chat:recent", JSON.stringify(list.slice(-300)));
  } catch (e) { /* 存不上就算了 */ }
}

// 客户用哪种语言的页面，就用哪种语言答（后台测试入口用的也是这一份，考的和真跑的才是同一套）
const webLang = (v) => (v === "en" || v === "ko" || v === "hi" || v === "hant") ? v : "zh";
function webStyleFor(lang) {
  return lang === "en" ? "【这位客户用的是英文版页面】请用简单的英文回答（AiLGNS、LGNS、DAI、.ailgns 这些名字保持原样）；知识库里没有的不要编；答完直接结束，不要加客套结束语。"
    : lang === "ko" ? "【这位客户用的是韩文版页面】请用简单、礼貌的韩文回答（한국어，~합니다 / ~하세요 的说法；AiLGNS、LGNS、DAI、.ailgns 这些名字保持原样，不要用汉字）；知识库里没有的不要编；答完直接结束，不要加客套结束语。"
    : lang === "hi" ? "【这位客户用的是印地语版页面】请用简单、自然的现代印地语（हिन्दी，Devanagari 字母；AiLGNS、LGNS、DAI、USDT、.ailgns、OTC、DeBox 这些名称保持原样）回答；知识库里没有的不要编；答完直接结束，不要加客套结束语。"
    : lang === "hant" ? "【這位客戶用的是繁體中文版頁面】請用繁體中文簡潔回答（AiLGNS、LGNS、DAI、.ailgns 保持原樣）；知識庫裡沒有的不要編；答完直接結束，不要加客套結束語。" : "";
}

export async function onRequestPost(ctx) { return post(ctx, false); }

// forceCnHk = true：香港中转入口（chat-hk.js）来的请求，客户基本都在大陆 / 香港，跳过 Anthropic 直连 GPT-6.3 Astra（新加坡中转）→ DeepSeek V4 Pro 旗舰链路
export async function post(ctx, forceCnHk) {
  if (!ctx.env.ANTHROPIC_API_KEY && !ctx.env.OPENAI_API_KEY && !ctx.env.DEEPSEEK_API_KEY) return new Response("ai not bound", { status: 501 });
  const parsed = await safeJsonBody(ctx.request, 2.5 * 1024 * 1024);
  if (!parsed.ok) return new Response("bad json", { status: 400 });
  const body = parsed.body;

  const isAdmin = await keyOk(ctx.env, readAdminKey(ctx.request, body));
  // 🧪 DeepSeek 专项测试入口：仅带后台口令时可用，测试不计入咨询记录
  if ((body.engine === "deepseek" || body.engine === "openai") && isAdmin) {
    const t0 = Date.now();
    const grp = body.group === "at" || body.group === "free";
    // 只测「没 @ 机器人的群消息要不要接话」那一道小判断
    if (body.pre) { const q = String((((body.messages || [])[0]) || {}).content || ""); const kind = classifyGroupMessage(q, false, false).kind; return Response.json({ kind, reply: await preFilterGroupWithDeepseek(ctx.env, q, q, null, false, body.pre === "strict"), ms: Date.now() - t0 }); }
    const rt = await answer(ctx.env, body.messages, {
      a: body.a, ctxLines: body.ctx, engine: body.engine, noOpenAI: body.engine === "deepseek", isCnHk: true, noCache: true, waitUntil: (p) => ctx.waitUntil(p),
      think: !!body.think, effort: body.effort === "high" ? "high" : "low", dsModel: /^deepseek-[a-z0-9.-]{2,24}$/.test(String(body.model || "")) ? String(body.model) : "",
      oaModel: /^gpt-6\.[123]-(?:astra|sol|terra)$/.test(String(body.oaModel || "")) ? String(body.oaModel) : "", zones: body.zones !== 0,
      full: !!body.full, noFocus: !!body.noFocus, check: !!body.check, checkThink: !!body.checkThink, checkModel: /^deepseek-[a-z0-9.-]{2,24}$/.test(String(body.checkModel || "")) ? String(body.checkModel) : "",
      isGroup: grp, style: grp ? groupStyleFor(body.group === "at", false, !!body.other, !!body.sure) + String(body.extra || "").slice(0, 1200) : webStyleFor(webLang(body.lang)) + String(body.extra || "").slice(0, 1200), lang: webLang(body.lang), maxTokens: grp ? Math.max(650, Math.min(2500, Number(body.cap) || 650)) : 0,
      around: grp ? String(body.around || "").slice(0, 700) : "",
      image: typeof body.img === "string" && body.img ? ((iv) => (iv.ok ? iv.dataUrl : ""))(validateImageDataUrl(body.img, { maxLen: 1.5e6, minBytes: 32 })) : "",
      reasoningEffort: /^(?:low|medium|high)$/.test(String(body.reff || "")) ? String(body.reff) : "",
      timeoutMs: Math.max(8000, Math.min(35000, Number(body.ms) || 22000)),
    });
    return Response.json({ answer: rt.answer || "", human: !!rt.human, engine: rt.engine || "", err: rt.claudeErr || rt.error || "", tries: rt.tries, ms: Date.now() - t0, hasKey: !!ctx.env.DEEPSEEK_API_KEY, dbg: rt.dbg || null });
  }

  // 防刷限流（仅普通访客生效，管理员测试豁免）
  if (!isAdmin) {
    const ip = clientIp(ctx.request);
    const allowed = await checkChatRateLimit(ctx, ip);
    if (!allowed) {
      return Response.json({ answer: "提问过于频繁，请稍等几分钟再继续咨询；如需核查具体订单，可直接点击顶部「工单」提交。", human: true, ticket: true, engine: "rate_limit" }, { status: 429 });
    }
  }

  // 2026-12-23 全站最先进旗舰 + 最低成本双引擎：
  // 大陆 / 香港（含香港中转）：GPT-6.3 Astra（经新加坡中转合规直连 + 原生识图）→ DeepSeek V4 Pro（绝不转发至 Anthropic）
  // 其他地区：Claude Opus 5.6（$4/$20 半价同级最强旗舰 + 原生识图）→ GPT-6.3 Astra → DeepSeek V4 Pro
  const cc = ctx.request.headers.get("cf-ipcountry") || "";
  const isCnHk = !!(forceCnHk || cc === "CN" || cc === "HK");
  const lang = webLang(body.lang), style = webStyleFor(lang);

  let validImg = "";
  if (typeof body.img === "string" && body.img) {
    const iv = validateImageDataUrl(body.img, { maxLen: 1.5e6, minBytes: 32 });
    if (iv.ok) validImg = iv.dataUrl;
  }
  const r = await answer(ctx.env, body.messages, {
    a: body.a,
    ctxLines: body.ctx,
    isCnHk,
    lang,
    cacheNs: "web",
    noCache: isAdmin && !!body.noCache,
    waitUntil: (p) => ctx.waitUntil(p),
    style,
    image: validImg,
    oaModel: serviceModel(ctx.env, "web"),
  });
  if (r.error === "no question") return new Response("no question", { status: 400 });
  const wantDebug = isAdmin && !!body.debug;
  const colo = (ctx.request.cf && ctx.request.cf.colo) || "";
  if (r.error || !r.answer) return wantDebug ? Response.json({ error: "ai error", claudeErr: r.claudeErr, tries: r.tries, colo }) : new Response("ai error", { status: 502 });
  const lastQ = (Array.isArray(body.messages) ? body.messages : []).filter((m) => m && m.role === "user").slice(-1)[0];
  if (ctx.env.TEAM_KV && lastQ && !(isAdmin && body.noLog) && !r.privacyBlocked) ctx.waitUntil(remember(ctx.env.TEAM_KV, lastQ.content, r.answer, r.engine, r.claudeErr));
  // ticket 与 human 同义（站长 2026-12-22：human=true 表示需要提交工单，不再是转人工）；human 字段保留，兼容线上旧版前端；隐私拦截绝不弹工单按钮
  const showTicket = !r.privacyBlocked && !!r.human;
  return Response.json(
    wantDebug
      ? { answer: r.answer, human: showTicket, ticket: showTicket, engine: r.engine, cached: !!r.cached, claudeErr: r.claudeErr, hasKey: !!ctx.env.ANTHROPIC_API_KEY, tries: r.tries, colo }
      : { answer: r.answer, human: showTicket, ticket: showTicket, engine: r.engine }
  );
}
