// 📊 站长私有 AI 搜索、访客明细与 AEO/GEO 智能诊断中心 API（/api/ai-report）
// 1. 100% 兼容香港中转机定时签名上传的爬虫快照（x-ai-signature → private:ai-report:v1）；
// 2. 融合四大真实数据源供 /admin/ai-report/ 实时展示：
//    - live：实时访客明细（真实 IP、国家/省市/ISP/VPN、来源平台、搜索/AI 识别关键词、真实前台停留时长、浏览轨迹与连钱包转化）
//    - snapshot：香港中转机全量 AI 爬虫（OAI-SearchBot / Claude / Perplexity / Bytespider 等）抓取核验与状态
//    - chatInsights：现有 KV 400 条真实客户站内提问自动聚类高频需求词与人工转接痛点
//    - advice：基于实时数据自动生成的 P0/P1/P2 可落地待优化建议
const PUBLIC = "MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAoKXjz91ItV+B9g2sIZF0N4Ae7aBBSj5DcqnzS0NjhVep6MX4sCIN5fTT5BuSZ2YGaqrN/JgzBWsPFhsDeE/mXqKrnfa7Zz9bFYadNx118N/j98+rcFnh2yBnX0pY/Jv9NMU1YDkHU2a/24MW95ztChXOrDuiFXnbCSpe40FotJX8lxjkSR/Gtt8NfJVbyhXQC5UV9HIo9r32QBjM8V1XlxigoN3g7fyMWBs4PyNcJgqmdugd7eH9V76kpgiHXXu2s0uQxbpFfYiH1Oz72+jnX+7bemV9z6/UmbZRKe7nkq/kxs7NxFHAeiZURMhFaDdWUznQ12KvQMKmAyHs38bktpdmj+SsF2pEsJ/S5ktjAsSL7EMrpr0uUVYn+V7BnqLrSfxa1zv9GO8IzNhEQUycearPqxpG1fGXSK0Ubhw4EVsOrA7Qhk3Uukcf49HpOZZZoOghZVC+XViKgUK9ejTVneU+DYt1htmVFwjDs97p/1XPwSHsnP+UufS0Y7sye9C5AgMBAAE=";
const SLOT = "private:ai-report:v1";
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
  const key = await crypto.subtle.importKey("spki", b64(PUBLIC), alg, false, ["verify"]);
  if (!(await crypto.subtle.verify(alg, key, b64(sig), bytes))) return reply(403);
  if (!validate(data)) return reply(422);
  const kv = env.TEAM_KV;
  if (!kv || !env.FEEDBACK_KEY) return reply(503);
  const previous = await kv.get(SLOT, "json");
  if (previous && previous.updated > data.updated) return reply(409);
  if (previous && previous.updated === data.updated) {
    return JSON.stringify(previous) === JSON.stringify(data) ? reply(200, { stored: true, updated: data.updated }) : reply(409);
  }
  await kv.put(SLOT, JSON.stringify(data), { expirationTtl: 30 * 86400 });
  return reply(200, { stored: true, updated: data.updated });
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

