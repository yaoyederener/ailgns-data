// 📡 实时访客、来源关键词、归属国家/IP 与真实停留时长采集接口（供 /admin/ai-report 站长私有报表使用）
// - 支持主站直连 Cloudflare 备用域（https://ailgnsotc.com/api/visit）以获取 100% 真实直连 IP + 国家/省/市/运营商；
// - 若大陆网络无法直连备用域，自动降级至同源 /api/visit（经香港中转机 X-Real-IP 还原真实 IP + 缓存归属地查询）。
// - 按北京时间日期 + sid 哈希分 8 片（aiv:s:<day>:<0..7>）存储，单片保留最近 80 条完整明细（全天 640 条）并实时累计全量汇总。
import { clientIp, fromHK } from "../../lib/clientip.js";
import { isDc } from "../../lib/geo.js";
import { mapGuideSlug, mapPathToTopic } from "../../lib/ai-topics.js";

const ALLOWED_ORIGINS = new Set([
  "https://ailgns.dev",
  "https://ailgnsotc.com",
  "https://ailgnsotc.cc",
  "https://ailgnsotc.net",
  "https://ailgnsotc.org",
  "https://ailgnsotc.xyz",
]);

const AI_HOSTS = [
  [/chatgpt\.com|chat\.openai\.com|openai\.com/i, "ChatGPT", "ai"],
  [/perplexity\.ai/i, "Perplexity", "ai"],
  [/claude\.ai|anthropic\.com/i, "Claude", "ai"],
  [/gemini\.google\.com|bard\.google\.com/i, "Gemini", "ai"],
  [/doubao\.com/i, "豆包", "ai"],
  [/deepseek\.com/i, "DeepSeek", "ai"],
  [/kimi\.moonshot\.cn|kimi\.ai|moonshot\.cn/i, "Kimi", "ai"],
  [/yuanbao\.tencent\.com/i, "腾讯元宝", "ai"],
  [/tongyi\.aliyun\.com|qianwen\.com|qwen\.ai/i, "通义千问", "ai"],
  [/yiyan\.baidu\.com/i, "文心一言", "ai"],
  [/copilot\.microsoft\.com/i, "Copilot", "ai"],
  [/grok\.com|x\.ai/i, "Grok", "ai"],
  [/metaso\.cn/i, "秘塔 AI", "ai"],
  [/tiangong\.cn/i, "天工 AI", "ai"],
  [/^([^.]+\.)?n\.cn$/i, "纳米 AI", "ai"],
  [/phind\.com/i, "Phind", "ai"],
  [/you\.com/i, "You.com AI", "ai"],
  [/poe\.com/i, "Poe AI", "ai"],
  [/anubispulse\.com/i, "情报站 anubispulse.com", "guide"],
  [/lgnswiki\.org/i, "百科站 lgnswiki.org", "guide"],
  [/google\./i, "Google", "search"],
  [/bing\.com/i, "Bing", "search"],
  [/baidu\.com/i, "百度", "search"],
  [/toutiao\.com/i, "头条搜索", "search"],
  [/quark\.cn|sm\.cn/i, "夸克", "search"],
  [/sogou\.com/i, "搜狗", "search"],
  [/so\.com/i, "360搜索", "search"],
  [/duckduckgo\.com/i, "DuckDuckGo", "search"],
  [/naver\.com/i, "Naver", "search"],
  [/yahoo\./i, "Yahoo", "search"],
  [/debox\.pro|debox\.space/i, "DeBox", "social"],
  [/t\.co|twitter\.com|x\.com/i, "X / Twitter", "social"],
  [/youtube\.com|youtu\.be/i, "YouTube", "social"],
  [/t\.me|telegram\.org/i, "Telegram", "social"],
  [/zhihu\.com/i, "知乎", "social"],
];

