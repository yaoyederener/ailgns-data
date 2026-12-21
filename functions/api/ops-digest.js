// 📊 全后台每日运营汇总接口（/api/ops-digest · 只读）
// 供云端定时任务（5.222.0.5 ailgns-growth-os）通过 RSA-SHA256 签名拉取全站所有后台报表，
// 每日一次汇总推送至内部运营电报群（严禁暴露任何私钥、API Key、客户 PII 或服务器内网信息）。
// 聚合数据源（全部来自 TEAM_KV 预计算缓存，0 额外 RPC，毫秒级响应）：
//   1) ptn:res2（合伙人真实净留存营收 + 13 大项目动态排行榜 + LP 拼车 541 + 工单 + 斗地主 + 风控预警）
//   2) adm:res（全站 UV/PV/峰值/装机 + OTC 挂单成交 + 产品热度 Top + 推广渠道 ?from= Top + 金库钱包余额）
//   3) swap:idx:v1（多链聚合闪兑 + 美股闪兑 + OTC 一键扫单近 24h 成交额与手续费）
//   4) private:growth-hub:v2:*（三站 SEO/AEO/GEO + AI 引用率 SOV + Mac Mini 视频工厂 + 6 大模型 AI 自主造产品实验）
//   5) cl:log / dbx:qa（近 24h AI 客服提问量与高频客户痛点）
//   6) private:ai-report:v1（AI 爬虫抓取快照）

const GROWTH_HUB_PUBLIC =
  "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA7Tb2RGh5FxLsRqgrO49nUH38O656O/iT+fvg50+fZ4pNRKDpJVPsn+hAuf1z31IeE5xqhJJsAri/tH/s3SS/AaFg+JL6s8EoG0M6RuVBdd+8yzjwMfdS+VHO5JqPYAgkceXJS3JP1eujeGhWr2uFzxH3BWgrekDDAWE5A8pNoPkSwAFKrJbAYNk7CAzS6tVo+kdUujjGLeDGk+Q8C4bSeY7RsaWgwUsMRcLNKSVntcHr72d8GFYDuVsNlexiw5rVahO4ON58G9M5IQRVrOz3IQbC60q3XUtgMZTNzL/n5qtp00fMh4h4PDXFND72B9mudOb44eb0qa8rwB2IfX90/QIDAQAB";

const GROWTH_SECTIONS = [
  "sites",
  "seo",
  "keywordRadar",
  "aiSov",
  "indexHealth",
  "agentOps",
  "videoFactory",
  "aiLab",
];
const GROWTH_SLOT_PREFIX = "private:growth-hub:v2:";
const LAB_TREASURY = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6";

const TK = ["dai", "usdt", "ail", "lgns", "glgns"];
const MK = { dai: "mDai", ail: "mAil", lgns: "mLgns" };
const AGO = [
  ["coins_anubis"],
  ["coins_base"],
  ["coins_bsc"],
  ["coins_ethereum", "coins_eth"],
  ["coins_arbitrum", "coins_arb"],
  ["coins_polygon", "coins_pol"],
];
const CK = ["otc", "cnh", "lpm", "agg", "stocks", "nm", "loan", "mem", "ddz", "arc", "card", "gale", "pix", "oth"];
const CN = {
  otc: "OTC 手续费",
  cnh: "合规出金(1.7%)",
  lpm: "LP 拼车(541)",
  agg: "聚合闪兑",
  stocks: "美股闪兑",
  nm: "域名",
  loan: "借贷",
  mem: "会员",
  ddz: "斗地主",
  arc: "乐园币",
  card: "麻将/掼蛋房卡",
  gale: "秒到跨链",
  pix: "像素墙",
  oth: "其它直转",
};
const PROD_N = {
  otc: "OTC·AiLGNS",
  cnh: "合规出金(人民币)",
  otclgns: "OTC·LGNS",
  otcglgns: "OTC·gLGNS",
  otcplgns: "OTC·Polygon",
  otcnft: "NFT 市场",
  otcswap: "OTC 闪兑",
  lpmatch: "LP 拼车",
  earn: "流动性助手",
  stocks: "美股/聚合闪兑",
  names: "域名",
  oracle: "每日预言家",
  lend: "借贷",
  member: "VIP 会员",
  rank: "荣耀榜",
  feedback: "工单反馈",
  trades: "成交查询",
  wallet: "钱包快查",
  team: "团队查询",
  flows: "资金流向",
  app: "App 下载",
  airdrop: "免费空投",
  videos: "视频教程",
  ddz: "斗地主",
  turbine: "一键涡轮",
  perp: "永续合约",
  scan: "中文账本",
};

