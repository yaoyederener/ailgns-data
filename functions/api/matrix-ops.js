// 📡 8 站外围矩阵效果追踪与发布监控 API（GET /api/matrix-ops · 内部隐藏只读，零密钥、零敏感数据）
// 聚合三大实时数据源：
//   1. 主站 TEAM_KV 真实来路埋点（aiv:s:<day>:<0..7>）→ 每站今日 / 近7天 / 近14天真实点击 UV、PV、带回连钱包数、转化数与热门落地页
//   2. GitHub 公开仓库提交记录（10 分钟 KV 缓存）→ 郁飞（Yufei0322）及团队近 7 天发布次数、最新提交信息与时间
//   3. 8 站并发实时 HTTPS / Sitemap / Robots / llms.txt / JSON-LD / ?from= 归因链接体检（3 分钟 KV 缓存）

const SITES = [
  {
    id: "anubispulse",
    group: "core2",
    groupLabel: "老站情报百科",
    brand: "AnubisPulse 链上情报站",
    model: "Next.js 四语情报",
    domain: "anubispulse.com",
    repo: "yaoyederener/anubispulse",
    langs: ["zh", "en", "ko", "hi"],
    desc: "四语实时链上数据、4 款零托管免费工具与深度情报",
    fromTag: "anubispulse",
  },
  {
    id: "lgnswiki",
    group: "core2",
    groupLabel: "老站情报百科",
    brand: "LGNSWiki 开放百科站",
    model: "Next.js 四语百科",
    domain: "lgnswiki.org",
    repo: "yaoyederener/lgnswiki",
    langs: ["zh", "en", "ko", "hi"],
    desc: "四语权威百科词条、A–Z 术语表与高危防骗档案",
    fromTag: "lgnswiki",
  },
  {
    id: "whois6714",
    group: "arena6",
    groupLabel: "大模型赛马站",
    brand: "名鉴 Whois6714",
    model: "Gemini 4 Carbon",
    domain: "whois6714.com",
    repo: "yaoyederener/whois6714-site",
    langs: ["zh", "en", "ko", "hi"],
    desc: "Anubis 6714 域名名鉴、链上身份图录与解析查询",
    fromTag: "whois6714",
  },
  {
    id: "txtriage",
    group: "arena6",
    groupLabel: "大模型赛马站",
    brand: "TxTriage 链上急诊室",
    model: "Claude Opus 5.6",
    domain: "txtriage.org",
    repo: "yaoyederener/txtriage-site",
    langs: ["zh", "en"],
    desc: "卡单、误转、7702 盗刷与授权异常排查指南",
    fromTag: "txtriage",
  },
  {
    id: "burndial",
    group: "arena6",
    groupLabel: "大模型赛马站",
    brand: "燃历 BurnDial",
    model: "GPT-6.3 Astra",
    domain: "burndial.org",
    repo: "yaoyederener/burndial-site",
    langs: ["zh", "en"],
    desc: "每日 LGNS 燃烧日历、时间窗口与算力规则刻度",
    fromTag: "burndial",
  },
  {
    id: "razor6714",
    group: "arena6",
    groupLabel: "大模型赛马站",
    brand: "Razor6714 净到手分析",
    model: "xAI Grok 4.7",
    domain: "razor6714.com",
    repo: "yaoyederener/razor6714-site",
    langs: ["en", "ko", "hi"],
    desc: "DEX vs OTC 滑点税费对比与大额交易净到手测算",
    fromTag: "razor6714",
  },
  {
    id: "anubispass",
    group: "arena6",
    groupLabel: "大模型赛马站",
    brand: "AnubisPass 上链护照",
    model: "Meta Muse 1.5",
    domain: "anubispass.com",
    repo: "yaoyederener/anubispass-site",
    langs: ["zh", "en"],
    desc: "新手入门 Anubis 6714、钱包配置与跨链通关护照",
    fromTag: "anubispass",
  },
  {
    id: "rdzhangfang",
    group: "arena6",
    groupLabel: "大模型赛马站",
    brand: "燃灯账房",
    model: "DeepSeek",
    domain: "rdzhangfang.com",
    repo: "yaoyederener/rdzhangfang-site",
    langs: ["zh", "en"],
    desc: "LP 拼车、涡轮与质押复利中文大白话收益账本",
    fromTag: "rdzhangfang",
  },
];

const SITE_IDS = SITES.map((s) => s.id);
const OPERATOR_GH = "yufei0322";

