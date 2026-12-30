// 📊 站长私有 AI 搜索、访客明细与 AEO/GEO 智能诊断中心 API（/api/ai-report）
// 1. 100% 兼容香港中转机定时签名上传的爬虫快照（x-ai-signature → private:ai-report:v1）；
// 2. 融合四大真实数据源供 /admin/ai-report/ 实时展示：
//    - live：实时访客明细（真实 IP、国家/省市/ISP/VPN、来源平台、搜索/AI 识别关键词、真实前台停留时长、浏览轨迹与连钱包转化）
//    - snapshot：香港中转机全量 AI 爬虫（OAI-SearchBot / Claude / Perplexity / Bytespider 等）抓取核验与状态
//    - chatInsights：现有 KV 400 条真实客户站内提问自动聚类高频需求词与人工转接痛点
//    - advice：基于实时数据自动生成的 P0/P1/P2 可落地待优化建议
import { mapPathToTopic, LANG_LABELS, GUIDE_TOPICS, TOTAL_GUIDE_TOPICS, ACT_LABELS } from "../../lib/ai-topics.js";

const PUBLIC = "MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAoKXjz91ItV+B9g2sIZF0N4Ae7aBBSj5DcqnzS0NjhVep6MX4sCIN5fTT5BuSZ2YGaqrN/JgzBWsPFhsDeE/mXqKrnfa7Zz9bFYadNx118N/j98+rcFnh2yBnX0pY/Jv9NMU1YDkHU2a/24MW95ztChXOrDuiFXnbCSpe40FotJX8lxjkSR/Gtt8NfJVbyhXQC5UV9HIo9r32QBjM8V1XlxigoN3g7fyMWBs4PyNcJgqmdugd7eH9V76kpgiHXXu2s0uQxbpFfYiH1Oz72+jnX+7bemV9z6/UmbZRKe7nkq/kxs7NxFHAeiZURMhFaDdWUznQ12KvQMKmAyHs38bktpdmj+SsF2pEsJ/S5ktjAsSL7EMrpr0uUVYn+V7BnqLrSfxa1zv9GO8IzNhEQUycearPqxpG1fGXSK0Ubhw4EVsOrA7Qhk3Uukcf49HpOZZZoOghZVC+XViKgUK9ejTVneU+DYt1htmVFwjDs97p/1XPwSHsnP+UufS0Y7sye9C5AgMBAAE=";
const EXT_PUBLIC = "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAz6W4bCsiS4ktwbCZrYTgulnIko+sGXaXSPtxQXBxCJrvg8PVVkCWdlDms76gzqAQJDcf861wRbgDcu8/LuEimpcCPzixlTm9O6vXCU4c68v6wfT3VF7UZ/CtnCG9vlSfKm0BeKQOUNOueM98lxUFNuX7D9xTqqEX1Z94soHPonJU/Cy82K1XIcLy1xvgbMMAH0A97kVJqvkGyUZYNDBIdz/Mt0gWbrSXSSFtjcSJJqIEqj4xm/vJZVk8tPh7Rq6ykxGuMjufMyYFP5pb63oczTefNv3QCbFlIU2pQG1Y+GNxFryPGsLEwdPSRZ4kxygES7F+8lYWFb01P2BvNULHFwIDAQAB";
const GROWTH_HUB_PUBLIC = "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA7Tb2RGh5FxLsRqgrO49nUH38O656O/iT+fvg50+fZ4pNRKDpJVPsn+hAuf1z31IeE5xqhJJsAri/tH/s3SS/AaFg+JL6s8EoG0M6RuVBdd+8yzjwMfdS+VHO5JqPYAgkceXJS3JP1eujeGhWr2uFzxH3BWgrekDDAWE5A8pNoPkSwAFKrJbAYNk7CAzS6tVo+kdUujjGLeDGk+Q8C4bSeY7RsaWgwUsMRcLNKSVntcHr72d8GFYDuVsNlexiw5rVahO4ON58G9M5IQRVrOz3IQbC60q3XUtgMZTNzL/n5qtp00fMh4h4PDXFND72B9mudOb44eb0qa8rwB2IfX90/QIDAQAB";
const SLOT = "private:ai-report:v1";
const EXT_SLOT = "private:ai-ext-stories:v1";
const GROWTH_SLOT_PREFIX = "private:growth-hub:v2:";
const GROWTH_SECTIONS = ["sites", "seo", "keywordRadar", "aiSov", "indexHealth", "agentOps", "videoFactory", "aiLab"];
const enc = new TextEncoder();
const b64 = (s) => Uint8Array.from(atob(s), (x) => x.charCodeAt(0));
const reply = (status, data) => Response.json(data || { error: status }, {
  status,
  headers: {
    "Cache-Control": "private, no-store",
    "CDN-Cache-Control": "no-store",
    "X-Robots-Tag": "noindex, nofollow",
    "X-Content-Type-Options": "nosniff",
  },
});

const bot = {
  "OAI-SearchBot": "搜索抓取",
  "Claude-SearchBot": "搜索抓取",
  "PerplexityBot": "搜索抓取",
  "ChatGPT-User": "用户触发取页",
  "Claude-User": "用户触发取页",
  "Perplexity-User": "用户触发取页",
  "GPTBot": "训练抓取",
  "ClaudeBot": "训练抓取",
  "Bytespider": "其他机器",
  "meta-externalagent": "其他机器",
  "meta-externalfetcher": "其他机器",
  "MistralAI-User": "其他机器",
};
const sources = ["ChatGPT", "Perplexity", "Claude", "Gemini", "Copilot", "Grok", "豆包", "Kimi", "腾讯元宝", "DeepSeek", "千问", "文心"];
const oldPages = ["/", "/reference/en/", "/reference/en/anubis-wallet-balance/", "/reference/en/lgns-ailgns-contracts/", "/reference/zh/", "/reference/zh/anubis-wallet-balance/", "/reference/zh/lgns-ailgns-contracts/"];
const note = [
  "实时访问明细（IP、国家/省市、搜索词、真实前台停留秒数）自本次升级起实时采集并保留 35 天；历史香港中转机 AI 爬虫与落地日志完整保留在「AI 爬虫收录」视图中。",
  "直连 Cloudflare 的访客 100% 由边缘节点原生识别 IP 与国家/省市/运营商；经香港中转的访客自动通过 X-Real-IP 还原真实 IP 并查归属地（含 VPN / 机房识别标注）。",
  "识别关键词汇总三大来源：① 搜索引擎/推广链接真实原词；② AI 与搜索引擎落地到 AEO/GEO 专题页对应的搜索主题；③ 站内 AI 客服 400 条真实客户高频提问词。",
];
const oldScope = ["全部", "首页", "指南"];
const category = ["AI 引荐", "参数线索"];
const dateRe = (s) => typeof s === "string" && /^\d{4}-\d\d-\d\d$/.test(s);
const stampRe = (s) => typeof s === "string" && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(s);
const countOk = (n) => Number.isSafeInteger(n) && n >= 0;
const listOk = (a, test) => Array.isArray(a) && a.every(test);
const tuplesOk = (a, n, test) => listOk(a, (r) => Array.isArray(r) && r.length === n && test(...r));
const isBot = (b) => typeof b === "string" && Object.prototype.hasOwnProperty.call(bot, b);

const allPages = oldPages.concat(
  ...["zh", "en"].map((lang) =>
    ["faq", "how-to-buy-sell-ailgns", "is-ailgns-otc-safe", "ailgns-names", "official-links"].map((slug) => "/reference/" + lang + "/" + slug + "/")
  )
);
const topicPages = new Set();
for (const language of ["zh", "en", "ko", "hi"]) {
  for (const slug of ["", "bridge/", "anubis-network/", "post-airdrop/", "how-to-buy-sell-ailgns/"]) {
    const page = "/reference/" + language + "/" + slug;
    if (!allPages.includes(page)) topicPages.add(page);
  }
}

function validEngagement(d) {
  const engagement = d.engagement;
  if (engagement === undefined) return true;
  if (!engagement || engagement.version !== 1 || !Array.isArray(engagement.rows) || Object.keys(engagement).length !== 2) return false;
  const evidence = new Map();
  for (const [day, path, platform, kind, status, n] of d.rows) {
    if (!category.includes(kind) || status !== "2xx") continue;
    const key = JSON.stringify([day, path, platform, kind]);
    evidence.set(key, (evidence.get(key) || 0) + n);
  }
  return tuplesOk(engagement.rows, 8, (day, path, platform, kind, ...buckets) => {
    const key = JSON.stringify([day, path, platform, kind]);
    const limit = evidence.get(key);
    if (limit === undefined || day < d.start.slice(0, 10) || day > d.end.slice(0, 10) || !buckets.every(countOk)) return false;
    const total = buckets.reduce((sum, n) => sum + n, 0);
    if (total === 0 || !Number.isSafeInteger(total) || total > limit) return false;
    evidence.delete(key);
    return true;
  });
}

function validate(d) {
  if (!d) return false;
  if (d.coverage !== undefined && ![1, 2, 3].includes(d.coverage)) return false;
  const topics = d.coverage === 3;
  const expanded = topics || d.coverage === 2;
  if (topics && !stampRe(d.topicsStart)) return false;
  const pages = expanded ? allPages : oldPages;
  const visible = (day, page) => pages.includes(page) || (topics && topicPages.has(page) && day >= d.topicsStart.slice(0, 10) && d.end >= d.topicsStart);
  const scope = expanded ? oldScope.concat("中文指南", "英文指南") : oldScope;
  if (topics) scope.push("韩文指南", "印地文指南");
  if (
    Object.keys(d).sort().join() !==
    "counts," + (d.coverage !== undefined ? "coverage," : "") +
    "days,end," + (d.engagement === undefined ? "" : "engagement,") +
    "invalid,rows,start," + (topics ? "topicsStart," : "") + "unique,updated,verified,visits"
  ) return false;
  if (![d.start, d.end, d.updated].every(stampRe) || d.start > d.end || d.end > d.updated) return false;
  const time = Date.parse(d.updated.replace(" ", "T") + "+08:00");
  if (!Number.isFinite(time) || Math.abs(Date.now() - time) > 900000) return false;
  if (!listOk(d.days, dateRe) || !d.days.length || d.days.length > 45 || !listOk(d.verified, isBot) || !countOk(d.invalid)) return false;
  const dayOk = (s) => d.days.includes(s);
  return (
    tuplesOk(d.counts, 3, (t, p, n) => dayOk(t) && visible(t, p) && countOk(n)) &&
    tuplesOk(d.visits, 3, (t, r, n) => dayOk(t) && scope.includes(r) && countOk(n)) &&
    tuplesOk(d.unique, 3, (r, c, n) => scope.includes(r) && category.includes(c) && countOk(n)) &&
    tuplesOk(d.rows, 6, (t, p, k, c, s, n) => {
      if (!dayOk(t) || !countOk(n)) return false;
      if (category.includes(c)) return visible(t, p) && sources.includes(k) && s === "2xx";
      return (visible(t, p) || ["其他路径", "/robots.txt", "/sitemap.xml"].includes(p)) &&
        isBot(k) && bot[k] === c && typeof s === "string" && /^(已核验|未核验) · ([1-5]xx|403|429)$/.test(s);
    }) &&
    validEngagement(d)
  );
}

async function payload(request, limit) {
  if (!request.body) throw new Error("empty");
  const stream = request.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const part = await stream.read();
    if (part.done) break;
    size += part.value.length;
    if (size > limit) { await stream.cancel(); throw new Error("oversize"); }
    chunks.push(part.value);
  }
  const bytes = new Uint8Array(size);
  let pos = 0;
  for (const chunk of chunks) { bytes.set(chunk, pos); pos += chunk.length; }
  return bytes;
}

async function digest(s) { return new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s))); }
async function eqSecret(key, expected) {
  if (!expected || !key || typeof key !== "string") return false;
  const a = await digest(key), b = await digest(expected);
  let v = 0;
  for (let i = 0; i < a.length; i++) v |= a[i] ^ b[i];
  return v === 0;
}
async function allowed(key, env) {
  if (await eqSecret(key, env.FEEDBACK_KEY)) return true;
  if (await eqSecret(key, env.BACKUP_KEY)) return true;
  return false;
}

async function upload(env, bytes, sig, data) {
  const alg = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
  let ok = false;
  try {
    const key = await crypto.subtle.importKey("spki", b64(PUBLIC), alg, false, ["verify"]);
    ok = await crypto.subtle.verify(alg, key, b64(sig), bytes);
  } catch (_) { ok = false; }
  if (!ok) return reply(403);
  if (!validate(data)) return reply(422);
  const kv = env.TEAM_KV;
  if (!kv || !env.FEEDBACK_KEY) return reply(503);
  let previous;
  try { previous = await kv.get(SLOT, "json"); } catch (_) { return reply(503); }
  if (previous && previous.updated > data.updated) return reply(409);
  if (previous && previous.updated === data.updated) {
    return JSON.stringify(previous) === JSON.stringify(data) ? reply(200, { stored: true, updated: data.updated }) : reply(409);
  }
  await kv.put(SLOT, JSON.stringify(data), { expirationTtl: 30 * 86400 });
  return reply(200, { stored: true, updated: data.updated });
}

// 接收香港新大机（191.222.216.149）RSA 签名的「外部访客逐人时间线 + AI 实时取页」滚动合并存档
async function uploadExtStories(env, bytes, sig, data) {
  const alg = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
  let ok = false;
  try {
    const key = await crypto.subtle.importKey("spki", b64(EXT_PUBLIC), alg, false, ["verify"]);
    ok = await crypto.subtle.verify(alg, key, b64(sig), bytes);
  } catch (_) { ok = false; }
  if (!ok) return reply(403);
  if (!data || data.version !== 1 || !stampRe(data.updated) || !Array.isArray(data.stories)) return reply(422);
  const time = Date.parse(data.updated.replace(" ", "T") + "+08:00");
  if (!Number.isFinite(time) || Math.abs(Date.now() - time) > 1800000) return reply(422);
  const kv = env.TEAM_KV;
  if (!kv) return reply(503);

  let prevRaw;
  try { prevRaw = await kv.get(EXT_SLOT, "json"); } catch (_) { return reply(503); }
  if (prevRaw && prevRaw.updated && prevRaw.updated > data.updated) return reply(409);
  const prev = prevRaw || { stories: [], liveAiFetches: [], botRows: [] };
  const cutoffMs = Date.now() - 32 * 86400e3;
  const cutoffDay = bjDay(cutoffMs);

  // 按 sid 合并近 30 天外部访客逐人档案（同 sid 用更新后的完整时间线覆盖）
  const sMap = new Map();
  for (const s of (prev.stories || [])) {
    if (s && s.sid && (s.t || 0) >= cutoffMs) sMap.set(s.sid, s);
  }
  for (const s of data.stories) {
    if (s && s.sid && (s.t || 0) >= cutoffMs) sMap.set(s.sid, s);
  }
  const mergedStories = [...sMap.values()].sort((a, b) => (b.t || 0) - (a.t || 0)).slice(0, 360);

  // 合并近 30 天 AI 实时取页事件（ChatGPT-User / Perplexity-User / Claude-User）
  const fMap = new Map();
  for (const f of [...(prev.liveAiFetches || []), ...(data.liveAiFetches || [])]) {
    if (f && (f.t || 0) >= cutoffMs) fMap.set(`${f.t}|${f.ip}|${f.path}`, f);
  }
  const mergedFetches = [...fMap.values()].sort((a, b) => (b.t || 0) - (a.t || 0)).slice(0, 120);

  // 合并近 30 天香港新大机 AI 爬虫汇总行（同 day+path+bot+cat+st 取最大值）
  const bMap = new Map();
  for (const r of [...(prev.botRows || []), ...(data.botRows || [])]) {
    if (!Array.isArray(r) || r.length !== 6 || r[0] < cutoffDay) continue;
    const k = r.slice(0, 5).join("|");
    const cur = bMap.get(k);
    if (!cur || r[5] > cur[5]) bMap.set(k, r);
  }
  const mergedBots = [...bMap.values()].sort((a, b) => b[0].localeCompare(a[0]) || b[5] - a[5]).slice(0, 1200);

  const out = {
    version: 1,
    updated: data.updated,
    host: String(data.host || "191.222.216.149").slice(0, 40),
    stories: mergedStories,
    liveAiFetches: mergedFetches,
    botRows: mergedBots,
  };
  await kv.put(EXT_SLOT, JSON.stringify(out), { expirationTtl: 35 * 86400 });
  return reply(200, { stored: true, updated: out.updated, stories: mergedStories.length, fetches: mergedFetches.length });
}

function isObj(v) {
  return !!v && typeof v === "object" && !Array.isArray(v);
}
const asArr = (v) => (Array.isArray(v) ? v : []);

function validateGrowthSection(sec, val) {
  if (!isObj(val)) return false;
  if (sec === "sites") {
    for (const k of Object.keys(val)) {
      if (!["anubispulse", "lgnswiki", "ailgns"].includes(k)) return false;
      const s = val[k];
      if (!isObj(s)) return false;
      for (const ak of ["byAiEngine", "bySeoEngine", "byCountry", "topPages", "topOutbound", "daily", "recentExternal"]) {
        if (s[ak] !== undefined && !Array.isArray(s[ak])) return false;
      }
      if (s.bots !== undefined && !isObj(s.bots)) return false;
    }
    return true;
  }
  if (sec === "keywordRadar") {
    if (val.summary !== undefined && !isObj(val.summary)) return false;
    for (const pk of ["poolA", "poolB", "poolC", "poolD"]) {
      if (val[pk] !== undefined && !Array.isArray(val[pk])) return false;
    }
    return true;
  }
  if (sec === "aiSov") {
    if (val.engines !== undefined && !Array.isArray(val.engines)) return false;
    if (val.details !== undefined && !Array.isArray(val.details)) return false;
    return true;
  }
  if (sec === "agentOps") {
    for (const ak of ["agents", "recentActions", "syndicationDrafts"]) {
      if (val[ak] !== undefined && !Array.isArray(val[ak])) return false;
    }
    return true;
  }
  if (sec === "seo") {
    if (val.bySite !== undefined && !isObj(val.bySite)) return false;
    if (val.topQueries !== undefined && !Array.isArray(val.topQueries)) return false;
    if (val.topPages !== undefined && !Array.isArray(val.topPages)) return false;
    return true;
  }
  if (sec === "videoFactory") {
    if (val.batches !== undefined && (!Array.isArray(val.batches) || val.batches.length > 30 || !val.batches.every(isObj))) return false;
    if (val.videos !== undefined && (!Array.isArray(val.videos) || val.videos.length > 100 || !val.videos.every(isObj))) return false;
    if (val.hotSignals !== undefined && (!Array.isArray(val.hotSignals) || val.hotSignals.length > 20 || !val.hotSignals.every((x) => typeof x === "string"))) return false;
    return true;
  }
  if (sec === "aiLab") {
    if (val.verdicts !== undefined && (!Array.isArray(val.verdicts) || val.verdicts.length > 12 || !val.verdicts.every(isObj))) return false;
    if (val.shippedProducts !== undefined && (!Array.isArray(val.shippedProducts) || val.shippedProducts.length > 50 || !val.shippedProducts.every(isObj))) return false;
    if (val.nextBacklog !== undefined && (!Array.isArray(val.nextBacklog) || val.nextBacklog.length > 30 || !val.nextBacklog.every(isObj))) return false;
    if (val.aiHotspots !== undefined && (!Array.isArray(val.aiHotspots) || val.aiHotspots.length > 30 || !val.aiHotspots.every(isObj))) return false;
    if (val.cryptoHotspots !== undefined && (!Array.isArray(val.cryptoHotspots) || val.cryptoHotspots.length > 30 || !val.cryptoHotspots.every(isObj))) return false;
    return true;
  }
  return true;
}