const SRC_ALIAS = {
  chatgpt: ["ChatGPT", "ai"],
  openai: ["ChatGPT", "ai"],
  perplexity: ["Perplexity", "ai"],
  claude: ["Claude", "ai"],
  gemini: ["Gemini", "ai"],
  doubao: ["豆包", "ai"],
  deepseek: ["DeepSeek", "ai"],
  kimi: ["Kimi", "ai"],
  yuanbao: ["腾讯元宝", "ai"],
  qwen: ["通义千问", "ai"],
  google: ["Google", "search"],
  bing: ["Bing", "search"],
  baidu: ["百度", "search"],
  debox: ["DeBox", "social"],
  yt: ["YouTube", "social"],
  youtube: ["YouTube", "social"],
  x: ["X / Twitter", "social"],
  twitter: ["X / Twitter", "social"],
  tg: ["Telegram", "social"],
  zhihu: ["知乎", "social"],
  toutiao: ["头条", "search"],
  guide: ["站内 AEO 指南", "guide"],
  anubispulse: ["情报站 anubispulse.com", "guide"],
  lgnswiki: ["百科站 lgnswiki.org", "guide"],
  metaso: ["秘塔 AI", "ai"],
  grok: ["Grok", "ai"],
  copilot: ["Copilot", "ai"],
};

const QUERY_KEYS = ["q", "wd", "word", "query", "text", "keyword", "p", "s", "search", "utm_term"];

function bjDay(ms = Date.now()) {
  return new Date(ms + 8 * 3600e3).toISOString().slice(0, 10);
}

function hashBucket(sid) {
  let h = 0;
  for (let i = 0; i < sid.length; i++) h = (h * 31 + sid.charCodeAt(i)) >>> 0;
  return h % 8;
}

function cleanEntry(raw) {
  const s = String(raw || "/").trim().slice(0, 120);
  if (!s) return "/";
  return s.replace(/\?.*$/, "") || "/";
}

function mapRouteIntent(entry) {
  return mapPathToTopic(entry).topic;
}