const K_HIST = "mxops:hist:v1";
const K_GH = "mxops:gh:v2";
const K_PROBE = "mxops:probe:v1";

function bjDay(ms = Date.now()) {
  return new Date(ms + 8 * 3600e3).toISOString().slice(0, 10);
}

function recentDays(n) {
  const out = [];
  const now = Date.now();
  for (let i = n - 1; i >= 0; i--) {
    out.push(bjDay(now - i * 86400e3));
  }
  return out;
}

function matchSiteId(rec) {
  if (!rec || typeof rec !== "object") return "";
  const blob = [rec.src || "", rec.from || "", rec.ref || ""].join(" ").toLowerCase();
  if (!blob.trim()) return "";
  for (const s of SITES) {
    if (blob.includes(s.domain) || blob.includes(s.fromTag)) return s.id;
  }
  return "";
}

function emptyDayBucket() {
  const o = {};
  for (const id of SITE_IDS) {
    o[id] = { uv: 0, pv: 0, w: 0, conv: 0, entries: {} };
  }
  return o;
}

async function aggregateOneDay(kv, day) {
  const out = emptyDayBucket();
  if (!kv) return out;
  const shards = await Promise.all(
    Array.from({ length: 8 }, (_, i) => kv.get("aiv:s:" + day + ":" + i, "json").catch(() => null))
  );
  const seen = {};
  for (const id of SITE_IDS) seen[id] = new Set();

  for (const sh of shards) {
    if (!sh) continue;
    // 1) 优先逐条精确扫描 list（含 uv/pv/wallet/conv/落地页，且兼容老域名未写入 AI_HOSTS 时的 ref 匹配）
    const list = Array.isArray(sh.list) ? sh.list : [];
    const listCountBySite = {};
    for (const rec of list) {
      const sid = matchSiteId(rec);
      if (!sid) continue;
      const b = out[sid];
      const recKey = String(rec.sid || "") || ("r_" + (rec.t || Math.random()));
      if (seen[sid].has(recKey)) continue;
      seen[sid].add(recKey);
      b.uv += 1;
      b.pv += Math.max(1, Number(rec.pv) || 1);
      if (rec.w) b.w += 1;
      if (rec.conv) b.conv += 1;
      const ep = String(rec.entry || "/").slice(0, 60);
      b.entries[ep] = (b.entries[ep] || 0) + 1;
      listCountBySite[sid] = (listCountBySite[sid] || 0) + 1;
    }
    // 2) 若高流量日 list 被截断，再对照 shard.sum.src 补足差额防止低估
    const srcSum = (sh.sum && sh.sum.src) || {};
    for (const [k, v] of Object.entries(srcSum)) {
      const n = Number(v) || 0;
      if (n <= 0) continue;
      const kl = k.toLowerCase();
      for (const s of SITES) {
        if (kl.includes(s.domain) || kl.includes(s.fromTag)) {
          const already = listCountBySite[s.id] || 0;
          if (n > already) {
            const diff = n - already;
            out[s.id].uv += diff;
            out[s.id].pv += diff;
          }
          break;
        }
      }
    }
  }
  return out;
}

