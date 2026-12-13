// 🎙️ 会议回放（音视频双源）全自动同步接口：
//   GET /api/meetings          → 自动同步 lgns.tech/meeting（每日最新会议音频+视频）与 lgns.tech/guide（精选视频），按日期倒序合并去重（KV 缓存 10 分钟；?refresh=1 强制即时同步）
//   GET /api/meetings?id=113   → 解析单条会议视频高清播放地址（Cloudflare Stream iframe / Bilibili iframe / MP4，KV 缓存 30 天）
//   GET /api/meetings?id=a-627 → 返回单条会议音频 MP3 播放地址
const SRC_BASE = "https://lgns.tech";
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const LIST_TTL = 600;        // 列表缓存 10 分钟，7×24 自动同步每日最新会议
const REFRESH_MIN_MS = 30000;// 强制刷新最小冷却 30 秒，防止重复刷爆 KV 与源站
const ITEM_TTL = 30 * 86400; // 单条视频播放地址缓存 30 天
const MAX_MEET_ITEMS = 240;  // 保留近约 3 个月每日会议 + 全量精选视频，兼顾全量与移动端秒开
const LIST_KEY = "meet:list:v2";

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

function encodeSafeMedia(u, allowHostsRe) {
  const raw = safeHttps(u);
  if (!raw || !raw.startsWith("https://")) return "";
  try {
    const p = new URL(raw);
    if (p.protocol !== "https:") return "";
    if (allowHostsRe && !allowHostsRe.test(p.hostname)) return "";
    return p.href;
  } catch (_) {
    return "";
  }
}

const TRUSTED_MEDIA_HOST = /^(?:video\.lgns\.tech|lgns\.tech|customer-[a-z0-9]+\.cloudflarestream\.com)$/i;

function parseGuideList(html) {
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
      thumb: encodeSafeMedia(imgM ? imgM[1] : ""),
      views: vM ? Number(vM[1]) || 0 : 0,
      kind: isBili ? "bili" : (r2M ? "mp4" : "stream"),
    };
    if (cfM) item.cfBase = `https://${cfM[1]}/${cfM[2]}`;
    if (r2M) {
      const vUrl = encodeSafeMedia(r2M[1], TRUSTED_MEDIA_HOST);
      if (vUrl) item.video = vUrl;
    }
    items.push(item);
  }
  return items;
}

// 线性切分解析 lgns.tech/meeting（~1MB HTML，零正则回溯，毫秒级完成）
function parseMeetingPage(html) {
  const items = [];
  const dayParts = html.split('<div class="day-section"');
  for (let i = 1; i < dayParts.length; i++) {
    const dayChunk = dayParts[i];
    const dM = dayChunk.match(/data-date="(\d{4}-\d{2}-\d{2})"/);
    const date = dM ? dM[1] : "";
    const cardParts = dayChunk.split('<div class="meeting-card');
    for (let j = 1; j < cardParts.length; j++) {
      if (items.length >= MAX_MEET_ITEMS) return items;
      const chunk = cardParts[j];
      const clickM = chunk.match(/handleCardClick\(\s*event\s*,\s*(\d+)\s*,\s*'([^']+)'\s*,\s*(\d+)\s*\)/);
      if (!clickM) continue;
      const cardId = clickM[1];
      const type = clickM[2];
      const videoDbId = clickM[3];
      const tM = chunk.match(/class="card-title"[^>]*>([\s\S]*?)<\/div>/);
      const title = unescHtml(tM ? tM[1].replace(/<[^>]+>/g, "") : "");
      if (!title) continue;
      const imgM = chunk.match(/<img[^>]*src="([^"]+)"/);
      const thumb = encodeSafeMedia(imgM ? imgM[1] : "");

      if (type === "audio") {
        const auM = chunk.match(/<audio[^>]*data-src="([^"]+)"/i) || chunk.match(/href="(https:\/\/video\.lgns\.tech\/[^"]+\.(?:mp3|m4a|wav|aac|ogg)(?:\?[^"]*)?)"/i);
        const audio = encodeSafeMedia(auM ? auM[1] : "", TRUSTED_MEDIA_HOST);
        if (!audio) continue;
        items.push({
          id: "a-" + cardId,
          title,
          date,
          thumb,
          kind: "audio",
          audio,
        });
      } else if (type === "video" && videoDbId && videoDbId !== "0") {
        items.push({
          id: String(videoDbId),
          title,
          date,
          thumb,
          kind: "stream",
        });
      }
    }
  }
  return items;
}

function mergeLists(meetItems, guideItems) {
  const guideMap = new Map();
  for (const g of guideItems) guideMap.set(String(g.id), g);
  const seen = new Set();
  const out = [];

  // 1. 以 /meeting 按日期倒序为主干（最新每日音频 + 近期视频置顶）
  for (const it of meetItems) {
    const id = String(it.id);
    if (seen.has(id)) continue;
    seen.add(id);
    if (it.kind !== "audio" && guideMap.has(id)) {
      const g = guideMap.get(id);
      out.push(Object.assign({}, g, it.date ? { date: it.date } : {}));
    } else {
      out.push(it);
    }
  }

  // 2. 追加 /guide 精选视频中尚未出现的所有历史视频与 B 站精选，保持 100% 完整
  for (const g of guideItems) {
    const id = String(g.id);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(g);
  }
  return out;
}

