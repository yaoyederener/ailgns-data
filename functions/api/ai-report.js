// Private, rolling snapshot. POST only: the HK proxy caches GETs.
// The uploader can replace this snapshot but cannot read it or access other keys.
const PUBLIC = "MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAoKXjz91ItV+B9g2sIZF0N4Ae7aBBSj5DcqnzS0NjhVep6MX4sCIN5fTT5BuSZ2YGaqrN/JgzBWsPFhsDeE/mXqKrnfa7Zz9bFYadNx118N/j98+rcFnh2yBnX0pY/Jv9NMU1YDkHU2a/24MW95ztChXOrDuiFXnbCSpe40FotJX8lxjkSR/Gtt8NfJVbyhXQC5UV9HIo9r32QBjM8V1XlxigoN3g7fyMWBs4PyNcJgqmdugd7eH9V76kpgiHXXu2s0uQxbpFfYiH1Oz72+jnX+7bemV9z6/UmbZRKe7nkq/kxs7NxFHAeiZURMhFaDdWUznQ12KvQMKmAyHs38bktpdmj+SsF2pEsJ/S5ktjAsSL7EMrpr0uUVYn+V7BnqLrSfxa1zv9GO8IzNhEQUycearPqxpG1fGXSK0Ubhw4EVsOrA7Qhk3Uukcf49HpOZZZoOghZVC+XViKgUK9ejTVneU+DYt1htmVFwjDs97p/1XPwSHsnP+UufS0Y7sye9C5AgMBAAE=";
const SLOT = "private:ai-report:v1";
const enc = new TextEncoder();
const b64 = s => Uint8Array.from(atob(s), x => x.charCodeAt(0));
const reply = (status, data) => Response.json(data || {error: status}, {
  status, headers: {"Cache-Control": "private, no-store", "CDN-Cache-Control": "no-store",
    "X-Robots-Tag": "noindex, nofollow", "X-Content-Type-Options": "nosniff"}
});
const bot = {"OAI-SearchBot": "搜索抓取", "Claude-SearchBot": "搜索抓取", "PerplexityBot": "搜索抓取", "ChatGPT-User": "用户触发取页", "Claude-User": "用户触发取页", "Perplexity-User": "用户触发取页", "GPTBot": "训练抓取", "ClaudeBot": "训练抓取", "Bytespider": "其他机器", "meta-externalagent": "其他机器", "meta-externalfetcher": "其他机器", "MistralAI-User": "其他机器"};
const sources = ["ChatGPT", "Perplexity", "Claude", "Gemini", "Copilot", "Grok", "豆包", "Kimi", "腾讯元宝", "DeepSeek", "千问", "文心"];
const oldPages = ["/", "/reference/en/", "/reference/en/anubis-wallet-balance/", "/reference/en/lgns-ailgns-contracts/", "/reference/zh/", "/reference/zh/anubis-wallet-balance/", "/reference/zh/lgns-ailgns-contracts/"];
const note = ["香港现存轮换日志可能有缺口，窗口首尾可能不足一天。主域切换到香港前的请求不在本机。指南按上线时间近似截断。", "引荐样本仅含首页和快照覆盖的资料页路径的 HTTP 200 GET。日志没有响应类型，无法证明浏览器渲染或阅读。站内测试、预加载和仿冒浏览器也可能被计入。", "可识别来源包括 ChatGPT、Perplexity、Claude、Gemini、Copilot、Grok、豆包、Kimi、腾讯元宝、DeepSeek、千问、文心 的指定产品域名。普通搜索、无来源、应用内丢失来源和缓存未到站的访问无法归因。仅有 utm_source 或 from 的请求单列。", "核验使用刷新当日的官方 IP 范围与对应 UA，历史范围可能不同。统计不含通用 Googlebot、Bingbot。其他机器仅作观察。", "缺失域名、国家地区、访客语言和真实引用数据。语言由落地页确定。专题问题由页面路径归类。"];
const oldScope = ["全部", "首页", "指南"];
const category = ["AI 引荐", "参数线索"];
const date = s => typeof s === "string" && /^\d{4}-\d\d-\d\d$/.test(s);
const stamp = s => typeof s === "string" && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(s);
const count = n => Number.isSafeInteger(n) && n >= 0;
const list = (a, test) => Array.isArray(a) && a.every(test);
const tuples = (a, n, test) => list(a, r => Array.isArray(r) && r.length === n && test(...r));
const isBot = b => typeof b === "string" && Object.prototype.hasOwnProperty.call(bot, b);

const allPages = oldPages.concat(...["zh","en"].map(lang =>
  ["faq","how-to-buy-sell-ailgns","is-ailgns-otc-safe","ailgns-names","official-links"]
    .map(slug => "/reference/" + lang + "/" + slug + "/")));
const topicPages = new Set();
for (const language of ["zh", "en", "ko", "hi"]) {
  for (const slug of ["", "bridge/", "anubis-network/", "post-airdrop/", "how-to-buy-sell-ailgns/"]) {
    const page = "/reference/" + language + "/" + slug;
    if (!allPages.includes(page)) topicPages.add(page);
  }
}