async function loadTrafficStats(kv, daysCount) {
  const days = recentDays(daysCount); // oldest -> newest (today)
  const today = days[days.length - 1];
  const pastDays = days.slice(0, -1);

  let hist = (kv && (await kv.get(K_HIST, "json").catch(() => null))) || { byDay: {}, at: 0 };
  if (!hist || typeof hist.byDay !== "object") hist = { byDay: {}, at: 0 };

  // 补算缺失或过旧的历史日期（已过去的自然日稳定不变，仅昨天若在刚过零点时补刷新一次）
  const yesterday = pastDays[pastDays.length - 1];
  const needPast = pastDays.filter((d) => !hist.byDay[d] || (d === yesterday && Date.now() - (hist.at || 0) > 1800e3));
  let histDirty = false;
  if (kv && needPast.length) {
    // 每次最多并发拉 6 天（48 个 KV get），极速且远离 subrequest 上限
    const batch = needPast.slice(-6);
    const fetched = await Promise.all(batch.map((d) => aggregateOneDay(kv, d).then((res) => [d, res])));
    for (const [d, res] of fetched) {
      hist.byDay[d] = res;
      histDirty = true;
    }
    // 清理 35 天前的旧键保持体积小
    const keepSet = new Set(recentDays(32));
    for (const k of Object.keys(hist.byDay)) {
      if (!keepSet.has(k)) delete hist.byDay[k];
    }
    hist.at = Date.now();
    if (histDirty) {
      await kv.put(K_HIST, JSON.stringify(hist), { expirationTtl: 7 * 86400 }).catch(() => {});
    }
  }

  // 今日永远现算，实时看到最新点击！
  const todayData = await aggregateOneDay(kv, today);

  const bySite = {};
  const d7Set = new Set(days.slice(-7));
  for (const s of SITES) {
    const t = todayData[s.id] || { uv: 0, pv: 0, w: 0, conv: 0, entries: {} };
    let d7Uv = 0, d7Pv = 0, d7W = 0, d7Conv = 0;
    let totalUv = 0, totalPv = 0, totalW = 0, totalConv = 0;
    const entriesAll = {};
    const daily7 = [];

    for (const d of days) {
      const b = d === today ? t : ((hist.byDay[d] && hist.byDay[d][s.id]) || { uv: 0, pv: 0, w: 0, conv: 0, entries: {} });
      totalUv += b.uv || 0;
      totalPv += b.pv || 0;
      totalW += b.w || 0;
      totalConv += b.conv || 0;
      if (d7Set.has(d)) {
        d7Uv += b.uv || 0;
        d7Pv += b.pv || 0;
        d7W += b.w || 0;
        d7Conv += b.conv || 0;
        daily7.push({ d: d.slice(5), uv: b.uv || 0, pv: b.pv || 0 });
      }
      for (const [ep, cnt] of Object.entries(b.entries || {})) {
        entriesAll[ep] = (entriesAll[ep] || 0) + (Number(cnt) || 0);
      }
    }
    const topEntries = Object.entries(entriesAll)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([path, n]) => ({ path, n }));

    bySite[s.id] = {
      todayUv: t.uv || 0,
      todayPv: t.pv || 0,
      d7Uv,
      d7Pv,
      d7W,
      d7Conv,
      d14Uv: totalUv,
      d14Pv: totalPv,
      d14W: totalW,
      d14Conv: totalConv,
      daily7,
      topEntries,
    };
  }
  return { today, daysCount, bySite };
}

async function fetchWithTimeout(url, opts = {}, ms = 6500) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  const t0 = Date.now();
  try {
    const r = await fetch(url, { ...opts, signal: ctrl.signal, redirect: "follow" });
    const ttfb = Date.now() - t0;
    return { ok: true, status: r.status, ttfb, res: r };
  } catch (e) {
    return { ok: false, status: 0, ttfb: Date.now() - t0, error: String(e && e.message || e).slice(0, 80) };
  } finally {
    clearTimeout(timer);
  }
}