function parseDetail(html, id) {
  // 1. Cloudflare Stream (会议视频)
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
  // 2. Bilibili 嵌入（如局长 VE(3,3) 等精选）
  const biM = html.match(/(?:https?:)?\/\/player\.bilibili\.com\/player\.html\?[^"'\s<>]+/i);
  if (biM) {
    let u = safeHttps(biM[0].replace(/&amp;/g, "&"));
    if (!/high_quality=/.test(u)) u += "&high_quality=1";
    if (!/danmaku=/.test(u)) u += "&danmaku=0";
    return { ok: true, id, kind: "bili", iframe: u };
  }
  // 3. R2 直链 MP4
  const r2M = html.match(/https:\/\/video\.lgns\.tech\/[^"'\s<>]+\.mp4(?:\?[^"'\s<>]*)?/i);
  if (r2M) {
    const vUrl = encodeSafeMedia(r2M[0], TRUSTED_MEDIA_HOST);
    if (vUrl) return { ok: true, id, kind: "mp4", video: vUrl };
  }
  return null;
}

async function fetchText(url) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), 14000);
  try {
    const r = await fetch(url, { headers: { "user-agent": UA, accept: "text/html,*/*" }, signal: c.signal });
    if (!r.ok) throw new Error("upstream HTTP " + r.status);
    if (r.url) {
      const finalHost = new URL(r.url).hostname.toLowerCase();
      if (finalHost !== "lgns.tech" && finalHost !== "www.lgns.tech") throw new Error("unexpected redirect host");
    }
    return await r.text();
  } finally {
    clearTimeout(t);
  }
}

async function loadFreshList(kv, ctx, prevCached) {
  const [mRes, gRes] = await Promise.allSettled([
    fetchText(`${SRC_BASE}/meeting`),
    fetchText(`${SRC_BASE}/guide`),
  ]);
  let meetItems = mRes.status === "fulfilled" ? parseMeetingPage(mRes.value) : [];
  let guideItems = gRes.status === "fulfilled" ? parseGuideList(gRes.value) : [];
  const prevItems = prevCached && Array.isArray(prevCached.items) ? prevCached.items : [];
  let partial = false;
  if (!meetItems.length && prevItems.some((x) => x.kind === "audio")) {
    meetItems = prevItems.filter((x) => x.kind === "audio");
    partial = true;
  }
  if (!guideItems.length && prevItems.some((x) => x.kind !== "audio")) {
    guideItems = prevItems.filter((x) => x.kind !== "audio");
    partial = true;
  }
  const items = mergeLists(meetItems, guideItems);
  if (!items.length) throw new Error("empty list");

  let audioCount = 0, videoCount = 0;
  for (const it of items) {
    if (it.kind === "audio") audioCount++;
    else videoCount++;
  }
  const bj = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 16).replace("T", " ");
  const out = { ok: true, ts: Date.now(), updatedAt: bj, total: items.length, audioCount, videoCount, items };
  if (partial) out.partial = true;
  if (kv && !partial) ctx.waitUntil(kv.put(LIST_KEY, JSON.stringify(out), { expirationTtl: 7 * 86400 }).catch(() => {}));
  return out;
}

export async function onRequestGet(ctx) {
  const u = new URL(ctx.request.url);
  const kv = ctx.env && ctx.env.TEAM_KV;
  const id = (u.searchParams.get("id") || "").trim();
  const refresh = u.searchParams.get("refresh") === "1";

  // ── 单条音频直链查询（兼容深链 /api/meetings?id=a-627） ──
  if (id && /^a-\d{1,8}$/.test(id)) {
    let listObj = kv ? await kv.get(LIST_KEY, "json").catch(() => null) : null;
    let hit = listObj && Array.isArray(listObj.items) ? listObj.items.find((x) => x.id === id) : null;
    const staleForMiss = !listObj || (Date.now() - (listObj.ts || 0) >= LIST_TTL * 1000);
    if (!hit && staleForMiss) {
      try {
        listObj = await loadFreshList(kv, ctx, listObj);
        hit = listObj.items.find((x) => x.id === id) || null;
      } catch (_) {}
    }
    if (!hit || !hit.audio) return json({ ok: false, error: "暂未找到该条会议音频" }, 404);
    return json({ ok: true, id: hit.id, kind: "audio", audio: hit.audio, thumb: hit.thumb || "", title: hit.title || "", date: hit.date || "" }, 200, 3600);
  }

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

  // ── 全量会议回放列表（音视频双源自动定时同步） ──
  let cached = null;
  if (kv) cached = await kv.get(LIST_KEY, "json").catch(() => null);
  const ageMs = cached ? (Date.now() - (cached.ts || 0)) : Infinity;
  if (cached && Array.isArray(cached.items) && cached.items.length && ((!refresh && ageMs < LIST_TTL * 1000) || (refresh && ageMs < REFRESH_MIN_MS))) {
    return json(cached, 200, refresh ? 30 : 300);
  }

  try {
    const out = await loadFreshList(kv, ctx, cached);
    return json(out, 200, 300);
  } catch (e) {
    // 源站短暂抖动时优雅回落到最近一次 KV 缓存，永不白屏
    if (cached && Array.isArray(cached.items) && cached.items.length) {
      return json(Object.assign({ stale: true }, cached), 200, 60);
    }
    return json({ ok: false, items: [], error: "会议回放同步暂时超时，请稍后刷新" }, 502);
  }
}