async function loadLiveVisits(kv, days) {
  const keys = [];
  for (const d of days) {
    for (let i = 0; i < 8; i++) keys.push({ d, k: "aiv:s:" + d + ":" + i });
  }
  const shards = await Promise.all(keys.map((x) => kv.get(x.k, "json").catch(() => null)));

  const sessions = [];
  const ipSet = new Set();
  const ccMap = new Map();
  const srcMap = new Map();
  const kwMap = new Map();
  const pgMap = new Map();
  const dayMap = new Map(days.map((d) => [d, { day: d, total: 0, ai: 0, search: 0, guide: 0, ips: new Set(), dwellSum: 0, dwellN: 0 }]));

  const bins = [
    { key: "b0", label: "< 10秒（秒退）", n: 0 },
    { key: "b1", label: "10–30秒（浅看）", n: 0 },
    { key: "b2", label: "30–90秒（阅读）", n: 0 },
    { key: "b3", label: "1.5–5分钟（深度）", n: 0 },
    { key: "b4", label: "> 5分钟（高粘性）", n: 0 },
  ];

  let total = 0, aiCnt = 0, searchCnt = 0, guideCnt = 0, socialCnt = 0, directCnt = 0, walletCnt = 0, dcCnt = 0;
  let dwellSum = 0, dwellN = 0, bounceCnt = 0, deepCnt = 0, pvSum = 0;
  const dwells = [];

  for (let idx = 0; idx < shards.length; idx++) {
    const sh = shards[idx];
    if (!sh || !Array.isArray(sh.list)) continue;
    const dStr = keys[idx].d;
    const dm = dayMap.get(dStr);
    for (const r of sh.list) {
      if (!r || !r.sid) continue;
      sessions.push(r);
      total++;
      if (r.ip) { ipSet.add(r.ip); if (dm) dm.ips.add(r.ip); }
      if (r.cat === "ai") { aiCnt++; if (dm) dm.ai++; }
      else if (r.cat === "search") { searchCnt++; if (dm) dm.search++; }
      else if (r.cat === "guide") { guideCnt++; if (dm) dm.guide++; }
      else if (r.cat === "social") socialCnt++;
      else directCnt++;
      if (r.w) walletCnt++;
      if (r.dc) dcCnt++;
      pvSum += Number(r.pv) || 1;
      if (dm) dm.total++;

      const dw = Number(r.dwell) || 0;
      dwellSum += dw; dwellN++; dwells.push(dw);
      if (dm) { dm.dwellSum += dw; dm.dwellN++; }
      if (dw < 10) { bins[0].n++; bounceCnt++; }
      else if (dw < 30) bins[1].n++;
      else if (dw < 90) { bins[2].n++; deepCnt++; }
      else if (dw < 300) { bins[3].n++; deepCnt++; }
      else { bins[4].n++; deepCnt++; }

      const cc = r.cc || "未知";
      const co = ccMap.get(cc) || { cc, n: 0, ai: 0, dwellSum: 0, w: 0 };
      co.n++; if (r.cat === "ai" || r.cat === "search" || r.cat === "guide") co.ai++; co.dwellSum += dw; if (r.w) co.w++;
      ccMap.set(cc, co);

      const src = r.src || "直接访问";
      const so = srcMap.get(src) || { src, cat: r.cat || "direct", n: 0, dwellSum: 0, w: 0 };
      so.n++; so.dwellSum += dw; if (r.w) so.w++;
      srcMap.set(src, so);

      if (r.kw) {
        const ko = kwMap.get(r.kw) || { kw: r.kw, kt: r.kt || "landing", n: 0, ai: 0, dwellSum: 0, w: 0 };
        ko.n++; if (r.cat === "ai" || r.cat === "search" || r.cat === "guide") ko.ai++;
        ko.dwellSum += dw; if (r.w) ko.w++;
        if (r.kt === "query") ko.kt = "query";
        else if (r.kt === "ai_guide" && ko.kt === "landing") ko.kt = "ai_guide";
        kwMap.set(r.kw, ko);
      }

      const pg = r.entry || "/";
      const po = pgMap.get(pg) || { page: pg, n: 0, dwellSum: 0, bounce: 0, deep: 0, w: 0 };
      po.n++; po.dwellSum += dw; if (dw < 10) po.bounce++; if (dw >= 30) po.deep++; if (r.w) po.w++;
      pgMap.set(pg, po);
    }
  }

  sessions.sort((a, b) => (b.t || 0) - (a.t || 0));
  dwells.sort((a, b) => a - b);
  const medDwell = dwells.length ? dwells[Math.floor(dwells.length / 2)] : 0;

  return {
    summary: {
      total,
      uniqueIps: ipSet.size,
      countriesCnt: [...ccMap.keys()].filter((c) => c !== "未知").length,
      aiCnt,
      searchCnt,
      guideCnt,
      socialCnt,
      directCnt,
      walletCnt,
      dcCnt,
      avgDwell: dwellN ? Math.round(dwellSum / dwellN) : 0,
      medDwell,
      bounceCnt,
      deepCnt,
      avgPv: total ? Math.round((pvSum / total) * 10) / 10 : 0,
    },
    sessions: sessions.slice(0, 350),
    countries: [...ccMap.values()]
      .map((x) => ({ cc: x.cc, n: x.n, ai: x.ai, w: x.w, avgDwell: x.n ? Math.round(x.dwellSum / x.n) : 0 }))
      .sort((a, b) => b.n - a.n)
      .slice(0, 30),
    sources: [...srcMap.values()]
      .map((x) => ({ src: x.src, cat: x.cat, n: x.n, w: x.w, avgDwell: x.n ? Math.round(x.dwellSum / x.n) : 0 }))
      .sort((a, b) => b.n - a.n)
      .slice(0, 24),
    keywords: [...kwMap.values()]
      .map((x) => ({ kw: x.kw, kt: x.kt, n: x.n, ai: x.ai, w: x.w, avgDwell: x.n ? Math.round(x.dwellSum / x.n) : 0 }))
      .sort((a, b) => b.n - a.n)
      .slice(0, 40),
    pages: [...pgMap.values()]
      .map((x) => ({
        page: x.page, n: x.n, w: x.w,
        avgDwell: x.n ? Math.round(x.dwellSum / x.n) : 0,
        bounceRate: x.n ? Math.round((x.bounce / x.n) * 100) : 0,
        deepRate: x.n ? Math.round((x.deep / x.n) * 100) : 0,
      }))
      .sort((a, b) => b.n - a.n)
      .slice(0, 24),
    dwellBins: bins,
    daily: [...dayMap.values()].map((d) => ({
      day: d.day, total: d.total, ai: d.ai, search: d.search, guide: d.guide,
      uniqueIps: d.ips.size, avgDwell: d.dwellN ? Math.round(d.dwellSum / d.dwellN) : 0,
    })),
  };
}