// 接收 5.222.0.5 6-Agent SEO+GEO 协同中台（ailgns-growth-os，单实例文件锁串行推送）RSA-SHA256 签名的三站汇总快照
// 每个模块独立落独立 KV 键（private:growth-hub:v2:<section>），严格 schema 校验 + fail-closed，杜绝跨模块覆盖与畸形数据拖垮报表
async function uploadGrowthHub(env, bytes, sig, data) {
  const alg = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
  let ok = false;
  try {
    const key = await crypto.subtle.importKey("spki", b64(GROWTH_HUB_PUBLIC), alg, false, ["verify"]);
    ok = await crypto.subtle.verify(alg, key, b64(sig), bytes);
  } catch (_) { ok = false; }
  if (!ok) return reply(403);
  if (!isObj(data) || data.version !== 2 || typeof data.updated !== "string" || !stampRe(data.updated)) {
    return reply(422);
  }
  const ts = Date.parse(data.updated.replace(" ", "T") + "+08:00");
  if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > 1800000) return reply(422);
  const kv = env.TEAM_KV;
  if (!kv) return reply(503);

  // Mac Mini 5-Agent 视频工厂 Agent 1 拉取近 7 天真实 ?from=mm_* 归因转化反馈（免写 KV，复用同把 RSA-2048 验签，收紧至 ±5 分钟窗口 + fail-closed KV 读检）
  if (data.action === "video-feedback") {
    if (Math.abs(Date.now() - ts) > 300000) return reply(422, { error: "stale_feedback_ts" });
    const days = listDays(null, null);
    const daySet = new Set(days);
    let vfSlot, admRes, live;
    try {
      [vfSlot, live, admRes] = await Promise.all([
        kv.get(GROWTH_SLOT_PREFIX + "videoFactory", "json"),
        loadLiveVisits(kv, days),
        kv.get("adm:res", "json"),
      ]);
    } catch (_) {
      return reply(503, { error: "kv_read_error" });
    }
    const rawRows = admRes && Array.isArray(admRes.rows) ? admRes.rows : (admRes && Array.isArray(admRes.days) ? admRes.days : []);
    const admRowsInRange = rawRows.filter((d) => d && d.day && daySet.has(d.day));
    const vfInsights = buildVideoFactoryInsights(vfSlot && vfSlot.value, live, admRowsInRange);
    return reply(200, {
      ok: true,
      updated: new Date(Date.now() + 8 * 3600e3).toISOString().replace("T", " ").slice(0, 19),
      range: { from: days[0], to: days[days.length - 1], days: days.length },
      summary: vfInsights.summary,
      kpi: vfInsights.kpi,
      recommendations: vfInsights.recommendations,
      advice: vfInsights.advice,
    });
  }

  const present = GROWTH_SECTIONS.filter((sec) => data[sec] !== undefined && data[sec] !== null);
  if (!present.length) return reply(422);
  for (const sec of present) {
    if (!validateGrowthSection(sec, data[sec])) return reply(422, { error: "invalid_section_schema", section: sec });
  }

  // 先严格读检全部待更新模块的版本单调性（任何 KV 读错直接 503 中止，绝不覆写；同时间戳同内容跳过重复写）
  const toWrite = [];
  for (const sec of present) {
    let prev;
    try {
      prev = await kv.get(GROWTH_SLOT_PREFIX + sec, "json");
    } catch (_) {
      return reply(503, { error: "kv_read_error" });
    }
    if (prev && prev.updated && prev.updated > data.updated) {
      return reply(409, { error: "stale_section", section: sec });
    }
    if (prev && prev.updated === data.updated) {
      const same = JSON.stringify(prev.value) === JSON.stringify(data[sec]);
      if (!same) return reply(409, { error: "conflict_same_ts", section: sec });
      continue;
    }
    toWrite.push(sec);
  }

  const host = String(data.host || "5.223.53.54").slice(0, 40);
  for (const sec of toWrite) {
    await kv.put(
      GROWTH_SLOT_PREFIX + sec,
      JSON.stringify({ version: 2, updated: data.updated, host, value: data[sec] }),
      { expirationTtl: 35 * 86400 }
    );
  }
  return reply(200, { stored: true, updated: data.updated, written: toWrite, skippedIdempotent: present.length - toWrite.length });
}

async function loadGrowthHub(kv) {
  const res = await Promise.all(
    GROWTH_SECTIONS.map((sec) => kv.get(GROWTH_SLOT_PREFIX + sec, "json").catch(() => null))
  );
  const hub = { updated: "" };
  for (let i = 0; i < GROWTH_SECTIONS.length; i++) {
    const item = res[i];
    if (item && item.value !== undefined) {
      hub[GROWTH_SECTIONS[i]] = item.value;
      if (item.updated && item.updated > hub.updated) hub.updated = item.updated;
    }
  }
  return hub;
}

// 读取 ailgns.dev/reference/* 边缘爬虫捕获分片（refbot:<day>:<0..3>）
async function loadRefEdgeBots(kv, days) {
  const keys = [];
  for (const d of days) {
    for (let i = 0; i < 4; i++) keys.push({ d, k: `refbot:${d}:${i}` });
  }
  const shards = await Promise.all(keys.map((x) => kv.get(x.k, "json").catch(() => null)));
  const botMap = new Map();
  const pathMap = new Map();
  const dayMap = new Map(days.map((d) => [d, { day: d, bots: 0, aiFetch: 0, seo: 0 }]));
  const fetches = [];
  let total = 0, aiFetch = 0, aiCrawl = 0, seoCrawl = 0, err4xx = 0, err5xx = 0;

  for (let i = 0; i < shards.length; i++) {
    const sh = shards[i];
    if (!sh) continue;
    const dm = dayMap.get(keys[i].d);
    if (sh.st) {
      err4xx += Number(sh.st.e4) || 0;
      err5xx += Number(sh.st.e5) || 0;
    }
    if (sh.bots) {
      for (const [bName, bInfo] of Object.entries(sh.bots)) {
        const ok = Number(bInfo.ok) || 0;
        const err = Number(bInfo.err) || 0;
        const n = ok + err;
        total += n;
        if (bInfo.cat === "ai_fetch") aiFetch += n;
        else if (bInfo.cat === "seo") seoCrawl += n;
        else aiCrawl += n;
        if (dm) {
          dm.bots += n;
          if (bInfo.cat === "ai_fetch") dm.aiFetch += n;
          if (bInfo.cat === "seo") dm.seo += n;
        }
        const cur = botMap.get(bName) || { bot: bName, cat: bInfo.cat || "ai_search", ok: 0, err: 0, paths: new Set() };
        cur.ok += ok;
        cur.err += err;
        if (bInfo.paths) {
          for (const [p, c] of Object.entries(bInfo.paths)) {
            cur.paths.add(p);
            const pm = pathMap.get(p) || { path: p, total: 0, aiFetch: 0, seo: 0, bots: new Set() };
            pm.total += Number(c) || 0;
            if (bInfo.cat === "ai_fetch") pm.aiFetch += Number(c) || 0;
            if (bInfo.cat === "seo") pm.seo += Number(c) || 0;
            pm.bots.add(bName);
            pathMap.set(p, pm);
          }
        }
        botMap.set(bName, cur);
      }
    }
    if (Array.isArray(sh.fetches)) {
      for (const f of sh.fetches) fetches.push(f);
    }
  }
  fetches.sort((a, b) => (b.t || 0) - (a.t || 0));
  return {
    total,
    aiFetch,
    aiCrawl,
    seoCrawl,
    err4xx,
    err5xx,
    uniqueCrawledPaths: pathMap.size,
    byBot: [...botMap.values()]
      .map((b) => ({ bot: b.bot, cat: b.cat, ok: b.ok, err: b.err, paths: b.paths.size }))
      .sort((a, b) => (b.ok + b.err) - (a.ok + a.err)),
    topCrawledPaths: [...pathMap.values()]
      .map((p) => ({ path: p.path, total: p.total, aiFetch: p.aiFetch, seo: p.seo, bots: [...p.bots].slice(0, 6) }))
      .sort((a, b) => (b.aiFetch * 4 + b.total) - (a.aiFetch * 4 + a.total))
      .slice(0, 40),
    recentFetches: fetches.slice(0, 40),
    daily: [...dayMap.values()],
  };
}

// ---------- 实时访客明细（IP / 国家 / 关键词 / 真实停留）聚合 ----------
function bjDay(ms = Date.now()) {
  return new Date(ms + 8 * 3600e3).toISOString().slice(0, 10);
}
function listDays(fromStr, toStr) {
  const today = bjDay();
  const to = dateRe(toStr) && toStr <= today ? toStr : today;
  const defFrom = bjDay(Date.now() - 6 * 86400e3);
  const from = dateRe(fromStr) && fromStr <= to ? fromStr : defFrom;
  const out = [];
  let cur = Date.parse(from + "T00:00:00Z");
  const end = Date.parse(to + "T00:00:00Z");
  while (cur <= end && out.length < 30) {
    out.push(new Date(cur).toISOString().slice(0, 10));
    cur += 86400e3;
  }
  return out;
}

function inferActsFromSession(r) {
  if (Array.isArray(r.acts) && r.acts.length) return r.acts;
  const out = [];
  const checkPath = (p) => {
    if (!p) return;
    if (p.startsWith("/#/lpmatch")) out.push("tab_lpmatch");
    else if (p.startsWith("/#/earn")) out.push("tab_earn");
    else if (p.startsWith("/#/turbine")) out.push("tab_turbine");
    else if (p.startsWith("/#/usdt")) out.push("tab_usdt");
    else if (p.startsWith("/#/names")) out.push("tab_names");
    else if (p.startsWith("/#/oracle") || p.startsWith("/#/fast")) out.push("tab_oracle");
    else if (p.startsWith("/#/perp")) out.push("tab_perp");
    else if (p.startsWith("/#/stocks") || p.startsWith("/#/otc/swap")) out.push("tab_swap");
    else if (p.startsWith("/#/scan")) out.push("tab_scan");
    else if (p.startsWith("/#/lend")) out.push("tab_lend");
    else if (p.startsWith("/#/airdrop")) out.push("tab_airdrop");
    else if (p.startsWith("/#/member")) out.push("tab_member");
    else if (p.startsWith("/#/power") || p.startsWith("/#/calc")) out.push("tab_power");
    else if (p.startsWith("/#/ddz") || p.startsWith("/#/farm") || p.startsWith("/#/gd") || p.startsWith("/#/mj") || p.startsWith("/play/")) out.push("tab_games");
    else if (p.startsWith("/#/videos")) out.push("tab_videos");
    else if (p.startsWith("/#/feedback")) out.push("tab_feedback");
    else if (p.startsWith("/#/app")) out.push("install_app");
    else if (p.startsWith("/#/otc") || p.startsWith("/#/trade")) out.push("tab_otc");
  };
  checkPath(r.entry);
  if (r.last && r.last !== r.entry) checkPath(r.last);
  if (r.w) out.push("connect_wallet");
  return [...new Set(out)];
}

function aggregateSessions(rawList, days) {
  const sessions = [];
  const ipSet = new Set();
  const ccMap = new Map();
  const srcMap = new Map();
  const kwMap = new Map();
  const pgMap = new Map();
  const actMap = new Map();
  const dayMap = new Map(days.map((d) => [d, { day: d, total: 0, pv: 0, ai: 0, search: 0, guide: 0, ips: new Set(), dwellSum: 0, dwellN: 0 }]));
  const chOrder = [
    { key: "ai", label: "🤖 AI 平台引荐" },
    { key: "search", label: "🔍 搜索引擎" },
    { key: "guide", label: "📖 AEO 指南与外围矩阵" },
    { key: "social", label: "📣 社媒 / 推广外链" },
  ];
  const chMap = new Map(chOrder.map((c) => [c.key, { key: c.key, label: c.label, n: 0, pv: 0, ips: new Set(), dwellSum: 0, bounce: 0, deep: 0, w: 0 }]));

  const bins = [
    { key: "b0", label: "< 10秒（秒退）", n: 0 },
    { key: "b1", label: "10–30秒（浅看）", n: 0 },
    { key: "b2", label: "30–90秒（阅读）", n: 0 },
    { key: "b3", label: "1.5–5分钟（深度）", n: 0 },
    { key: "b4", label: "> 5分钟（高粘性）", n: 0 },
  ];

  let total = 0, aiCnt = 0, searchCnt = 0, guideCnt = 0, socialCnt = 0, directCnt = 0, walletCnt = 0, dcCnt = 0, newExtCnt = 0, ftRetCnt = 0;
  let convCnt = 0, convOtc = 0, convLp = 0, convName = 0, groupCnt = 0, appCnt = 0;
  let dwellSum = 0, dwellN = 0, bounceCnt = 0, deepCnt = 0, pvSum = 0;
  const dwells = [];

  for (const item of rawList) {
    const r = item.r;
    const dm = dayMap.get(item.d);
    const pvNum = Math.max(1, Number(r.pv) || 1);
    const dw = Number(r.dwell) || 0;
    const acts = inferActsFromSession(r);
    const hasConv = !!(r.conv || acts.some((a) => a.startsWith("conv_")));
    sessions.push({ ...r, acts, conv: hasConv ? 1 : 0 });
    total++;
    if (r.ip) { ipSet.add(r.ip); if (dm) dm.ips.add(r.ip); }
    if (r.cat === "ai") { aiCnt++; if (dm) dm.ai++; }
    else if (r.cat === "search") { searchCnt++; if (dm) dm.search++; }
    else if (r.cat === "guide") { guideCnt++; if (dm) dm.guide++; }
    else if (r.cat === "social" || r.cat === "campaign" || r.cat === "referral") socialCnt++;
    else directCnt++;
    if (r.w) walletCnt++;
    if (hasConv) convCnt++;
    if (acts.includes("conv_otc")) convOtc++;
    if (acts.includes("conv_lpmatch")) convLp++;
    if (acts.includes("conv_name")) convName++;
    if (acts.includes("join_group")) groupCnt++;
    if (acts.includes("install_app")) appCnt++;
    if (r.dc) dcCnt++;
    if (r.isNew) newExtCnt++;
    if (r.ft) ftRetCnt++;
    pvSum += pvNum;
    if (dm) { dm.total++; dm.pv += pvNum; }

    dwellSum += dw; dwellN++; dwells.push(dw);
    if (dm) { dm.dwellSum += dw; dm.dwellN++; }
    if (dw < 10) { bins[0].n++; bounceCnt++; }
    else if (dw < 30) bins[1].n++;
    else if (dw < 90) { bins[2].n++; deepCnt++; }
    else if (dw < 300) { bins[3].n++; deepCnt++; }
    else { bins[4].n++; deepCnt++; }

    const chKey = r.cat === "ai" ? "ai" : r.cat === "search" ? "search" : r.cat === "guide" ? "guide" : (r.cat !== "direct" ? "social" : "");
    if (chKey && chMap.has(chKey)) {
      const ch = chMap.get(chKey);
      ch.n++; ch.pv += pvNum; if (r.ip) ch.ips.add(r.ip); ch.dwellSum += dw;
      if (dw < 10) ch.bounce++;
      if (dw >= 30) ch.deep++;
      if (r.w) ch.w++;
    }

    const cc = r.cc || "未知";
    const co = ccMap.get(cc) || { cc, n: 0, ips: new Set(), pv: 0, ai: 0, dwellSum: 0, w: 0 };
    co.n++; co.pv += pvNum; if (r.ip) co.ips.add(r.ip);
    if (r.cat === "ai" || r.cat === "search" || r.cat === "guide") co.ai++;
    co.dwellSum += dw; if (r.w) co.w++;
    ccMap.set(cc, co);

    const src = r.src || "直接访问";
    const so = srcMap.get(src) || { src, cat: r.cat || "direct", n: 0, ips: new Set(), pv: 0, dwellSum: 0, w: 0 };
    so.n++; so.pv += pvNum; if (r.ip) so.ips.add(r.ip); so.dwellSum += dw; if (r.w) so.w++;
    srcMap.set(src, so);

    if (r.kw) {
      const ko = kwMap.get(r.kw) || { kw: r.kw, kt: r.kt || "landing", n: 0, ai: 0, dwellSum: 0, w: 0, bounce: 0 };
      ko.n++; if (r.cat === "ai" || r.cat === "search" || r.cat === "guide") ko.ai++;
      ko.dwellSum += dw; if (r.w) ko.w++; if (dw < 10) ko.bounce++;
      if (r.kt === "query") ko.kt = "query";
      else if (r.kt === "ai_guide" && ko.kt === "landing") ko.kt = "ai_guide";
      kwMap.set(r.kw, ko);
    }

    const pg = r.entry || "/";
    const po = pgMap.get(pg) || { page: pg, n: 0, pv: 0, dwellSum: 0, bounce: 0, deep: 0, w: 0 };
    po.n++; po.pv += pvNum; po.dwellSum += dw; if (dw < 10) po.bounce++; if (dw >= 30) po.deep++; if (r.w) po.w++;
    pgMap.set(pg, po);

    for (const code of acts) {
      const ao = actMap.get(code) || {
        code,
        label: ACT_LABELS[code] || code,
        kind: code.startsWith("tab_") ? "route" : "action",
        n: 0, w: 0, dwellSum: 0,
      };
      ao.n++; if (r.w) ao.w++; ao.dwellSum += dw;
      actMap.set(code, ao);
    }
  }

  sessions.sort((a, b) => (b.t || 0) - (a.t || 0));
  dwells.sort((a, b) => a - b);
  const medDwell = dwells.length ? dwells[Math.floor(dwells.length / 2)] : 0;

  return {
    summary: {
      total,
      totalPv: pvSum,
      uniqueIps: ipSet.size,
      countriesCnt: [...ccMap.keys()].filter((c) => c !== "未知").length,
      aiCnt,
      searchCnt,
      guideCnt,
      socialCnt,
      directCnt,
      walletCnt,
      convCnt,
      convOtc,
      convLp,
      convName,
      groupCnt,
      appCnt,
      dcCnt,
      newExtCnt,
      ftRetCnt,
      avgDwell: dwellN ? Math.round(dwellSum / dwellN) : 0,
      medDwell,
      bounceCnt,
      deepCnt,
      avgPv: total ? Math.round((pvSum / total) * 10) / 10 : 0,
    },
    channels: [...chMap.values()].map((c) => ({
      key: c.key, label: c.label, n: c.n, pv: c.pv, ips: c.ips.size, w: c.w,
      avgDwell: c.n ? Math.round(c.dwellSum / c.n) : 0,
      bounceRate: c.n ? Math.round((c.bounce / c.n) * 100) : 0,
      deepRate: c.n ? Math.round((c.deep / c.n) * 100) : 0,
      walRate: c.n ? Math.round((c.w / c.n) * 100) : 0,
    })),
    sessions: sessions.slice(0, 350),
    countries: [...ccMap.values()]
      .map((x) => ({ cc: x.cc, n: x.n, ips: x.ips.size, pv: x.pv, ai: x.ai, w: x.w, avgDwell: x.n ? Math.round(x.dwellSum / x.n) : 0 }))
      .sort((a, b) => b.n - a.n)
      .slice(0, 30),
    sources: [...srcMap.values()]
      .map((x) => ({ src: x.src, cat: x.cat, n: x.n, ips: x.ips.size, pv: x.pv, w: x.w, avgDwell: x.n ? Math.round(x.dwellSum / x.n) : 0 }))
      .sort((a, b) => b.n - a.n)
      .slice(0, 24),
    keywords: [...kwMap.values()]
      .map((x) => ({
        kw: x.kw, kt: x.kt, n: x.n, ai: x.ai, w: x.w,
        avgDwell: x.n ? Math.round(x.dwellSum / x.n) : 0,
        bounceRate: x.n ? Math.round((x.bounce / x.n) * 100) : 0,
      }))
      .sort((a, b) => b.n - a.n)
      .slice(0, 40),
    pages: [...pgMap.values()]
      .map((x) => ({
        page: x.page, n: x.n, pv: x.pv, w: x.w,
        avgDwell: x.n ? Math.round(x.dwellSum / x.n) : 0,
        bounceRate: x.n ? Math.round((x.bounce / x.n) * 100) : 0,
        deepRate: x.n ? Math.round((x.deep / x.n) * 100) : 0,
      }))
      .sort((a, b) => b.n - a.n)
      .slice(0, 24),
    interestClicks: [...actMap.values()]
      .map((x) => ({
        code: x.code, label: x.label, kind: x.kind, n: x.n, w: x.w,
        pct: total ? Math.round((x.n / total) * 100) : 0,
        avgDwell: x.n ? Math.round(x.dwellSum / x.n) : 0,
      }))
      .sort((a, b) => b.n - a.n)
      .slice(0, 24),
    dwellBins: bins,
    daily: [...dayMap.values()].map((d) => ({
      day: d.day, total: d.total, pv: d.pv, ai: d.ai, search: d.search, guide: d.guide,
      uniqueIps: d.ips.size, avgDwell: d.dwellN ? Math.round(d.dwellSum / d.dwellN) : 0,
    })),
  };
}