const enc = new TextEncoder();
const b64 = (s) => Uint8Array.from(atob(s), (x) => x.charCodeAt(0));
const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
const r4 = (x) => Math.round((Number(x) || 0) * 1e4) / 1e4;
const bjDay = (ms) => new Date((ms || Date.now()) + 8 * 3600e3).toISOString().slice(0, 10);
const bjStamp = (ms) => new Date((ms || Date.now()) + 8 * 3600e3).toISOString().replace("T", " ").slice(0, 19);
const asArr = (v) => (Array.isArray(v) ? v : []);
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
// 按 Unicode 码点安全截断，杜绝截断 4 字节 emoji 产生孤立 UTF-16 代理项导致下游 UTF-8 编码崩溃
const cut = (s, n) => Array.from(String(s == null ? "" : s).replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "")).slice(0, n).join("");
const finNum = (v) => (typeof v === "number" && Number.isFinite(v) ? v : (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null));

const reply = (status, data) =>
  Response.json(data || { error: status }, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "CDN-Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
      "X-Content-Type-Options": "nosniff",
    },
  });

async function readBodyBytes(request, limit) {
  if (!request.body) throw new Error("empty");
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    total += part.value.length;
    if (total > limit) {
      await reader.cancel();
      throw new Error("oversize");
    }
    chunks.push(part.value);
  }
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

async function digest(s) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s)));
}

async function eqSecret(key, expected) {
  if (!expected || !key || typeof key !== "string") return false;
  const a = await digest(key);
  const b = await digest(expected);
  let v = 0;
  for (let i = 0; i < a.length; i++) v |= a[i] ^ b[i];
  return v === 0;
}

async function verifyGrowthSig(bytes, sig) {
  if (!sig || !/^[A-Za-z0-9+/=]{300,600}$/.test(sig)) return false;
  const alg = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
  try {
    const key = await crypto.subtle.importKey("spki", b64(GROWTH_HUB_PUBLIC), alg, false, ["verify"]);
    return await crypto.subtle.verify(alg, key, b64(sig), bytes);
  } catch (_) {
    return false;
  }
}

