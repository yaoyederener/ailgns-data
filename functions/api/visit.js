// 📡 实时访客、来源关键词、归属国家/IP 与真实停留时长采集接口（供 /admin/ai-report 站长私有报表使用）
// - 支持主站直连 Cloudflare 备用域（https://ailgnsotc.com/api/visit）以获取 100% 真实直连 IP + 国家/省/市/运营商；
// - 若大陆网络无法直连备用域，自动降级至同源 /api/visit（经香港中转机 X-Real-IP 还原真实 IP + 缓存归属地查询）。
// - 按北京时间日期 + sid 哈希分 8 片（aiv:s:<day>:<0..7>）存储，单片保留最近 80 条完整明细（全天 640 条）并实时累计全量汇总。
import { clientIp, fromHK } from "../../lib/clientip.js";
import { isDc } from "../../lib/geo.js";

const ALLOWED_ORIGINS = new Set([
  "https://ailgns.dev",
  "https://ailgnsotc.com",
  "https://ailgnsotc.cc",
  "https://ailgnsotc.net",
  "https://ailgnsotc.org",
  "https://ailgnsotc.xyz",
]);

const GUIDE_KW_MAP = {
  "how-to-buy-sell-ailgns": "怎么买卖 AiLGNS / LGNS（OTC 教程）",
  "is-ailgns-otc-safe": "AiLGNS OTC 安不安全 / 托管合约核验",
  "ailgns-names": ".ailgns 域名注册与绑定主名字",
  "official-links": "AiLGNS 官方网址与防骗核对",
  "anubis-wallet-balance": "Anubis 链钱包余额查不到怎么解决",
  "lgns-ailgns-contracts": "LGNS 与 AiLGNS 合约地址核对",
  "anubis-network": "Anubis 网络 RPC / Chain ID 6714 配置",
  "bridge": "Polygon / BSC USDT 跨链到 Anubis 教程",
  "post-airdrop": "DeBox 发帖免费领 LGNS 空投教程",
  "faq": "AiLGNS / LGNS 常见问题解答",
  "tokenpocket-tp-wallet-anubis-awakehelix-guide": "TP 钱包连接 Anubis / AWAKE HELIX 教程",
  "okx-wallet-origindefi-awakehelix-step-by-step": "OKX 钱包连接 OriginDeFi / AWAKE 教程",
  "bitget-wallet-anubis-lgns-ailgns-guide": "Bitget 钱包买 LGNS / AiLGNS 教程",
};

const ROUTE_KW_MAP = {
  "/#/stocks/coins": "多链 5 路聚合闪兑",
  "/#/stocks": "链上 15 只美股闪兑",
  "/#/otc/swap": "AiLGNS / LGNS 0滑点 OTC 闪兑",
  "/#/otc/lgns": "Anubis LGNS OTC 买卖",
  "/#/otc/plgns": "Polygon LGNS OTC 买卖",
  "/#/otc/glgns": "gLGNS OTC 交易",
  "/#/otc/nft": "AWAKE NFT 卡牌交易",
  "/#/otc": "AiLGNS OTC 担保交易首页",
  "/#/trade": "OTC 交易所盘口",
  "/#/names": ".ailgns 域名注册与市场",
  "/#/usdt": "USDT 跨链桥（0 手续费）",
  "/#/turbine": "涡轮助手一键复投",
  "/#/oracle": "AiLGNS 每日预言家",
  "/#/fast": "10 分钟极速预言家",
  "/#/lend": "AiLGNS / LGNS 抵押借贷",
  "/#/scan": "Anubis 中文账本 / 授权检查",
  "/#/airdrop": "局长免费空投领 LGNS",
  "/#/member": "VIP 会员中心",
  "/#/rank": "OTC 周榜与荣耀榜",
  "/#/app": "AiLGNS App 安装指南",
  "/#/videos": "操作与社区会议视频教程",
  "/#/rpc": "Anubis 备用节点配置",
  "/#/feedback": "问题反馈工单",
  "/#/bonus": "创世域名签到分红",
};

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