async function probeOneSite(s) {
  const base = "https://" + s.domain;
  const hdrs = { "user-agent": "AiLGNS-MatrixOps-Monitor/1.0 (+https://ailgns.dev)" };
  const [homeR, smR, robR, llmsR, aiR] = await Promise.all([
    fetchWithTimeout(base + "/", { headers: hdrs }, 7000),
    fetchWithTimeout(base + "/sitemap.xml", { headers: hdrs }, 6000),
    fetchWithTimeout(base + "/robots.txt", { headers: hdrs }, 5000),
    fetchWithTimeout(base + "/llms.txt", { headers: hdrs }, 5000),
    fetchWithTimeout(base + "/ai-index.json", { headers: hdrs }, 5000),
  ]);

  let homeHtml = "";
  if (homeR.ok && homeR.res) {
    try { homeHtml = (await homeR.res.text()).slice(0, 80000); } catch (_) {}
  }
  let smText = "";
  if (smR.ok && smR.res && smR.status === 200) {
    try { smText = (await smR.res.text()).slice(0, 120000); } catch (_) {}
  }
  let robText = "";
  if (robR.ok && robR.res && robR.status === 200) {
    try { robText = (await robR.res.text()).slice(0, 16000); } catch (_) {}
  }
  let llmsBytes = 0;
  if (llmsR.ok && llmsR.res && llmsR.status === 200) {
    try { llmsBytes = (await llmsR.res.text()).length; } catch (_) {}
  }
  let aiFeedOk = !!(aiR.ok && aiR.status === 200);
  if (!aiFeedOk) {
    const aiR2 = await fetchWithTimeout(base + "/ai-answers.json", { headers: hdrs }, 4500);
    aiFeedOk = !!(aiR2.ok && aiR2.status === 200);
  }

  const titleM = homeHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleM ? titleM[1].replace(/\s+/g, " ").trim().slice(0, 80) : "";
  const hasDesc = /<meta[^>]+name=["']description["'][^>]+content=["'][^"']{10,}/i.test(homeHtml)
    || /<meta[^>]+content=["'][^"']{10,}[^>]+name=["']description["']/i.test(homeHtml);
  const hasCanonical = /<link[^>]+rel=["']canonical["']/i.test(homeHtml);
  const jsonLdCount = (homeHtml.match(/application\/ld\+json/gi) || []).length;
  const hubLinks = (homeHtml.match(/https?:\/\/(?:www\.)?ailgns\.dev[^"'\s<>]*/gi) || []);
  const hubLinkCount = hubLinks.length;
  const hasFromTag = hubLinks.some((u) => /[?&](?:from|utm_source)=/i.test(u));
  const sitemapUrls = smText ? (smText.match(/<loc>/gi) || []).length : 0;
  const aiBotsBlocked = /user-agent:\s*(?:gptbot|claudebot|perplexitybot|bytespider)[\s\S]{0,80}disallow:\s*\/\s*$/im.test(robText);

  // 透明 0-100 SEO / AEO / GEO 综合分
  let score = 0;
  if (homeR.status === 200) score += 25;
  if (homeR.ttfb > 0 && homeR.ttfb < 1500) score += 10;
  else if (homeR.ttfb > 0 && homeR.ttfb < 3000) score += 5;
  if (title && hasDesc) score += 10;
  else if (title || hasDesc) score += 5;
  if (hasCanonical) score += 5;
  if (jsonLdCount > 0) score += 10;
  if (smR.status === 200 && sitemapUrls > 0) score += sitemapUrls >= 15 ? 15 : (sitemapUrls >= 5 ? 10 : 5);
  if (robR.status === 200 && !aiBotsBlocked) score += 5;
  if (llmsR.status === 200 && llmsBytes >= 200) score += 10;
  if (aiFeedOk) score += 5;
  if (hubLinkCount > 0 && hasFromTag) score += 5;
  else if (hubLinkCount > 0) score += 2;

  const tasks = [];
  if (homeR.status !== 200) tasks.push({ lv: "high", msg: "首页访问异常（HTTP " + (homeR.status || "超时") + "），请立即检查最新提交构建" });
  if (hubLinkCount === 0) tasks.push({ lv: "high", msg: "首页未检测到指向 ailgns.dev 的引流链接，请补上主站入口" });
  else if (!hasFromTag) tasks.push({ lv: "med", msg: "指向主站的链接未带 ?from=" + s.fromTag + " 参数，建议补上以实现 100% 精准归因" });
  if (sitemapUrls < 15) tasks.push({ lv: "med", msg: "当前 sitemap 仅收录 " + sitemapUrls + " 页，建议持续扩充多语种长尾问题指南页" });
  if (llmsR.status !== 200 || llmsBytes < 200) tasks.push({ lv: "med", msg: "缺少或过短的 /llms.txt，建议补充 AI 搜索引擎直读知识摘要" });
  if (!aiFeedOk) tasks.push({ lv: "low", msg: "建议补齐 /ai-index.json 或 /ai-answers.json 供 AI 搜索直引" });
  if (jsonLdCount === 0) tasks.push({ lv: "low", msg: "首页缺少 JSON-LD 结构化微数据（FAQPage / WebSite）" });
  if (aiBotsBlocked) tasks.push({ lv: "high", msg: "robots.txt 误屏蔽了主流 AI 爬虫，请立刻放行" });

  return {
    http: homeR.status || 0,
    ttfb: homeR.ttfb || 0,
    title,
    hasDesc,
    hasCanonical,
    jsonLdCount,
    sitemapOk: smR.status === 200,
    sitemapUrls,
    robotsOk: robR.status === 200 && !aiBotsBlocked,
    llmsOk: llmsR.status === 200 && llmsBytes >= 200,
    llmsBytes,
    aiFeedOk,
    hubLinkCount,
    hasFromTag,
    score: Math.min(100, score),
    tasks,
  };
}

async function loadProbes(kv, fresh) {
  const cached = kv && (await kv.get(K_PROBE, "json").catch(() => null));
  const age = cached && cached.at ? (Date.now() - cached.at) : Infinity;
  // 普通访问 3 分钟缓存；手动点「实时重测」时 20 秒防刷保护
  if (cached && cached.bySite && age < (fresh ? 20e3 : 180e3)) {
    return { ...cached, cached: true };
  }
  const entries = await Promise.all(SITES.map((s) => probeOneSite(s).then((res) => [s.id, res])));
  const bySite = Object.fromEntries(entries);
  const out = { at: Date.now(), bySite };
  if (kv) await kv.put(K_PROBE, JSON.stringify(out), { expirationTtl: 1800 }).catch(() => {});
  return { ...out, cached: false };
}

function decodeXml(s) {
  return String(s || "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

async function fetchOneRepoCommits(s) {
  // 改用 GitHub 公开 commits/main.atom（无 60 次/小时匿名 API 限流，8 站并发 24×7 稳定直出）
  const r = await fetchWithTimeout(
    "https://github.com/" + s.repo + "/commits/main.atom",
    { headers: { "user-agent": "AiLGNS-MatrixOps-Monitor/1.0", accept: "application/atom+xml, application/xml, text/xml" } },
    6500
  );
  if (!r.ok || !r.res || r.status !== 200) {
    return { ok: false, status: r.status || 0, commits7d: 0, yufei7d: 0, latest: null };
  }
  let xml = "";
  try { xml = (await r.res.text()).slice(0, 120000); } catch (_) { xml = ""; }
  const entryRe = /<entry>([\s\S]*?)<\/entry>/gi;
  const entries = [];
  let m;
  while ((m = entryRe.exec(xml)) !== null && entries.length < 20) {
    const blk = m[1];
    const idM = blk.match(/Grit::Commit\/([0-9a-f]{7,40})/i);
    const titleM = blk.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const updM = blk.match(/<updated>([^<]+)<\/updated>/i);
    const uriM = blk.match(/<author>[\s\S]*?<uri>https?:\/\/github\.com\/([^<\s\/]+)/i);
    const nameM = blk.match(/<author>[\s\S]*?<name>([\s\S]*?)<\/name>/i);
    const mailM = blk.match(/<author>[\s\S]*?<email>([^<@]+)/i);
    const author = decodeXml((uriM && uriM[1]) || (nameM && nameM[1]) || (mailM && mailM[1]) || "unknown") || "unknown";
    entries.push({
      sha: idM ? idM[1].slice(0, 7) : "",
      msg: decodeXml(titleM ? titleM[1] : "").slice(0, 90),
      at: updM ? updM[1].trim() : "",
      author,
    });
  }
  if (!entries.length) {
    return { ok: true, status: 200, commits7d: 0, yufei7d: 0, latest: null };
  }
  const cut7d = Date.now() - 7 * 86400e3;
  let commits7d = 0, yufei7d = 0;
  for (const e of entries) {
    const dt = Date.parse(e.at || "");
    const al = e.author.toLowerCase();
    if (dt && dt >= cut7d) {
      commits7d += 1;
      if (al === OPERATOR_GH || al.includes("yufei")) yufei7d += 1;
    }
  }
  const top = entries[0];
  const tl = top.author.toLowerCase();
  return {
    ok: true,
    status: 200,
    commits7d,
    yufei7d,
    latest: {
      sha: top.sha,
      author: top.author,
      isYufei: tl === OPERATOR_GH || tl.includes("yufei"),
      msg: top.msg,
      at: top.at,
    },
  };
}

async function loadGitHubStats(kv, env, fresh) {
  const cached = kv && (await kv.get(K_GH, "json").catch(() => null));
  const age = cached && cached.at ? (Date.now() - cached.at) : Infinity;
  // Atom feed 无限流，默认 5 分钟缓存（手动刷新 20 秒防刷冷却）
  if (cached && cached.bySite && !cached.rateLimited && age < (fresh ? 20e3 : 300e3)) {
    return { ...cached, cached: true };
  }
  const entries = await Promise.all(SITES.map((s) => fetchOneRepoCommits(s).then((res) => [s.id, res])));
  const bySite = {};
  let okCount = 0;
  for (const [id, res] of entries) {
    if (res.ok) okCount++;
    bySite[id] = res.ok ? res : ((cached && cached.bySite && cached.bySite[id]) || res);
  }
  const out = { at: Date.now(), bySite, rateLimited: okCount < SITES.length };
  if (kv && okCount > 0) await kv.put(K_GH, JSON.stringify(out), { expirationTtl: 3600 }).catch(() => {});
  return { ...out, cached: false };
}

export async function onRequestGet(ctx) {
  const url = new URL(ctx.request.url);
  const fresh = url.searchParams.get("fresh") === "1";
  const daysReq = Number(url.searchParams.get("days")) || 14;
  const daysCount = daysReq === 7 ? 7 : (daysReq === 30 ? 30 : 14);
  const kv = ctx.env && ctx.env.TEAM_KV;

  const [traffic, probes, gh] = await Promise.all([
    loadTrafficStats(kv, daysCount),
    loadProbes(kv, fresh),
    loadGitHubStats(kv, ctx.env, fresh),
  ]);

  const items = SITES.map((s) => {
    const tr = (traffic.bySite && traffic.bySite[s.id]) || { todayUv: 0, todayPv: 0, d7Uv: 0, d7Pv: 0, d7W: 0, d7Conv: 0, d14Uv: 0, d14Pv: 0, d14W: 0, d14Conv: 0, daily7: [], topEntries: [] };
    const pr = (probes.bySite && probes.bySite[s.id]) || { http: 0, ttfb: 0, sitemapUrls: 0, score: 0, tasks: [] };
    const gi = (gh.bySite && gh.bySite[s.id]) || { ok: false, commits7d: 0, yufei7d: 0, latest: null };
    return {
      ...s,
      traffic: tr,
      probe: pr,
      github: gi,
    };
  });

  const onlineCount = items.filter((x) => x.probe.http === 200).length;
  const avgScore = items.length ? Math.round(items.reduce((a, x) => a + (x.probe.score || 0), 0) / items.length) : 0;
  const validTtfb = items.filter((x) => x.probe.ttfb > 0);
  const avgTtfb = validTtfb.length ? Math.round(validTtfb.reduce((a, x) => a + x.probe.ttfb, 0) / validTtfb.length) : 0;
  const totalPages = items.reduce((a, x) => a + (x.probe.sitemapUrls || 0), 0);
  const totalCommits7d = items.reduce((a, x) => a + (x.github.commits7d || 0), 0);
  const totalYufei7d = items.reduce((a, x) => a + (x.github.yufei7d || 0), 0);
  const totalTodayUv = items.reduce((a, x) => a + (x.traffic.todayUv || 0), 0);
  const totalTodayPv = items.reduce((a, x) => a + (x.traffic.todayPv || 0), 0);
  const totalD7Uv = items.reduce((a, x) => a + (x.traffic.d7Uv || 0), 0);
  const totalD7Pv = items.reduce((a, x) => a + (x.traffic.d7Pv || 0), 0);
  const totalD14Uv = items.reduce((a, x) => a + (x.traffic.d14Uv || 0), 0);
  const totalD14W = items.reduce((a, x) => a + (x.traffic.d14W || 0), 0);
  const totalD14Conv = items.reduce((a, x) => a + (x.traffic.d14Conv || 0), 0);

  let topWinner = null;
  for (const it of items) {
    if (!topWinner || it.traffic.d7Uv > topWinner.traffic.d7Uv || (it.traffic.d7Uv === topWinner.traffic.d7Uv && it.probe.score > topWinner.probe.score)) {
      topWinner = it;
    }
  }

  return Response.json(
    {
      ok: true,
      at: Date.now(),
      today: traffic.today,
      daysCount,
      operator: "Yufei0322",
      probeAt: probes.at,
      probeCached: !!probes.cached,
      ghAt: gh.at,
      ghCached: !!gh.cached,
      ghRateLimited: !!gh.rateLimited,
      summary: {
        siteCount: items.length,
        onlineCount,
        avgScore,
        avgTtfb,
        totalPages,
        totalCommits7d,
        totalYufei7d,
        totalTodayUv,
        totalTodayPv,
        totalD7Uv,
        totalD7Pv,
        totalD14Uv,
        totalD14W,
        totalD14Conv,
        winner: topWinner ? { id: topWinner.id, brand: topWinner.brand, domain: topWinner.domain, d7Uv: topWinner.traffic.d7Uv, score: topWinner.probe.score } : null,
      },
      sites: items,
    },
    {
      headers: {
        "cache-control": "no-store",
        "x-robots-tag": "noindex, nofollow",
        "x-content-type-options": "nosniff",
      },
    }
  );
}

export const onRequestHead = onRequestGet;
