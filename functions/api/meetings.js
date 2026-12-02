// 🎙️ 会议视频全自动同步接口：
//   GET /api/meetings          → 自动同步 lgns.tech/guide「精选视频」列表（KV 缓存 10 分钟，新增会议自动出现；?refresh=1 强制即时同步）
//   GET /api/meetings?id=113   → 解析单条会议视频高清播放地址（Cloudflare Stream iframe / Bilibili iframe / MP4，KV 缓存 30 天）
const SRC_BASE = "https://lgns.tech";
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const LIST_TTL = 600;       // 列表缓存 10 分钟，7×24 自动同步新上传会议
const ITEM_TTL = 30 * 86400; // 单条视频播放地址缓存 30 天

function json(o, status, maxAge) {
  return Response.json(o, {
    status: status || 200,
    headers: {
      "cache-control": maxAge ? `public, max-age=${maxAge}` : "no-store",
      "access-control-allow-origin": "*",
    },
  });
}

function unescHtml(s) {
  return String(s || "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function safeHttps(u) {
  const s = String(u || "").trim();
  if (!s) return "";
  if (s.startsWith("//")) return "https:" + s;
  if (s.startsWith("http://")) return "https://" + s.slice(7);
  if (s.startsWith("/")) return SRC_BASE + s;
  return s;
}

function parseList(html) {
  const secM = html.match(/id="sec-featured"[\s\S]*?(?=<\/section>|id="empty-global"|$)/);
  const block = secM ? secM[0] : html;
  const items = [];
  const re = /<div[^>]*class="[^"]*video-col[^"]*"[^>]*data-vid="(\d+)"[^>]*>([\s\S]*?)(?=<div[^>]*class="[^"]*video-col|<div class="empty-sec"|$)/g;
  let m;
  while ((m = re.exec(block)) !== null) {
    const id = m[1], body = m[2];
    const tM = body.match(/class="card-title"[^>]*>([\s\S]*?)<\/div>/);
    const imgM = body.match(/<img[^>]*src="([^"]+)"/);
    const vM = body.match(/id="vc-cnt-\d+"[^>]*>(\d+)</);
    const cfM = body.match(/https:\/\/(customer-[a-z0-9]+\.cloudflarestream\.com)\/([a-f0-9]{16,64})\/thumbnails/i);
    const r2M = body.match(/data-r2="([^"]+)"/);
    const isBili = /bili-thumb|hdslb\.com/i.test(body);
    const title = unescHtml(tM ? tM[1].replace(/<[^>]+>/g, "") : "");
    if (!title) continue;
    const item = {
      id,
      title,
      thumb: safeHttps(imgM ? imgM[1] : ""),
      views: vM ? Number(vM[1]) || 0 : 0,
      kind: isBili ? "bili" : (r2M ? "mp4" : "stream"),
    };
    if (cfM) item.cfBase = `https://${cfM[1]}/${cfM[2]}`;
    if (r2M) item.video = safeHttps(r2M[1]);
    items.push(item);
  }
  return items;
}

function parseDetail(html, id) {
  // 1. Cloudflare Stream (80/82 会议视频)
  const cfM = html.match(/https:\/\/(customer-[a-z0-9]+\.cloudflarestream\.com)\/([a-f0-9]{16,64})/i);
  if (cfM) {
    const base = `https://${cfM[1]}/${cfM[2]}`;
    return {
      ok: true,
      id,
      kind: "stream",
      iframe: `${base}/iframe?autoplay=true&preload=true`,
      m3u8: `${base}/manifest/video.m3u8`,
      thumb: `${base}/thumbnails/thumbnail.jpg`,
    };
  }
  // 2. Bilibili 嵌入（如局长 VE(3,3) 等 2 条精选）
  const biM = html.match(/(?:https?:)?\/\/player\.bilibili\.com\/player\.html\?[^"'\s<>]+/i);
  if (biM) {
    let u = safeHttps(biM[0].replace(/&amp;/g, "&"));
    if (!/high_quality=/.test(u)) u += "&high_quality=1";
    if (!/danmaku=/.test(u)) u += "&danmaku=0";
    return { ok: true, id, kind: "bili", iframe: u };
  }
  // 3. R2 直链 MP4（兼容未来新增 R2 视频）
  const r2M = html.match(/https:\/\/video\.lgns\.tech\/[^"'\s<>]+\.mp4(?:\?[^"'\s<>]*)?/i);
  if (r2M) {
    return { ok: true, id, kind: "mp4", video: r2M[0] };
  }
  return null;
}

async function fetchText(url) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), 12000);
  try {
    const r = await fetch(url, { headers: { "user-agent": UA, accept: "text/html,*/*" }, signal: c.signal });
    if (!r.ok) throw new Error("upstream HTTP " + r.status);
    return await r.text();
  } finally {
    clearTimeout(t);
  }
}

export async function onRequestGet(ctx) {
  const u = new URL(ctx.request.url);
  const kv = ctx.env && ctx.env.TEAM_KV;
  const id = (u.searchParams.get("id") || "").trim();
  const refresh = u.searchParams.get("refresh") === "1";

  // ── 单条视频播放源解析 ──
  if (id) {
    if (!/^\d{1,8}$/.test(id)) return json({ ok: false, error: "视频编号无效" }, 400);
    const ck = "meet:v1:" + id;
    if (kv && !refresh) {
      const hit = await kv.get(ck, "json").catch(() => null);
      if (hit && hit.ok) return json(hit, 200, 3600);
    }
    try {
      const html = await fetchText(`${SRC_BASE}/guide/video/${id}`);
      const detail = parseDetail(html, id);
      if (!detail) return json({ ok: false, error: "暂未解析到该视频播放源" }, 404);
      if (kv) ctx.waitUntil(kv.put(ck, JSON.stringify(detail), { expirationTtl: ITEM_TTL }).catch(() => {}));
      return json(detail, 200, 3600);
    } catch (e) {
      return json({ ok: false, error: "读取视频源失败，请稍后重试" }, 502);
    }
  }

  // ── 全量会议视频列表（自动定时同步） ──
  const listKey = "meet:list:v1";
  let cached = null;
  if (kv) cached = await kv.get(listKey, "json").catch(() => null);
  if (cached && Array.isArray(cached.items) && cached.items.length && !refresh && (Date.now() - (cached.ts || 0) < LIST_TTL * 1000)) {
    return json(cached, 200, 300);
  }

  try {
    const html = await fetchText(`${SRC_BASE}/guide`);
    const items = parseList(html);
    if (!items.length) throw new Error("empty list");
    const bj = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 16).replace("T", " ");
    const out = { ok: true, ts: Date.now(), updatedAt: bj, total: items.length, items };
    if (kv) ctx.waitUntil(kv.put(listKey, JSON.stringify(out), { expirationTtl: 7 * 86400 }).catch(() => {}));
    return json(out, 200, 300);
  } catch (e) {
    // 源站短暂抖动时优雅回落到最近一次 KV 缓存，永不白屏
    if (cached && Array.isArray(cached.items) && cached.items.length) {
      return json(Object.assign({ stale: true }, cached), 200, 60);
    }
    return json({ ok: false, items: [], error: "会议视频同步暂时超时，请稍后刷新" }, 502);
  }
}