// 严格复刻 partner.js 14 大项目真实净留存营收计算口径（含 CNH 合规出金 1.7% 净费、LP 拼车 541 平台 10%）
function computeRowParts(r) {
  if (!r || !r.fl || !r.src) return null;
  const f = r.fl || {};
  const x = r.src || {};
  const rv = r.rev || {};
  const g = (k) => f[k] || {};
  const z = () => ({ dai: 0, usdt: 0, ail: 0, lgns: 0, glgns: 0 });
  const P = {
    otc: z(), cnh: z(), lpm: z(), agg: z(), stocks: z(), nm: z(), loan: z(), mem: z(),
    ddz: z(), arc: z(), card: z(), gale: z(), pix: z(), oth: z(), pool: z(), nmIn: z(), all: z(),
    cnt: {},
    payersN: Number(rv.payersN) || Math.max(Number(r.takersN) || 0, Number(r.nmPayersN) || 0, Number(x.memU) || 0),
    lpmEntries: 0,
  };

  const ag = rv.agg;
  const ab = (ag && ag.by) || {};
  const stBox = ab.stocks_anubis;
  const stUsd = (stBox && Number(stBox.usd)) || 0;
  const stN = (stBox && Number(stBox.n)) || 0;
  let coinsUsd = 0;
  let coinsN = 0;
  for (const aliases of AGO) {
    const bx = aliases.map((ck) => ab[ck]).find((x) => x && (Number(x.n) > 0 || Number(x.usd) > 0));
    if (bx) {
      coinsUsd += Number(bx.usd) || 0;
      coinsN += Number(bx.n) || 0;
    }
  }
  if (rv.aggFallback && Number(rv.aggFallback.usd) > 0) {
    coinsUsd += Number(rv.aggFallback.usd) || 0;
    coinsN += Number(rv.aggFallback.n) || 0;
  }
  P.stocks.dai = stUsd;
  P.agg.dai = coinsUsd;

  const ar = rv.arc;
  const ca = rv.card;
  const ga = rv.gale;
  if (ar && Number(ar.n) >= (Number(x.arcN) || 0)) {
    P.arc.dai = Number(ar.dai) || 0;
    P.cnt.arc = Number(ar.n) || 0;
  } else if (x.arcN) {
    P.arc.dai = Number(x.arcDai) || 0;
    P.arc.ail = Number(x.arcAil) || 0;
    P.arc.lgns = Number(x.arcLgns) || 0;
    P.cnt.arc = Number(x.arcN) || 0;
  }
  if (ca && Number(ca.n) >= (Number(x.cardN) || 0)) {
    P.card.dai = Number(ca.dai) || 0;
    P.card.ail = Number(ca.ail) || 0;
    P.card.lgns = Number(ca.lgns) || 0;
    P.cnt.card = Number(ca.n) || 0;
  } else if (x.cardN) {
    P.card.dai = Number(x.cardDai) || 0;
    P.card.ail = Number(x.cardAil) || 0;
    P.card.lgns = Number(x.cardLgns) || 0;
    P.cnt.card = Number(x.cardN) || 0;
  }
  if (ga && Number(ga.n) >= (Number(x.galeN) || 0)) {
    P.gale.dai = Number(ga.dai) || 0;
    P.gale.usdt = Number(ga.usdt) || 0;
    P.cnt.gale = Number(ga.n) || 0;
  } else if (x.galeN) {
    P.gale.dai = Number(x.galeDai) || 0;
    P.cnt.gale = Number(x.galeN) || 0;
  }

  if (rv.lpm && ((Number(rv.lpm.ail) || 0) > 0 || (Number(rv.lpm.n) || 0) > 0)) {
    P.lpm.ail = Number(rv.lpm.ail) || 0;
    P.cnt.lpm = Number(rv.lpm.n) || 0;
    P.lpmEntries = Number(rv.lpm.entries) || 0;
  }
  if (rv.cnh && ((Number(rv.cnh.feeUsd) || 0) > 0 || (Number(rv.cnh.n) || 0) > 0)) {
    P.cnh.dai = Number(rv.cnh.feeUsd) || 0;
    P.cnt.cnh = Number(rv.cnh.n) || 0;
  }

  P.cnt.otc = Number(g("otc").n) || Number(r.fills) || 0;
  P.cnt.agg = coinsN;
  P.cnt.stocks = stN;
  P.cnt.loan = Number(g("loan").n) || 0;
  P.cnt.ddz = Number(g("ddz").n) || 0;
  P.cnt.nm = Number(r.nmN) || Number(g("nm").n) || 0;
  P.cnt.mem = Number(x.memN) || 0;
  const pixG = f.pix || f.oth || {};
  P.cnt.pix = Number(pixG.n) || 0;
  P.cnt.oth = Number(x.n) || 0;

  for (const t of TK) {
    P.otc[t] = Number(g("otc")[t]) || 0;
    P.loan[t] = Number(g("loan")[t]) || 0;
    P.ddz[t] = Number(g("ddz")[t]) || 0;
    P.pool[t] = Number(g("pool")[t]) || 0;
    P.nmIn[t] = Number(g("nm")[t]) || 0;
    P.nm[t] = P.nmIn[t] - P.pool[t];
    P.mem[t] = (MK[t] && Number(x[MK[t]])) || 0;
    P.pix[t] = Number(pixG[t]) || 0;
    P.oth[t] = Number(x[t]) || 0;
    P.all[t] =
      P.otc[t] + P.cnh[t] + P.lpm[t] + P.agg[t] + P.stocks[t] + P.loan[t] + P.ddz[t] +
      P.nm[t] + P.mem[t] + P.arc[t] + P.card[t] + P.gale[t] + P.pix[t] + P.oth[t];
  }
  return P;
}