const WALLET_UTMS = new Set([
  "tokenpocket", "tp", "okx", "okex", "bitget", "bitkeep",
  "metamask", "imtoken", "trustwallet", "safepal", "coinbase",
]);
const UA_AI_APPS = [
  [/@deepseek-ai|deepseek/i, "DeepSeek 桌面端", "ai"],
  [/ChatGPT\//i, "ChatGPT App", "ai"],
  [/Doubao/i, "豆包 App", "ai"],
  [/Perplexity\//i, "Perplexity App", "ai"],
  [/Kimi\//i, "Kimi App", "ai"],
];

function parseReferrerAndKw(refRaw, srcRaw, kwRaw, entry, uaRaw = "") {
  let source = "直接访问", cat = "direct", kw = "", kwType = "landing";
  const srcKey = String(srcRaw || "").toLowerCase().trim();
  const explicitKw = String(kwRaw || "").trim().slice(0, 100);
  if (explicitKw) { kw = explicitKw; kwType = "query"; }

  for (const [re, name, c] of UA_AI_APPS) {
    if (re.test(uaRaw)) { source = name; cat = c; break; }
  }

  if (refRaw) {
    try {
      const u = new URL(refRaw);
      const host = u.hostname.toLowerCase();
      // 站内静态 AEO / GEO 指南页点击转化进主站！
      if (/^(ailgns\.dev|ailgnsotc\.(com|cc|net|org|xyz))$/.test(host)) {
        if (u.pathname.startsWith("/reference/")) {
          source = "站内 AEO 指南";
          cat = "guide";
          const segs = u.pathname.split("/").filter(Boolean);
          if (!kw) { kw = mapGuideSlug(segs[2] || ""); kwType = "ai_guide"; }
        } else if (u.pathname.startsWith("/play/")) {
          source = "销毁乐园游戏页";
          cat = "guide";
          if (!kw) { kw = "小游戏页转化主站"; kwType = "ai_guide"; }
        }
      } else {
        let matched = false;
        for (const [re, name, c] of AI_HOSTS) {
          if (re.test(host)) { source = name; cat = c; matched = true; break; }
        }
        if (!matched) {
          source = host.replace(/^www\./, "").slice(0, 32);
          cat = "referral";
        }
        if (!kw) {
          for (const qk of QUERY_KEYS) {
            const v = (u.searchParams.get(qk) || "").trim();
            if (v && v.length <= 100) { kw = v; kwType = "query"; break; }
          }
        }
      }
    } catch (_) {}
  }

  if (srcKey) {
    const cleanSrc = srcKey.replace(/^www\./, "");
    const prefix = cleanSrc.split(/[._-]/)[0];
    if (WALLET_UTMS.has(cleanSrc) || WALLET_UTMS.has(prefix)) {
      // 钱包内置浏览器自带 utm_source=tokenpocket 等，属于老客钱包直开，不归为外部拉新
      if (source === "直接访问") { source = "直接访问"; cat = "direct"; }
    } else if (source === "直接访问" || cat === "referral") {
      let hitHost = false;
      for (const [re, name, c] of AI_HOSTS) {
        if (re.test(cleanSrc)) { source = name; cat = c; hitHost = true; break; }
      }
      if (!hitHost) {
        if (SRC_ALIAS[cleanSrc]) { source = SRC_ALIAS[cleanSrc][0]; cat = SRC_ALIAS[cleanSrc][1]; }
        else if (SRC_ALIAS[prefix]) { source = SRC_ALIAS[prefix][0]; cat = SRC_ALIAS[prefix][1]; }
        else { source = "推广:" + cleanSrc.slice(0, 16); cat = "campaign"; }
      }
    }
    if (!kw && cat === "campaign") { kw = "渠道:" + cleanSrc.slice(0, 24); kwType = "campaign"; }
  }

  if (!kw) {
    kw = mapRouteIntent(entry);
    kwType = (cat === "ai" || cat === "search" || cat === "guide") ? "ai_guide" : "landing";
  }
  return { source, cat, kw, kwType };
}

async function resolveGeo(kv, request, ip) {
  const cf = (request && request.cf) || {};
  if (!fromHK(request)) {
    const cc = String(cf.country || request.headers.get("cf-ipcountry") || "").toUpperCase().slice(0, 4);
    const rg = String(cf.region || "").slice(0, 36);
    const ct = String(cf.city || "").slice(0, 36);
    const isp = String(cf.asOrganization || "").slice(0, 44);
    if (cc && cc !== "XX" && cc !== "T1") {
      return { cc, rg, ct, isp, dc: isDc(isp) ? 1 : 0, via: "cf" };
    }
  }
  // 经香港中转机进来的请求：用还原的真实 IP 查归属地并缓存 7 天
  if (!ip || ip.startsWith("127.") || ip === "::1") return { cc: "", rg: "", ct: "", isp: "", dc: 0, via: "none" };
  const ck = "geoip:" + ip;
  if (kv) {
    try {
      const hit = await kv.get(ck, "json");
      if (hit && hit.cc) return hit;
    } catch (_) {}
  }
  let out = { cc: "", rg: "", ct: "", isp: "", dc: 0, via: "hk" };
  try {
    const ac = new AbortController();
    const tm = setTimeout(() => ac.abort(), 2400);
    const r = await fetch("https://ipwho.is/" + encodeURIComponent(ip) + "?fields=success,country_code,region,city,connection", {
      headers: { "user-agent": "Mozilla/5.0" },
      signal: ac.signal,
    });
    clearTimeout(tm);
    if (r.ok) {
      const j = await r.json();
      if (j && j.success && j.country_code) {
        const isp = String((j.connection && (j.connection.isp || j.connection.org)) || "").slice(0, 44);
        out = {
          cc: String(j.country_code).toUpperCase().slice(0, 4),
          rg: String(j.region || "").slice(0, 36),
          ct: String(j.city || "").slice(0, 36),
          isp,
          dc: isDc(isp) ? 1 : 0,
          via: "ipwho",
        };
        if (kv) await kv.put(ck, JSON.stringify(out), { expirationTtl: 7 * 86400 });
      }
    }
  } catch (_) {}
  return out;
}

function corsHeaders(origin) {
  const h = { "cache-control": "no-store" };
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    h["access-control-allow-origin"] = origin;
    h["access-control-allow-methods"] = "POST, OPTIONS";
    h["access-control-allow-headers"] = "content-type";
    h["vary"] = "Origin";
  }
  return h;
}

export async function onRequestOptions(ctx) {
  const origin = ctx.request.headers.get("origin") || "";
  return new Response(null, { status: 204, headers: corsHeaders(origin) });
}

export async function onRequestPost(ctx) {
  const req = ctx.request;
  const origin = req.headers.get("origin") || "";
  const headers = corsHeaders(origin);
  if (!ALLOWED_ORIGINS.has(origin)) return new Response(null, { status: 204, headers });
  const kv = ctx.env && ctx.env.TEAM_KV;
  if (!kv) return new Response(null, { status: 204, headers });

  let raw = "";
  try {
    raw = await req.text();
    if (!raw || raw.length > 3072) return new Response(null, { status: 204, headers });
  } catch (_) {
    return new Response(null, { status: 204, headers });
  }
  let b;
  try { b = JSON.parse(raw); } catch (_) { return new Response(null, { status: 204, headers }); }

  const sid = String(b.sid || "").replace(/[^a-z0-9]/gi, "").slice(0, 16);
  if (!sid || sid.length < 6) return new Response(null, { status: 204, headers });

  const kind = b.t === "ping" ? "ping" : "open";
  const now = Date.now();
  const day = bjDay(now);
  const ip = clientIp(req);
  const entry = cleanEntry(b.entry);
  const page = cleanEntry(b.page || entry);
  const dwell = Math.max(0, Math.min(7200, Math.round(Number(b.dwell) || 0)));
  const pv = Math.max(1, Math.min(99, Math.round(Number(b.pv) || 1)));
  const sc = Math.max(0, Math.min(100, Math.round(Number(b.sc) || 0)));
  const wallet = b.w ? 1 : 0;
  const lang = String(b.lang || "").slice(0, 16);
  const dev = String(b.dev || "").slice(0, 24);
  const ref = String(b.ref || "").slice(0, 300);
  const srcParam = String(b.src || "").slice(0, 32);
  const kwParam = String(b.kw || "").slice(0, 100);
  const ft = b.ft ? 1 : 0;
  const old = b.old ? 1 : 0;
  const isNew = b.isNew ? 1 : 0;
  const acts = Array.isArray(b.acts)
    ? [...new Set(b.acts.map((x) => String(x || "").trim()).filter((x) => /^[a-z0-9_]{2,24}$/.test(x)))].slice(0, 12)
    : [];
  const conv = (b.conv || acts.some((a) => a.startsWith("conv_"))) ? 1 : 0;
  const trail = Array.isArray(b.trail)
    ? b.trail.map((x) => cleanEntry(x)).filter(Boolean).slice(0, 8)
    : [];

  const work = (async () => {
    try {
      const shardKey = "aiv:s:" + day + ":" + hashBucket(sid);
      const shard = (await kv.get(shardKey, "json")) || {
        d: day,
        list: [],
        sum: { n: 0, pv: 0, ai: 0, search: 0, guide: 0, w: 0, conv: 0, cc: {}, src: {}, kw: {}, pg: {}, acts: {} },
      };
      if (!Array.isArray(shard.list)) shard.list = [];
      if (!shard.sum) shard.sum = { n: 0, pv: 0, ai: 0, search: 0, guide: 0, w: 0, conv: 0, cc: {}, src: {}, kw: {}, pg: {}, acts: {} };
      if (!shard.sum.acts) shard.sum.acts = {};

      const existing = shard.list.find((x) => x && x.sid === sid);
      if (existing) {
        const prevPv = existing.pv || 1;
        if (dwell > (existing.dwell || 0)) existing.dwell = dwell;
        if (pv > prevPv) { existing.pv = pv; shard.sum.pv = (shard.sum.pv || 0) + (pv - prevPv); }
        if (sc > (existing.sc || 0)) existing.sc = sc;
        if (page) existing.last = page;
        if (wallet && !existing.w) { existing.w = 1; shard.sum.w = (shard.sum.w || 0) + 1; }
        if (conv && !existing.conv) { existing.conv = 1; shard.sum.conv = (shard.sum.conv || 0) + 1; }
        if (acts.length) {
          const curA = Array.isArray(existing.acts) ? existing.acts : [];
          for (const a of acts) {
            if (!curA.includes(a) && curA.length < 12) {
              curA.push(a);
              shard.sum.acts[a] = (shard.sum.acts[a] || 0) + 1;
            }
          }
          existing.acts = curA;
        }
        if (trail.length) {
          const curT = Array.isArray(existing.trail) ? existing.trail : (existing.entry ? [existing.entry] : []);
          for (const tp of trail) {
            if (curT[curT.length - 1] !== tp && curT.length < 8) curT.push(tp);
          }
          existing.trail = curT;
        }
        existing.u = now;
        // 如果首包经中转没拿全地区，ping 时若直连了可补齐
        if (!existing.cc && ip) {
          const g = await resolveGeo(kv, req, ip);
          if (g.cc) {
            existing.cc = g.cc; existing.rg = g.rg; existing.ct = g.ct; existing.isp = g.isp; existing.dc = g.dc;
            shard.sum.cc[g.cc] = (shard.sum.cc[g.cc] || 0) + 1;
          }
        }
      } else {
        if (kind === "ping" && dwell === 0 && !ref && !acts.length && !conv) return; // 孤立空 ping 忽略
        const geo = await resolveGeo(kv, req, ip);
        const parsed = parseReferrerAndKw(ref, srcParam, kwParam, entry, req.headers.get("user-agent") || "");
        const rec = {
          sid,
          t: now,
          u: now,
          ip: ip || "",
          cc: geo.cc || "",
          rg: geo.rg || "",
          ct: geo.ct || "",
          isp: geo.isp || "",
          dc: geo.dc ? 1 : 0,
          src: parsed.source,
          cat: parsed.cat,
          ...(srcParam ? { from: srcParam.toLowerCase().slice(0, 24) } : {}),
          kw: parsed.kw,
          kt: parsed.kwType,
          entry,
          last: page,
          dwell,
          pv,
          sc,
          w: wallet,
          conv,
          acts,
          trail: trail.length ? trail : [entry],
          dev,
          lang,
          ft,
          old,
          isNew,
          ref: ref ? ref.slice(0, 180) : "",
        };
        shard.list.unshift(rec);
        // 高流量日优先保留所有外部/AI/搜索访客，优先淘汰最老的老客直访，防止 AI 访客被刷掉
        if (shard.list.length > 100) {
          const extKeep = [], dirKeep = [];
          for (const it of shard.list) {
            if (it && it.cat !== "direct") extKeep.push(it);
            else if (it) dirKeep.push(it);
          }
          const maxExt = Math.min(extKeep.length, 85);
          const maxDir = Math.max(15, 100 - maxExt);
          shard.list = extKeep.slice(0, maxExt).concat(dirKeep.slice(0, maxDir)).sort((a, b) => (b.t || 0) - (a.t || 0));
        }
        const s = shard.sum;
        s.n = (s.n || 0) + 1;
        s.pv = (s.pv || 0) + pv;
        if (parsed.cat === "ai") s.ai = (s.ai || 0) + 1;
        if (parsed.cat === "search") s.search = (s.search || 0) + 1;
        if (parsed.cat === "guide") s.guide = (s.guide || 0) + 1;
        if (wallet) s.w = (s.w || 0) + 1;
        if (conv) s.conv = (s.conv || 0) + 1;
        if (geo.cc) s.cc[geo.cc] = (s.cc[geo.cc] || 0) + 1;
        s.src[parsed.source] = (s.src[parsed.source] || 0) + 1;
        if (parsed.kw) s.kw[parsed.kw] = (s.kw[parsed.kw] || 0) + 1;
        s.pg[entry] = (s.pg[entry] || 0) + 1;
        for (const a of acts) s.acts[a] = (s.acts[a] || 0) + 1;
      }
      await kv.put(shardKey, JSON.stringify(shard), { expirationTtl: 35 * 86400 });
    } catch (_) {}
  })();

  if (ctx.waitUntil) ctx.waitUntil(work);
  else await work;
  return new Response(null, { status: 204, headers });
}