// ---------- 站内真实客户提问词自动聚类（读取已有 cl:log 400 条真实记录）----------
const CHAT_TOPICS = [
  { id: "otc_trade", label: "买卖 AiLGNS / LGNS 与挂单吃单", re: /挂单|吃单|怎么买|怎么卖|买币|卖币|指导价|买不到|卖不出|扫单|盘口|otc/i, page: "/reference/zh/how-to-buy-sell-ailgns/" },
  { id: "swap_agg", label: "闪兑 / 多链聚合 / 美股闪兑", re: /闪兑|美股|英伟达|特斯拉|聚合|base|bsc|sol|eth|nvda|tsla/i, page: "/#/stocks/coins" },
  { id: "tax_fee", label: "卖出税 / 1% 手续费 / 滑点", re: /卖税|滑点|手续费|扣税|50%|3%|费用/i, page: "/reference/zh/how-to-buy-sell-ailgns/" },
  { id: "wallet_rpc", label: "Anubis 配网 / 钱包连接 / 余额不显示", re: /钱包|rpc|节点|配网|6714|tp|okx|bitget|余额|连不上|点不动|白屏/i, page: "/reference/zh/anubis-network/" },
  { id: "bridge", label: "USDT / DAI 跨链桥与到账", re: /跨链|桥|polygon|usdt|马蹄|没到账|转错/i, page: "/reference/zh/bridge/" },
  { id: "names", label: ".ailgns 域名注册 / 设主名字 / 创世分红", re: /域名|主名字|创世|续费|名字|签到/i, page: "/reference/zh/ailgns-names/" },
  { id: "airdrop", label: "免费空投 / 领奖审核 / DeBox 加群", re: /空投|领奖|debox|审核|二群|加群|邀请|海报|截屏/i, page: "/reference/zh/post-airdrop/" },
  { id: "safety", label: "资金安全 / 授权检查 / 防骗假币", re: /安全|盗|授权|假币|骗|合约|ailgns\.fun|仿冒/i, page: "/reference/zh/is-ailgns-otc-safe/" },
  { id: "oracle", label: "每日预言家 / 极速预言家 / 神算子", re: /预言家|预测|神算子|中奖|奖池|开奖/i, page: "/#/oracle" },
  { id: "turbine", label: "涡轮助手 / 复投 / 排放 / 算力", re: /涡轮|排放|复投|静默|算力|激活/i, page: "/#/turbine" },
  { id: "lend", label: "抵押借贷 / 还款 / 清算", re: /借贷|抵押|借款|还款|利息|清算/i, page: "/#/lend" },
  { id: "app_url", label: "下载 App / 备用网址 / 打不开", re: /app|下载|打不开|网址|官网|备用|进不去/i, page: "/reference/zh/official-links/" },
  { id: "member", label: "VIP 会员 / 团队业绩 / 分红", re: /会员|vip|团队|业绩|推荐|等级/i, page: "/#/member" },
  { id: "games", label: "斗地主 / 麻将 / 农场 / 爆款小游戏", re: /斗地主|麻将|掼蛋|农场|游戏|乐园/i, page: "/play/" },
];