function rowRevenueUsd(r, pxNow) {
  const P = computeRowParts(r);
  if (!P) return null;
  const rp = (r && r.px) || {};
  const px = {
    ail: Number(rp.ail) || Number(pxNow.ail) || 0,
    lgns: Number(rp.lgns) || Number(pxNow.lgns) || 0,
    glgns: Number(rp.glgns) || Number(pxNow.glgns) || 0,
  };
  const conv = (o) =>
    (Number(o.dai) || 0) +
    (Number(o.usdt) || 0) +
    (Number(o.ail) || 0) * px.ail +
    (Number(o.lgns) || 0) * px.lgns +
    (Number(o.glgns) || 0) * px.glgns;

  const byProject = {};
  const ranking = [];
  const totalUsd = r2(conv(P.all));
  for (const k of CK) {
    const usd = r2(conv(P[k]));
    const cnt = Number(P.cnt[k]) || 0;
    byProject[k] = { key: k, name: CN[k], usd, cnt };
    if (usd > 0.009 || cnt > 0) {
      ranking.push({
        key: k,
        name: CN[k],
        usd,
        cnt,
        sharePct: totalUsd > 0 ? Math.round((usd / totalUsd) * 1000) / 10 : 0,
      });
    }
  }
  ranking.sort((a, b) => b.usd - a.usd || b.cnt - a.cnt);
  return {
    day: r.day,
    totalUsd,
    payersN: P.payersN,
    lpmEntries: P.lpmEntries,
    lpmRounds: Number(P.cnt.lpm) || 0,
    ranking,
    byProject,
  };
}

function summarizeSwapDay(swapIdx, targetDay) {
  let aggN = 0, aggVol = 0, aggFee = 0, otcN = 0, otcVol = 0, otcFee = 0;
  const dayOf = (rec) => {
    if (typeof rec.day === "string" && rec.day) return rec.day;
    const ms = normalizeTsMs(rec.t);
    return ms > 0 ? bjDay(ms) : "";
  };
  if (isObj(swapIdx)) {
    for (const rec of Object.values(swapIdx.agg || {})) {
      if (!isObj(rec)) continue;
      if (dayOf(rec) !== targetDay) continue;
      aggN++;
      aggVol += Number(rec.volUsd) || 0;
      aggFee += Number(rec.feeUsd) || 0;
    }
    for (const rec of Object.values(swapIdx.otc || {})) {
      if (!isObj(rec)) continue;
      if (dayOf(rec) !== targetDay) continue;
      otcN++;
      otcVol += Number(rec.volUsd) || 0;
      otcFee += Number(rec.feeUsd) || 0;
    }
  }
  return {
    day: targetDay,
    aggN,
    aggVolUsd: r2(aggVol),
    aggFeeUsd: r2(aggFee),
    otcN,
    otcVolUsd: r2(otcVol),
    otcFeeUsd: r2(otcFee),
  };
}

function normalizeTsMs(raw) {
  const t = Number(raw || 0);
  if (!Number.isFinite(t) || t <= 0) return 0;
  const ms = t < 1e12 ? t * 1000 : t;
  // Valid JS Date range guard so bjDay(ms) can never throw RangeError on out-of-range timestamps
  if (ms < 946684800000 || ms > 4102444800000) return 0;
  return ms;
}

function summarizeChatTopics(chatRaw, dbxQaRaw, cutoffMs, nowMs) {
  const qMap = new Map();
  let total24h = 0;
  let human24h = 0;
  const maxAllowedMs = (nowMs || Date.now()) + 60000;
  const inWindow = (t) => t > 0 && t >= cutoffMs && t <= maxAllowedMs;
  const scrub = (raw) =>
    cut(
      String(raw || "")
        .trim()
        .replace(/\s+/g, " ")
        .replace(/0x[0-9a-fA-F]{12,}/g, "[钱包]")
        .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "[邮箱]")
        .replace(/\b\d{10,22}\b/g, "[脱敏号]"),
      36
    );
  for (const c of asArr(chatRaw)) {
    if (!isObj(c)) continue;
    const t = normalizeTsMs(c.t || c.ts);
    if (!inWindow(t)) continue;
    total24h++;
    if (c.human || c.handoff) human24h++;
    const txt = scrub(c.q || c.msg || c.text);
    if (Array.from(txt).length >= 3) qMap.set(txt, (qMap.get(txt) || 0) + 1);
  }
  for (const c of asArr(dbxQaRaw)) {
    if (!isObj(c)) continue;
    const t = normalizeTsMs(c.t || c.ts);
    if (!inWindow(t)) continue;
    total24h++;
    const txt = scrub(c.q || c.text);
    if (Array.from(txt).length >= 3) qMap.set(txt, (qMap.get(txt) || 0) + 1);
  }
  const topQuestions = [...qMap.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([q, cnt]) => ({ q, cnt }));
  return { total24h, human24h, topQuestions };
}