function mapGuideSlug(slug) {
  const clean = String(slug || "").replace(/^\/+|\/+$/g, "").toLowerCase();
  if (!clean) return "站内 AEO 资料总览";
  if (GUIDE_KW_MAP[clean]) return GUIDE_KW_MAP[clean];
  return clean.replace(/[-_]+/g, " ").slice(0, 48);
}

function mapRouteIntent(entry) {
  const e = String(entry || "/").toLowerCase();
  if (e.startsWith("/reference/")) {
    const segs = e.split("/").filter(Boolean);
    return mapGuideSlug(segs[2] || "");
  }
  const keys = Object.keys(ROUTE_KW_MAP).sort((a, b) => b.length - a.length);
  for (const k of keys) {
    if (e === k || e.startsWith(k + "/")) return ROUTE_KW_MAP[k];
  }
  return "首页 · AiLGNS OTC 平台";
}

function parseReferrerAndKw(refRaw, srcRaw, kwRaw, entry) {
  let source = "直接访问", cat = "direct", kw = "", kwType = "landing";
  const srcKey = String(srcRaw || "").toLowerCase().trim();
  const explicitKw = String(kwRaw || "").trim().slice(0, 100);
  if (explicitKw) { kw = explicitKw; kwType = "query"; }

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
    if (source === "直接访问" || cat === "referral") {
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
    if (!raw || raw.length > 2048) return new Response(null, { status: 204, headers });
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

  const work = (async () => {
    try {
      const shardKey = "aiv:s:" + day + ":" + hashBucket(sid);
      const shard = (await kv.get(shardKey, "json")) || {
        d: day,
        list: [],
        sum: { n: 0, ai: 0, search: 0, guide: 0, w: 0, cc: {}, src: {}, kw: {}, pg: {} },
      };
      if (!Array.isArray(shard.list)) shard.list = [];
      if (!shard.sum) shard.sum = { n: 0, ai: 0, search: 0, guide: 0, w: 0, cc: {}, src: {}, kw: {}, pg: {} };

      const existing = shard.list.find((x) => x && x.sid === sid);
      if (existing) {
        if (dwell > (existing.dwell || 0)) existing.dwell = dwell;
        if (pv > (existing.pv || 1)) existing.pv = pv;
        if (sc > (existing.sc || 0)) existing.sc = sc;
        if (page) existing.last = page;
        if (wallet && !existing.w) { existing.w = 1; shard.sum.w = (shard.sum.w || 0) + 1; }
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
        if (kind === "ping" && dwell === 0 && !ref) return; // 孤立空 ping 忽略
        const geo = await resolveGeo(kv, req, ip);
        const parsed = parseReferrerAndKw(ref, srcParam, kwParam, entry);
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
          kw: parsed.kw,
          kt: parsed.kwType,
          entry,
          last: page,
          dwell,
          pv,
          sc,
          w: wallet,
          dev,
          lang,
          ref: ref ? ref.slice(0, 180) : "",
        };
        shard.list.unshift(rec);
        if (shard.list.length > 80) shard.list.length = 80;
        const s = shard.sum;
        s.n = (s.n || 0) + 1;
        if (parsed.cat === "ai") s.ai = (s.ai || 0) + 1;
        if (parsed.cat === "search") s.search = (s.search || 0) + 1;
        if (parsed.cat === "guide") s.guide = (s.guide || 0) + 1;
        if (wallet) s.w = (s.w || 0) + 1;
        if (geo.cc) s.cc[geo.cc] = (s.cc[geo.cc] || 0) + 1;
        s.src[parsed.source] = (s.src[parsed.source] || 0) + 1;
        if (parsed.kw) s.kw[parsed.kw] = (s.kw[parsed.kw] || 0) + 1;
        s.pg[entry] = (s.pg[entry] || 0) + 1;
      }
      await kv.put(shardKey, JSON.stringify(shard), { expirationTtl: 35 * 86400 });
    } catch (_) {}
  })();

  if (ctx.waitUntil) ctx.waitUntil(work);
  else await work;
  return new Response(null, { status: 204, headers });
}