function analyzeChatLog(list) {
  if (!Array.isArray(list) || !list.length) return { total: 0, humanCnt: 0, topics: [], recent: [], countries: [] };
  const buckets = CHAT_TOPICS.map((t) => ({ id: t.id, label: t.label, page: t.page, n: 0, human: 0, samples: [] }));
  let humanCnt = 0, otherN = 0;
  const ccCnt = {};
  for (const item of list) {
    if (!item || !item.q) continue;
    if (item.h) humanCnt++;
    if (item.c && item.c !== "XX") ccCnt[item.c] = (ccCnt[item.c] || 0) + 1;
    let matched = false;
    for (let i = 0; i < CHAT_TOPICS.length; i++) {
      if (CHAT_TOPICS[i].re.test(item.q)) {
        buckets[i].n++;
        if (item.h) buckets[i].human++;
        if (buckets[i].samples.length < 3 && item.q.length <= 60) buckets[i].samples.push(item.q);
        matched = true;
        break;
      }
    }
    if (!matched) otherN++;
  }
  const topics = buckets.filter((b) => b.n > 0).sort((a, b) => b.n - a.n);
  if (otherN > 0) topics.push({ id: "other", label: "其他长尾咨询（潜在新选题）", page: "/reference/zh/faq/", n: otherN, human: 0, samples: [] });
  return {
    total: list.length,
    humanCnt,
    topics,
    countries: Object.entries(ccCnt).map(([cc, n]) => ({ cc, n })).sort((a, b) => b.n - a.n).slice(0, 12),
    recent: list.slice(0, 25).map((x) => ({ t: x.t, q: String(x.q || "").slice(0, 90), page: x.page || "/", c: x.c || "", h: !!x.h })),
  };
}