function extractTreasurySnapshot(admRes, ptnRes) {
  const wallets = asArr(admRes && admRes.wallets);
  const hit = wallets.find((w) => w && String(w.a || "").toLowerCase() === LAB_TREASURY) || null;
  const ptnSrc = (ptnRes && ptnRes.bal && ptnRes.bal.src) || {};
  const pick = (primary, fallback) => {
    const a = finNum(primary);
    if (a !== null) return a;
    const b = finNum(fallback);
    return b !== null ? b : 0;
  };
  return {
    address: LAB_TREASURY,
    dai: r2(pick(hit && hit.dai, ptnSrc.dai)),
    gasDai: r2(pick(hit && hit.gas, 0)),
    ailgns: r4(pick(hit && hit.ail, ptnSrc.ail)),
    lgns: r2(pick(hit && hit.lgns, ptnSrc.lgns)),
    cnhPendingDai: r2(pick(ptnRes && ptnRes.split && ptnRes.split.cnhPendingDai, 0)),
    poolValueUsd: r2(pick(ptnRes && ptnRes.pool && ptnRes.pool.value, 0)),
    ailPrice: r4(pick(ptnRes && ptnRes.price, ptnRes && ptnRes.pxNow && ptnRes.pxNow.ail)),
  };
}

export async function onRequest({ request, env }) {
  if (request.method !== "POST") return reply(405);
  const u = new URL(request.url);
  if (!["ailgns.dev", "ailgnsotc.com"].includes(u.hostname) || u.search) return reply(403);
  if ((request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase() !== "application/json") return reply(415);

  const growthSig = request.headers.get("x-growth-signature");
  const origin = request.headers.get("origin");
  let bytes;
  let body;
  try {
    bytes = await readBodyBytes(request, 8192);
    body = JSON.parse(new TextDecoder().decode(bytes));
  } catch (_) {
    return reply(400);
  }
  if (!isObj(body)) return reply(400);

  if (growthSig) {
    const okSig = await verifyGrowthSig(bytes, growthSig);
    if (!okSig) return reply(403);
    const tsMs = Number(body.ts || 0);
    if (!Number.isFinite(tsMs) || Math.abs(Date.now() - tsMs) > 300000) {
      return reply(403, { error: "timestamp out of 300s window" });
    }
  } else {
    if (origin !== "https://ailgns.dev") return reply(403);
    const keyOk = (await eqSecret(body.key, env.FEEDBACK_KEY)) || (await eqSecret(body.key, env.BACKUP_KEY));
    if (!keyOk) return reply(403);
  }

  const kv = env.TEAM_KV;
  if (!kv) return reply(503);

  try {
    const nowMs = Date.now();
    const today = bjDay(nowMs);
    const yest = bjDay(nowMs - 86400e3);
    const yest2 = bjDay(nowMs - 2 * 86400e3);

    // 关键经营/营收缓存（ptn:res2 与 adm:res）读取失败必须 fail-closed 返回 503，绝不伪造 $0.00 日报
    const [ptnRes, admRes] = await Promise.all([
      kv.get("ptn:res2", "json"),
      kv.get("adm:res", "json"),
    ]);
    if (!isObj(ptnRes) || !Array.isArray(ptnRes.rows) || !isObj(admRes) || !Array.isArray(admRes.rows)) {
      return reply(503, { error: "critical KV caches unavailable or missing rows (ptn:res2 / adm:res)" });
    }

    const kvErrors = [];
    const optGet = (k, label) =>
      kv.get(k, "json").catch((err) => {
        kvErrors.push(`${label}: ${cut(err && err.message ? err.message : err, 40)}`);
        return null;
      });

    const [swapIdx, chatRaw, dbxQaRaw, snapRaw, ...hubVals] = await Promise.all([
      optGet("swap:idx:v1", "swap"),
      optGet("cl:log", "chat"),
      optGet("dbx:qa", "dbx"),
      optGet("private:ai-report:v1", "snap"),
      ...GROWTH_SECTIONS.map((sec) => optGet(GROWTH_SLOT_PREFIX + sec, sec)),
    ]);
    if (!isObj(swapIdx) && !kvErrors.some((w) => w.startsWith("swap:"))) {
      kvErrors.push("swap: cache missing");
    }

    const hub = {};
    GROWTH_SECTIONS.forEach((sec, i) => {
      hub[sec] = isObj(hubVals[i]) ? hubVals[i] : null;
    });

    // 1. 营收总览 + 13 项目排行榜（昨日全天 / 前日对比 / 今日实时 / 近 7 日按北京时间日期集合去重汇总）
    const pxNow = (ptnRes && ptnRes.pxNow) || { ail: (ptnRes && ptnRes.price) || 0, lgns: 0, glgns: 0 };
    const ptnRows = asArr(ptnRes && ptnRes.rows);
    const rowByDay = new Map();
    for (const r of ptnRows) {
      if (r && typeof r.day === "string" && !rowByDay.has(r.day)) rowByDay.set(r.day, r);
    }
    const revYest = rowRevenueUsd(rowByDay.get(yest), pxNow);
    const revYest2 = rowRevenueUsd(rowByDay.get(yest2), pxNow);
    const revToday = rowRevenueUsd(rowByDay.get(today), pxNow);

    // 精确按最近 7 个北京日历日（今日往前推 6 天）去重累加全部 13 项目（含负净额），再排序展示
    const d7Map = {};
    let d7TotalRaw = 0;
    let d7PayersSum = 0;
    let d7DaysCount = 0;
    for (let i = 0; i < 7; i++) {
      const dKey = bjDay(nowMs - i * 86400e3);
      const rv = rowRevenueUsd(rowByDay.get(dKey), pxNow);
      if (!rv) continue;
      d7DaysCount++;
      d7TotalRaw += rv.totalUsd;
      d7PayersSum += rv.payersN || 0;
      for (const item of Object.values(rv.byProject || {})) {
        const cur = d7Map[item.key] || (d7Map[item.key] = { key: item.key, name: item.name, usdRaw: 0, cnt: 0 });
        cur.usdRaw += item.usd;
        cur.cnt += item.cnt;
      }
    }
    const d7TotalUsd = r2(d7TotalRaw);
    const d7Ranking = Object.values(d7Map)
      .map((x) => ({
        key: x.key,
        name: x.name,
        usd: r2(x.usdRaw),
        cnt: x.cnt,
        sharePct: d7TotalUsd > 0 ? Math.round((r2(x.usdRaw) / d7TotalUsd) * 1000) / 10 : 0,
      }))
      .filter((x) => Math.abs(x.usd) > 0.009 || x.cnt > 0)
      .sort((a, b) => b.usd - a.usd || b.cnt - a.cnt);

    const yestDodPct =
      revYest && revYest2 && revYest2.totalUsd > 0
        ? Math.round(((revYest.totalUsd - revYest2.totalUsd) / revYest2.totalUsd) * 1000) / 10
        : null;

    // 2. 全站流量、OTC 成交、产品热度 & 推广渠道归因（昨日 + 今日）
    const admRows = asArr(admRes && admRes.rows);
    const admByDay = new Map();
    for (const r of admRows) {
      if (r && r.day) admByDay.set(r.day, r);
    }
    const packTraffic = (d) => {
      const r = admByDay.get(d);
      if (!r) return null;
      const topProds = Object.entries(r.prod || {})
        .filter(([, v]) => Number(v) > 0)
        .sort((a, b) => Number(b[1]) - Number(a[1]))
        .slice(0, 6)
        .map(([k, v]) => ({ key: k, name: PROD_N[k] || k, users: Number(v) }));
      const topRefs = Object.entries(r.ref || {})
        .filter(([, v]) => Number(v) > 0)
        .sort((a, b) => Number(b[1]) - Number(a[1]))
        .slice(0, 8)
        .map(([k, v]) => ({ from: k, users: Number(v) }));
      return {
        day: d,
        uv: Number(r.v1) || 0,
        pv: Number(r.v) || 0,
        peak5m: Number(r.pk) || 0,
        peakAt: r.pkAt || "",
        installs: Number(r.an) || 0,
        orders: Number(r.orders) || 0,
        fills: Number(r.fills) || 0,
        fillDai: r2(r.fillDai || 0),
        feeDai: r2(r.fee || 0),
        nmN: Number(r.nmN) || 0,
        nmDai: r2(r.nmDai || 0),
        topProds,
        topRefs,
      };
    };

    const trafficYest = packTraffic(yest);
    const trafficToday = packTraffic(today);

    // 3. 闪兑昨日 & 今日深度汇总
    const swapYest = summarizeSwapDay(swapIdx, yest);
    const swapToday = summarizeSwapDay(swapIdx, today);

    // 4. 客服工单、斗地主在线、风险预警
    const tk = (ptnRes && ptnRes.tk) || {};
    const risks = asArr(ptnRes && ptnRes.risks)
      .slice(0, 8)
      .map((x) => ({
        lv: cut((x && (x.level || x.lv)) || "info", 16),
        title: cut((x && (x.title || x.t || x.msg)) || "", 120),
      }))
      .filter((x) => x.title);

    // 5. 视频工厂 & 6 大模型 AI 自主实验室
    const vf = hub.videoFactory || {};
    const vfBatches = asArr(vf.batches);
    const latestVf = vfBatches[0] || {};
    const vfRefYest = Object.entries((admByDay.get(yest) && admByDay.get(yest).ref) || {})
      .filter(([k]) => String(k).startsWith("vf_"))
      .reduce((s, [, v]) => s + (Number(v) || 0), 0);
    const vfRefToday = Object.entries((admByDay.get(today) && admByDay.get(today).ref) || {})
      .filter(([k]) => String(k).startsWith("vf_"))
      .reduce((s, [, v]) => s + (Number(v) || 0), 0);

    const lab = hub.aiLab || {};
    const labRefYest = Object.entries((admByDay.get(yest) && admByDay.get(yest).ref) || {})
      .filter(([k]) => /^(ap_|wk_)/.test(String(k)))
      .reduce((s, [, v]) => s + (Number(v) || 0), 0);
    const labRefToday = Object.entries((admByDay.get(today) && admByDay.get(today).ref) || {})
      .filter(([k]) => /^(ap_|wk_)/.test(String(k)))
      .reduce((s, [, v]) => s + (Number(v) || 0), 0);

    // 6. SEO / AEO / GEO 三站指挥中心汇总
    const seoBySite = (hub.seo && hub.seo.bySite) || {};
    const sitesHub = hub.sites || {};
    const sov = hub.aiSov || {};
    const krSum = (hub.keywordRadar && hub.keywordRadar.summary) || {};
    const agentOps = hub.agentOps || {};
    const snapRows = asArr(snapRaw && snapRaw.rows);
    const yestBotHits = snapRows
      .filter((r) => Array.isArray(r) && r[0] === yest)
      .reduce((s, r) => s + (Number(r[5]) || 0), 0);

    // 7. AI 客服近 24h 痛点（严格上下界 [now-24h, now+60s]）
    const chat24h = summarizeChatTopics(chatRaw, dbxQaRaw, nowMs - 86400e3, nowMs);

    return reply(200, {
      generatedAt: bjStamp(nowMs),
      today,
      yesterday: yest,
      partialReadWarnings: kvErrors,
      treasury: extractTreasurySnapshot(admRes, ptnRes),
      revenue: {
        yesterday: revYest,
        today: revToday,
        yestDodPct,
        d7TotalUsd,
        d7DaysCount,
        d7PayersSum,
        d7Ranking: d7Ranking.slice(0, 8),
        lpmTotal: (ptnRes && ptnRes.lpmTotal) || null,
        flLag: ptnRes ? ptnRes.flLag : null,
      },
      traffic: {
        yesterday: trafficYest,
        today: trafficToday,
        totals: (admRes && admRes.totals) || null,
      },
      swaps: {
        yesterday: swapYest,
        today: swapToday,
      },
      ops: {
        tickets: {
          today: Number(tk.today) || 0,
          yest: Number(tk.yest) || 0,
          open: Number(tk.open) || 0,
          oldestH: Number(tk.oldestH) || 0,
          avgH: Number(tk.avgH) || 0,
        },
        ddzLive: (ptnRes && ptnRes.ddzLive) || null,
        risks,
        chat24h,
      },
      videoFactory: {
        connected: !!vf.updatedAt || vfBatches.length > 0,
        updatedAt: vf.updatedAt || "",
        latestBatchId: latestVf.batchId || "",
        videosProduced: Number(latestVf.videosProduced || vf.totalVideos || 0),
        postsPublished: Number(latestVf.postsPublished || vf.totalPosts || 0),
        cleanedMb: Number(latestVf.cleanedMb || 0),
        refUsersYest: vfRefYest,
        refUsersToday: vfRefToday,
      },
      aiLab: {
        connected: !!lab.updatedAt,
        updatedAt: lab.updatedAt || "",
        modelsOk: Number(lab.modelsOk || 0),
        modelsTotal: Number(lab.modelsTotal || 0),
        shippedCount: asArr(lab.shippedProducts).length,
        shippedNames: asArr(lab.shippedProducts)
          .slice(0, 6)
          .map((p) => `${p.name || p.slug} (${p.site || ""})`),
        refUsersYest: labRefYest,
        refUsersToday: labRefToday,
        consensus: cut(lab.consensusDirection || "", 180),
        topVerdicts: asArr(lab.verdicts)
          .slice(0, 6)
          .map((v) => ({
            label: cut(v.label || v.agent || "", 48),
            score: Number(v.score || 0),
            pivot: cut(v.pivot || "", 90),
          })),
      },
      growthSeo: {
        gscConnected: !!(hub.seo && hub.seo.gscConnected),
        bingConnected: !!(hub.seo && hub.seo.bingConnected),
        aiSovPct: Number(sov.overallSovPct || 0),
        trackedKeywords: Number(krSum.totalTracked || 0),
        blueOceanKeywords: Number(krSum.uncoveredPotentialCount || 0),
        yestBotHits,
        recentActionsCount: asArr(agentOps.recentActions).length,
        sites: {
          ailgns: {
            gscClicks: Number((seoBySite.ailgns && seoBySite.ailgns.clicks) || 0),
            gscImpr: Number((seoBySite.ailgns && seoBySite.ailgns.impressions) || 0),
            indexed: Number((seoBySite.ailgns && seoBySite.ailgns.indexedPages) || 0),
          },
          anubispulse: {
            gscClicks: Number((seoBySite.anubispulse && seoBySite.anubispulse.clicks) || 0),
            gscImpr: Number((seoBySite.anubispulse && seoBySite.anubispulse.impressions) || 0),
            indexed: Number((seoBySite.anubispulse && seoBySite.anubispulse.indexedPages) || 0),
            liveSessions: Number((sitesHub.anubispulse && sitesHub.anubispulse.sessions) || 0),
          },
          lgnswiki: {
            gscClicks: Number((seoBySite.lgnswiki && seoBySite.lgnswiki.clicks) || 0),
            gscImpr: Number((seoBySite.lgnswiki && seoBySite.lgnswiki.impressions) || 0),
            indexed: Number((seoBySite.lgnswiki && seoBySite.lgnswiki.indexedPages) || 0),
            liveSessions: Number((sitesHub.lgnswiki && sitesHub.lgnswiki.sessions) || 0),
          },
        },
      },
    });
  } catch (e) {
    return reply(503, { error: "ops-digest build error: " + String((e && e.message) || e).slice(0, 120) });
  }
}