async function loadLiveVisits(kv, days) {
  const keys = [];
  for (const d of days) {
    for (let i = 0; i < 8; i++) keys.push({ d, k: "aiv:s:" + d + ":" + i });
  }
  const shards = await Promise.all(keys.map((x) => kv.get(x.k, "json").catch(() => null)));
  const allRaw = [], extRaw = [], aiEcoRaw = [];
  let uncappedN = 0, uncappedPv = 0, uncappedAi = 0, uncappedGuide = 0, uncappedSearch = 0;
  for (let idx = 0; idx < shards.length; idx++) {
    const sh = shards[idx];
    if (!sh) continue;
    if (sh.sum) {
      uncappedN += Number(sh.sum.n) || 0;
      uncappedPv += Number(sh.sum.pv) || Number(sh.sum.n) || 0;
      uncappedAi += Number(sh.sum.ai) || 0;
      uncappedGuide += Number(sh.sum.guide) || 0;
      uncappedSearch += Number(sh.sum.search) || 0;
    }
    if (!Array.isArray(sh.list)) continue;
    const dStr = keys[idx].d;
    for (const r of sh.list) {
      if (!r || !r.sid) continue;
      allRaw.push({ d: dStr, r });
      if (r.cat !== "direct") extRaw.push({ d: dStr, r });
      if (r.cat === "ai" || r.cat === "guide") aiEcoRaw.push({ d: dStr, r });
    }
  }
  const all = aggregateSessions(allRaw, days);
  const ext = aggregateSessions(extRaw, days);
  const aiEco = aggregateSessions(aiEcoRaw, days);
  return {
    ...all,
    ext,
    aiEco,
    uncapped: { n: uncappedN, pv: uncappedPv, ai: uncappedAi, guide: uncappedGuide, search: uncappedSearch },
    directFilteredCnt: all.summary.directCnt,
  };
}

// ---------- 🧠 AI 到底搜索了什么？全漏斗主题聚合（AI 实时查页 × AI 索引 × 外部点进来 × 停留转化）----------
function botShortBrand(name) {
  if (/OAI|ChatGPT|GPTBot/i.test(name)) return "ChatGPT / OpenAI";
  if (/Claude/i.test(name)) return "Claude";
  if (/Perplexity/i.test(name)) return "Perplexity";
  if (/Bytespider|豆包/i.test(name)) return "豆包 / 头条";
  if (/Gemini/i.test(name)) return "Gemini";
  if (/DeepSeek/i.test(name)) return "DeepSeek";
  if (/Kimi/i.test(name)) return "Kimi";
  if (/meta/i.test(name)) return "Meta AI";
  if (/Mistral/i.test(name)) return "Mistral";
  return name;
}

