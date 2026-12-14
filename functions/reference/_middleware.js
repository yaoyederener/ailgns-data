// Scoped Cloudflare Edge Bot Observer for /reference/* static AEO/GEO guides on ailgns.dev
// Zero overhead on main SPA (/), /dist/*, or /api/*; captures global AI & SEO crawlers directly at CF edge.

const EDGE_BOTS = [
  [/ChatGPT-User/i, "ChatGPT-User", "ai_fetch"],
  [/Perplexity-User/i, "Perplexity-User", "ai_fetch"],
  [/Claude-User/i, "Claude-User", "ai_fetch"],
  [/MistralAI-User/i, "MistralAI-User", "ai_fetch"],
  [/Meta-ExternalFetcher/i, "Meta-ExternalFetcher", "ai_fetch"],
  [/OAI-SearchBot/i, "OAI-SearchBot", "ai_search"],
  [/PerplexityBot/i, "PerplexityBot", "ai_search"],
  [/Claude-SearchBot/i, "Claude-SearchBot", "ai_search"],
  [/Google-Extended/i, "Google-Extended", "ai_search"],
  [/Applebot-Extended/i, "Applebot-Extended", "ai_search"],
  [/DeepSeek/i, "DeepSeekBot", "ai_search"],
  [/Bytespider/i, "Bytespider", "ai_search"],
  [/GPTBot/i, "GPTBot", "ai_train"],
  [/ClaudeBot/i, "ClaudeBot", "ai_train"],
  [/Googlebot|AdsBot-Google|Google-InspectionTool/i, "Googlebot", "seo"],
  [/bingbot|msnbot|BingPreview/i, "Bingbot", "seo"],
  [/Baiduspider/i, "Baiduspider", "seo"],
  [/ToutiaoSpider/i, "ToutiaoSpider", "seo"],
  [/Sogou/i, "Sogou", "seo"],
  [/YandexBot/i, "YandexBot", "seo"],
  [/DuckDuckBot/i, "DuckDuckBot", "seo"],
  [/Yeti|NaverBot/i, "NaverBot", "seo"],
];

function findBot(ua) {
  if (!ua) return null;
  for (const [re, name, cat] of EDGE_BOTS) {
    if (re.test(ua)) return { name, cat };
  }
  return null;
}

function bjDay() {
  return new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
}

function shard4(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h % 4;
}

export async function onRequest(ctx) {
  const req = ctx.request;
  const res = await ctx.next();
  const kv = ctx.env && ctx.env.TEAM_KV;
  if (!kv || (req.method !== "GET" && req.method !== "HEAD")) return res;

  const ua = req.headers.get("user-agent") || "";
  const hit = findBot(ua);
  if (!hit) return res;

  const path = new URL(req.url).pathname.slice(0, 140) || "/reference/";
  const st = res.status || 200;
  const day = bjDay();
  const key = `refbot:${day}:${shard4(hit.name + "|" + path)}`;
  const ip = (req.headers.get("cf-connecting-ip") || "").slice(0, 64);
  const cc = String((req.cf && req.cf.country) || req.headers.get("cf-ipcountry") || "").toUpperCase().slice(0, 4);

  const task = (async () => {
    try {
      const cur = (await kv.get(key, "json")) || { d: day, bots: {}, fetches: [], st: { ok: 0, e4: 0, e5: 0 } };
      if (!cur.bots) cur.bots = {};
      if (!Array.isArray(cur.fetches)) cur.fetches = [];
      if (!cur.st) cur.st = { ok: 0, e4: 0, e5: 0 };

      const b = cur.bots[hit.name] || { cat: hit.cat, ok: 0, err: 0, paths: {} };
      if (st >= 200 && st < 400) {
        b.ok = (b.ok || 0) + 1;
        cur.st.ok = (cur.st.ok || 0) + 1;
      } else if (st >= 500) {
        b.err = (b.err || 0) + 1;
        cur.st.e5 = (cur.st.e5 || 0) + 1;
      } else {
        b.err = (b.err || 0) + 1;
        cur.st.e4 = (cur.st.e4 || 0) + 1;
      }
      if (!b.paths) b.paths = {};
      if (b.paths[path] !== undefined || Object.keys(b.paths).length < 220) {
        b.paths[path] = (b.paths[path] || 0) + 1;
      }
      cur.bots[hit.name] = b;

      if (hit.cat === "ai_fetch") {
        cur.fetches.unshift({ t: Date.now(), bot: hit.name, path, ip, cc, st });
        if (cur.fetches.length > 40) cur.fetches = cur.fetches.slice(0, 40);
      }
      await kv.put(key, JSON.stringify(cur), { expirationTtl: 35 * 86400 });
    } catch (_) {}
  })();

  if (ctx.waitUntil) ctx.waitUntil(task);
  return res;
}