// ---------- 智能待优化建议引擎（完全基于真实数据动态生成 P0 / P1 / P2 行动方案）----------
function buildAdvice(live, snapshot, chat, days) {
  const out = [];
  const S = live.summary;

  // 1. 爬虫拦截 / 403 / 429 / 缺口诊断
  if (snapshot && Array.isArray(snapshot.rows)) {
    const d0 = days[0], d1 = days[days.length - 1];
    const inWin = snapshot.rows.filter((r) => r[0] >= d0 && r[0] <= d1);
    const snapRows = inWin.length ? inWin : snapshot.rows;
    let blocked = 0, oai = 0, claude = 0, pplx = 0, byte = 0, refTotal = 0;
    const blockNames = new Set();
    for (const [, , name, cat, st, n] of snapRows) {
      if (cat === "AI 引荐") refTotal += n;
      if (/403|429|5xx/.test(st)) { blocked += n; blockNames.add(name); }
      if (name === "OAI-SearchBot" || name === "ChatGPT-User") oai += n;
      if (name === "Claude-SearchBot" || name === "ClaudeBot" || name === "Claude-User") claude += n;
      if (name === "PerplexityBot" || name === "Perplexity-User") pplx += n;
      if (name === "Bytespider") byte += n;
    }
    if (blocked > 0) {
      out.push({
        level: "P0", tag: "AI 爬虫拦截",
        title: `发现 ${blocked} 次 AI 爬虫被 403/429 拦截`,
        metric: `受影响爬虫：${[...blockNames].join("、")}`,
        problem: "主流 AI 搜索引擎抓取受阻会直接降低站点在 ChatGPT / Perplexity / 豆包 中的引用率。",
        action: "检查 Cloudflare WAF / 速率限制规则与香港中转机限流，把 OAI-SearchBot、PerplexityBot、Claude-SearchBot、Bytespider 加入明确放行白名单。",
        impact: "解除拦截后 3–7 天内可恢复 AI 问答实时抓页与引用露出。",
      });
    }
    const missingEngines = [];
    if (oai === 0) missingEngines.push("ChatGPT (OAI-SearchBot)");
    if (pplx === 0) missingEngines.push("Perplexity");
    if (claude === 0) missingEngines.push("Claude");
    if (byte === 0) missingEngines.push("豆包/头条 (Bytespider)");
    if (missingEngines.length) {
      out.push({
        level: "P1", tag: "AI 引擎收录缺口",
        title: `当前窗口尚未捕获 ${missingEngines.join("、")} 抓取`,
        metric: `已收录：OpenAI ${oai} · Claude ${claude} · Perplexity ${pplx} · 豆包 ${byte}`,
        problem: "单一引擎抓取正常，但部分中文/国际 AI 引擎尚未主动发现站点或外链锚点偏少。",
        action: "在知乎、今日头条、掘金、Medium、X 发布带 https://ailgns.dev/reference/zh/ 权威指南外链的问答帖，并提交百度/头条/Bing 站长平台触发主动抓取。",
        impact: "显著提升多模型同时引用率，预计带来 2–4 倍自然 AI 搜索流量。",
      });
    }
    if (refTotal < 10 && (oai + claude + pplx) > 20) {
      out.push({
        level: "P1", tag: "抓取→点击转化",
        title: `AI 爬虫已抓取 ${oai + claude + pplx} 次，但真实 AI 引荐点击仅 ${refTotal} 次`,
        metric: `收录活跃但点击转化偏低`,
        problem: "AI 读了页面内容直接替用户答完了问题，但缺少吸引用户点击进站操作的「实时工具钩子」。",
        action: "在高频被抓取的 /reference/ 指南首屏直答卡末尾加入「查看今日实时盘口与 5 路聚合比价 → ailgns.dev」强行动号召（只有点进来才能查实时价格和成交）。",
        impact: "将 AI 回答里的「只看不点」转化为真实进站交易客户。",
      });
    }
  } else {
    out.push({
      level: "P1", tag: "爬虫快照",
      title: "香港中转机 AI 爬虫定时快照尚未同步",
      metric: "当前仅显示实时访客追踪数据",
      problem: "实时前端追踪只能看到真人浏览器访客，看不到无头 AI 爬虫（OAI-SearchBot / PerplexityBot 等）的抓取状态。",
      action: "检查香港中转机的定时上传脚本是否正常运行，确保每小时向 /api/ai-report 推送最新爬虫日志。",
      impact: "补全「AI 爬虫抓取 → 真人引荐点击 → 站内成交」完整漏斗。",
    });
  }

  // 2. 停留时长 & 高跳出页诊断
  if (S.total >= 5) {
    const bounceRate = Math.round((S.bounceCnt / S.total) * 100);
    if (bounceRate >= 45) {
      const worst = live.pages.filter((p) => p.n >= 3).sort((a, b) => b.bounceRate - a.bounceRate)[0];
      out.push({
        level: "P0", tag: "停留与跳出优化",
        title: `整体秒退率偏高（${bounceRate}% 访客停留不足 10 秒）`,
        metric: worst ? `最差落地页：${worst.page}（跳出 ${worst.bounceRate}% · 均停 ${worst.avgDwell}秒）` : `平均停留 ${S.avgDwell} 秒`,
        problem: "大量新访客进站 10 秒内即离开，通常是首屏信息过杂、加载慢或未一眼看到搜索问题的答案/操作入口。",
        action: `优化 ${worst ? worst.page : "首页"} 首屏：把核心价值（0 滑点省税 / 6 链 5 路最优价）和主按钮放到第一屏黄金位置，减少首屏弹窗干扰。`,
        impact: "把秒退率压到 30% 以下可直接提升钱包连接与成交率 40%+。",
      });
    }
    const walRate = Math.round((S.walletCnt / S.total) * 100);
    if (S.total >= 15 && walRate < 15) {
      out.push({
        level: "P1", tag: "连钱包转化",
        title: `进站访客连钱包转化率偏低（${walRate}%）`,
        metric: `${S.total} 次访问中 ${S.walletCnt} 次完成钱包连接`,
        problem: "很多通过搜索/AI 进来的新用户是手机浏览器直开，不会在 TP/OKX 钱包里打开站点。",
        action: "在未连钱包用户的核心按钮下方增加 1 行「用 TP / OKX / Bitget 钱包打开本页一键复制」快捷入口。",
        impact: "直接减少手机浏览器小白用户流失。",
      });
    }
  } else {
    out.push({
      level: "P2", tag: "实时追踪已就绪",
      title: "新版实时 IP / 国家 / 关键词 / 停留时长探针已上线运行",
      metric: `当前所选 ${days.length} 天已采集 ${S.total} 条实时会话`,
      problem: "新版真实访客明细探针刚随本次升级部署，历史日期不含逐 IP 停留明细，需积累 12–24 小时自然流量后形成完整转化画像。",
      action: "建议用手机或外部链接（例如带 ?from=test&kw=AiLGNS怎么买）打开一次主站并停留 15 秒后点上方「刷新」，即可立刻验收实时 IP、国家、关键词和精确停留秒数。",
      impact: "积累 24 小时后系统会自动锁定高跳出页面与高转化国家。",
    });
  }

  // 3. 站内真实客户高频提问词 → 反向指导 AEO/GEO 内容发力
  if (chat && chat.topics && chat.topics.length) {
    const top1 = chat.topics[0];
    const highHuman = chat.topics.filter((t) => t.human >= 3).sort((a, b) => b.human - a.human)[0];
    if (top1 && top1.n >= 5) {
      out.push({
        level: "P1", tag: "高频搜索选题",
        title: `用户问得最多的是「${top1.label}」（${top1.n} 次真实提问）`,
        metric: top1.samples.length ? `原话示例：「${top1.samples[0]}」` : `占全部站内咨询 ${Math.round((top1.n / Math.max(1, chat.total)) * 100)}%`,
        problem: "站内客户反复问的问题，正是全网用户在豆包、DeepSeek、ChatGPT、Google 上搜索频次最高的真需求。",
        action: `强化对应专题页（${top1.page}）标题与首段大白话直答卡，并用相同长尾关键词在知乎/头条/YouTube 做 3 篇配套引流内容，把「问客服」变成「全网搜到我们」。`,
        impact: "精准承接最高意图买方/卖方流量，直接拉升 OTC 与闪兑成交额。",
      });
    }
    if (highHuman) {
      out.push({
        level: "P0", tag: "高摩擦转人工痛点",
        title: `「${highHuman.label}」触发 ${highHuman.human} 次转人工客服`,
        metric: `该主题总咨询 ${highHuman.n} 次，人工求助率 ${Math.round((highHuman.human / highHuman.n) * 100)}%`,
        problem: "说明页面引导或 AI 客服答案在这个问题上还不够直观，导致客户卡壳找人工。",
        action: `立即在 ${highHuman.page} 补充图文/一步操作按钮，并同步更新 lib/chatbot.js 标准答复，消除客户操作断点。`,
        impact: "同时降低人工客服负担并提升该路径自助成交率。",
      });
    }
  }

  // 4. 国家/地区与多语种流量机会
  const nonCn = live.countries.filter((c) => c.cc && c.cc !== "CN" && c.cc !== "未知");
  const cnObj = live.countries.find((c) => c.cc === "CN");
  if (nonCn.length >= 2) {
    const topOverseas = nonCn.slice(0, 3).map((c) => `${c.cc}(${c.n})`).join("、");
    out.push({
      level: "P2", tag: "出海与多语种机会",
      title: `已识别海外/跨境地区访客：${topOverseas}`,
      metric: `共覆盖 ${live.summary.countriesCnt} 个国家/地区${cnObj ? ` · 中国大陆 ${cnObj.n} 次` : ""}`,
      problem: "海外与华语圈访客（台湾/香港/新加坡/马来西亚/美加/韩国）是 Google / ChatGPT / Perplexity 引流的核心增长盘。",
      action: "针对流量前 3 的海外国家，优先推广对应繁體 / English / 한국어 版本的聚合闪兑与美股闪兑页，并在 X / YouTube / Telegram 挂 ?from= 专属归因短链。",
      impact: "扩大全球非大陆自然搜索占比，降低单一渠道依赖。",
    });
  }

  // 5. 推广归因缺口诊断
  if (S.total >= 10 && S.directCnt / S.total > 0.75) {
    out.push({
      level: "P2", tag: "渠道归因缺失",
      title: `${Math.round((S.directCnt / S.total) * 100)}% 访问归为「直接访问」，缺少来源标记`,
      metric: `直接访问 ${S.directCnt} / 总计 ${S.total}`,
      problem: "DeBox 群聊、微信、短视频简介直接发裸链 ailgns.dev 会丢失 Referer，看不出哪个群、哪条视频带来的客户最多。",
      action: "外发推广统一带上 ?from= 标记（如 ailgns.dev/?from=debox2、ailgns.dev/#/stocks/coins?from=x_zh），本报表会自动按渠道统计留存与钱包转化。",
      impact: "一眼看清每条推广渠道的真实 ROI，把精力聚焦在最赚钱的渠道。",
    });
  }

  return out;
}

