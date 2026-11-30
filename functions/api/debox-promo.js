// Debox 发帖活动：预览检查 + 提交审核。只读链上持仓/DeBox 公开信息，不发任何 LGNS。
// 真钱发放（秒发）另做：热钱包/预算/限额/幂等确认后再接；这里明确 preview:true。
import { deboxGet } from "../../lib/debox.js";
import { recoverAddress } from "../../lib/evmsig.js";
import { RPCS } from "../../lib/teamlib.js";

const LGNS = "0x4d1d808a081fdac440703b3765fc61f8028c06b8";
const AIL = "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb";
// 草案参数（站长审核时改这里；页面也显示这份）
export const DRAFT = {
  reward: 15, perDay: 1, perWeek: 5, minLevel: 2, minLikes: 5,
  minLgns: 1000, minAil: 1, minAgeHours: 24, budget: 10000, preview: true
};
const isAddr = (x) => /^0x[0-9a-f]{40}$/.test(x);
const pad = (a) => a.replace(/^0x/, "").toLowerCase().padStart(64, "0");
const dayCN = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
const n = (x) => Number(x || 0).toLocaleString("en-US");

function momentOf(input) {
  const s = String(input || "").trim();
  if (/^[A-Za-z0-9_-]{6,}$/.test(s)) return s;
  const m = s.match(/(?:moment|post|m)\/([A-Za-z0-9_-]{6,})/) || s.match(/([A-Za-z0-9_-]{6,})\/?(?:[?#]|$)/);
  return m ? m[1] : "";
}
function signText(address, moment, ts) {
  return "AiLGNS Debox 发帖活动\n钱包：" + address + "\n动态：" + moment + "\n时间：" + ts + "\n只是签名，不花钱、不转账。";
}
async function rpc(method, params) {
  for (const url of RPCS) {
    try {
      const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(6000),
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
      const j = await r.json();
      if (j && j.result) return j.result;
    } catch (e) { /* 换下一个节点 */ }
  }
  throw new Error("rpc");
}
async function holdings(address) {
  try {
    const data = "0x70a08231" + pad(address);
    const [l, a] = await Promise.all([rpc("eth_call", [{ to: LGNS, data }, "latest"]), rpc("eth_call", [{ to: AIL, data }, "latest"])]);
    return { lgns: Number(BigInt(l) / 10n ** 9n), ail: Number(BigInt(a) / 10n ** 12n) / 1e6 };
  } catch (e) { return null; }
}
async function runCheck(env, address, moment) {
  address = String(address || "").toLowerCase();
  moment = momentOf(moment);
  const kv = env.TEAM_KV;
  if (!isAddr(address)) throw new Error("钱包地址格式不对");
  if (!moment) throw new Error("请填 Debox 帖子链接或动态 ID");
  const bound = kv ? await kv.get("dbx:a:" + address, "json") : null;
  const uid = Array.isArray(bound) ? String(bound[0] || "") : "";
  let user = null, userErr = "";
  if (uid) {
    try { user = await deboxGet(env, "user/info?user_id=" + encodeURIComponent(uid)); }
    catch (e) { userErr = String(e.message || e); }
  }
  let likes = null, likesErr = "";
  try { likes = await deboxGet(env, "moment/receive_praise?moment_id=" + encodeURIComponent(moment)); }
  catch (e) { likesErr = String(e.message || e); }
  const bal = await holdings(address);
  const level = Number(user && user.level) || 0;
  const likeTotal = likes && Number.isFinite(Number(likes.receive_praise_total)) ? Number(likes.receive_praise_total) : NaN;
  const checks = [
    { k: "binding", name: "DeBox 钱包绑定", pass: !!uid, detail: uid ? "已绑定 DeBox 用户 " + uid : "还没绑定：先私聊 DeBot 发送这个钱包地址" },
    { k: "account", name: "DeBox 账号", pass: !!user, detail: userErr ? "公开接口暂不可查（转人工）：" + userErr.slice(0, 80) : user ? (user.name || "未命名") + " · 等级 " + level : "查不到，先绑定" },
    { k: "wallet", name: "绑定钱包一致", pass: !!(user && user.address && String(user.address).toLowerCase() === address), detail: user && user.address ? String(user.address).slice(0, 6) + "…" + String(user.address).slice(-4) : "未读到" },
    { k: "level", name: "DeBox 等级 ≥ " + DRAFT.minLevel, pass: !!user && level >= DRAFT.minLevel, detail: level ? "当前 " + level + " 级" : "读不到等级" },
    { k: "holding", name: "钱包持仓", pass: !!bal && (bal.lgns >= DRAFT.minLgns || bal.ail >= DRAFT.minAil), detail: bal ? n(bal.lgns) + " LGNS · " + n(bal.ail) + " AiLGNS" : "链上暂时读不到" },
    { k: "likes", name: "帖子点赞 ≥ " + DRAFT.minLikes, pass: Number.isFinite(likeTotal) ? likeTotal >= DRAFT.minLikes : null, detail: likesErr ? "公开接口没权限/读不到（转人工）：" + likesErr.slice(0, 80) : Number.isFinite(likeTotal) ? "现在 " + likeTotal + " 个赞" : "未读到" }
  ];
  const failed = checks.some((c) => c.pass === false);
  const unknown = checks.some((c) => c.pass === null);
  return {
    ok: true, preview: true, draft: DRAFT, address, moment,
    debox: user ? { user_id: user.user_id, name: user.name, level, address: user.address } : null,
    likes: Number.isFinite(likeTotal) ? { total: likeTotal, users: (likes.praise_users || []).slice(0, 8) } : null,
    balances: bal, checks,
    autoPass: !failed && !unknown, eligible: !failed,
    status: !failed && !unknown ? "auto_pending" : "manual_pending",
    manual: [
      "Debox 公开 API 不返回注册时间、浏览数、帖子正文/作者；这几项只能人工复核。",
      "需人工看：帖子是不是本人发的、内容是否含 #AiLGNS + 本站链接、是否满 " + DRAFT.minAgeHours + " 小时、有没有重复/买赞。",
      "内测预览：不会发放 LGNS；正式版审核通过后自动发放（热钱包/预算另做）。"
    ]
  };
}

export async function onRequestGet(ctx) {
  const kv = ctx.env.TEAM_KV, u = new URL(ctx.request.url);
  try {
    if (u.searchParams.get("admin") === "1") {
      if (!ctx.env.FEEDBACK_KEY || u.searchParams.get("key") !== ctx.env.FEEDBACK_KEY) return Response.json({ error: "口令不对" }, { status: 403 });
      const list = await kv.list({ prefix: "dbx:promo:r:" });
      const out = [];
      for (const key of list.keys.slice(0, 100)) {
        const rec = await kv.get(key.name, "json");
        if (rec) out.push(rec);
      }
      return Response.json({ ok: true, preview: true, list: out });
    }
    if (u.searchParams.get("check") === "1") {
      const address = u.searchParams.get("address") || "", moment = u.searchParams.get("moment") || "";
      return Response.json(await runCheck(ctx.env, address, moment));
    }
    return Response.json({ ok: true, preview: true, draft: DRAFT });
  } catch (e) {
    return Response.json({ error: String(e.message || e) }, { status: 400 });
  }
}

export async function onRequestPost(ctx) {
  const kv = ctx.env.TEAM_KV;
  if (!kv) return Response.json({ error: "no kv" }, { status: 503 });
  let b;
  try { b = await ctx.request.json(); } catch (e) { return Response.json({ error: "bad json" }, { status: 400 }); }
  try {
    if (b.action === "admin") {
      if (!ctx.env.FEEDBACK_KEY || b.key !== ctx.env.FEEDBACK_KEY) return Response.json({ error: "口令不对" }, { status: 403 });
      const rec = await kv.get("dbx:promo:r:" + String(b.id || ""), "json");
      if (!rec) return Response.json({ error: "找不到这条申请" }, { status: 404 });
      const status = b.status === "approved" ? "approved" : b.status === "rejected" ? "rejected" : "pending";
      rec.status = status; rec.adminNote = String(b.note || "").slice(0, 300); rec.adminAt = Date.now();
      await kv.put("dbx:promo:r:" + rec.id, JSON.stringify(rec));
      return Response.json({ ok: true, preview: true, record: rec });
    }
    if (b.action !== "submit") return Response.json({ error: "bad action" }, { status: 400 });
    const address = String(b.address || "").toLowerCase(), moment = momentOf(b.moment), ts = Number(b.ts), sig = String(b.sig || "");
    if (!isAddr(address)) return Response.json({ error: "钱包地址格式不对" }, { status: 400 });
    if (!moment) return Response.json({ error: "请填 Debox 帖子链接或动态 ID" }, { status: 400 });
    if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > 10 * 60e3) return Response.json({ error: "签名已过期，请重新签" }, { status: 400 });
    if (recoverAddress(signText(address, moment, ts), sig) !== address) return Response.json({ error: "签名核对失败：请用连接的钱包签" }, { status: 400 });
    const dayKey = "dbx:promo:d:" + address + ":" + dayCN();
    if (await kv.get(dayKey)) return Response.json({ error: "今天已经提交过一次，明天再来。" }, { status: 429 });
    const check = await runCheck(ctx.env, address, moment);
    const id = crypto.randomUUID();
    const rec = { id, at: Date.now(), address, moment, status: "pending", preview: true,
      debox: check.debox, likes: check.likes, balances: check.balances, checks: check.checks, eligible: check.eligible, manual: check.manual };
    await kv.put("dbx:promo:r:" + id, JSON.stringify(rec));
    await kv.put(dayKey, "1", { expirationTtl: 2 * 86400 });
    return Response.json({ ok: true, preview: true, id, status: "pending", check, note: "内测预览：已提交，人工审核；不会发放 LGNS。" });
  } catch (e) {
    return Response.json({ error: String(e.message || e) }, { status: 400 });
  }
}