function buildAiSearchTopics(extLive, snapshot, days) {
  const map = new Map();
  const ensure = (topic, samplePath = "") => {
    let row = map.get(topic);
    if (!row) {
      row = {
        topic, samplePath, langs: new Set(), engines: new Set(),
        userFetch: 0, searchBot: 0, snapRef: 0, blocked: 0,
        extVisits: 0, extDwellSum: 0, extBounce: 0, extWallet: 0, isQuery: false,
      };
      map.set(topic, row);
    } else if (!row.samplePath && samplePath) {
      row.samplePath = samplePath;
    }
    return row;
  };

  let usedFullSnap = false;
  if (snapshot && Array.isArray(snapshot.rows)) {
    const d0 = days[0], d1 = days[days.length - 1];
    const inWin = snapshot.rows.filter((r) => r[0] >= d0 && r[0] <= d1);
    const snapRows = inWin.length ? inWin : snapshot.rows;
    if (!inWin.length && snapshot.rows.length) usedFullSnap = true;

    for (const [, page, name, cat, st, n] of snapRows) {
      if (!n) continue;
      if (page === "/robots.txt" || page === "/sitemap.xml" || page === "其他路径") continue;
      const info = mapPathToTopic(page);
      const row = ensure(info.topic, page);
      if (info.lang && LANG_LABELS[info.lang]) row.langs.add(LANG_LABELS[info.lang]);
      row.engines.add(botShortBrand(name));
      if (cat === "AI 引荐" || cat === "参数线索") {
        row.snapRef += n;
      } else if (cat === "用户触发取页") {
        row.userFetch += n;
        if (/403|429|5xx/.test(String(st))) row.blocked += n;
      } else {
        row.searchBot += n;
        if (/403|429|5xx/.test(String(st))) row.blocked += n;
      }
    }
  }

  for (const r of (extLive.sessions || [])) {
    if (!r.kw) continue;
    const row = ensure(r.kw, r.entry || "/");
    if (r.src && r.src !== "直接访问") row.engines.add(r.src);
    if (r.kt === "query") row.isQuery = true;
    const refMatch = String(r.ref || "").match(/\/reference\/(zh|en|ko|hi)\//i);
    if (refMatch && LANG_LABELS[refMatch[1].toLowerCase()]) row.langs.add(LANG_LABELS[refMatch[1].toLowerCase()]);
    row.extVisits++;
    const dw = Number(r.dwell) || 0;
    row.extDwellSum += dw;
    if (dw < 10) row.extBounce++;
    if (r.w) row.extWallet++;
  }

  const list = [...map.values()].map((x) => {
    const totalFetch = x.userFetch + x.searchBot;
    const totalExt = x.extVisits + (x.extVisits === 0 ? x.snapRef : 0);
    const avgDwell = x.extVisits ? Math.round(x.extDwellSum / x.extVisits) : 0;
    const bounceRate = x.extVisits ? Math.round((x.extBounce / x.extVisits) * 100) : 0;
    const convRate = totalFetch ? Math.min(100, Math.round((totalExt / totalFetch) * 1000) / 10) : (totalExt ? 100 : 0);
    let diag = { code: "growing", label: "🌱 潜力上升词", cls: "search" };
    if (x.blocked > 0) diag = { code: "blocked", label: `🔒 爬虫被拦 ${x.blocked}次`, cls: "dc" };
    else if (totalFetch >= 8 && totalExt <= 1) diag = { code: "ai_ate_click", label: "🚨 AI答完没点进来·加钩子", cls: "dc" };
    else if (x.extVisits >= 2 && (bounceRate >= 50 || avgDwell < 15)) diag = { code: "high_bounce", label: "⚠️ 外部新客秒退·改首屏", cls: "dc" };
    else if (totalExt >= 3 && (avgDwell >= 30 || x.extWallet > 0)) diag = { code: "hot_winner", label: "🔥 爆款引流词·放大铺量", cls: "ai" };
    else if (x.userFetch >= 3) diag = { code: "live_asked", label: "⚡ 外部真人正在AI提问", cls: "guide" };

    return {
      topic: x.topic,
      samplePath: x.samplePath,
      langs: [...x.langs],
      engines: [...x.engines].slice(0, 5),
      userFetch: x.userFetch,
      searchBot: x.searchBot,
      totalFetch,
      snapRef: x.snapRef,
      extVisits: x.extVisits,
      totalExt,
      blocked: x.blocked,
      avgDwell,
      bounceRate,
      extWallet: x.extWallet,
      convRate,
      isQuery: x.isQuery,
      diag,
    };
  }).sort((a, b) =>
    (b.userFetch * 4 + b.totalExt * 5 + b.searchBot) - (a.userFetch * 4 + a.totalExt * 5 + a.searchBot)
  );

  return {
    usedFullSnap,
    totalUserFetch: list.reduce((s, x) => s + x.userFetch, 0),
    totalSearchBot: list.reduce((s, x) => s + x.searchBot, 0),
    totalAiExt: list.reduce((s, x) => s + x.totalExt, 0),
    topics: list.slice(0, 40),
  };
}

// ---------- 📚 问题 2：已被 AI 收录的关键词与指南覆盖率（vs 待收录缺口）----------
const PRIORITY_UNINDEXED = [
  "ailgns-lp-match-single-token-carpool-guide",
  "ailgns-perpetual-hyperliquid-guide",
  "ailgns-earn-one-click-lp-liquidity-guide",
  "ailgns-stocks-and-multichain-swap-guide",
  "ailgns-otc-flash-swap-ailgns-lgns-dai-guide",
  "ailgns-power-hashrate-accelerator-guide",
  "ailgns-oracle-daily-fast-prediction-guide",
  "ailgns-genesis-domain-bonus-weekly-rank-guide",
  "ailgns-mutual-cover-protection-guide",
  "ailgns-yield-calculator-lp-hashrate-guide",
  "awake-nft-card-otc-trading-guide",
  "india-beginner-anubis-lgns-awakehelix-walkthrough",
  "korea-upbit-bithumb-to-anubis-lgns-guide",
  "anubis-lgns-sell-tax-vs-otc",
  "how-to-buy-sell-ailgns",
];

function buildIndexedCoverage(snapshot, aiSearch) {
  const bySlug = new Map();
  if (snapshot && Array.isArray(snapshot.rows)) {
    for (const [, page, name, cat, st, n] of snapshot.rows) {
      if (!n || !String(st).includes("2xx")) continue;
      if (cat === "AI 引荐" || cat === "参数线索") continue;
      if (page === "/robots.txt" || page === "/sitemap.xml" || page === "其他路径") continue;
      const info = mapPathToTopic(page);
      const key = info.slug || page;
      let row = bySlug.get(key);
      if (!row) {
        row = {
          slug: info.slug || "",
          isGuide: !!info.isGuide,
          topic: info.topic,
          samplePath: page,
          engines: new Set(),
          langs: new Set(),
          userFetch: 0,
          searchBot: 0,
          totalCrawls: 0,
          humanClicks: 0,
        };
        bySlug.set(key, row);
      }
      row.engines.add(botShortBrand(name));
      if (info.lang && LANG_LABELS[info.lang]) row.langs.add(LANG_LABELS[info.lang]);
      if (cat === "用户触发取页") row.userFetch += n;
      else row.searchBot += n;
      row.totalCrawls += n;
    }
  }
  const clickByTopic = new Map((aiSearch.topics || []).map((t) => [t.topic, t.totalExt || 0]));
  const indexedList = [...bySlug.values()]
    .map((x) => ({
      slug: x.slug,
      isGuide: x.isGuide,
      topic: x.topic,
      samplePath: x.samplePath,
      engines: [...x.engines].slice(0, 6),
      langs: [...x.langs],
      userFetch: x.userFetch,
      searchBot: x.searchBot,
      totalCrawls: x.totalCrawls,
      humanClicks: clickByTopic.get(x.topic) || 0,
    }))
    .sort((a, b) => (b.userFetch * 5 + b.totalCrawls) - (a.userFetch * 5 + a.totalCrawls));

  const indexedGuideSlugs = new Set(
    indexedList.filter((x) => x.isGuide && x.slug && GUIDE_TOPICS[x.slug]).map((x) => x.slug)
  );
  const allUnindexed = Object.keys(GUIDE_TOPICS).filter((sl) => !indexedGuideSlugs.has(sl));
  allUnindexed.sort((a, b) => {
    const ia = PRIORITY_UNINDEXED.indexOf(a);
    const ib = PRIORITY_UNINDEXED.indexOf(b);
    return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
  });

  return {
    totalPublishedGuides: TOTAL_GUIDE_TOPICS,
    indexedGuideCount: indexedGuideSlugs.size,
    indexedPct: TOTAL_GUIDE_TOPICS ? Math.round((indexedGuideSlugs.size / TOTAL_GUIDE_TOPICS) * 100) : 0,
    totalIndexedEntries: indexedList.length,
    indexedList: indexedList.slice(0, 60),
    unindexedCount: allUnindexed.length,
    unindexedPriority: allUnindexed.slice(0, 16).map((slug) => ({
      slug,
      topic: GUIDE_TOPICS[slug],
      path: "/reference/zh/" + slug + "/",
    })),
  };
}

// ---------- 🌍 问题 4 & 6：纯 AI 流量占比、AI 平台构成与 AI 访客国家分布 ----------
function buildAiBreakdown(live, siteTotals, snapshot, days) {
  const aiEco = live.aiEco || { summary: {}, sources: [], countries: [], interestClicks: [] };
  const S = aiEco.summary || {};
  const allS = live.summary || {};
  const extS = (live.ext && live.ext.summary) || {};
  const unc = live.uncapped || {};

  // 统计区间内快照记录的 AI 引荐历史点击（做兜底补充参考）
  let snapAiRef = 0;
  if (snapshot && Array.isArray(snapshot.rows)) {
    const d0 = days[0], d1 = days[days.length - 1];
    for (const [day, , , cat, , n] of snapshot.rows) {
      if (day >= d0 && day <= d1 && (cat === "AI 引荐" || cat === "参数线索")) snapAiRef += n;
    }
  }

  // 全站精准 UV/PV 对照（来自 adm:res 修复后的 rows）
  const siteUvTotal = siteTotals.reduce((a, d) => a + (Number(d.uv) || 0), 0);
  const sitePvTotal = siteTotals.reduce((a, d) => a + (Number(d.pv) || 0), 0);

  const aiSessions = Math.max(S.total || 0, (unc.ai || 0) + (unc.guide || 0));
  const pureAiSessions = Math.max(S.aiCnt || 0, unc.ai || 0);
  const guideMatrixSessions = Math.max(S.guideCnt || 0, unc.guide || 0);
  const aiUniqueIps = S.uniqueIps || 0;
  const aiPv = S.totalPv || aiSessions;

  const denomAllSessions = Math.max(allS.total || 0, unc.n || 0);
  const denomAllIps = allS.uniqueIps || 0;
  const denomSiteUv = siteUvTotal || denomAllIps;

  const byCountry = (aiEco.countries || []).map((c) => ({
    cc: c.cc,
    n: c.n,
    ips: c.ips || 0,
    pv: c.pv || c.n,
    w: c.w || 0,
    avgDwell: c.avgDwell || 0,
    pct: S.total ? Math.round((c.n / S.total) * 100) : 0,
  }));

  const byEngine = (aiEco.sources || []).map((s) => ({
    src: s.src,
    cat: s.cat,
    n: s.n,
    ips: s.ips || 0,
    pv: s.pv || s.n,
    w: s.w || 0,
    avgDwell: s.avgDwell || 0,
    pct: S.total ? Math.round((s.n / S.total) * 100) : 0,
  }));

  const satelliteSessions = byEngine
    .filter((e) => /anubispulse|lgnswiki/i.test(e.src))
    .reduce((a, e) => a + e.n, 0);

  return {
    aiSessions,
    pureAiSessions,
    guideMatrixSessions,
    satelliteSessions,
    snapAiRef,
    aiUniqueIps,
    aiPv,
    aiWalletCnt: S.walletCnt || 0,
    aiAvgDwell: S.avgDwell || 0,
    aiBounceCnt: S.bounceCnt || 0,
    aiDeepCnt: S.deepCnt || 0,
    aiCountriesCnt: S.countriesCnt || 0,
    siteUvTotal,
    sitePvTotal,
    allRecordedSessions: denomAllSessions,
    allRecordedPv: Math.max(allS.totalPv || 0, unc.pv || 0),
    allRecordedIps: denomAllIps,
    aiShareOfAllSessionsPct: denomAllSessions ? Math.round((aiSessions / denomAllSessions) * 1000) / 10 : 0,
    aiShareOfAllIpsPct: denomAllIps ? Math.round((aiUniqueIps / denomAllIps) * 1000) / 10 : 0,
    aiShareOfSiteUvPct: denomSiteUv ? Math.round((aiUniqueIps / denomSiteUv) * 1000) / 10 : 0,
    aiShareOfExtPct: extS.total ? Math.round((aiSessions / extS.total) * 1000) / 10 : 0,
    byEngine,
    byCountry,
    interestClicks: aiEco.interestClicks || [],
  };
}

// ---------- 站内真实客户提问词自动聚类（融合网页客服 cl:log 400 条 + DeBox 机器人 dbx:qa 100 条）----------
const CHAT_TOPICS = [
  { id: "lpmatch", label: "LP 拼车 / 442 分账 / 退款与撤销退款", re: /拼车|撮合|442|专户|发车|退款|撤销退款|处理期|单币拼/i, page: "/reference/zh/ailgns-lp-match-single-token-carpool-guide/" },
  { id: "otc_trade", label: "买卖 AiLGNS / LGNS 与挂单吃单", re: /挂单|吃单|怎么买|怎么卖|买币|卖币|指导价|买不到|卖不出|扫单|盘口|otc/i, page: "/reference/zh/how-to-buy-sell-ailgns/" },
  { id: "earn_lp", label: "流动性助手 / 单币合成 LP / 质押拆池", re: /流动性|合lp|合成lp|拆池|lp质押|官方质押|凭证/i, page: "/reference/zh/ailgns-earn-one-click-lp-liquidity-guide/" },
  { id: "swap_agg", label: "闪兑 / 多链聚合 / 美股闪兑", re: /闪兑|美股|英伟达|特斯拉|聚合|base|bsc|sol|eth|nvda|tsla/i, page: "/reference/zh/ailgns-stocks-and-multichain-swap-guide/" },
  { id: "perp", label: "永续合约 / Hyperliquid 做多做空", re: /永续|合约|做多|做空|杠杆|hyperliquid|perp|爆仓|止盈|止损/i, page: "/reference/zh/ailgns-perpetual-hyperliquid-guide/" },
  { id: "tax_fee", label: "卖出税 / 1% 手续费 / 滑点", re: /卖税|滑点|手续费|扣税|50%|3%|费用/i, page: "/reference/zh/anubis-lgns-sell-tax-vs-otc/" },
  { id: "wallet_rpc", label: "Anubis 配网 / 钱包连接 / 余额不显示", re: /钱包|rpc|节点|配网|6714|tp|okx|bitget|余额|连不上|点不动|白屏/i, page: "/reference/zh/anubis-network/" },
  { id: "bridge", label: "USDT / DAI 跨链桥与到账", re: /跨链|桥|polygon|usdt|马蹄|没到账|转错/i, page: "/reference/zh/bridge/" },
  { id: "names", label: ".ailgns 域名注册 / 设主名字 / 创世分红", re: /域名|主名字|创世|续费|名字|签到/i, page: "/reference/zh/ailgns-names/" },
  { id: "airdrop", label: "免费空投 / 领奖审核 / DeBox 加群", re: /空投|领奖|debox|审核|二群|加群|邀请|海报|截屏/i, page: "/reference/zh/post-airdrop/" },
  { id: "safety", label: "资金安全 / 授权检查 / 防骗假币", re: /安全|盗|授权|假币|骗|合约|ailgns\.fun|仿冒/i, page: "/reference/zh/is-ailgns-otc-safe/" },
  { id: "oracle", label: "每日预言家 / 极速预言家 / 神算子", re: /预言家|预测|神算子|中奖|奖池|开奖/i, page: "/reference/zh/ailgns-oracle-daily-fast-prediction-guide/" },
  { id: "turbine", label: "涡轮助手 / 复投 / 排放 / 算力", re: /涡轮|排放|复投|静默|算力|激活/i, page: "/reference/zh/lgns-staking-turbine/" },
  { id: "power_calc", label: "抢算力加速 / 收益计算器", re: /抢算力|计算器|推演|0点|12点|年化/i, page: "/reference/zh/ailgns-power-hashrate-accelerator-guide/" },
  { id: "lend", label: "抵押借贷 / 还款 / 清算", re: /借贷|抵押|借款|还款|利息|清算/i, page: "/reference/zh/glgns-flgns-otc-trading-lending-guide/" },
  { id: "nft_card", label: "AWAKE NFT 卡牌买卖与求购", re: /卡牌|求购|nft|卡片|查卡/i, page: "/reference/zh/awake-nft-card-otc-trading-guide/" },
  { id: "cover", label: "互助保障池 / 防盗理赔", re: /互助|保障|理赔|被盗|保险/i, page: "/reference/zh/ailgns-mutual-cover-protection-guide/" },
  { id: "autoask", label: "聚合 AI (AutoAsk) / 大模型对话", re: /autoask|聚合ai|chatgpt|claude|gemini|deepseek|大模型/i, page: "/reference/zh/faq/" },
  { id: "app_url", label: "下载 App / 备用网址 / 打不开", re: /app|下载|打不开|网址|官网|备用|进不去/i, page: "/reference/zh/official-links/" },
  { id: "member", label: "VIP 会员 / 团队业绩 / 分红", re: /会员|vip|团队|业绩|推荐|等级/i, page: "/reference/zh/ailgns-vip-member-team-tools-guide/" },
  { id: "games", label: "斗地主 / 麻将 / 农场 / 爆款小游戏", re: /斗地主|麻将|掼蛋|农场|游戏|乐园/i, page: "/reference/zh/ailgns-ai-arcade-web3-games-guide/" },
];

function analyzeChatLog(webList, dbxList) {
  const combined = [];
  if (Array.isArray(webList)) {
    for (const x of webList) if (x && x.q) combined.push({ ...x, _ch: "web" });
  }
  if (Array.isArray(dbxList)) {
    for (const x of dbxList) if (x && x.q) combined.push({ t: x.t, q: x.q, page: x.g ? "DeBox群" : "DeBox私聊", c: "", h: false, _ch: "debox" });
  }
  combined.sort((a, b) => (b.t || 0) - (a.t || 0));
  if (!combined.length) return { total: 0, webTotal: 0, deboxTotal: 0, humanCnt: 0, topics: [], recent: [], countries: [] };
  const buckets = CHAT_TOPICS.map((t) => ({ id: t.id, label: t.label, page: t.page, n: 0, webN: 0, deboxN: 0, human: 0, samples: [] }));
  let humanCnt = 0, otherN = 0, webTotal = 0, deboxTotal = 0;
  const ccCnt = {};
  for (const item of combined) {
    if (item._ch === "debox") deboxTotal++;
    else webTotal++;
    if (item.h) humanCnt++;
    if (item.c && item.c !== "XX") ccCnt[item.c] = (ccCnt[item.c] || 0) + 1;
    let matched = false;
    for (let i = 0; i < CHAT_TOPICS.length; i++) {
      if (CHAT_TOPICS[i].re.test(item.q)) {
        buckets[i].n++;
        if (item._ch === "debox") buckets[i].deboxN++;
        else buckets[i].webN++;
        if (item.h) buckets[i].human++;
        if (buckets[i].samples.length < 3 && item.q.length <= 60 && !buckets[i].samples.includes(item.q)) buckets[i].samples.push(item.q);
        matched = true;
        break;
      }
    }
    if (!matched) otherN++;
  }
  const topics = buckets.filter((b) => b.n > 0).sort((a, b) => b.n - a.n);
  if (otherN > 0) topics.push({ id: "other", label: "其他长尾咨询（潜在新选题）", page: "/reference/zh/faq/", n: otherN, webN: otherN, deboxN: 0, human: 0, samples: [] });
  return {
    total: combined.length,
    webTotal,
    deboxTotal,
    humanCnt,
    topics,
    countries: Object.entries(ccCnt).map(([cc, n]) => ({ cc, n })).sort((a, b) => b.n - a.n).slice(0, 12),
    recent: combined.slice(0, 30).map((x) => ({ t: x.t, q: String(x.q || "").slice(0, 90), page: x.page || "/", c: x.c || "", ch: x._ch, h: !!x.h })),
  };
}

// ---------- 🧭 老板 60 秒增长引擎（4 关漏斗 · 唯一最大卡点 · 本周必做 3 件事 · 词库作战室 · 三站矩阵）----------
function buildGrowthEngine(live, aiBreakdown, indexedCoverage, aiSearch, chatInsights) {
  const E = (live.ext && live.ext.summary) || {};
  const A = live.summary || {};
  const aiB = aiBreakdown || {};
  const idxC = indexedCoverage || { indexedGuideCount: 0, totalPublishedGuides: 71, indexedPct: 0, unindexedCount: 0, unindexedPriority: [], indexedList: [] };
  const aiTopics = (aiSearch && aiSearch.topics) || [];
  const totalCrawls = (aiSearch.totalUserFetch || 0) + (aiSearch.totalSearchBot || 0);

  const extTotal = E.total || 0;
  const extIps = E.uniqueIps || 0;
  const extPv = E.totalPv || extTotal;
  const deepPct = extTotal ? Math.round(((E.deepCnt || 0) / extTotal) * 100) : 0;
  const bouncePct = extTotal ? Math.round(((E.bounceCnt || 0) / extTotal) * 100) : 0;
  const walPct = extTotal ? Math.round(((E.walletCnt || 0) / extTotal) * 100) : 0;
  const aiClickCount = Math.max(aiB.aiSessions || 0, aiB.snapAiRef || 0);
  const clickRate = totalCrawls ? Math.min(100, Math.round((aiClickCount / totalCrawls) * 1000) / 10) : 0;

  const topClickList = (aiB.interestClicks && aiB.interestClicks.length)
    ? aiB.interestClicks
    : ((live.ext && live.ext.interestClicks && live.ext.interestClicks.length) ? live.ext.interestClicks : (live.interestClicks || []));
  const topClick = topClickList[0] || null;
  const topClickClean = topClick ? topClick.label.replace(/^[^\u4e00-\u9fa5A-Za-z0-9]+/, "") : "等待采集";

  // 4 关漏斗状态评级
  const s1Status = (idxC.indexedPct < 25 && (aiSearch.totalUserFetch || 0) < 5) ? "bad"
    : (idxC.indexedPct < 55 || (aiSearch.totalUserFetch || 0) < 15) ? "warn" : "ok";
  const s2Status = ((aiSearch.totalUserFetch || 0) >= 5 && aiClickCount <= 1) || extTotal < 3 ? "bad"
    : ((totalCrawls >= 20 && clickRate < 5) || (aiB.aiShareOfAllSessionsPct || 0) < 3) ? "warn" : "ok";
  const s3Status = extTotal < 3 ? "warn"
    : (bouncePct >= 45 || (E.avgDwell || 0) < 15) ? "bad"
    : (bouncePct >= 30 || (E.avgDwell || 0) < 35) ? "warn" : "ok";
  const s4Status = extTotal < 3 ? "warn"
    : (walPct < 15 && (E.convCnt || 0) === 0) ? "bad"
    : (walPct < 30 && (E.convCnt || 0) === 0) ? "warn" : "ok";

  const stages = [
    {
      step: 1,
      name: "AI 看见你",
      question: "AI 有没有收录并引用你？",
      metric: `${idxC.indexedGuideCount}/${idxC.totalPublishedGuides} 篇收录`,
      sub: `AI 实时替人查页 ${aiSearch.totalUserFetch || 0} 次 · 爬虫总抓 ${totalCrawls} 次`,
      rate: `覆盖率 ${idxC.indexedPct}%`,
      status: s1Status,
    },
    {
      step: 2,
      name: "客户点进来",
      question: "AI 提到后来了多少人？",
      metric: `${aiB.aiUniqueIps || 0} AI IP · ${aiClickCount} 点击`,
      sub: `AI 占全站 ${aiB.aiShareOfAllSessionsPct || 0}% · 全部外部 ${extIps} IP / ${extPv} PV · ${E.countriesCnt || 0} 国`,
      rate: totalCrawls ? `查页→进站 ${clickRate}%` : `外部 ${extTotal} 会话`,
      status: s2Status,
    },
    {
      step: 3,
      name: "进站留住",
      question: "进来后走了还是逛业务？",
      metric: extTotal ? `${deepPct}% 深度停留` : "等待新客",
      sub: extTotal ? `均停 ${E.avgDwell || 0}秒 · 秒退 ${bouncePct}% · 最爱点「${topClickClean}」` : "已屏蔽老客直访，静待外部新客",
      rate: extTotal ? `秒退率 ${bouncePct}%` : "—",
      status: s3Status,
    },
    {
      step: 4,
      name: "连钱包成交",
      question: "有没有变成真客户？",
      metric: `${E.walletCnt || 0} 钱包 · ${E.convCnt || 0} 成交`,
      sub: `加群 ${E.groupCnt || 0} · 装App ${E.appCnt || 0}（OTC ${E.convOtc || 0} · 拼车 ${E.convLp || 0} · 域名 ${E.convName || 0}）`,
      rate: extTotal ? `连钱包率 ${walPct}%` : "—",
      status: s4Status,
    },
  ];

  // 自动识别「唯一最大卡点」（从前到后或从最严重红灯挑第一优先级）
  const ateTopics = aiTopics.filter((t) => (t.totalFetch >= 6 && t.totalExt <= 1) || (t.diag && t.diag.code === "ai_ate_click"));
  const unidxTop = (idxC.unindexedPriority || []).slice(0, 3);
  let bottleneck;
  if (s2Status === "bad" && ateTopics.length > 0) {
    const t0 = ateTopics[0];
    bottleneck = {
      stage: 2,
      status: "bad",
      badge: "🚨 当前最大卡点 · 第 2 关：AI 搜到你了，但客户没点进来",
      headline: `AI 已经抓取「${t0.topic}」${t0.totalFetch} 次（含真人实时查页 ${t0.userFetch} 次），但外部进站只有 ${t0.totalExt} 人——文字答案被 AI 直接说完，客户没有点击理由！`,
      fixNow: `优先改「${t0.topic}」等 ${ateTopics.length} 篇高查页指南的首屏，加上「查看今日实时 OTC 省税价差 / LP 拼车实时年化与倒计时 → https://ailgns.dev」强交互钩子。`,
    };
  } else if (s1Status === "bad" || (idxC.indexedPct < 35 && extTotal < 5)) {
    bottleneck = {
      stage: 1,
      status: "bad",
      badge: "🚨 当前最大卡点 · 第 1 关：高客单新业务还没被 AI 大面积收录",
      headline: `站内已写好 ${idxC.totalPublishedGuides} 篇专题指南，目前 AI 爬虫只收录了 ${idxC.indexedGuideCount} 篇（${idxC.indexedPct}%），像 LP 拼车、永续合约、多链闪兑这些赚钱词还没喂进主流 AI。`,
      fixNow: `先把「${unidxTop.map((x) => x.topic).slice(0, 2).join("」「") || "LP 拼车与 OTC 教程"}」同步发到外围双站（anubispulse.com / lgnswiki.org）与知乎/X 互链引蜘蛛，72 小时内冲高收录率。`,
    };
  } else if (s3Status === "bad") {
    const worstPg = (live.ext && live.ext.pages || []).filter((p) => p.n >= 2).sort((a, b) => b.bounceRate - a.bounceRate)[0];
    bottleneck = {
      stage: 3,
      status: "bad",
      badge: "🚨 当前最大卡点 · 第 3 关：新客点进来了，但 10 秒内就关掉走了",
      headline: `外部新客秒退率高达 ${bouncePct}%（平均仅停 ${E.avgDwell || 0} 秒）${worstPg ? `，流失最重的是 ${worstPg.page}` : ""}——小白第一眼没看懂「这里能省 50% 卖税 / 单币 442 拼车」。`,
      fixNow: `优化 ${worstPg ? worstPg.page : "首屏"} 第一行大白话价值主张，并给出免连钱包也能立刻看懂的收益试算/省税对比。`,
    };
  } else if (s4Status === "bad") {
    bottleneck = {
      stage: 4,
      status: "bad",
      badge: "🚨 当前最大卡点 · 第 4 关：新客看了业务很感兴趣，但没连钱包成交",
      headline: `外部新客最常点「${topClickClean}」，但最终连钱包转化仅 ${walPct}%（${E.walletCnt || 0}/${extTotal}）——多数从 AI / 豆包点进来的客户在手机普通浏览器里，没有钱包插件直接卡壳！`,
      fixNow: `在「${topClickClean}」未连钱包时弹出醒目「一键复制 https://ailgns.dev 去 TP/OKX/Bitget 钱包打开」+「先加 DeBox 二群」双承接。`,
    };
  } else {
    bottleneck = {
      stage: s2Status === "warn" ? 2 : (s1Status === "warn" ? 1 : 4),
      status: "ok",
      badge: "✅ 漏斗通畅 · 进入放大铺量期",
      headline: `当前 4 关漏斗运转健康：AI 已收录 ${idxC.indexedGuideCount} 篇、外部引流 ${extIps} 独立 IP、均停 ${E.avgDwell || 0} 秒、连钱包 ${E.walletCnt || 0} 人（真成交 ${E.convCnt || 0} 笔）。`,
      fixNow: "重点把下方「💰 正在带客的赢家词」和「💎 蓝海必抢词」复制到外围双站与短视频/X 矩阵（全部带 ?from= 归因）成倍放大流量！",
    };
  }

  if (bottleneck && bottleneck.status === "bad") {
    const hitStage = stages.find((s) => s.step === bottleneck.stage);
    if (hitStage) hitStage.status = "bad";
  }

  // 词库作战室 3 组干净名单（每组最多 8 条）
  const idxSlugs = new Set((idxC.indexedList || []).map((x) => String(x.slug || "").toLowerCase()));
  const winners = aiTopics
    .filter((t) => t.totalExt >= 1)
    .sort((a, b) => (b.extWallet * 10 + b.totalExt * 3 + b.userFetch) - (a.extWallet * 10 + a.totalExt * 3 + a.userFetch))
    .slice(0, 8);
  const zeroClick = aiTopics
    .filter((t) => t.totalFetch >= 2 && t.totalExt <= 1)
    .sort((a, b) => (b.userFetch * 5 + b.totalFetch) - (a.userFetch * 5 + a.totalFetch))
    .slice(0, 8);

  const blueOcean = [];
  const seenBo = new Set();
  for (const ct of (chatInsights.topics || [])) {
    if (ct.id === "other") continue;
    const sl = String(ct.page || "").split("/").filter(Boolean).pop() || "";
    const covered = sl && idxSlugs.has(sl.toLowerCase());
    if (!covered) {
      blueOcean.push({
        kind: "demand",
        topic: ct.label,
        demand: ct.n,
        sample: (ct.samples && ct.samples[0]) || "",
        path: ct.page,
        reason: `客户真实提问 ${ct.n} 次（网页 ${ct.webN || 0} / DeBox ${ct.deboxN || 0}），AI 尚未收录`,
      });
      seenBo.add(sl.toLowerCase());
    }
  }
  for (const u of (idxC.unindexedPriority || [])) {
    if (blueOcean.length >= 8) break;
    if (seenBo.has(u.slug)) continue;
    blueOcean.push({
      kind: "guide",
      topic: u.topic,
      demand: 0,
      sample: "",
      path: u.path,
      reason: "高价值专题页已发布，等待外链与外围双站推送触发 AI 收录",
    });
  }

  // 本周最该先干的 3 件高 ROI 动作
  const topActions = [];
  // Action 1: 补流量 / 抢蓝海词
  const boTop = blueOcean.slice(0, 3);
  topActions.push({
    num: 1,
    level: s1Status === "bad" ? "P0" : "P1",
    tag: "补流量 · 扩大 AI 收录",
    title: boTop.length ? `先把这 ${boTop.length} 个词推给 AI 收录` : "把赢家词铺到知乎 / 头条 / X 与外围双站",
    targets: boTop.length ? boTop.map((x) => x.topic) : winners.slice(0, 3).map((x) => x.topic),
    how: "在 anubispulse.com（情报站）、lgnswiki.org（百科站）及知乎/头条/X 发对应大白话问答，文末统一放带 ?from= 归因的 https://ailgns.dev 引导入口。",
    goal: "让 ChatGPT / 豆包 / DeepSeek / Perplexity 72 小时内抓到并开始推荐你。",
  });
  // Action 2: 提点击 / 治高搜低点
  const zcTop = zeroClick.slice(0, 3);
  topActions.push({
    num: 2,
    level: zcTop.length && zcTop[0].totalFetch >= 8 ? "P0" : "P1",
    tag: "提点击 · 别让 AI 白嫖完就走",
    title: zcTop.length ? `给这 ${zcTop.length} 篇「AI 搜了却没点进来」的页面加实时钩子` : "在全部高权重指南首屏强化「实时数据钩子」",
    targets: zcTop.length ? zcTop.map((x) => `${x.topic}（AI抓${x.totalFetch}次 / 进站${x.totalExt}人）`) : ["OTC 实时省 50% 卖税对比", "LP 拼车实时倒计时与年化", "免连钱包实时查账本"],
    how: "AI 只能复述静态文字，复述不了实时盘口价格与倒计时——在指南最上面放一句「看此刻最新省税价差 / 今日拼车剩余倒计时 → https://ailgns.dev」。",
    goal: "把 AI 查页转化率拉升 3–5 倍，把“只看答案”变成“点进网站”。",
  });
  // Action 3: 提转化 / 救掉单 + 归因
  const directPct = A.total ? Math.round(((A.directCnt || 0) / A.total) * 100) : 0;
  topActions.push({
    num: 3,
    level: (s3Status === "bad" || s4Status === "bad") ? "P0" : "P1",
    tag: "提转化 · 把进站客变成成交客户",
    title: (s4Status === "bad" || (extTotal >= 3 && walPct < 20))
      ? `救回卡在手机浏览器里的「${topClickClean}」新客`
      : (directPct >= 70 ? "外发推广统一挂 ?from= 短链，精准锁定高转化渠道" : "放大海外高转化国家多语种引流"),
    targets: [
      `当前外部连钱包率 ${walPct}%（${E.walletCnt || 0} 人）· 真实成交 ${E.convCnt || 0} 笔`,
      `当前加群点击 ${E.groupCnt || 0} · 装 App ${E.appCnt || 0} · 直访占比 ${directPct}%`,
    ],
    how: "普通手机浏览器/豆包里点进来的客户没装钱包插件：确保核心页面对未连钱包访客优先引导「复制去 TP/OKX 打开」或「先加 DeBox 二群」；所有站外发帖统一用下方「一键归因短链」发链接。",
    goal: "减少 50% 无钱包新手流失，并一眼看清哪条渠道带来真成交。",
  });

  // 三站矩阵实时回流汇总（ailgns.dev + anubispulse.com + lgnswiki.org）
  const extSources = (live.ext && live.ext.sources) || [];
  const findSrc = (re) => extSources.filter((s) => re.test(s.src)).reduce((acc, s) => ({
    n: acc.n + s.n, ips: acc.ips + (s.ips || 0), pv: acc.pv + (s.pv || s.n), w: acc.w + (s.w || 0),
  }), { n: 0, ips: 0, pv: 0, w: 0 });
  const matrix3 = [
    {
      site: "ailgns.dev（主执行站）",
      role: "OTC 买卖 · LP 拼车 · 域名 · 跨链桥成交承接",
      n: (aiB.pureAiSessions || 0) + extSources.filter((s) => /站内 AEO 指南|销毁乐园/.test(s.src)).reduce((a, s) => a + s.n, 0),
      ips: aiB.aiUniqueIps || 0,
      w: aiB.aiWalletCnt || 0,
      status: "主转化引擎",
    },
    {
      site: "anubispulse.com（1 号情报工具站）",
      role: "四语实时链上数据 + 4 款免费工具吸引搜索与 AI 引用",
      ...findSrc(/anubispulse/i),
      status: "GSC + Bing 已上线 · 每小时自动更新",
    },
    {
      site: "lgnswiki.org（2 号开放百科防骗站）",
      role: "四语权威词条 + 防骗档案吃全网科普与安全长尾词",
      ...findSrc(/lgnswiki/i),
      status: "GSC + Bing 已上线 · 每 6 小时自动更新",
    },
  ];

  return {
    bottleneck,
    stages,
    topActions,
    keywordWarRoom: { winners, zeroClick, blueOcean: blueOcean.slice(0, 8) },
    matrix3,
  };
}

// ---------- 智能待优化建议引擎（聚焦「AI 搜索获客 + 外部新客转化 + 三站矩阵 + 点击转化」）----------
function buildAdvice(live, snapshot, chat, aiSearch, indexedCoverage, aiBreakdown, days) {
  const out = [];
  const E = live.ext.summary;
  const A = live.summary;

  // 0. 高价值新业务指南尚未被 AI 爬虫收录告警
  if (indexedCoverage && indexedCoverage.unindexedPriority && indexedCoverage.unindexedPriority.length >= 3) {
    const topMissing = indexedCoverage.unindexedPriority.slice(0, 3).map((x) => x.topic).join("、");
    out.push({
      level: "P1", tag: "核心新业务待 AI 收录",
      title: `已发布 ${indexedCoverage.totalPublishedGuides} 篇专题指南，目前 AI 已抓 ${indexedCoverage.indexedGuideCount} 篇（${indexedCoverage.indexedPct}%），尚有 ${indexedCoverage.unindexedCount} 篇待收录`,
      metric: `优先补录：${topMissing}`,
      problem: "LP 拼车、永续合约、多链闪兑等高客单新业务指南已发布，但尚未形成足够外部入链，导致 ChatGPT / Perplexity / 豆包还未密集收录这些新词。",
      action: "把这 3 个核心主题同步发布到外围双站（anubispulse.com 情报站 + lgnswiki.org 百科站）并互链回 https://ailgns.dev，同时在知乎/头条/X 各发 1 篇实操问答，推动 72 小时内快速收录。",
      impact: "补齐高客单业务词收录后，可将 AI 精准引流覆盖面再扩大 1.5–2 倍。",
    });
  }

  // 0b. 兴趣点击 vs 钱包连接转化断点分析
  const topClicks = (live.ext && live.ext.interestClicks) || [];
  if (E.total >= 5 && topClicks.length) {
    const topAct = topClicks[0];
    const walClick = topClicks.find((c) => c.code === "connect_wallet");
    if (topAct && (!walClick || walClick.n < Math.max(1, Math.round(E.total * 0.15)))) {
      out.push({
        level: "P1", tag: "兴趣点击未转连钱包",
        title: `外部访客最爱点「${topAct.label}」（${topAct.pct}%），但点击连接钱包占比偏低`,
        metric: `外部会话 ${E.total} · 最热点击 ${topAct.label} (${topAct.n}次) · 已连钱包 ${E.walletCnt} 人`,
        problem: "AI 导流来的访客明显对具体功能有兴趣，但多数用系统浏览器打开、没装钱包插件，看完价格或规则后不知道怎么切进钱包交易。",
        action: `在「${topAct.label}」未连钱包状态顶部强化「一键复制 https://ailgns.dev 去 TP/OKX/Bitget 钱包打开」按钮，并配 10 秒动图引导。`,
        impact: "把有明确兴趣点击的 AI 新客钱包转化率提升 30%–60%。",
      });
    }
  }

  // 0c. 三站矩阵协同健康监测（ailgns.dev + anubispulse.com + lgnswiki.org）
  if (aiBreakdown && aiBreakdown.satelliteSessions === 0) {
    out.push({
      level: "P2", tag: "三站矩阵引流监测",
      title: "外围情报站（anubispulse.com）与百科站（lgnswiki.org）已上线，持续追踪跨站回流",
      metric: `当前窗口双站回流：${aiBreakdown.satelliteSessions} 次（已自动归入「AEO 指南与外围矩阵」）`,
      problem: "两座独立四语外围站刚完成 Google / Bing 认证，搜索引擎与 AI 爬虫处于爬坡建库期，需确保每篇新文章都有清晰的执行入口回流主站。",
      action: "检查 anubispulse.com 与 lgnswiki.org 文章首屏与结尾 CTA 统一携带 ?from=anubispulse / ?from=lgnswiki 指向 https://ailgns.dev，一周后在本报表直接对比双站 ROI。",
      impact: "跑通「情报/百科吃 AI 长尾词 → 主站吃交易转化」三站闭环，彻底摆脱单站上限。",
    });
  }

  // 1. 高搜低点告警：AI 替用户查了很多次，但几乎没引来真实外部点击！
  const ateList = (aiSearch.topics || []).filter((t) => t.diag && t.diag.code === "ai_ate_click");
  if (ateList.length) {
    const top = ateList[0];
    out.push({
      level: "P0", tag: "AI 搜到却没点进来",
      title: `AI 已抓取「${top.topic}」${top.totalFetch} 次（含实时提问 ${top.userFetch} 次），但外部进站仅 ${top.totalExt} 人`,
      metric: `涉及引擎：${top.engines.join("、") || "主流 AI"} · 同类「AI 答完就走」主题共 ${ateList.length} 个`,
      problem: "AI 直接把页面里的文字答案摘给用户看完了，页面缺少「必须点进来才能查到」的实时数据钩子，导致有曝光没流量！",
      action: `立即在 ${top.samplePath || "/reference/zh/"} 首屏直答卡末尾加入「查看今日实时盘口报价 / 0 滑点计算器 → ailgns.dev」强交互钩子，把纯问答变成进站成交入口。`,
      impact: "把 AI 抓取转化率从 <2% 拉到 10%+，直接放大外部免费精准新客。",
    });
  }

  // 2. 爬虫拦截 / 403 / 429 / 缺失 AI 引擎诊断
  if (snapshot && Array.isArray(snapshot.rows)) {
    const d0 = days[0], d1 = days[days.length - 1];
    const inWin = snapshot.rows.filter((r) => r[0] >= d0 && r[0] <= d1);
    const snapRows = inWin.length ? inWin : snapshot.rows;
    let blocked = 0, oai = 0, claude = 0, pplx = 0, byte = 0;
    const blockNames = new Set();
    for (const [, , name, , st, n] of snapRows) {
      if (/403|429|5xx/.test(st)) { blocked += n; blockNames.add(name); }
      if (name === "OAI-SearchBot" || name === "ChatGPT-User") oai += n;
      if (name === "Claude-SearchBot" || name === "ClaudeBot" || name === "Claude-User") claude += n;
      if (name === "PerplexityBot" || name === "Perplexity-User") pplx += n;
      if (name === "Bytespider") byte += n;
    }
    if (blocked > 0) {
      out.push({
        level: "P0", tag: "AI 爬虫被拦",
        title: `发现 ${blocked} 次 AI 爬虫被 403/429 拦截，直接损失外部 AI 引用`,
        metric: `受影响爬虫：${[...blockNames].join("、")}`,
        problem: "主流 AI 引擎实时抓页被拦会直接导致 ChatGPT / Claude / Perplexity / 豆包回答时不引用 ailgns.dev。",
        action: "检查 Cloudflare WAF / 限流规则与香港中转机，把 OAI-SearchBot、ChatGPT-User、PerplexityBot、Claude-SearchBot、Bytespider 加入明确放行白名单。",
        impact: "解除拦截后 3–7 天内即可恢复 AI 实时抓页与引用导流。",
      });
    }
    const missingEngines = [];
    if (oai === 0) missingEngines.push("ChatGPT (OAI-SearchBot)");
    if (pplx === 0) missingEngines.push("Perplexity");
    if (claude === 0) missingEngines.push("Claude");
    if (byte === 0) missingEngines.push("豆包/头条 (Bytespider)");
    if (missingEngines.length) {
      out.push({
        level: "P1", tag: "外部 AI 引擎缺口",
        title: `尚未捕获 ${missingEngines.join("、")} 主动抓取`,
        metric: `已活跃：OpenAI ${oai} · Claude ${claude} · Perplexity ${pplx} · 豆包 ${byte}`,
        problem: "外部 AI 模型需要通过知乎、头条、掘金、Medium、X 等高权重外链节点发现并反复信任你的指南页。",
        action: "用右侧「蓝海必抢词」在知乎 / 头条 / 掘金 / X 发布带 https://ailgns.dev/reference/zh/ 原文外链的问答帖，并提交百度/头条/Bing 站长平台。",
        impact: "打通缺失 AI 引擎后，预计带来 2–4 倍全网免费外部新客。",
      });
    }
  }

  // 3. 专门针对「外部新客（剔除老客户直访）」的停留秒退 & 连钱包断点诊断
  if (E.total >= 3) {
    const extBounce = Math.round((E.bounceCnt / E.total) * 100);
    if (extBounce >= 40) {
      const worst = live.ext.pages.filter((p) => p.n >= 2).sort((a, b) => b.bounceRate - a.bounceRate)[0];
      out.push({
        level: "P0", tag: "外部新客秒退",
        title: `外部引流新客秒退率偏高（${extBounce}% 停留不足 10 秒）`,
        metric: worst ? `最差外部落地页：${worst.page}（秒退 ${worst.bounceRate}% · 均停 ${worst.avgDwell}秒）` : `外部新客平均停留 ${E.avgDwell} 秒`,
        problem: "老客户进来直接操作，但从 AI / Google 进来的外部新客第一眼看不懂「这是干嘛的、怎么省 50% 税、怎么用钱包打开」，10 秒内就流失了！",
        action: `针对外部新客优化 ${worst ? worst.page : "首屏"}：顶部一行大白话写清「0 挂单费省 50% 卖税 · 链上托管不碰私钥」，并给未连钱包的外部新客放「TP / OKX 钱包一键打开教程」入口。`,
        impact: "把外部新客秒退率压到 30% 以下，拉新转化效率直接翻倍。",
      });
    }
    const extWalRate = Math.round((E.walletCnt / E.total) * 100);
    if (E.total >= 8 && extWalRate < 20) {
      out.push({
        level: "P1", tag: "AI 客连钱包断点",
        title: `外部引流新客连钱包转化仅 ${extWalRate}%（${E.walletCnt}/${E.total}）`,
        metric: `外部新客平均停留 ${E.avgDwell}秒 · 深度阅读 ${Math.round((E.deepCnt / E.total) * 100)}%`,
        problem: "AI 来的外部新客大多是从手机微信/浏览器/豆包 App 里点链接进来的，没有内置 Web3 钱包，点「连接钱包」直接卡壳离开！",
        action: "在未检测到钱包插件的外部新客页面底部，弹出极简引导条：「复制本页网址 → 打开 TP / OKX / Bitget 钱包内置浏览器粘贴即可免税交易」。",
        impact: "直接救回 50%+ 卡在普通浏览器里的 AI 外部精准新客。",
      });
    }
  } else {
    out.push({
      level: "P2", tag: "外部拉新探针已就绪",
      title: `已自动过滤 ${A.directCnt} 条老客户直访，正在实时追踪外部导入新客`,
      metric: `当前窗口捕获外部访客 ${E.total} 人（全站含老客共 ${A.total} 次）`,
      problem: "本报表默认屏蔽老客户直访，专盯 AI 平台、搜索引擎、AEO 指南转化与带 ?from= 的外部推广新客。",
      action: "实测方法：把 https://ailgns.dev/?from=doubao&kw=AiLGNS怎么买 或任意 /reference/zh/ 指南页点进主站并停留 15 秒，刷新即能看到「外部纯新客」完整画像；以后外发短视频/群链接务必都带上 ?from=渠道名。",
      impact: "区分清「老客户反复刷」和「真正外部拉新」，把推广精力 100% 砸在高 ROI 外部渠道。",
    });
  }

  // 4. 客户高频问但 AI 还没抓到的「蓝海必抢词」
  if (chat && chat.topics && chat.topics.length) {
    const aiTopicText = (aiSearch.topics || []).filter((x) => x.totalFetch > 0).map((x) => x.topic).join(" ");
    const blueOcean = chat.topics.find((t) => t.id !== "other" && t.n >= 8 && !aiTopicText.includes(t.label.slice(0, 4)));
    if (blueOcean) {
      out.push({
        level: "P1", tag: "AI 必抢蓝海词",
        title: `客户狂问「${blueOcean.label}」（${blueOcean.n} 次），但 AI 引擎几乎还没搜到！`,
        metric: blueOcean.samples.length ? `真实原话：「${blueOcean.samples[0]}」` : `转人工 ${blueOcean.human} 次`,
        problem: "这是站内最高频的真实痛点词，意味着全网小白也在豆包 / DeepSeek / ChatGPT 上狂搜这个问题，但我们的 AEO 页面还没被外部 AI 密集收录。",
        action: `用完全一致的大白话问句作为标题，强化 ${blueOcean.page} 直答段落，并同步在知乎、今日头条、YouTube 发 2–3 篇外链问答直接喂给 AI 搜索。`,
        impact: "抢占竞争对手还没布局的高意图长尾词，精准导入外部买卖新客。",
      });
    }
  }

  // 5. 海外与多语种外部新客机会（仅看外部新客，不含老客直访）
  const extNonCn = live.ext.countries.filter((c) => c.cc && c.cc !== "CN" && c.cc !== "未知");
  if (extNonCn.length >= 2) {
    const topOverseas = extNonCn.slice(0, 3).map((c) => `${c.cc}(${c.n})`).join("、");
    out.push({
      level: "P2", tag: "海外外部拉新机会",
      title: `外部新客已覆盖 ${live.ext.summary.countriesCnt} 个国家/地区：${topOverseas}`,
      metric: `海外外部新客占比 ${Math.round((extNonCn.reduce((s, x) => s + x.n, 0) / Math.max(1, E.total)) * 100)}%`,
      problem: "港台、新加坡、美加、韩国是 Google / ChatGPT / Perplexity 外部自然搜索转化率最高的市场。",
      action: "针对前 3 海外国家，在 X / YouTube / Naver / Medium 定向投放对应繁體 / EN / 한국어 AEO 指南与聚合闪兑链接（带 ?from=x_en / ?from=naver_ko）。",
      impact: "持续拉高高净值海外外部新客占比。",
    });
  }

  // 6. 老客户直访占比过高提醒挂 ?from= 归因
  if (A.total >= 15 && A.directCnt / A.total >= 0.7) {
    out.push({
      level: "P2", tag: "外发链接归因防丢失",
      title: `全站 ${Math.round((A.directCnt / A.total) * 100)}% 流量归为「直接访问」（含部分没挂参数的外部推广）`,
      metric: `老客/直访 ${A.directCnt} · 已识别外部导入 ${E.total}`,
      problem: "在微信、DeBox、抖音/快手简介发裸链 ailgns.dev 会丢掉来源 Referer，导致本来是外部拉来的新客被错归进「老客直访」里！",
      action: "所有外发链接统一加 ?from= 标记（例如 https://ailgns.dev/?from=douyin1、https://ailgns.dev/?from=x_zh、https://ailgns.dev/?from=debox_new），本系统就会自动归入「外部拉新」统计留存和连钱包率。",
      impact: "100% 还原真实外部拉新量，精准知道哪条视频/帖子最赚钱。",
    });
  }

  return out;
}

// ---------- 🚀 三站统一 SEO + GEO 增长驾驶舱聚合引擎（commandCenter v2）----------
function mergeMapRows(list, keyField, fields) {
  const m = new Map();
  for (const row of list) {
    if (!row || !row[keyField]) continue;
    const k = row[keyField];
    const cur = m.get(k) || { [keyField]: k, _dw: 0, _n: 0 };
    for (const f of fields) cur[f] = (cur[f] || 0) + (Number(row[f]) || 0);
    if (row.avgDwell && row.n) { cur._dw += Number(row.avgDwell) * Number(row.n); cur._n += Number(row.n); }
    if (row.cat && !cur.cat) cur.cat = row.cat;
    m.set(k, cur);
  }
  return [...m.values()].map((x) => {
    if (x._n) x.avgDwell = Math.round(x._dw / x._n);
    delete x._dw;
    delete x._n;
    return x;
  });
}

function buildAilgnsSiteBlock(days, live, aiBreakdown, finalSnap, refBots, seoSite, aiSov) {
  const E = (live.ext && live.ext.summary) || {};
  const A = live.summary || {};
  const aiB = aiBreakdown || {};
  const extSources = (live.ext && live.ext.sources) || [];
  const aiEngines = extSources.filter((s) => s.cat === "ai").map((s) => ({
    src: s.src, n: s.n, ips: s.ips || 0, convOrOut: s.w || 0, avgDwell: s.avgDwell || 0,
  }));
  const seoEngines = extSources.filter((s) => s.cat === "search").map((s) => ({
    src: s.src, n: s.n, ips: s.ips || 0, convOrOut: s.w || 0, avgDwell: s.avgDwell || 0,
  }));
  const seoSessions = Math.max(E.searchCnt || 0, (live.uncapped && live.uncapped.search) || 0);
  const seoUniqueIps = seoEngines.reduce((a, x) => a + (x.ips || 0), 0);

  // Merge HK proxy snapshot bots + CF edge /reference/* bots
  const botMap = new Map();
  const pathMap = new Map();
  let snapTotal = 0, snapAiFetch = 0, snapAiCrawl = 0, snapErr4 = 0, snapErr5 = 0;
  if (finalSnap && Array.isArray(finalSnap.rows)) {
    const d0 = days[0], d1 = days[days.length - 1];
    const inWin = finalSnap.rows.filter((r) => r[0] >= d0 && r[0] <= d1);
    const rows = inWin.length ? inWin : finalSnap.rows;
    for (const [, page, name, cat, st, n] of rows) {
      if (!n || cat === "AI 引荐" || cat === "参数线索") continue;
      const isErr = /403|429|4xx|5xx/.test(String(st));
      const normCat = cat === "用户触发取页" ? "ai_fetch" : (cat === "训练抓取" ? "ai_train" : "ai_search");
      snapTotal += n;
      if (normCat === "ai_fetch") snapAiFetch += n;
      else snapAiCrawl += n;
      if (/403|429|4xx/.test(String(st))) snapErr4 += n;
      if (/5xx/.test(String(st))) snapErr5 += n;
      const b = botMap.get(name) || { bot: name, cat: normCat, ok: 0, err: 0, paths: new Set() };
      if (isErr) b.err += n; else b.ok += n;
      if (page && page.startsWith("/")) {
        b.paths.add(page);
        const pm = pathMap.get(page) || { path: page, total: 0, aiFetch: 0, seo: 0, bots: new Set() };
        pm.total += n;
        if (normCat === "ai_fetch") pm.aiFetch += n;
        pm.bots.add(name);
        pathMap.set(page, pm);
      }
      botMap.set(name, b);
    }
  }
  const rb = refBots || { total: 0, aiFetch: 0, aiCrawl: 0, seoCrawl: 0, err4xx: 0, err5xx: 0, byBot: [], topCrawledPaths: [], recentFetches: [], daily: [] };
  for (const b of (rb.byBot || [])) {
    const cur = botMap.get(b.bot) || { bot: b.bot, cat: b.cat, ok: 0, err: 0, paths: new Set() };
    cur.ok += Number(b.ok) || 0;
    cur.err += Number(b.err) || 0;
    botMap.set(b.bot, cur);
  }
  for (const p of (rb.topCrawledPaths || [])) {
    const pm = pathMap.get(p.path) || { path: p.path, total: 0, aiFetch: 0, seo: 0, bots: new Set() };
    pm.total += Number(p.total) || 0;
    pm.aiFetch += Number(p.aiFetch) || 0;
    pm.seo += Number(p.seo) || 0;
    for (const bn of (p.bots || [])) pm.bots.add(bn);
    pathMap.set(p.path, pm);
  }

  const refDayMap = new Map((rb.daily || []).map((d) => [d.day, d]));
  const daily = (live.daily || []).map((d) => {
    const rd = refDayMap.get(d.day) || { bots: 0, aiFetch: 0 };
    return {
      day: d.day,
      ai: (d.ai || 0) + (d.guide || 0),
      seo: d.search || 0,
      total: d.total || 0,
      uniqueIps: d.uniqueIps || 0,
      bots: rd.bots || 0,
      aiFetch: rd.aiFetch || 0,
      convOrOut: 0,
    };
  });

  const seo = seoSite || {};
  const sovAilgns = aiSov && aiSov.bySite ? Number(aiSov.bySite.ailgnsPct || 0) : 0;

  return {
    id: "ailgns",
    domain: "ailgns.dev",
    name: "主执行站",
    role: "OTC 0滑点交易 · LP 拼车 · 域名 · 跨链桥成交承接",
    kpi: {
      aiSessions: aiB.aiSessions || 0,
      aiUniqueIps: aiB.aiUniqueIps || 0,
      aiSharePct: aiB.aiShareOfAllSessionsPct || 0,
      seoSessions,
      seoUniqueIps,
      seoClicks: Number(seo.clicks || 0),
      seoImpressions: Number(seo.impressions || 0),
      seoCtr: Number(seo.ctr || 0),
      seoAvgPos: Number(seo.avgPos || 0),
      aiUserFetches: snapAiFetch + (rb.aiFetch || 0),
      aiCrawlTotal: snapAiCrawl + (rb.aiCrawl || 0),
      seoCrawlTotal: rb.seoCrawl || 0,
      totalSessions: Math.max(A.total || 0, (live.uncapped && live.uncapped.n) || 0),
      totalUniqueIps: A.uniqueIps || 0,
      extUniqueIps: E.uniqueIps || 0,
      outboundOrWallet: E.walletCnt || 0,
      convCnt: E.convCnt || 0,
      avgDwell: E.avgDwell || A.avgDwell || 0,
      bounceRate: E.total ? Math.round(((E.bounceCnt || 0) / E.total) * 100) : 0,
      aiSovPct: sovAilgns,
    },
    byAiEngine: aiEngines,
    bySeoEngine: seoEngines,
    byCountry: (live.ext && live.ext.countries || []).map((c) => ({ cc: c.cc, n: c.n, ips: c.ips || 0, ai: c.ai || 0, seo: 0 })),
    topPages: (live.ext && live.ext.pages || []).map((p) => ({ path: p.page, n: p.n, ai: 0, seo: 0, convOrOut: p.w || 0, avgDwell: p.avgDwell || 0 })),
    bots: {
      total: snapTotal + (rb.total || 0),
      aiFetch: snapAiFetch + (rb.aiFetch || 0),
      aiCrawl: snapAiCrawl + (rb.aiCrawl || 0),
      seoCrawl: rb.seoCrawl || 0,
      err4xx: snapErr4 + (rb.err4xx || 0),
      err5xx: snapErr5 + (rb.err5xx || 0),
      uniqueCrawledPaths: pathMap.size,
      byBot: [...botMap.values()]
        .map((b) => ({ bot: b.bot, cat: b.cat, ok: b.ok, err: b.err, paths: b.paths.size }))
        .sort((a, b) => (b.ok + b.err) - (a.ok + a.err)),
      topCrawledPaths: [...pathMap.values()]
        .map((p) => ({ path: p.path, total: p.total, aiFetch: p.aiFetch, seo: p.seo, bots: [...p.bots].slice(0, 6) }))
        .sort((a, b) => (b.aiFetch * 4 + b.total) - (a.aiFetch * 4 + a.total))
        .slice(0, 40),
      recentFetches: (rb.recentFetches || []).slice(0, 30),
    },
    daily,
  };
}

function normalizeSatelliteBlock(id, domain, name, role, raw, seoSite, aiSov) {
  const r = isObj(raw) ? raw : {};
  const s = isObj(r.summary) ? r.summary : {};
  const b = isObj(r.bots) ? r.bots : {};
  const seo = isObj(seoSite) ? seoSite : {};
  const totalSess = Number(s.sessions || 0);
  const aiSess = Number(s.aiSessions || 0);
  const sovPct = aiSov && isObj(aiSov.bySite) ? Number(aiSov.bySite[id + "Pct"] || 0) : 0;

  return {
    id,
    domain,
    name,
    role,
    liveConnected: !!(r.updated),
    updatedAt: String(r.updated || ""),
    kpi: {
      aiSessions: aiSess,
      aiUniqueIps: Number(s.aiUniqueIps || 0),
      aiSharePct: totalSess ? Math.round((aiSess / totalSess) * 1000) / 10 : 0,
      seoSessions: Number(s.seoSessions || 0),
      seoUniqueIps: Number(s.seoUniqueIps || 0),
      seoClicks: Number(seo.clicks || 0),
      seoImpressions: Number(seo.impressions || 0),
      seoCtr: Number(seo.ctr || 0),
      seoAvgPos: Number(seo.avgPos || 0),
      aiUserFetches: Number(b.aiFetch || 0),
      aiCrawlTotal: Number(b.aiCrawl || 0),
      seoCrawlTotal: Number(b.seoCrawl || 0),
      totalSessions: totalSess,
      totalUniqueIps: Number(s.uniqueIps || 0),
      extUniqueIps: Number(s.extUniqueIps || 0),
      outboundOrWallet: Number(s.outboundClicks || 0),
      convCnt: Number(s.outboundClicks || 0),
      avgDwell: Number(s.avgDwell || 0),
      bounceRate: Number(s.bounceRate || 0),
      aiSovPct: sovPct,
    },
    byAiEngine: asArr(r.byAiEngine).filter(isObj).map((x) => ({ src: String(x.src || ""), n: Number(x.n || 0), ips: Number(x.ips || 0), convOrOut: Number(x.out || 0), avgDwell: Number(x.avgDwell || 0) })),
    bySeoEngine: asArr(r.bySeoEngine).filter(isObj).map((x) => ({ src: String(x.src || ""), n: Number(x.n || 0), ips: Number(x.ips || 0), convOrOut: Number(x.out || 0), avgDwell: Number(x.avgDwell || 0) })),
    byCountry: asArr(r.byCountry).filter(isObj),
    topPages: asArr(r.topPages).filter(isObj).map((x) => ({ path: String(x.path || "/"), n: Number(x.n || 0), ai: Number(x.ai || 0), seo: Number(x.seo || 0), convOrOut: Number(x.out || 0), avgDwell: Number(x.avgDwell || 0) })),
    topOutbound: asArr(r.topOutbound).filter(isObj),
    bots: {
      total: Number(b.total || 0),
      aiFetch: Number(b.aiFetch || 0),
      aiCrawl: Number(b.aiCrawl || 0),
      seoCrawl: Number(b.seoCrawl || 0),
      err4xx: Number(b.err4xx || 0),
      err5xx: Number(b.err5xx || 0),
      uniqueCrawledPaths: Number(b.uniqueCrawledPaths || 0),
      byBot: asArr(b.byBot).filter(isObj),
      topCrawledPaths: asArr(b.topCrawledPaths).filter(isObj),
      recentFetches: asArr(b.recentFetches).filter(isObj),
    },
    daily: asArr(r.daily).filter(isObj).map((d) => ({
      day: String(d.day || ""), ai: Number(d.ai || 0), seo: Number(d.seo || 0), total: Number(d.sessions || 0),
      uniqueIps: Number(d.uniqueIps || 0), bots: Number(d.bots || 0), aiFetch: Number(d.aiFetch || 0), convOrOut: Number(d.out || 0),
    })),
    recentExternal: asArr(r.recentExternal).filter(isObj),
  };
}

// ---------- 🎬 Mac Mini 5-Agent 全自动视频工厂效果归因与 AI 优化引擎 ----------
const VF_TOPIC_LABELS = {
  lp_carpool: "LP 拼车（541 零抽成）",
  otc_escrow: "OTC 免卖税托管",
  perp_anubis: "永续合约（Hyperliquid）",
  agg_swap: "多链闪兑 / 美股",
  ailgns_names: ".ailgns 创世域名",
  turbine_power: "涡轮与抢算力",
  liquidity_helper: "一键单币流动性",
  bridge_ledger: "跨链桥与中文账本",
};
const VF_TPL_LABELS = {
  glamour_news: "美女快讯风",
  vs_contrast: "红绿对比风",
  cinema_spotlight: "电影女神长镜风",
  data_pulse: "链上数据脉冲风",
  cinema: "旧版单模板",
};
const VF_ANGLE_LABELS = {
  pain_point: "痛点直击",
  number_shock: "数字冲击",
  comparison: "前后对比",
  step_by_step: "极简步骤",
  security_first: "安全信任",
  insider_tip: "内行秘籍",
};
const VF_PLAT_LABELS = {
  tg: "Telegram 频道",
  g1: "Telegram 社群 #1",
  g2: "Telegram 社群 #2",
  g3: "Telegram 社群 #3",
  x: "X / Twitter",
  yt: "YouTube Shorts",
  ig: "Instagram Reels",
  tt: "TikTok",
  zh: "中文直链",
  en: "英文直链",
  ko: "韩文直链",
  hi: "印地文直链",
};

function extractMmTag(session) {
  if (!session) return "";
  const f = String(session.from || "").trim().toLowerCase();
  if (/^mm_[a-z0-9_]{1,20}$/.test(f)) return f;
  const s = String(session.src || "").trim();
  const sm = s.match(/^推广:(mm_[a-z0-9_]{1,20})/i);
  if (sm) return sm[1].toLowerCase();
  const kw = String(session.kw || "").trim();
  const km = kw.match(/^渠道:(mm_[a-z0-9_]{1,20})/i);
  if (km) return km[1].toLowerCase();
  return "";
}

function parseMmTagMeta(tag) {
  // Examples: mm_tg_zh_016, mm_g1_016, mm_x_016, mm_yt_016, mm_ig_017, mm_tt_017, mm_zh_016
  const m = String(tag || "").toLowerCase().match(/^mm_([a-z0-9]+)(?:_([a-z]{2}))?_(\d{1,5})$/);
  if (!m) return { plat: "other", lang: "", seq: 0 };
  const p = m[1];
  const lang = m[2] || (["zh", "en", "ko", "hi"].includes(p) ? p : "");
  const seq = Number(m[3]) || 0;
  return { plat: p, lang, seq };
}

function buildVideoFactoryInsights(rawVf, live, admRows) {
  const vf = isObj(rawVf) ? rawVf : {};
  const videos = asArr(vf.videos).filter(isObj);
  const batches = asArr(vf.batches).filter(isObj);
  const hotSignals = asArr(vf.hotSignals).map((x) => String(x || "")).filter(Boolean).slice(0, 6);

  // 1. Collect real ?from=mm_* sessions from live visit shards + unique device hits from adm:res row.ref
  const tagMap = new Map();
  const ensureTag = (tag) => {
    let row = tagMap.get(tag);
    if (!row) {
      row = { tag, sessions: 0, hits: 0, ips: new Set(), dwellSum: 0, walletCnt: 0, convCnt: 0 };
      tagMap.set(tag, row);
    }
    return row;
  };

  const allSessions = (live && live.ext && Array.isArray(live.ext.sessions)) ? live.ext.sessions : [];
  for (const r of allSessions) {
    const tag = extractMmTag(r);
    if (!tag) continue;
    const row = ensureTag(tag);
    row.sessions++;
    if (r.ip) row.ips.add(r.ip);
    row.dwellSum += Number(r.dwell) || 0;
    if (r.w) row.walletCnt++;
    if (r.conv) row.convCnt++;
  }

  for (const d of asArr(admRows)) {
    const refObj = d && isObj(d.ref) ? d.ref : null;
    if (!refObj) continue;
    for (const [k, cnt] of Object.entries(refObj)) {
      const kl = String(k || "").toLowerCase();
      if (!kl.startsWith("mm_")) continue;
      const n = Number(cnt) || 0;
      if (n <= 0) continue;
      const row = ensureTag(kl);
      row.hits += n;
    }
  }

  // 2. Map videos by fromTag & seq for attribution
  const videoByTag = new Map();
  const videoBySeq = new Map();
  for (const v of videos) {
    const seq = Number(v.seq || 0);
    if (seq > 0 && !videoBySeq.has(seq)) videoBySeq.set(seq, v);
    for (const ft of asArr(v.fromTags)) {
      const ftl = String(ft || "").toLowerCase();
      if (ftl) videoByTag.set(ftl, v);
    }
  }

  const videoStats = new Map(); // video.key -> stats
  const ensureVidStat = (v) => {
    const k = String(v.key || `${v.batch || ""}:${v.seq || 0}`);
    let st = videoStats.get(k);
    if (!st) {
      st = { clicks: 0, sessions: 0, ips: new Set(), dwellSum: 0, walletCnt: 0, convCnt: 0 };
      videoStats.set(k, st);
    }
    return st;
  };

  const platMap = new Map();
  const ensureDim = (map, key, label) => {
    let row = map.get(key);
    if (!row) {
      row = { key, label, videos: 0, clicks: 0, sessions: 0, ips: new Set(), dwellSum: 0, walletCnt: 0, convCnt: 0 };
      map.set(key, row);
    }
    return row;
  };

  let totalClicks = 0, totalSessions = 0, totalDwellSum = 0, totalWallet = 0, totalConv = 0;
  const totalIps = new Set();

  for (const t of tagMap.values()) {
    const clicks = Math.max(t.sessions, t.hits);
    totalClicks += clicks;
    totalSessions += t.sessions;
    totalDwellSum += t.dwellSum;
    totalWallet += t.walletCnt;
    totalConv += t.convCnt;
    for (const ip of t.ips) totalIps.add(ip);

    const meta = parseMmTagMeta(t.tag);
    const pKey = meta.plat;
    const pRow = ensureDim(platMap, pKey, VF_PLAT_LABELS[pKey] || pKey);
    pRow.clicks += clicks;
    pRow.sessions += t.sessions;
    for (const ip of t.ips) pRow.ips.add(ip);
    pRow.dwellSum += t.dwellSum;
    pRow.walletCnt += t.walletCnt;
    pRow.convCnt += t.convCnt;

    const matchedVid = videoByTag.get(t.tag) || (meta.seq ? videoBySeq.get(meta.seq) : null);
    if (matchedVid) {
      const vs = ensureVidStat(matchedVid);
      vs.clicks += clicks;
      vs.sessions += t.sessions;
      for (const ip of t.ips) vs.ips.add(ip);
      vs.dwellSum += t.dwellSum;
      vs.walletCnt += t.walletCnt;
      vs.convCnt += t.convCnt;
    }
  }

  // 3. Roll up by Topic / Template / Angle / Language across published videos
  const topicMap = new Map();
  const tplMap = new Map();
  const angleMap = new Map();
  const langMap = new Map();
  let totalOkPosts = 0;
  let totalErrPosts = 0;

  const enrichedVideos = videos.map((v) => {
    const k = String(v.key || `${v.batch || ""}:${v.seq || 0}`);
    const vs = videoStats.get(k) || { clicks: 0, sessions: 0, ips: new Set(), dwellSum: 0, walletCnt: 0, convCnt: 0 };
    const topic = String(v.topic || "unknown");
    const tpl = String(v.template || "glamour_news");
    const angle = String(v.angle || "pain_point");
    const lang = String(v.lang || "zh").toLowerCase();
    const okPlats = asArr(v.okPlatforms).map((x) => String(x));
    totalOkPosts += okPlats.length;
    totalErrPosts += Number(v.errCount || 0);

    const addTo = (map, dimKey, label) => {
      const r = ensureDim(map, dimKey, label);
      r.videos++;
      r.clicks += vs.clicks;
      r.sessions += vs.sessions;
      for (const ip of vs.ips) r.ips.add(ip);
      r.dwellSum += vs.dwellSum;
      r.walletCnt += vs.walletCnt;
      r.convCnt += vs.convCnt;
    };
    addTo(topicMap, topic, VF_TOPIC_LABELS[topic] || topic);
    addTo(tplMap, tpl, VF_TPL_LABELS[tpl] || tpl);
    if (angle) addTo(angleMap, angle, VF_ANGLE_LABELS[angle] || angle);
    addTo(langMap, lang, LANG_LABELS[lang] || lang.toUpperCase());

    return {
      key: k,
      batch: String(v.batch || ""),
      seq: Number(v.seq || 0),
      lang,
      topic,
      topicLabel: VF_TOPIC_LABELS[topic] || topic,
      template: tpl,
      templateLabel: VF_TPL_LABELS[tpl] || tpl,
      angle,
      angleLabel: VF_ANGLE_LABELS[angle] || angle,
      voice: String(v.voice || ""),
      hotEvent: String(v.hotEvent || ""),
      fromTags: asArr(v.fromTags).slice(0, 8),
      okPlatforms: okPlats,
      errCount: Number(v.errCount || 0),
      publishedAt: String(v.publishedAt || ""),
      cleaned: !!v.cleaned,
      clicks: vs.clicks,
      uniqueIps: vs.ips.size,
      avgDwell: vs.sessions ? Math.round(vs.dwellSum / vs.sessions) : 0,
      walletCnt: vs.walletCnt,
      convCnt: vs.convCnt,
    };
  });

  const finalizeDim = (map) => [...map.values()].map((r) => {
    const avgDwell = r.sessions ? Math.round(r.dwellSum / r.sessions) : 0;
    const perVideo = r.videos > 0 ? Math.round((r.clicks / r.videos) * 10) / 10 : r.clicks;
    const score = r.videos > 0
      ? Math.round(((r.convCnt * 25 + r.walletCnt * 10 + r.clicks * 2 + (avgDwell >= 30 ? r.sessions * 1.5 : 0)) / Math.max(1, r.videos)) * 10) / 10
      : (r.convCnt * 25 + r.walletCnt * 10 + r.clicks * 2);
    return {
      key: r.key,
      label: r.label,
      videos: r.videos,
      clicks: r.clicks,
      uniqueIps: r.ips.size,
      avgDwell,
      walletCnt: r.walletCnt,
      convCnt: r.convCnt,
      perVideo,
      score,
    };
  }).sort((a, b) => (b.score - a.score) || (b.clicks - a.clicks) || (b.videos - a.videos));

  const byTopic = finalizeDim(topicMap);
  const byTemplate = finalizeDim(tplMap);
  const byAngle = finalizeDim(angleMap);
  const byPlatform = finalizeDim(platMap);
  const byLang = finalizeDim(langMap);

  const avgDwellAll = totalSessions ? Math.round(totalDwellSum / totalSessions) : 0;
  const walRatePct = totalClicks ? Math.round((totalWallet / totalClicks) * 100) : 0;

  // 4. Multi-Armed Bandit recommendations for Mac Mini Agent 1 (only boost proven winners with >0 clicks)
  const boostTopics = byTopic.filter((x) => x.clicks > 0).slice(0, 3).map((x) => x.key);
  const boostTemplates = byTemplate.filter((x) => x.clicks > 0 && x.key !== "cinema").slice(0, 2).map((x) => x.key);
  const boostAngles = byAngle.filter((x) => x.clicks > 0).slice(0, 2).map((x) => x.key);

  // 5. Actionable Chinese AI feedback & optimization plan for Boss dashboard
  const advice = [];
  const totalPublished = Math.max(Number(vf.totalPublished || 0), enrichedVideos.length);
  const totalFreedMb = Number(vf.totalFreedMb || 0);

  if (!enrichedVideos.length) {
    advice.push({
      level: "P1",
      tag: "等待首轮回传",
      title: "Mac Mini 5-Agent 视频工厂已接入官网后台，等待最新批次自动推送遥测",
      action: "每日 08:30 自动完成「热点选题 → 女声脚本 → M5 多模板渲染 → 全矩阵免审发布 → 做一批删一批」并自动回传归因数据。",
    });
  } else if (totalClicks === 0) {
    advice.push({
      level: "P1",
      tag: "冷启动探索期",
      title: `已零成本自动发布 ${totalPublished} 条视频（覆盖 ${totalOkPosts} 个平台位），正在累积 ?from=mm_* 真实进站归因`,
      action: "Agent 1 当前保持 4 套视觉模板（美女快讯风 / 红绿对比风 / 电影女神长镜风 / 链上数据脉冲风）均匀探索；一旦有平台产生点击与连钱包，系统将自动切换 80/20 赢家加权。",
    });
  } else {
    const topT = byTopic.find((x) => x.clicks > 0);
    const topTpl = byTemplate.find((x) => x.clicks > 0);
    const topPlat = byPlatform[0];
    advice.push({
      level: totalWallet > 0 ? "OK" : "P1",
      tag: totalWallet > 0 ? "赢家自动放大" : "引流转钱包优化",
      title: `近窗口视频矩阵真实带客 ${totalClicks} 次（${totalIps.size} 独立 IP · ${totalWallet} 钱包 · 均停 ${avgDwellAll} 秒）`,
      action: totalWallet > 0
        ? `已锁定高转化组合：选题「${topT ? topT.label : "核心业务"}」+ 模板「${topTpl ? topTpl.label : "美女快讯风"}」，Mac Mini Agent 1 下轮自动把 80% 排期倾斜到该赢家方向。`
        : `已有外部点击但连钱包率 ${walRatePct}%，建议 Agent 2 在脚本结尾强化「评论区/简介点进 ailgns.dev → 用 TP/OKX 钱包打开直达省 50% 卖税」动作指令。`,
    });
    if (topPlat) {
      advice.push({
        level: "P2",
        tag: "主力渠道洞察",
        title: `当前转化最强平台：${topPlat.label}（${topPlat.clicks} 次进站 · ${topPlat.walletCnt} 钱包 · 均停 ${topPlat.avgDwell} 秒）`,
        action: "继续保持该平台高优日更，同时对暂未出点击的平台在前 3 秒切换强反差钩子与更醒目的首帧大字标题。",
      });
    }
  }

  // Template diversity & freshness check
  const activeNewTpls = byTemplate.filter((x) => x.key !== "cinema").length;
  if (enrichedVideos.length > 0 && activeNewTpls < 2) {
    advice.push({
      level: "P2",
      tag: "模板破冰升级",
      title: "历史批次仍以旧版单模板为主，明早 08:30 批次已切换为 4 套差异化视觉模板 + 100% 女声配音",
      action: "下批起自动在美女快讯风 / 红绿对比风 / 电影女神长镜风 / 链上数据脉冲风之间轮换，并注入当日 BTC/Anubis 实时热点，彻底消除视觉审美疲劳。",
    });
  } else if (byTemplate.length >= 2) {
    const leader = byTemplate[0];
    advice.push({
      level: "OK",
      tag: "4 模板轮换生效",
      title: `已启用 ${activeNewTpls} 套差异化视觉模板轮换，当前表现最佳：${leader.label}（单片均引流 ${leader.perVideo}）`,
      action: "每周日 02:00 本地 MLX 自动新生成 2 组高颜值海滩/游艇美女素材并轮换淘汰旧片，长期维持高完播率与 ¥0 API 成本。",
    });
  }

  advice.push({
    level: "OK",
    tag: "零成本 & 缓存自清",
    title: `云端付费视频生产已停机 · Mac Mini 本地 ¥0 生成成本，累计释放本地缓存 ${totalFreedMb.toFixed(1)} MB`,
    action: "每条成片全矩阵发完即自动清理本地 MP4/中间帧，每日 03:30 巡检清扫超期缓存与 R2 14 天过期对象，磁盘长期轻盈不爆盘。",
  });

  const summary = totalClicks > 0
    ? `视频矩阵带客 ${totalClicks} 次（${totalIps.size} IP · ${totalWallet} 钱包 · 均停 ${avgDwellAll}秒）${boostTopics.length ? `，赢家选题 ${VF_TOPIC_LABELS[boostTopics[0]] || boostTopics[0]}` : ""}`
    : (totalPublished > 0
      ? `已发布 ${totalPublished} 条视频（${totalOkPosts} 个平台位），正在采集 ?from=mm_* 点击归因`
      : "");

  const agents = [
    { step: "01", name: "热点与优化", role: "BTC/Anubis 实时行情 + 官网 7 日 ROI 自动加权", status: vf.lastRun ? "active" : "waiting", metric: hotSignals.length ? `${hotSignals.length} 条实时热点` : "待首轮抓取" },
    { step: "02", name: "女声编剧", role: "本地 Qwen4 写稿 + 100% 四语高质感女声配音", status: vf.lastRun ? "active" : "waiting", metric: "100% 女声 · ¥0" },
    { step: "03", name: "多模板渲染", role: "M5 Pro 硬编 · 4 套视觉模板 + 美女高颜值开场", status: vf.lastRun ? "active" : "waiting", metric: `${Math.max(4, activeNewTpls)} 套视觉模板` },
    { step: "04", name: "质检免审全发", role: "Gemma4 视觉质检 + TG/X/YT/IG/TT 全自动直发", status: vf.lastRun ? "active" : "waiting", metric: `${totalPublished} 条 / ${totalOkPosts} 帖` },
    { step: "05", name: "自清与换新", role: "做一批删一批 + 日扫缓存/R2 + 周度 MLX 换美女", status: vf.lastRun ? "active" : "waiting", metric: `已释放 ${totalFreedMb.toFixed(0)}MB` },
  ];

  return {
    connected: !!vf.lastRun,
    mode: String(vf.mode || "Mac Mini M5 Pro · 5-Agent 全自动免审闭环（¥0 生产成本）"),
    lastBatch: String(vf.lastBatch || ""),
    lastRun: String(vf.lastRun || ""),
    optimizerNote: String(vf.optimizerNote || ""),
    hotSignals,
    summary,
    kpi: {
      totalPublished,
      totalOkPosts,
      totalErrPosts,
      clicks: totalClicks,
      uniqueIps: totalIps.size,
      avgDwell: avgDwellAll,
      walletCnt: totalWallet,
      convCnt: totalConv,
      walRatePct,
      totalFreedMb,
      genCostYuan: 0,
    },
    agents,
    recommendations: {
      boostTopics,
      boostTemplates,
      boostAngles,
    },
    advice,
    byTopic,
    byTemplate,
    byAngle,
    byPlatform,
    byLang,
    batches: batches.slice(0, 10),
    videos: enrichedVideos.slice(0, 40),
  };
}

// ---------- 🧪 AI+加密自主造产品实验 · 6 大模型联席参谋与金库归因 ----------
const LAB_TREASURY = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6";

function extractLabTag(session) {
  if (!session) return "";
  const f = String(session.from || "").trim().toLowerCase();
  if (/^(ap|wk)_[a-z0-9_]{1,18}$/.test(f)) return f;
  const s = String(session.src || "").trim();
  const sm = s.match(/^推广:((?:ap|wk)_[a-z0-9_]{1,18})/i);
  if (sm) return sm[1].toLowerCase();
  const kw = String(session.kw || "").trim();
  const km = kw.match(/^渠道:((?:ap|wk)_[a-z0-9_]{1,18})/i);
  if (km) return km[1].toLowerCase();
  return "";
}

function buildAiLabInsights(rawLab, live, admRows, admRes) {
  const lab = isObj(rawLab) ? rawLab : {};
  const verdicts = asArr(lab.verdicts).filter(isObj);
  const shippedRaw = asArr(lab.shippedProducts).filter(isObj);
  const nextBacklog = asArr(lab.nextBacklog).filter(isObj);
  const seoGuardrails = asArr(lab.seoGuardrails).map((x) => String(x || "")).filter(Boolean);
  const riskControls = asArr(lab.riskControls).map((x) => String(x || "")).filter(Boolean);
  const aiHotspots = asArr(lab.aiHotspots).filter(isObj);
  const cryptoHotspots = asArr(lab.cryptoHotspots).filter(isObj);

  // Attribute real ?from=ap_* & ?from=wk_* traffic
  const tagStats = new Map();
  const ensureTag = (tag) => {
    let r = tagStats.get(tag);
    if (!r) {
      r = { tag, sessions: 0, hits: 0, ips: new Set(), dwellSum: 0, walletCnt: 0, convCnt: 0 };
      tagStats.set(tag, r);
    }
    return r;
  };
  const allSessions = (live && live.ext && Array.isArray(live.ext.sessions)) ? live.ext.sessions : [];
  for (const s of allSessions) {
    const t = extractLabTag(s);
    if (!t) continue;
    const r = ensureTag(t);
    r.sessions++;
    if (s.ip) r.ips.add(s.ip);
    r.dwellSum += Number(s.dwell) || 0;
    if (s.w) r.walletCnt++;
    if (s.conv) r.convCnt++;
  }
  for (const d of asArr(admRows)) {
    const refObj = d && isObj(d.ref) ? d.ref : null;
    if (!refObj) continue;
    for (const [k, cnt] of Object.entries(refObj)) {
      const kl = String(k || "").toLowerCase();
      if (!kl.startsWith("ap_") && !kl.startsWith("wk_")) continue;
      const n = Number(cnt) || 0;
      if (n <= 0) continue;
      ensureTag(kl).hits += n;
    }
  }

  let totalClicks = 0, totalWallet = 0, totalConv = 0, totalDwellSum = 0, totalSess = 0;
  const totalIps = new Set();
  for (const r of tagStats.values()) {
    totalClicks += Math.max(r.sessions, r.hits);
    totalSess += r.sessions;
    totalDwellSum += r.dwellSum;
    totalWallet += r.walletCnt;
    totalConv += r.convCnt;
    for (const ip of r.ips) totalIps.add(ip);
  }

  const shippedProducts = shippedRaw.map((p) => {
    const ft = String(p.fromTag || "").toLowerCase();
    const st = ft ? tagStats.get(ft) : null;
    const clicks = st ? Math.max(st.sessions, st.hits) : 0;
    return {
      slug: String(p.slug || ""),
      site: String(p.site || ""),
      name: String(p.name || p.slug || ""),
      url: String(p.url || ""),
      fromTag: ft,
      kind: String(p.kind || ""),
      date: String(p.date || ""),
      sponsors: asArr(p.sponsors).map((x) => String(x)),
      proDai: Number(p.proDai || 1),
      clicks,
      uniqueIps: st ? st.ips.size : 0,
      walletCnt: st ? st.walletCnt : 0,
      convCnt: st ? st.convCnt : 0,
    };
  });

  // Live treasury wallet balances from admRes.wallets (zero extra RPC!)
  const walletList = (admRes && Array.isArray(admRes.wallets)) ? admRes.wallets : [];
  const treas = walletList.find((w) => w && String(w.a || "").toLowerCase() === LAB_TREASURY) || null;
  const treasuryBal = {
    address: LAB_TREASURY,
    dai: Number((treas && treas.tok && treas.tok.DAI) || 0),
    gasDai: Number((treas && treas.gas) || 0),
    ailgns: Number((treas && treas.tok && treas.tok.AiLGNS) || 0),
    lgns: Number((treas && treas.tok && treas.tok.LGNS) || 0),
  };

  const okScores = verdicts.filter((v) => v.ok && Number(v.score) > 0).map((v) => Number(v.score));
  const avgScore = okScores.length ? Math.round(okScores.reduce((a, b) => a + b, 0) / okScores.length) : 0;

  return {
    connected: !!lab.updatedAt,
    updatedAt: String(lab.updatedAt || ""),
    mode: String(lab.mode || "6 大模型联席参谋 · AI+加密自主微产品实验"),
    consensusDirection: String(lab.consensusDirection || ""),
    modelsOk: Number(lab.modelsOk || verdicts.filter((v) => v.ok).length),
    modelsTotal: Number(lab.modelsTotal || verdicts.length || 6),
    avgScore,
    treasury: treasuryBal,
    kpi: {
      shippedCount: shippedProducts.length,
      backlogCount: nextBacklog.length,
      clicks: totalClicks,
      uniqueIps: totalIps.size,
      avgDwell: totalSess ? Math.round(totalDwellSum / totalSess) : 0,
      walletCnt: totalWallet,
      convCnt: totalConv,
    },
    verdicts,
    shippedProducts,
    nextBacklog,
    seoGuardrails,
    riskControls,
    aiHotspots,
    cryptoHotspots,
  };
}

function buildCommandCenter({ days, live, aiBreakdown, indexedCoverage, aiSearch, chatInsights, finalSnap, refBots, growthHub, growth, admRowsInRange, admRes }) {
  const hub = growthHub || {};
  const seoBySite = (hub.seo && hub.seo.bySite) || {};
  const aiSov = hub.aiSov || null;

  const ailgns = buildAilgnsSiteBlock(days, live, aiBreakdown, finalSnap, refBots, seoBySite.ailgns, aiSov);
  const anubispulse = normalizeSatelliteBlock(
    "anubispulse", "anubispulse.com", "1号情报工具站",
    "四语链上实时遥测 + 4 款免费计算器与工具引流",
    hub.sites && hub.sites.anubispulse, seoBySite.anubispulse, aiSov
  );
  const lgnswiki = normalizeSatelliteBlock(
    "lgnswiki", "lgnswiki.org", "2号开放百科防骗站",
    "四语权威词条 · A-Z 术语表 · 防骗安全档案",
    hub.sites && hub.sites.lgnswiki, seoBySite.lgnswiki, aiSov
  );

  const siteList = [ailgns, anubispulse, lgnswiki];
  const sumK = (fn) => siteList.reduce((acc, s) => acc + (Number(fn(s)) || 0), 0);
  const allTotalSess = sumK((s) => s.kpi.totalSessions);
  const allAiSess = sumK((s) => s.kpi.aiSessions);
  const allImpr = sumK((s) => s.kpi.seoImpressions);
  const allClicks = sumK((s) => s.kpi.seoClicks);
  const allBotByName = mergeMapRows(
    siteList.flatMap((s) => s.bots.byBot || []),
    "bot",
    ["ok", "err", "paths"]
  ).sort((a, b) => (b.ok + b.err) - (a.ok + a.err));

  const dayMap = new Map(days.map((d) => [d, { day: d, ai: 0, seo: 0, total: 0, uniqueIps: 0, bots: 0, aiFetch: 0, convOrOut: 0 }]));
  for (const s of siteList) {
    for (const d of (s.daily || [])) {
      const t = dayMap.get(d.day);
      if (!t) continue;
      t.ai += d.ai || 0;
      t.seo += d.seo || 0;
      t.total += d.total || 0;
      t.uniqueIps += d.uniqueIps || 0;
      t.bots += d.bots || 0;
      t.aiFetch += d.aiFetch || 0;
      t.convOrOut += d.convOrOut || 0;
    }
  }

  const all = {
    id: "all",
    domain: "三站矩阵汇总",
    name: "三站全网矩阵",
    role: "ailgns.dev + anubispulse.com + lgnswiki.org 全链路汇总",
    kpi: {
      aiSessions: allAiSess,
      aiUniqueIps: sumK((s) => s.kpi.aiUniqueIps),
      aiSharePct: allTotalSess ? Math.round((allAiSess / allTotalSess) * 1000) / 10 : 0,
      seoSessions: sumK((s) => s.kpi.seoSessions),
      seoUniqueIps: sumK((s) => s.kpi.seoUniqueIps),
      seoClicks: allClicks,
      seoImpressions: allImpr,
      seoCtr: allImpr ? Math.round((allClicks / allImpr) * 1000) / 10 : 0,
      seoAvgPos: (() => {
        const vals = siteList.map((s) => s.kpi.seoAvgPos).filter((v) => v > 0);
        return vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10 : 0;
      })(),
      aiUserFetches: sumK((s) => s.kpi.aiUserFetches),
      aiCrawlTotal: sumK((s) => s.kpi.aiCrawlTotal),
      seoCrawlTotal: sumK((s) => s.kpi.seoCrawlTotal),
      totalSessions: allTotalSess,
      totalUniqueIps: sumK((s) => s.kpi.totalUniqueIps),
      extUniqueIps: sumK((s) => s.kpi.extUniqueIps),
      outboundOrWallet: ailgns.kpi.outboundOrWallet + anubispulse.kpi.outboundOrWallet + lgnswiki.kpi.outboundOrWallet,
      convCnt: ailgns.kpi.convCnt,
      avgDwell: ailgns.kpi.avgDwell,
      bounceRate: ailgns.kpi.bounceRate,
      aiSovPct: aiSov ? Number(aiSov.overallSovPct || 0) : 0,
    },
    byAiEngine: mergeMapRows(siteList.flatMap((s) => s.byAiEngine || []), "src", ["n", "ips", "convOrOut"]).sort((a, b) => b.n - a.n),
    bySeoEngine: mergeMapRows(siteList.flatMap((s) => s.bySeoEngine || []), "src", ["n", "ips", "convOrOut"]).sort((a, b) => b.n - a.n),
    byCountry: mergeMapRows(siteList.flatMap((s) => s.byCountry || []), "cc", ["n", "ips", "ai", "seo"]).sort((a, b) => b.n - a.n).slice(0, 25),
    topPages: siteList
      .flatMap((s) => (s.topPages || []).map((p) => ({ ...p, site: s.domain })))
      .sort((a, b) => b.n - a.n)
      .slice(0, 30),
    bots: {
      total: sumK((s) => s.bots.total),
      aiFetch: sumK((s) => s.bots.aiFetch),
      aiCrawl: sumK((s) => s.bots.aiCrawl),
      seoCrawl: sumK((s) => s.bots.seoCrawl),
      err4xx: sumK((s) => s.bots.err4xx),
      err5xx: sumK((s) => s.bots.err5xx),
      uniqueCrawledPaths: sumK((s) => s.bots.uniqueCrawledPaths),
      byBot: allBotByName,
      topCrawledPaths: siteList
        .flatMap((s) => (s.bots.topCrawledPaths || []).map((p) => ({ ...p, site: s.domain })))
        .sort((a, b) => (b.aiFetch * 4 + b.total) - (a.aiFetch * 4 + a.total))
        .slice(0, 40),
      recentFetches: siteList
        .flatMap((s) => (s.bots.recentFetches || []).map((f) => ({ ...f, site: s.domain })))
        .sort((a, b) => (b.t || 0) - (a.t || 0))
        .slice(0, 40),
    },
    daily: [...dayMap.values()],
  };

  // Fallback Keyword Radar when Growth OS hasn't pushed yet (uses live ailgns data cleanly)
  const wr = (growth && growth.keywordWarRoom) || { winners: [], zeroClick: [], blueOcean: [] };
  const fallbackRadar = {
    updatedAt: "",
    source: "live_fallback",
    summary: {
      totalTracked: (wr.winners.length + wr.zeroClick.length + wr.blueOcean.length + (indexedCoverage ? indexedCoverage.unindexedCount : 0)),
      poolACount: wr.winners.length,
      poolBCount: 0,
      poolCCount: wr.zeroClick.length,
      poolDCount: wr.blueOcean.length + (indexedCoverage ? indexedCoverage.unindexedCount : 0),
      uncoveredPotentialCount: wr.blueOcean.length + (indexedCoverage ? indexedCoverage.unindexedCount : 0),
      estUpsideImpressions: (wr.blueOcean.length + (indexedCoverage ? indexedCoverage.unindexedCount : 0)) * 320,
    },
    poolA: wr.winners.map((w) => ({
      kw: w.topic, site: "ailgns.dev", lang: (w.langs && w.langs[0]) || "zh",
      clicks: w.totalExt || 0, impressions: (w.totalFetch || 0) * 12, pos: 0, ctr: w.convRate || 0,
      aiVisits: w.totalExt || 0, aiFetches: w.userFetch || 0, wallet: w.extWallet || 0,
      page: w.samplePath || "", action: "放大外链与三站互引",
    })),
    poolB: [],
    poolC: wr.zeroClick.map((z) => ({
      kw: z.topic, site: "ailgns.dev", lang: (z.langs && z.langs[0]) || "zh",
      engines: (z.engines || []).join("、") || "AI 爬虫",
      aiFetches: z.userFetch || 0, crawls: z.totalFetch || 0, clicks: z.totalExt || 0,
      citedBy: "已抓取但低点击", competitors: "—", page: z.samplePath || "",
      action: "首屏加实时价差/倒计时钩子",
    })),
    poolD: wr.blueOcean.map((b, i) => ({
      kw: b.topic, assignedSite: i % 3 === 1 ? "anubispulse.com" : (i % 3 === 2 ? "lgnswiki.org" : "ailgns.dev"),
      lang: "zh", source: b.kind === "demand" ? "站内真实提问" : "未收录专题",
      demandScore: Math.min(99, 65 + (b.demand || 0) * 3), estMonthly: 260 + (b.demand || 0) * 40,
      intent: b.kind === "demand" ? "实操痛点" : "核心业务", status: "待 Agent 3 自动生产",
      sample: b.sample || b.reason || "",
    })),
  };

  const keywordRadar = (hub.keywordRadar && hub.keywordRadar.summary) ? hub.keywordRadar : fallbackRadar;

  const defaultAgents = [
    { id: "agent1", name: "Agent 1 · 词库与 AI 雷达", role: "GSC + Bing + 4语联想 + 客服原话 + AI 引用探针", status: "waiting", lastRun: "", metric: "待首轮云端巡检" },
    { id: "agent2", name: "Agent 2 · 三站防撞车路由", role: "1词1站分配，防 PBN 同质化自相残杀", status: "waiting", lastRun: "", metric: "待分配队列" },
    { id: "agent3", name: "Agent 3 · 四语 SEO+GEO 撰稿", role: "三站差异化口吻写作与排名 4–20 旧文改写", status: "waiting", lastRun: "", metric: "待生产" },
    { id: "agent4", name: "Agent 4 · 事实与反水文质检", role: "链上数据核验 + 跨站相似度<0.25 + 零漏翻门禁", status: "waiting", lastRun: "", metric: "门禁就绪" },
    { id: "agent5", name: "Agent 5 · 自动发布与外发", role: "自动 git push + HTTP 200 + IndexNow + 外发草稿", status: "waiting", lastRun: "", metric: "待发布" },
    { id: "agent6", name: "Agent 6 · 7/14/30天归因复盘", role: "追踪收录/排名/AI引用/IP转化 ROI 自动重排", status: "waiting", lastRun: "", metric: "待复盘" },
  ];

  const defaultIndexHealth = {
    ailgns: {
      domain: "ailgns.dev", publishedPages: (indexedCoverage && indexedCoverage.totalPublishedGuides ? indexedCoverage.totalPublishedGuides * 4 : 284),
      gscIndexed: Number((seoBySite.ailgns && seoBySite.ailgns.indexedPages) || 0),
      bingIndexed: Number((seoBySite.ailgns && seoBySite.ailgns.bingIndexed) || 0),
      botCrawledPaths: ailgns.bots.uniqueCrawledPaths,
      aiFetches: ailgns.bots.aiFetch,
      errors: ailgns.bots.err4xx + ailgns.bots.err5xx,
      indexNowStatus: "200 OK",
      llmsFresh: true,
    },
    anubispulse: {
      domain: "anubispulse.com", publishedPages: 81,
      gscIndexed: Number((seoBySite.anubispulse && seoBySite.anubispulse.indexedPages) || 0),
      bingIndexed: Number((seoBySite.anubispulse && seoBySite.anubispulse.bingIndexed) || 0),
      botCrawledPaths: anubispulse.bots.uniqueCrawledPaths,
      aiFetches: anubispulse.bots.aiFetch,
      errors: anubispulse.bots.err4xx + anubispulse.bots.err5xx,
      indexNowStatus: "200 OK",
      llmsFresh: true,
    },
    lgnswiki: {
      domain: "lgnswiki.org", publishedPages: 105,
      gscIndexed: Number((seoBySite.lgnswiki && seoBySite.lgnswiki.indexedPages) || 0),
      bingIndexed: Number((seoBySite.lgnswiki && seoBySite.lgnswiki.bingIndexed) || 0),
      botCrawledPaths: lgnswiki.bots.uniqueCrawledPaths,
      aiFetches: lgnswiki.bots.aiFetch,
      errors: lgnswiki.bots.err4xx + lgnswiki.bots.err5xx,
      indexNowStatus: "200 OK",
      llmsFresh: true,
    },
  };

  return {
    version: 2,
    updated: hub.updated || new Date(Date.now() + 8 * 3600e3).toISOString().replace("T", " ").slice(0, 19),
    dataStatus: {
      hubSyncedAt: hub.updated || "",
      pulseLive: anubispulse.liveConnected,
      wikiLive: lgnswiki.liveConnected,
      gscConnected: !!(hub.seo && hub.seo.gscConnected),
      bingConnected: !!(hub.seo && hub.seo.bingConnected),
      aiSovProbedAt: (aiSov && aiSov.probedAt) || "",
      agentMode: (hub.agentOps && hub.agentOps.mode) || "Option A · 全自动三站闭环",
    },
    sites: { all, ailgns, anubispulse, lgnswiki },
    funnelComparison: siteList.map((s) => ({
      id: s.id,
      domain: s.domain,
      name: s.name,
      role: s.role,
      crawlsAndImpr: s.bots.total + s.kpi.seoImpressions,
      aiFetches: s.kpi.aiUserFetches,
      aiUniqueIps: s.kpi.aiUniqueIps,
      seoUniqueIps: s.kpi.seoUniqueIps,
      seoClicks: s.kpi.seoClicks,
      avgDwell: s.kpi.avgDwell,
      outboundOrWallet: s.kpi.outboundOrWallet,
      convCnt: s.kpi.convCnt,
      aiSovPct: s.kpi.aiSovPct,
    })),
    keywordRadar,
    aiSov: aiSov || { probedAt: "", promptsCount: 0, overallSovPct: 0, engines: [], details: [] },
    seo: hub.seo || { gscConnected: false, bingConnected: false, updatedAt: "", bySite: {}, topQueries: [], topPages: [] },
    indexHealth: (hub.indexHealth && hub.indexHealth.ailgns) ? hub.indexHealth : defaultIndexHealth,
    agentOps: (hub.agentOps && Array.isArray(hub.agentOps.agents))
      ? hub.agentOps
      : { updatedAt: "", mode: "Option A · 全自动三站闭环", agents: defaultAgents, recentActions: [], syndicationDrafts: [] },
    videoFactory: (() => {
      try { return buildVideoFactoryInsights(hub.videoFactory, live, admRowsInRange); }
      catch (_) { return { connected: false, kpi: {}, agents: [], advice: [], videos: [] }; }
    })(),
    aiLab: (() => {
      try { return buildAiLabInsights(hub.aiLab, live, admRowsInRange, admRes); }
      catch (_) { return { connected: false, kpi: {}, treasury: { address: LAB_TREASURY }, verdicts: [], shippedProducts: [] }; }
    })(),
  };
}

export async function onRequest({ request, env }) {
  if (request.method !== "POST") return reply(405);
  const u = new URL(request.url);
  if (!["ailgns.dev", "ailgnsotc.com"].includes(u.hostname) || u.search) return reply(403);
  const sig = request.headers.get("x-ai-signature");
  const extSig = request.headers.get("x-ext-signature");
  const growthSig = request.headers.get("x-growth-signature");
  const origin = request.headers.get("origin");
  if (sig) {
    if (!/^[A-Za-z0-9+/]{512}$/.test(sig)) return reply(403);
  } else if (extSig) {
    if (!/^[A-Za-z0-9+/=]{300,600}$/.test(extSig)) return reply(403);
  } else if (growthSig) {
    if (!/^[A-Za-z0-9+/=]{300,600}$/.test(growthSig)) return reply(403);
  } else if (origin !== "https://ailgns.dev") {
    return reply(403);
  }
  if ((request.headers.get("content-type") || "").split(";")[0] !== "application/json") return reply(415);

  let bytes, body;
  try {
    bytes = await payload(request, growthSig ? 2 * 1024 * 1024 : ((sig || extSig) ? 1024 * 1024 : 4096));
    body = JSON.parse(new TextDecoder().decode(bytes));
  } catch (_) { return reply(400); }

  try {
    if (sig) return await upload(env, bytes, sig, body);
    if (extSig) return await uploadExtStories(env, bytes, extSig, body);
    if (growthSig) return await uploadGrowthHub(env, bytes, growthSig, body);
    if (!(await allowed(body && body.key, env))) return reply(403);
    const kv = env.TEAM_KV;
    if (!kv) return reply(503);

    const days = listDays(body && body.from, body && body.to);
    const [snapshot, extRaw, live, chatRaw, dbxQaRaw, admRes, refBots, growthHub] = await Promise.all([
      kv.get(SLOT, "json").catch(() => null),
      kv.get(EXT_SLOT, "json").catch(() => null),
      loadLiveVisits(kv, days),
      kv.get("cl:log", "json").catch(() => []),
      kv.get("dbx:qa", "json").catch(() => []),
      kv.get("adm:res", "json").catch(() => null),
      loadRefEdgeBots(kv, days),
      loadGrowthHub(kv),
    ]);

    // 将香港新大机 191.222.216.149 实时采集的 AI 爬虫行合并进 snapshot（无缝衔接 12-05 迁机后数据）
    const mergedSnap = snapshot ? { ...snapshot, rows: Array.isArray(snapshot.rows) ? snapshot.rows.slice() : [], days: Array.isArray(snapshot.days) ? snapshot.days.slice() : [] } : null;
    if (extRaw && Array.isArray(extRaw.botRows) && extRaw.botRows.length) {
      const target = mergedSnap || {
        start: days[0] + " 00:00:00",
        end: extRaw.updated,
        updated: extRaw.updated,
        days: [],
        rows: [],
      };
      const existingDays = new Set(target.days);
      const oldMaxDay = target.days.length ? target.days[target.days.length - 1] : "";
      for (const r of extRaw.botRows) {
        if (!Array.isArray(r) || r.length !== 6) continue;
        // 迁机后（>= 2026-12-05）或旧快照没覆盖的日期自动补入实时爬虫日志
        if (!oldMaxDay || r[0] > oldMaxDay || r[0] >= "2026-12-05") {
          target.rows.push(r);
          if (!existingDays.has(r[0])) { existingDays.add(r[0]); target.days.push(r[0]); }
        }
      }
      target.days.sort();
      if (extRaw.updated > (target.updated || "")) { target.updated = extRaw.updated; target.end = extRaw.updated; }
      if (!mergedSnap) {
        target.notes = note.slice();
      }
      var finalSnap = target;
    } else {
      var finalSnap = mergedSnap;
    }

    if (finalSnap) {
      finalSnap.notes = note.slice();
      if (finalSnap.invalid) finalSnap.notes.push("香港快照中有 " + finalSnap.invalid + " 条日志未能解析，已排除。");
    }

    // 按所选日期区间过滤外部逐人故事卡（同时统计全量条数，供站长切换）
    const d0 = days[0], d1 = days[days.length - 1];
    const allStories = (extRaw && Array.isArray(extRaw.stories)) ? extRaw.stories : [];
    const storiesInRange = allStories.filter((s) => s.day >= d0 && s.day <= d1);
    const liveFetchesInRange = ((extRaw && extRaw.liveAiFetches) || []).filter((f) => {
      const fd = bjDay(f.t);
      return fd >= d0 && fd <= d1;
    });
    const extStories = {
      updated: (extRaw && extRaw.updated) || "",
      host: (extRaw && extRaw.host) || "191.222.216.149",
      totalStored: allStories.length,
      stories: storiesInRange.length ? storiesInRange : allStories.slice(0, 60),
      showingFallback: !storiesInRange.length && allStories.length > 0,
      liveAiFetches: liveFetchesInRange.length ? liveFetchesInRange : ((extRaw && extRaw.liveAiFetches) || []).slice(0, 20),
    };

    const daySet = new Set(days);
    const admRows = admRes && Array.isArray(admRes.rows) ? admRes.rows : (admRes && Array.isArray(admRes.days) ? admRes.days : []);
    const admRowsInRange = admRows.filter((d) => d && d.day && daySet.has(d.day));
    const siteTotals = admRowsInRange
      .map((d) => ({ day: d.day, uv: Number(d.v1 !== undefined ? d.v1 : d.uv) || 0, pv: Number(d.v !== undefined ? d.v : d.pv) || 0 }));

    const chatInsights = analyzeChatLog(chatRaw, dbxQaRaw);
    const aiSearch = buildAiSearchTopics(live.ext, finalSnap, days);
    const indexedCoverage = buildIndexedCoverage(finalSnap, aiSearch);
    const aiBreakdown = buildAiBreakdown(live, siteTotals, finalSnap, days);
    const advice = buildAdvice(live, finalSnap, chatInsights, aiSearch, indexedCoverage, aiBreakdown, days);
    const growth = buildGrowthEngine(live, aiBreakdown, indexedCoverage, aiSearch, chatInsights);
    let commandCenter = null;
    try {
      commandCenter = buildCommandCenter({
        days, live, aiBreakdown, indexedCoverage, aiSearch, chatInsights, finalSnap, refBots, growthHub, growth, admRowsInRange, admRes,
      });
    } catch (_) {
      commandCenter = null;
    }

    return reply(200, {
      now: new Date(Date.now() + 8 * 3600e3).toISOString().replace("T", " ").slice(0, 19),
      range: { from: days[0], to: days[days.length - 1], days: days.length },
      data: finalSnap, // 保留旧字段名向下兼容
      snapshot: finalSnap,
      extStories,
      live,
      aiBreakdown,
      indexedCoverage,
      aiSearch,
      chatInsights,
      siteTotals,
      actLabels: ACT_LABELS,
      advice,
      growth,
      commandCenter,
    });
  } catch (e) {
    return reply(503, { error: "报表数据读取异常：" + String((e && e.message) || e).slice(0, 120) });
  }
}