export async function onRequest({ request, env }) {
  if (request.method !== "POST") return reply(405);
  const u = new URL(request.url);
  if (!["ailgns.dev", "ailgnsotc.com"].includes(u.hostname) || u.search) return reply(403);
  const sig = request.headers.get("x-ai-signature");
  const origin = request.headers.get("origin");
  if (sig ? !/^[A-Za-z0-9+/]{512}$/.test(sig) : origin !== "https://ailgns.dev") return reply(403);
  if ((request.headers.get("content-type") || "").split(";")[0] !== "application/json") return reply(415);

  let bytes, body;
  try {
    bytes = await payload(request, sig ? 512 * 1024 : 4096);
    body = JSON.parse(new TextDecoder().decode(bytes));
  } catch (_) { return reply(400); }

  try {
    if (sig) return await upload(env, bytes, sig, body);
    if (!(await allowed(body && body.key, env))) return reply(403);
    const kv = env.TEAM_KV;
    if (!kv) return reply(503);

    const days = listDays(body && body.from, body && body.to);
    const [snapshot, live, chatRaw, admRes] = await Promise.all([
      kv.get(SLOT, "json").catch(() => null),
      loadLiveVisits(kv, days),
      kv.get("cl:log", "json").catch(() => []),
      kv.get("adm:res", "json").catch(() => null),
    ]);

    if (snapshot) {
      snapshot.notes = note.slice();
      if (snapshot.invalid) snapshot.notes.push("香港快照中有 " + snapshot.invalid + " 条日志未能解析，已排除。");
    }
    const chatInsights = analyzeChatLog(chatRaw);
    const advice = buildAdvice(live, snapshot, chatInsights, days);

    const siteTotals = admRes && Array.isArray(admRes.days)
      ? admRes.days.slice(0, 14).map((d) => ({ day: d.day, uv: d.uv || 0, pv: d.pv || 0, srcs: d.srcs || {} }))
      : [];

    return reply(200, {
      now: new Date(Date.now() + 8 * 3600e3).toISOString().replace("T", " ").slice(0, 19),
      range: { from: days[0], to: days[days.length - 1], days: days.length },
      data: snapshot, // 保留旧字段名向下兼容
      snapshot,
      live,
      chatInsights,
      siteTotals,
      advice,
    });
  } catch (e) {
    return reply(503, { error: "报表数据读取异常：" + String((e && e.message) || e).slice(0, 120) });
  }
}