// Each row counts elapsed intervals of 1–10, 11–60, 61–300 and 301–1800 seconds.
function validEngagement(d) {
  const engagement = d.engagement;
  if (engagement === undefined) return true;
  if (!engagement || engagement.version !== 1 || !Array.isArray(engagement.rows) ||
      Object.keys(engagement).length !== 2) return false;

  // d.rows has already passed the snapshot's date, coverage, page and source allowlists.
  const evidence = new Map();
  for (const [day, path, platform, kind, status, n] of d.rows) {
    if (!category.includes(kind) || status !== "2xx") continue;
    const key = JSON.stringify([day, path, platform, kind]);
    evidence.set(key, (evidence.get(key) || 0) + n);
  }
  return tuples(engagement.rows, 8, (day, path, platform, kind, ...buckets) => {
    const key = JSON.stringify([day, path, platform, kind]);
    const limit = evidence.get(key);
    if (limit === undefined || day < d.start.slice(0, 10) || day > d.end.slice(0, 10) ||
        !buckets.every(count)) return false;
    const total = buckets.reduce((sum, n) => sum + n, 0);
    if (total === 0 || !Number.isSafeInteger(total) || total > limit) return false;
    evidence.delete(key); // Every combination may appear only once.
    return true;
  });
}

function validate(d) {
  if (!d) return false;
  if (d.coverage !== undefined && ![1, 2, 3].includes(d.coverage)) return false;
  const topics = d.coverage === 3;
  const expanded = topics || d.coverage === 2;
  if (topics && !stamp(d.topicsStart)) return false;
  const pages = expanded ? allPages : oldPages;
  const visible = (day, page) => pages.includes(page) || (topics && topicPages.has(page) && day >= d.topicsStart.slice(0, 10) && d.end >= d.topicsStart);
  const scope = expanded ? oldScope.concat("中文指南","英文指南") : oldScope;
  if (topics) scope.push("韩文指南", "印地文指南");
  if (Object.keys(d).sort().join() !== "counts," + (d.coverage !== undefined ? "coverage," : "") +
      "days,end," + (d.engagement === undefined ? "" : "engagement,") +
      "invalid,rows,start," + (topics ? "topicsStart," : "") + "unique,updated,verified,visits") return false;
  if (![d.start,d.end,d.updated].every(stamp) || d.start > d.end || d.end > d.updated) return false;
  const time = Date.parse(d.updated.replace(" ", "T") + "+08:00");
  if (!Number.isFinite(time) || Math.abs(Date.now() - time) > 900000) return false;
  if (!list(d.days, date) || !d.days.length || d.days.length > 45 || !list(d.verified, isBot) || !count(d.invalid)) return false;
  const day = s => d.days.includes(s);
  return tuples(d.counts,3,(t,p,n) => day(t) && visible(t,p) && count(n)) &&
    tuples(d.visits,3,(t,r,n) => day(t) && scope.includes(r) && count(n)) &&
    tuples(d.unique,3,(r,c,n) => scope.includes(r) && category.includes(c) && count(n)) &&
    tuples(d.rows,6,(t,p,k,c,s,n) => {
      if (!day(t) || !count(n)) return false;
      if (category.includes(c)) return visible(t,p) && sources.includes(k) && s === "2xx";
      return (visible(t,p) || ["其他路径","/robots.txt","/sitemap.xml"].includes(p)) &&
        isBot(k) && bot[k] === c && typeof s === "string" && /^(已核验|未核验) · ([1-5]xx|403|429)$/.test(s);
    }) && validEngagement(d);
}

async function payload(request, limit) {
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
async function allowed(key, expected) {
  if (!expected || !key || typeof key !== "string") return false;
  const a = await digest(key), b = await digest(expected);
  let v = 0;
  for (let i=0; i<a.length; i++) v |= a[i] ^ b[i];
  return v === 0;
}
async function upload(env, bytes, sig, data) {
  const alg = {name:"RSASSA-PKCS1-v1_5", hash:"SHA-256"};
  const key = await crypto.subtle.importKey("spki",b64(PUBLIC),alg,false,["verify"]);
  if (!await crypto.subtle.verify(alg,key,b64(sig),bytes)) return reply(403);
  if (!validate(data)) return reply(422);
  const kv = env.TEAM_KV;
  if (!kv || !env.FEEDBACK_KEY) return reply(503);
  const previous = await kv.get(SLOT,"json");
  if (previous && previous.updated > data.updated) return reply(409);
  if (previous && previous.updated === data.updated) {
    return JSON.stringify(previous) === JSON.stringify(data) ? reply(200,{stored:true, updated:data.updated}) : reply(409);
  }
  await kv.put(SLOT,JSON.stringify(data),{expirationTtl:30*86400});
  return reply(200,{stored:true, updated:data.updated});
}

export async function onRequest({request, env}) {
  if (request.method !== "POST") return reply(405);
  const u = new URL(request.url);
  if (!["ailgns.dev","ailgnsotc.com"].includes(u.hostname) || u.search) return reply(403);
  const sig = request.headers.get("x-ai-signature");
  const origin = request.headers.get("origin");
  if (sig ? !/^[A-Za-z0-9+/]{512}$/.test(sig) : origin !== "https://ailgns.dev") return reply(403);
  if ((request.headers.get("content-type") || "").split(";")[0] !== "application/json") return reply(415);
  let bytes, body;
  try {
    bytes = await payload(request, sig ? 512*1024 : 4096);
    body = JSON.parse(new TextDecoder().decode(bytes));
  } catch (_) { return reply(400); }
  try {
    if (sig) return await upload(env,bytes,sig,body);
    if (!await allowed(body && body.key,env.FEEDBACK_KEY)) return reply(403);
    const data = await env.TEAM_KV.get(SLOT,"json");
    if (!data) return reply(503);
    data.notes = note.slice();
    if (data.invalid) data.notes.push("有 " + data.invalid + " 条日志未能解析，已排除。");
    if (data.verified.length < 8) data.notes.push("部分官方 IP 范围缺失，相应请求归为未核验。");
    return reply(200,{data});
  } catch (_) { return reply(503); }
}
