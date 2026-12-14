// 🚀 流量推广 · 全网霸屏增长方案中心 & 每日 AI 自进化 API（/api/growth-plan）
// 读：PARTNER_KEY / FEEDBACK_KEY / BACKUP_KEY；写与触发 AI 进化：仅限站长口令（FEEDBACK_KEY / BACKUP_KEY）
// 存储采用五槽正交隔离（engines / northstar / tasks / campaigns / logs），严格区分 KV 读取异常(503)与键不存在(null)，
// 写后直接回传已提交槽位（零写后回读误报 503 或陈旧读），toggle_task 幂等显式传参，delete_campaign 严格按唯一 ID 删除

const SLOT_ENGINES = "growth:plan:engines:v1";
const SLOT_NORTHSTAR = "growth:plan:northstar:v1";
const SLOT_TASKS = "growth:plan:tasks:v1";
const SLOT_CAMPAIGNS = "growth:plan:campaigns:v1";
const SLOT_LOGS = "growth:plan:logs:v1";
const LEGACY_SLOT = "growth:plan:v1";
const LOCK_KEY = "growth:evolve:lock:v1";
const GROWTH_SLOT_PREFIX = "private:growth-hub:v2:";
const enc = new TextEncoder();

const reply = (status, data) => Response.json(data || { error: status }, {
  status,
  headers: {
    "Cache-Control": "private, no-store",
    "CDN-Cache-Control": "no-store",
    "X-Robots-Tag": "noindex, nofollow",
    "X-Content-Type-Options": "nosniff",
  },
});

const bjNow = () => new Date(Date.now() + 8 * 3600e3);
const bjDay = () => bjNow().toISOString().slice(0, 10);
const bjStamp = () => bjNow().toISOString().replace("T", " ").slice(0, 19);

async function sha256(s) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(String(s || ""))));
}
async function eqSecret(key, expected) {
  if (!expected || !key || typeof key !== "string") return false;
  const a = await sha256(key), b = await sha256(expected);
  let v = 0;
  for (let i = 0; i < a.length; i++) v |= a[i] ^ b[i];
  return v === 0;
}
async function canRead(key, env) {
  if (!key) return false;
  if (await eqSecret(key, env.FEEDBACK_KEY)) return true;
  if (await eqSecret(key, env.BACKUP_KEY)) return true;
  if (await eqSecret(key, env.PARTNER_KEY)) return true;
  return false;
}
async function canWrite(key, env) {
  if (!key) return false;
  if (await eqSecret(key, env.FEEDBACK_KEY)) return true;
  if (await eqSecret(key, env.BACKUP_KEY)) return true;
  return false;
}
function extractKey(req, body) {
  const hdr = req.headers.get("x-admin-key") || "";
  if (hdr) return hdr.trim();
  const auth = req.headers.get("authorization") || "";
  if (/^Bearer\s+/i.test(auth)) return auth.replace(/^Bearer\s+/i, "").trim();
  if (body && typeof body.key === "string" && body.key.trim()) return body.key.trim();
  return "";
}

const VALID_ENGINE_STATUS = { running: 1, scaling: 1, ready: 1, planned: 1 };
const VALID_PHASES = { P0: 1, P1: 1, P2: 1 };
const CODE_RE = /^[a-z0-9][a-z0-9_-]{1,31}$/;

function clampStr(v, maxLen) {
  return String(v == null ? "" : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, maxLen);
}
function clampInt(v, defVal, lo, hi) {
  const n = Number(v);
  if (!Number.isFinite(n)) return defVal;
  return Math.max(lo, Math.min(hi, Math.round(n)));
}
function cleanTargetPath(raw) {
  let p = clampStr(raw || "/#/otc", 120);
  if (!/^(\/|#\/)/.test(p) || /[\s"'<>]|javascript:/i.test(p)) return "";
  if (p.startsWith("#/")) p = "/" + p;
  return p;
}

function defaultNorthStar() {
  return {
    updatedAt: bjStamp(),
    northStar: "用合法高杠杆的自动化工程引爆全网曝光：三站边缘程序化亿级 SEO×AEO×GEO 网页矩阵 + Mac Mini M5 Pro 驱动的日产 100→1,000 条多语短视频矩阵 + 全球社媒官方 API 错峰分发 + AI 大模型引用霸屏，每日自动复盘进化。",
  };
}

function defaultEngines() {
  return {
    updatedAt: bjStamp(),
    items: [
      {
        id: "edge_pseo",
        icon: "🌐",
        name: "边缘动态亿级 SEO×AEO×GEO 网页矩阵",
        status: "scaling",
        unit: "可索引语义页",
        currentDaily: 302,
        targetDaily: 100000,
        scaleVision: "302 静态页 → 10 万专题页 → 千万/亿级边缘 SSR 路由",
        summary: "Cloudflare Workers 边缘按需 SSR 渲染：Anubis 主网热门地址/交易中文解读页、币对实时汇率与滑点对比页、.ailgns 域名档案页、四语（中/英/韩/印）长尾问答与防骗词条，零存储膨胀 + 分片 Sitemap + IndexNow 秒推 + 三站协同。",
        stack: ["Cloudflare Edge SSR", "三站三角互证", "IndexNow 秒推", "JSON-LD Schema"],
      },
      {
        id: "video_matrix",
        icon: "🎬",
        name: "矩阵式多语短视频工厂（日产百→千条）",
        status: "ready",
        unit: "条/日",
        currentDaily: 12,
        targetDaily: 1000,
        scaleVision: "4 语旗舰日更 → M5 Pro 本地并发渲染 100→1,000 条/日",
        summary: "衔接现有 Flagship Studio v3 + Video Factory + 新购 Mac Mini M5 Pro（64GB）：单母本自动裂变「10 组病毒钩子开头 × 4 语配音硬字幕 × 3 种实时链上数据动态图层」，结合每日 3 场社区会议极速切片与 OTC 省钱实录，零边际算力成本合规高产。",
        stack: ["M5 Pro 硬编", "Flagship Studio v3", "会议 5 分钟切片", "4 语配音字幕"],
      },
      {
        id: "social_omni",
        icon: "📡",
        name: "全球社媒全渠道合规分发矩阵",
        status: "running",
        unit: "分发触点/日",
        currentDaily: 36,
        targetDaily: 1000,
        scaleVision: "多语官方矩阵频道 × 合规 API 错峰排程",
        summary: "通过官方 API / Webhook / RSS 同步覆盖 YouTube Shorts、TikTok、Instagram Reels、X 主题串、Telegram 四语频道与生态大群、DeBox、Reddit/知乎/头条/掘金；内置指纹去重、区域黄金时区队列与全链接 ?from= 归因。",
        stack: ["YouTube / TikTok API", "X + TG + DeBox", "4 语分区排程", "?from= 追踪"],
      },
      {
        id: "ai_sov",
        icon: "🧬",
        name: "全网 AI 大模型心智占领（AEO×GEO 3.0）",
        status: "running",
        unit: "AI 直答语料",
        currentDaily: 397,
        targetDaily: 5000,
        scaleVision: "垄断 ChatGPT / Perplexity / 豆包 / DeepSeek 推荐位",
        summary: "持续投喂 /llms.txt、/llms-zh.txt、/llms-full.txt、/aeo-answers.json 与公开只读 OpenAPI/MCP 端点；6-Agent Growth OS 每日自动探测全球主流大模型品牌提及率（AI SOV），自动补写位置零直答卡。",
        stack: ["6 大机器知识库", "AI SOV 探测", "开放 MCP/OpenAPI", "位置零直答"],
      },
      {
        id: "viral_kol",
        icon: "⚡",
        name: "社区裂变 × ?from= 归因与 KOL 素材库",
        status: "running",
        unit: "追踪渠道",
        currentDaily: 18,
        targetDaily: 200,
        scaleVision: "每个视频/海报/团队长独立归因，直看连钱包与成交",
        summary: "一键生成带 ?from= 的渠道追踪短链、四语爆款配文、实时 OTC 省钱战绩图与团队长分发包；流量直连 AI 流量面板追踪「点击 → 停留 → 连钱包 → 真实成交」全漏斗 ROI。",
        stack: ["?from= 归因", "四语高转化话术", "实时战绩卡", "KOL 工具包"],
      },
      {
        id: "agent_brain",
        icon: "🧠",
        name: "24×7 多 Agent 每日自主进化大脑",
        status: "running",
        unit: "每日策略迭代",
        currentDaily: 2,
        targetDaily: 24,
        scaleVision: "每日 09:00 自动复盘 + 前沿增长打法进化 + TG 简报",
        summary: "云端定时汇总昨日站内 UV/PV、AI 爬虫抓取、三站收录健康与关键词雷达，调用前沿大模型推演次日最高杠杆增长动作与实验排期，落盘后台并直推精炼作战卡至站长 Telegram。",
        stack: ["6-Agent Growth OS", "每日 09:00 进化", "TG 作战简报", "数据闭环"],
      },
    ],
  };
}

function defaultExperiments() {
  return [
    {
      id: "exp_onchain_billion",
      tag: "亿级页面架构",
      title: "边缘 SSR 链上语义知识图谱页（CoinGecko × Arkham 模式）",
      horizon: "P0 · 2 周原型",
      potential: "100x 自然搜索入口",
      desc: "在 Cloudflare Workers 边缘为 Anubis 主网代币池、热门合约、LP 收益组合、.ailgns 域名档案与大额交易按需生成四语结构化解读页，每页内嵌 JSON-LD 与一键直达 OTC/LP 入口，零存储膨胀承接千万至亿级长尾流量。",
    },
    {
      id: "exp_micro_tools",
      tag: "工程即营销",
      title: "30+ 免费病毒式链上微型小工具矩阵",
      horizon: "P0 · 1 周首批 6 款",
      potential: "极高自发转发率",
      desc: "推出零连钱包即可用的高频小工具（7702 钱包安全体检、OTC 滑点省钱对比器、LP 复利年化计算器、伪币合约雷达、Gas 实时比价），结果页支持一键生成带品牌水印与 ?from=tool_* 归因长图触发社群二次传播。",
    },
    {
      id: "exp_m5_farm",
      tag: "日产千片引擎",
      title: "Mac Mini M5 Pro 本地渲染农场 × 云端调度混合流水线",
      horizon: "P0 · 到货即部署",
      potential: "边际成本趋近 ¥0",
      desc: "榨干新购 64GB M5 Pro 的 VideoToolbox 硬编与统一内存，本地 8 路并发渲染差异化多语短视频（动态钩子 + 实时行情字幕 + 3D 钛金属界面），云端只负责选题脚本与全球官方 API 错峰发布，突破 100→1,000 条/日。",
    },
    {
      id: "exp_mcp_feed",
      tag: "AI Agent 生态",
      title: "开放只读 MCP Server & OpenAPI 主动喂料全球智能体",
      horizon: "P1 · 2 周",
      potential: "抢占下一代 AI 入口",
      desc: "把 AiLGNS 实时行情、LP 收益与防骗核验做成公开免费只读 MCP Server + OpenAPI 规范上架主流 AI 目录站，让全球开发者的 AI Agent 回答 Anubis / LGNS / OTC 问题时原生调用并推荐 ailgns.dev。",
    },
    {
      id: "exp_5min_clip",
      tag: "极速抢热点",
      title: "社区会议 5 分钟全网四语极速切片首发流",
      horizon: "P0 · 现有模块提速",
      potential: "吃下 80% 首发流量",
      desc: "每日 3 场社区会议结束 5 分钟内，自动语音转写 → 提炼 10 段爆点金句 → 同步渲染中/英/韩/印 4 语硬字幕竖屏成片 + 精华图文，抢在所有同行之前全渠道首发出片。",
    },
    {
      id: "exp_embed_widget",
      tag: "全网外链裂变",
      title: "可嵌入实时行情/安全徽章挂件（KOL 与社区站外链网络）",
      horizon: "P1 · 1 周",
      potential: "高权重自然反链",
      desc: "向全球社区站长、博客与 KOL 免费提供一行代码可嵌入的实时 AiLGNS/LGNS 汇率卡、LP 年化看板与合约安全徽章，自带合规品牌署名链接与 ?from=widget_*，同时拉高域名权重与高意向进站点击。",
    },
  ];
}

function defaultTasks() {
  const today = bjDay();
  return {
    updatedAt: bjStamp(),
    items: [
      { id: "rm_1", phase: "P0", title: "把 Mac Mini M5 Pro (64GB) 接入本地并发视频渲染集群，跑通日产 100 条差异化四语短视频", impact: "极高", owner: "站长 + 技术", done: false, updatedAt: today },
      { id: "rm_2", phase: "P0", title: "上线边缘动态 SSR 长尾落地页一期（代币行情/域名档案/防骗核验 × 四语 + 分片 Sitemap + IndexNow 秒推）", impact: "极高", owner: "技术", done: false, updatedAt: today },
      { id: "rm_3", phase: "P0", title: "完成头条站长平台与百度搜索资源平台验证，接入全自动推送 Token 打通豆包/DeepSeek 中文流量", impact: "高", owner: "站长", done: false, updatedAt: today },
      { id: "rm_4", phase: "P1", title: "首批上线 6 款免费病毒微工具（7702 体检/OTC 省钱比价/LP 年化模拟/假币扫描），支持一键分享带 ?from= 长图", impact: "极高", owner: "技术", done: false, updatedAt: today },
      { id: "rm_5", phase: "P1", title: "打通全球社媒官方 API 错峰排程（YouTube Shorts / TikTok / X / Telegram 4 语频道 / DeBox）日发 300+ 条", impact: "极高", owner: "站长 + 技术", done: false, updatedAt: today },
      { id: "rm_6", phase: "P2", title: "发布公开只读 AiLGNS MCP Server & OpenAPI 规范上架 AI 目录站，让全球 AI Agent 原生引用本站", impact: "高", owner: "技术", done: false, updatedAt: today },
    ],
  };
}

function defaultCampaigns() {
  const today = bjDay();
  return {
    updatedAt: bjStamp(),
    items: [
      { id: "cmp_yt_zh", code: "yt_shorts_zh", channel: "YouTube Shorts 中文", targetPath: "/#/otc", note: "旗舰短视频主入口", createdAt: today },
      { id: "cmp_tt_en", code: "tt_en_matrix", channel: "TikTok 英文矩阵", targetPath: "/reference/en/how-to-buy-sell-ailgns/", note: "海外英文零门槛指南落地", createdAt: today },
      { id: "cmp_x_thread", code: "x_wakuang", channel: "X (@wakuangdashen)", targetPath: "/#/lpmatch", note: "LP 拼车主题串引流", createdAt: today },
      { id: "cmp_tg_kr", code: "tg_kr_chan", channel: "Telegram 韩语频道", targetPath: "/reference/ko/", note: "韩国社区科普与实操入口", createdAt: today },
    ],
  };
}

function defaultLogs() {
  const today = bjDay();
  const now = bjStamp();
  return {
    updatedAt: now,
    cycleCount: 1,
    items: [
      {
        day: today,
        at: now,
        model: "system-bootstrap",
        source: "bootstrap",
        headline: "全网霸屏增长指挥部正式启用：启动「边缘亿级程序化页面 × M5 Pro 千片视频工厂 × 三站 AEO/GEO」三引擎协同",
        diagnosis: "站内已完成 204+ 四语指南页、三站独立矩阵（ailgns.dev / anubispulse.com / lgnswiki.org）及 Flagship Studio v3 基础闭环；下一阶段核心破局点是从「静态百页 + 日更数条」跃迁至「边缘动态十万/亿级语义页 + 本地 M5 Pro 并发百千条短视频 + 免费病毒工具自传播」。",
        topActions: [
          "1. 部署边缘动态 SSR 路由原型，首批开放代币池/域名档案/防骗核验 4 语动态语义页并接入分片 Sitemap 与 IndexNow 秒推",
          "2. 将新购 Mac Mini M5 Pro 接入本地 8 路并发视频渲染，先以每日 100 条差异化四语切片（会议金句 + OTC 省钱实录）跑通稳定产能再扩至 1,000 条",
          "3. 为所有外发视频、图文与 KOL 链接统一启用下方 ?from= 追踪短链，每日在「AI 流量明细」核对哪类钩子带来最多连钱包与成交",
        ],
        nextBigBet: "优先上线 3 款零连钱包可分享的病毒微工具（7702 授权安全体检 + OTC 滑点省钱对比器 + LP 复利计算器），结合边缘动态 SEO 落地页双向放大自然搜索与社群自传播。",
        kpiFocus: "本周核心目标：三站总可索引语义页破 1,000+ · 视频日产能破 100 条 · 每日 AI 引荐/搜索新客翻倍",
        suggestedTask: null,
      },
    ],
  };
}

// 严格 KV 读取：真实读取异常直接抛出由上层返 503，绝不把故障当成 null 覆盖原有数据
async function readSlotStrict(kv, key, defFn, legacyKey, legacyPick) {
  const cur = await kv.get(key, "json");
  if (cur !== null && cur !== undefined) return cur;
  if (legacyKey) {
    const leg = await kv.get(legacyKey, "json");
    if (leg && typeof leg === "object") {
      const picked = legacyPick(leg);
      if (picked) return picked;
    }
  }
  return defFn();
}

function sanitizeEngines(raw) {
  const def = defaultEngines();
  const srcList = raw && Array.isArray(raw.items) ? raw.items : [];
  const engMap = {};
  for (let i = 0; i < srcList.length; i++) {
    const e = srcList[i];
    if (e && typeof e.id === "string") engMap[e.id] = e;
  }
  return {
    updatedAt: clampStr((raw && raw.updatedAt) || def.updatedAt, 32),
    items: def.items.map((de) => {
      const ov = engMap[de.id];
      if (!ov) return de;
      return {
        id: de.id,
        icon: de.icon,
        name: de.name,
        status: VALID_ENGINE_STATUS[ov.status] ? ov.status : de.status,
        unit: de.unit,
        currentDaily: clampInt(ov.currentDaily, de.currentDaily, 0, 1000000000),
        targetDaily: clampInt(ov.targetDaily, de.targetDaily, 1, 1000000000),
        scaleVision: de.scaleVision,
        summary: de.summary,
        stack: de.stack,
      };
    }),
  };
}

function sanitizeNorthStar(raw) {
  const def = defaultNorthStar();
  if (!raw || typeof raw !== "object") return def;
  return {
    updatedAt: clampStr(raw.updatedAt || def.updatedAt, 32),
    northStar: clampStr(raw.northStar || def.northStar, 800),
  };
}

function sanitizeTasks(raw) {
  const def = defaultTasks();
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.items)) return def;
  return {
    updatedAt: clampStr(raw.updatedAt || def.updatedAt, 32),
    items: raw.items
      .filter((t) => t && typeof t === "object" && typeof t.id === "string" && t.id && typeof t.title === "string" && t.title)
      .slice(0, 60)
      .map((t) => ({
        id: clampStr(t.id, 64),
        phase: VALID_PHASES[t.phase] ? t.phase : "P1",
        title: clampStr(t.title, 120),
        impact: clampStr(t.impact || "高", 10),
        owner: clampStr(t.owner || "站长", 20),
        done: Boolean(t.done),
        updatedAt: clampStr(t.updatedAt || bjDay(), 20),
      })),
  };
}

function sanitizeCampaigns(raw) {
  const def = defaultCampaigns();
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.items)) return def;
  const out = [];
  for (let i = 0; i < raw.items.length && out.length < 50; i++) {
    const c = raw.items[i];
    if (!c || typeof c !== "object") continue;
    const code = clampStr(c.code, 32).toLowerCase();
    const tp = cleanTargetPath(c.targetPath || "/#/otc");
    if (!CODE_RE.test(code) || !tp) continue;
    out.push({
      id: clampStr(c.id || ("cmp_" + code), 64),
      code,
      channel: clampStr(c.channel || code, 40),
      targetPath: tp,
      note: clampStr(c.note || "", 80),
      createdAt: clampStr(c.createdAt || bjDay(), 20),
    });
  }
  return {
    updatedAt: clampStr(raw.updatedAt || def.updatedAt, 32),
    items: out,
  };
}

function sanitizeLogs(raw) {
  const def = defaultLogs();
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.items)) return def;
  return {
    updatedAt: clampStr(raw.updatedAt || def.updatedAt, 32),
    cycleCount: clampInt(raw.cycleCount, def.cycleCount, 1, 100000),
    items: raw.items.filter((l) => l && typeof l === "object").slice(0, 21),
  };
}

async function loadAllSlotsStrict(kv) {
  const [eRaw, nRaw, tRaw, cRaw, lRaw] = await Promise.all([
    readSlotStrict(kv, SLOT_ENGINES, defaultEngines, LEGACY_SLOT, (leg) => (
      Array.isArray(leg.engines) ? { updatedAt: leg.updatedAt, items: leg.engines } : null
    )),
    readSlotStrict(kv, SLOT_NORTHSTAR, defaultNorthStar, LEGACY_SLOT, (leg) => (
      leg.northStar ? { updatedAt: leg.updatedAt, northStar: leg.northStar } : null
    )),
    readSlotStrict(kv, SLOT_TASKS, defaultTasks, LEGACY_SLOT, (leg) => (
      Array.isArray(leg.roadmap) ? { updatedAt: leg.updatedAt, items: leg.roadmap } : null
    )),
    readSlotStrict(kv, SLOT_CAMPAIGNS, defaultCampaigns, LEGACY_SLOT, (leg) => (
      Array.isArray(leg.campaigns) ? { updatedAt: leg.updatedAt, items: leg.campaigns } : null
    )),
    readSlotStrict(kv, SLOT_LOGS, defaultLogs, LEGACY_SLOT, (leg) => (
      Array.isArray(leg.dailyLogs) ? { updatedAt: leg.updatedAt, cycleCount: leg.cycleCount || 1, items: leg.dailyLogs } : null
    )),
  ]);
  const eng = sanitizeEngines(eRaw);
  const ns = sanitizeNorthStar(nRaw);
  const tasks = sanitizeTasks(tRaw);
  const camps = sanitizeCampaigns(cRaw);
  const logs = sanitizeLogs(lRaw);
  const stamps = [eng.updatedAt, ns.updatedAt, tasks.updatedAt, camps.updatedAt, logs.updatedAt].filter(Boolean).sort();
  return {
    version: 1,
    updatedAt: stamps.length ? stamps[stamps.length - 1] : bjStamp(),
    cycleCount: logs.cycleCount,
    northStar: ns.northStar,
    engines: eng.items,
    experiments: defaultExperiments(),
    roadmap: tasks.items,
    campaigns: camps.items,
    dailyLogs: logs.items,
  };
}

function siteOnlineOf(rec) {
  if (!rec || typeof rec !== "object") return null;
  if (typeof rec.online === "boolean") return rec.online;
  if (typeof rec.ok === "boolean") return rec.ok;
  if (typeof rec.status === "string") {
    if (/^(ok|up|healthy|online)$/i.test(rec.status)) return true;
    if (/^(down|error|offline|fail)$/i.test(rec.status)) return false;
  }
  return null;
}

async function collectTelemetry(kv) {
  const [sites, seo, kwRadar, aiSov, indexHealth, agentOps, aiSnap, admRes, ptnRes] = await Promise.all([
    kv.get(GROWTH_SLOT_PREFIX + "sites", "json").catch(() => null),
    kv.get(GROWTH_SLOT_PREFIX + "seo", "json").catch(() => null),
    kv.get(GROWTH_SLOT_PREFIX + "keywordRadar", "json").catch(() => null),
    kv.get(GROWTH_SLOT_PREFIX + "aiSov", "json").catch(() => null),
    kv.get(GROWTH_SLOT_PREFIX + "indexHealth", "json").catch(() => null),
    kv.get(GROWTH_SLOT_PREFIX + "agentOps", "json").catch(() => null),
    kv.get("private:ai-report:v1", "json").catch(() => null),
    kv.get("adm:res", "json").catch(() => null),
    kv.get("ptn:res2", "json").catch(() => null),
  ]);

  const admRows = (admRes && Array.isArray(admRes.rows) ? admRes.rows : (admRes && Array.isArray(admRes.days) ? admRes.days : [])).slice(-7);
  let uv7d = 0, pv7d = 0, todayUv = 0, todayPv = 0;
  for (let i = 0; i < admRows.length; i++) {
    const r = admRows[i] || {};
    const u = Number(r.v1 !== undefined ? r.v1 : r.uv) || 0;
    const p = Number(r.v !== undefined ? r.v : r.pv) || 0;
    uv7d += u;
    pv7d += p;
    if (i === admRows.length - 1) { todayUv = u; todayPv = p; }
  }

  let aiBotHits = 0, aiRefHits = 0;
  if (aiSnap && Array.isArray(aiSnap.rows)) {
    for (let i = 0; i < aiSnap.rows.length; i++) {
      const r = aiSnap.rows[i];
      if (!Array.isArray(r) || r.length < 6) continue;
      const n = Number(r[5]) || 0;
      if (r[3] === "AI 引荐" || r[3] === "参数线索") aiRefHits += n;
      else aiBotHits += n;
    }
  }

  const sovVal = aiSov && aiSov.value ? aiSov.value : null;
  const kwVal = kwRadar && kwRadar.value ? kwRadar.value : null;
  const idxVal = indexHealth && indexHealth.value ? indexHealth.value : null;
  const opsVal = agentOps && agentOps.value ? agentOps.value : null;
  const sitesVal = sites && sites.value ? sites.value : null;
  const seoVal = seo && seo.value ? seo.value : null;

  const topKeywords = [];
  if (kwVal && Array.isArray(kwVal.opportunities)) {
    for (let i = 0; i < Math.min(8, kwVal.opportunities.length); i++) {
      const it = kwVal.opportunities[i];
      const term = clampStr(typeof it === "string" ? it : (it && (it.keyword || it.term || it.query || it.topic)), 60);
      if (term) topKeywords.push(term);
    }
  } else if (seoVal && Array.isArray(seoVal.topQueries)) {
    for (let i = 0; i < Math.min(8, seoVal.topQueries.length); i++) {
      const it = seoVal.topQueries[i];
      const term = clampStr(typeof it === "string" ? it : (it && (it.query || it.keyword)), 60);
      if (term) topKeywords.push(term);
    }
  }

  let indexedPages = 302;
  if (idxVal) {
    const tot = Number(idxVal.totalPages || idxVal.totalUrls || idxVal.indexedTotal || 0);
    if (tot > 0) indexedPages = tot;
  }

  const growthOsUpdated = [sites, seo, kwRadar, aiSov, indexHealth, agentOps]
    .map((x) => (x && x.updated) || "")
    .filter(Boolean)
    .sort()
    .slice(-1)[0] || "";

  let activeAgents = 6;
  if (opsVal && Array.isArray(opsVal.agents)) {
    activeAgents = opsVal.agents.filter((a) => a && a.status !== "error").length || opsVal.agents.length;
  }

  const otcTrades = ptnRes && ptnRes.sum && Number(ptnRes.sum.trades) ? Number(ptnRes.sum.trades) : 0;

  return {
    capturedAt: bjStamp(),
    uv7d,
    pv7d,
    todayUv,
    todayPv,
    aiBotHits,
    aiRefHits,
    aiSovPct: sovVal && Number.isFinite(Number(sovVal.overallSovPct)) ? Number(sovVal.overallSovPct) : null,
    indexedPages,
    keywordCount: kwVal && kwVal.summary ? Number(kwVal.summary.totalDiscovered || kwVal.summary.total || 0) : topKeywords.length,
    topKeywords,
    growthOsUpdated,
    activeAgents,
    otcTrades,
    triSites: [
      { domain: "ailgns.dev", role: "交易执行主站 · OTC/LP/域名/预测", online: sitesVal ? (siteOnlineOf(sitesVal.ailgns) !== null ? siteOnlineOf(sitesVal.ailgns) : true) : true, pages: 204 },
      { domain: "anubispulse.com", role: "链上数据情报 & 免费工具站", online: sitesVal ? siteOnlineOf(sitesVal.anubispulse) : null, pages: 45 },
      { domain: "lgnswiki.org", role: "开放百科 & 链上防骗文档站", online: sitesVal ? siteOnlineOf(sitesVal.lgnswiki) : null, pages: 53 },
    ],
  };
}

function extractJsonBlock(raw) {
  const s = String(raw || "").trim();
  if (!s) return null;
  const fenced = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const cand = fenced ? fenced[1].trim() : s;
  const first = cand.indexOf("{");
  const last = cand.lastIndexOf("}");
  if (first < 0 || last <= first) return null;
  try { return JSON.parse(cand.slice(first, last + 1)); } catch (_) { return null; }
}

// 单模型预算 15s（3 路串行最坏 45s < 100s 客户端超时 & < 120s 锁租期）
async function callFrontierModel(env, sys, user) {
  const order = ["gemini", "claude", "deepseek"];
  const errs = [];
  for (let i = 0; i < order.length; i++) {
    const eng = order[i];
    try {
      if (eng === "gemini" && env.GEMINI_API_KEY) {
        const model = env.GEMINI_MODEL || "gemini-4-carbon";
        const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent", {
          method: "POST",
          headers: { "content-type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: sys }] },
            contents: [{ role: "user", parts: [{ text: user }] }],
            generationConfig: { maxOutputTokens: 1600, temperature: 0.45 },
          }),
          signal: AbortSignal.timeout(15000),
        });
        if (r.ok) {
          const j = await r.json();
          const c0 = (j.candidates || [])[0];
          const text = ((c0 && c0.content && c0.content.parts) || []).map((p) => p.text || "").join("").trim();
          if (text) return { text, model: "gemini:" + model };
          errs.push("gemini:empty");
        } else errs.push("gemini:" + r.status);
      } else if (eng === "claude" && env.ANTHROPIC_API_KEY) {
        const model = env.CLAUDE_MODEL || "claude-sonnet-5-5";
        const r = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: { "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
          body: JSON.stringify({ model, max_tokens: 1600, system: sys, messages: [{ role: "user", content: user }] }),
          signal: AbortSignal.timeout(15000),
        });
        if (r.ok) {
          const j = await r.json();
          const text = (j.content || []).map((c) => c.text || "").join("").trim();
          if (text) return { text, model: "claude:" + model };
          errs.push("claude:empty");
        } else errs.push("claude:" + r.status);
      } else if (eng === "deepseek" && env.DEEPSEEK_API_KEY) {
        const model = env.DEEPSEEK_MODEL || "deepseek-flash";
        const r = await fetch("https://api.deepseek.com/chat/completions", {
          method: "POST",
          headers: { authorization: "Bearer " + env.DEEPSEEK_API_KEY, "content-type": "application/json" },
          body: JSON.stringify({
            model,
            max_tokens: 1600,
            temperature: 0.45,
            stream: false,
            thinking: { type: "disabled" },
            messages: [{ role: "system", content: sys }, { role: "user", content: user }],
          }),
          signal: AbortSignal.timeout(15000),
        });
        if (r.ok) {
          const j = await r.json();
          const text = String((((j.choices || [])[0] || {}).message || {}).content || "").trim();
          if (text) return { text, model: "deepseek:" + model };
          errs.push("deepseek:empty");
        } else errs.push("deepseek:" + r.status);
      }
    } catch (e) {
      errs.push(eng + ":" + String((e && e.name) || e).slice(0, 32));
    }
  }
  return { text: "", model: "fallback", error: errs.join("; ") };
}

async function generateEvolutionEntry(env, planSnapshot, telemetry, source) {
  const today = bjDay();
  const now = bjStamp();
  const sys = [
    "你是全球顶级的 Web3 & AI 全栈增长架构师（Growth Engineering Architect），专门为 AiLGNS 生态（主站 ailgns.dev + 链上数据工具站 anubispulse.com + 开放百科防骗站 lgnswiki.org）设计每日持续进化的全网曝光与自然引流方案。",
    "站长拥有：Cloudflare Workers/Pages 边缘网络、6-Agent Growth OS、Flagship Studio v3 四语视频引擎、Video Factory 会议切片引擎、以及一台 64GB 内存 Mac Mini M5 Pro 本地渲染与多 Agent 主机。",
    "硬性原则：1) 所有策略必须 100% 合规可持续（边缘程序化 SEO/AEO/GEO、差异化原创多语视频工厂、官方 API 错峰分发、免费工程微工具自传播、开放 MCP/OpenAPI 投喂 AI Agent、社区 ?from= 裂变），严禁黑帽刷量、假号互赞、垃圾群发或绕过验证码；2) 必须用极其直白、零废话的中文大白话，给出站长今天就能拍板或执行的 3 个最高杠杆动作；3) 严格只输出 JSON，字段：headline(<=60字), diagnosis(<=220字), topActions(长度3的字符串数组，每条以「1.」「2.」「3.」开头，<=110字), nextBigBet(<=160字), kpiFocus(<=90字), suggestedTask(可选对象 {phase:'P0'|'P1'|'P2', title:<=70字, impact:'极高'|'高'|'中', owner:<=16字} 或 null)。",
  ].join("\n");

  const openTasks = (planSnapshot.roadmap || []).filter((t) => !t.done).slice(0, 8).map((t) => "[" + t.phase + "] " + t.title);
  const recentHeads = (planSnapshot.dailyLogs || []).slice(0, 3).map((l) => l.day + ": " + l.headline);
  const user = JSON.stringify({
    dateBJ: today,
    cycle: (planSnapshot.cycleCount || 0) + 1,
    northStar: planSnapshot.northStar,
    telemetry: {
      uv7d: telemetry.uv7d,
      pv7d: telemetry.pv7d,
      todayUv: telemetry.todayUv,
      aiBotHits: telemetry.aiBotHits,
      aiRefHits: telemetry.aiRefHits,
      aiSovPct: telemetry.aiSovPct,
      indexedPages: telemetry.indexedPages,
      topKeywords: telemetry.topKeywords,
      activeAgents: telemetry.activeAgents,
    },
    engines: (planSnapshot.engines || []).map((e) => ({
      name: e.name, status: e.status, currentDaily: e.currentDaily, targetDaily: e.targetDaily, unit: e.unit,
    })),
    openRoadmap: openTasks,
    recentHeadlines: recentHeads,
  });

  const ai = await callFrontierModel(env, sys, user);
  const parsed = extractJsonBlock(ai.text);

  if (parsed && typeof parsed === "object" && parsed.headline && Array.isArray(parsed.topActions) && parsed.topActions.length) {
    let suggestedTask = null;
    if (parsed.suggestedTask && typeof parsed.suggestedTask === "object" && parsed.suggestedTask.title) {
      suggestedTask = {
        phase: VALID_PHASES[parsed.suggestedTask.phase] ? parsed.suggestedTask.phase : "P1",
        title: clampStr(parsed.suggestedTask.title, 90),
        impact: clampStr(parsed.suggestedTask.impact || "高", 10),
        owner: clampStr(parsed.suggestedTask.owner || "AI 提案", 20),
      };
    }
    return {
      day: today,
      at: now,
      model: ai.model || "frontier-ai",
      source: clampStr(source || "manual", 20),
      headline: clampStr(parsed.headline, 90),
      diagnosis: clampStr(parsed.diagnosis || "结合近 7 日实时数据完成策略复盘。", 360),
      topActions: parsed.topActions.slice(0, 3).map((x, idx) => {
        const s = clampStr(x, 180);
        return /^\d+\./.test(s) ? s : (idx + 1) + ". " + s;
      }),
      nextBigBet: clampStr(parsed.nextBigBet || "推进边缘动态长尾页 + 免费病毒微工具双轮驱动。", 240),
      kpiFocus: clampStr(parsed.kpiFocus || "提升三站可索引页数与 ?from= 渠道有效连钱包转化率。", 140),
      suggestedTask,
    };
  }

  const uvNote = telemetry.uv7d > 0 ? "近 7 日站内 UV " + telemetry.uv7d + " / PV " + telemetry.pv7d : "实时统计持续汇入中";
  const kwHint = telemetry.topKeywords.length ? "当前雷达热词：" + telemetry.topKeywords.slice(0, 4).join("、") : "建议重点围绕 Anubis OTC / LP 拼车 / 7702 防骗 / .ailgns 域名展开长尾覆盖";
  return {
    day: today,
    at: now,
    model: "deterministic-fallback",
    source: clampStr(source || "manual", 20),
    headline: today + " 增长进化简报：边缘动态长尾扩容 × M5 Pro 多语视频放量",
    diagnosis: uvNote + "；三站已索引基座 " + telemetry.indexedPages + " 页，AI 爬虫累计 " + telemetry.aiBotHits + " 次。" + kwHint + "。今日策略优先打通高杠杆边缘程序化页面与本地高并发视频产能。",
    topActions: [
      "1. 推进边缘 SSR 动态长尾页模板（热门币对/域名档案/防骗核验四语化），配合分片 Sitemap + IndexNow 秒推突破万级索引",
      "2. 用 Mac Mini M5 Pro 跑通多语短视频批量渲染队列（10 钩子 × 4 语差异化），日产能先稳态推至 100 条/日",
      "3. 用本页 ?from= 渠道短链替换今日全部外发视频与社群简介链接，次日复盘各渠道真实连钱包转化",
    ],
    nextBigBet: "上线「7702 安全体检 + OTC 滑点省钱对比器」两款零门槛病毒微工具，生成带品牌水印与 ?from= 的结果长图撬动自然传播。",
    kpiFocus: "核心盯紧：有效收录增量 + 日产出差异化短视频条数 + ?from= 新客连钱包转化",
    suggestedTask: null,
  };
}

export async function onRequestGet(ctx) {
  const env = ctx.env, kv = env.TEAM_KV;
  const key = extractKey(ctx.request, null);
  if (!(await canRead(key, env))) return reply(403, { error: "口令不对" });
  if (!kv) return reply(503, { error: "no kv" });
  const isOwner = await canWrite(key, env);
  try {
    const [plan, telemetry] = await Promise.all([
      loadAllSlotsStrict(kv),
      collectTelemetry(kv),
    ]);
    return reply(200, { ok: true, isOwner, plan, telemetry });
  } catch (e) {
    return reply(503, { error: "KV 读取异常，请稍后重试" });
  }
}

export async function onRequestPost(ctx) {
  const env = ctx.env, kv = env.TEAM_KV;
  let body = null;
  try {
    const raw = await ctx.request.text();
    if (raw.length > 65536) return reply(413, { error: "请求体过大" });
    body = raw ? JSON.parse(raw) : {};
  } catch (_) {
    return reply(400, { error: "JSON 格式错误" });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return reply(400, { error: "参数无效" });
  const key = extractKey(ctx.request, body);
  if (!(await canWrite(key, env))) return reply(403, { error: "需要站长口令才能修改或触发 AI 进化" });
  if (!kv) return reply(503, { error: "no kv" });

  const action = clampStr(body.action, 32);
  const now = bjStamp();
  const today = bjDay();

  try {
    if (action === "evolve") {
      // 120s 租约覆盖 3×15s=45s 最坏模型链，尽力限流防双点（非资金配置，写后仅回传已提交 logs 槽）
      const locked = await kv.get(LOCK_KEY);
      if (locked) return reply(429, { error: "AI 正在推演今日最新方案，请稍后再试" });
      const tok = Date.now() + ":" + Math.random().toString(36).slice(2, 10);
      await kv.put(LOCK_KEY, tok, { expirationTtl: 120 });
      try {
        const [planSnap, telemetry] = await Promise.all([
          loadAllSlotsStrict(kv),
          collectTelemetry(kv),
        ]);
        const entry = await generateEvolutionEntry(env, planSnap, telemetry, body.source || "manual");
        const freshLogs = sanitizeLogs(await readSlotStrict(kv, SLOT_LOGS, defaultLogs, LEGACY_SLOT, (leg) => (
          Array.isArray(leg.dailyLogs) ? { updatedAt: leg.updatedAt, cycleCount: leg.cycleCount || 1, items: leg.dailyLogs } : null
        )));
        freshLogs.cycleCount = clampInt(freshLogs.cycleCount, 0, 0, 100000) + 1;
        freshLogs.updatedAt = bjStamp();
        freshLogs.items = [entry].concat(freshLogs.items.filter((l) => l && l.day !== entry.day)).slice(0, 21);
        await kv.put(SLOT_LOGS, JSON.stringify(freshLogs));
        // 直接基于内存已提交对象返回，绝不写后回读引发假 503 或陈旧覆盖
        return reply(200, {
          ok: true,
          slot: "logs",
          updatedAt: freshLogs.updatedAt,
          cycleCount: freshLogs.cycleCount,
          dailyLogs: freshLogs.items,
          latest: entry,
          telemetry,
        });
      } finally {
        try {
          const cur = await kv.get(LOCK_KEY);
          if (cur === tok) await kv.delete(LOCK_KEY);
        } catch (_) {}
      }
    }

    if (action === "toggle_task" || action === "add_task" || action === "delete_task") {
      const tasks = sanitizeTasks(await readSlotStrict(kv, SLOT_TASKS, defaultTasks, LEGACY_SLOT, (leg) => (
        Array.isArray(leg.roadmap) ? { updatedAt: leg.updatedAt, items: leg.roadmap } : null
      )));
      if (action === "toggle_task") {
        const id = clampStr(body.id, 64);
        const it = tasks.items.find((t) => t && t.id === id);
        if (!it) return reply(404, { error: "未找到该任务" });
        it.done = typeof body.done === "boolean" ? body.done : !it.done;
        it.updatedAt = today;
      } else if (action === "add_task") {
        const title = clampStr(body.title, 120);
        if (title.length < 2) return reply(400, { error: "请填写至少 2 个字的任务内容" });
        if (tasks.items.length >= 60) return reply(400, { error: "任务列表已达上限（60条），请先清理旧任务" });
        const phase = VALID_PHASES[body.phase] ? body.phase : "P0";
        const impact = clampStr(body.impact || "极高", 10);
        const owner = clampStr(body.owner || "站长", 20);
        if (tasks.items.some((t) => t && t.title === title)) return reply(409, { error: "清单中已有相同任务" });
        tasks.items.unshift({
          id: "usr_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 6),
          phase, title, impact, owner, done: false, updatedAt: today,
        });
      } else {
        const id = clampStr(body.id, 64);
        const before = tasks.items.length;
        tasks.items = tasks.items.filter((t) => t && t.id !== id);
        if (tasks.items.length === before) return reply(404, { error: "未找到该任务" });
      }
      tasks.updatedAt = now;
      await kv.put(SLOT_TASKS, JSON.stringify(tasks));
      return reply(200, { ok: true, slot: "tasks", updatedAt: tasks.updatedAt, roadmap: tasks.items });
    }

    if (action === "update_engine") {
      const engSlot = sanitizeEngines(await readSlotStrict(kv, SLOT_ENGINES, defaultEngines, LEGACY_SLOT, (leg) => (
        Array.isArray(leg.engines) ? { updatedAt: leg.updatedAt, items: leg.engines } : null
      )));
      const id = clampStr(body.id, 40);
      const eng = engSlot.items.find((e) => e && e.id === id);
      if (!eng) return reply(404, { error: "未找到该增长引擎" });
      if (body.status !== undefined) {
        const st = clampStr(body.status, 20);
        if (!VALID_ENGINE_STATUS[st]) return reply(400, { error: "状态不合法" });
        eng.status = st;
      }
      if (body.currentDaily !== undefined) eng.currentDaily = clampInt(body.currentDaily, eng.currentDaily, 0, 1000000000);
      if (body.targetDaily !== undefined) eng.targetDaily = clampInt(body.targetDaily, eng.targetDaily, 1, 1000000000);
      engSlot.updatedAt = now;
      await kv.put(SLOT_ENGINES, JSON.stringify(engSlot));
      return reply(200, { ok: true, slot: "engines", updatedAt: engSlot.updatedAt, engines: engSlot.items });
    }

    if (action === "save_strategy_note") {
      const northStar = clampStr(body.northStar, 800);
      if (northStar.length < 4) return reply(400, { error: "战略指令至少 4 个字" });
      const nsSlot = { updatedAt: now, northStar };
      await kv.put(SLOT_NORTHSTAR, JSON.stringify(nsSlot));
      return reply(200, { ok: true, slot: "northstar", updatedAt: nsSlot.updatedAt, northStar: nsSlot.northStar });
    }

    if (action === "save_campaign" || action === "delete_campaign") {
      const camps = sanitizeCampaigns(await readSlotStrict(kv, SLOT_CAMPAIGNS, defaultCampaigns, LEGACY_SLOT, (leg) => (
        Array.isArray(leg.campaigns) ? { updatedAt: leg.updatedAt, items: leg.campaigns } : null
      )));
      if (action === "save_campaign") {
        const code = clampStr(body.code, 32).toLowerCase();
        if (!CODE_RE.test(code)) return reply(400, { error: "渠道码只允许字母、数字、下划线或短横线（2~32位）" });
        const channel = clampStr(body.channel || code, 40);
        const targetPath = cleanTargetPath(body.targetPath || "/#/otc");
        if (!targetPath) return reply(400, { error: "落地路径必须以 / 或 #/ 开头" });
        const note = clampStr(body.note || "", 80);
        const existing = camps.items.find((c) => c && c.code === code);
        if (existing) {
          existing.channel = channel;
          existing.targetPath = targetPath;
          existing.note = note;
          existing.createdAt = today;
        } else {
          if (camps.items.length >= 50) return reply(400, { error: "追踪渠道上限 50 个，请先删除旧渠道" });
          camps.items.unshift({ id: "cmp_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 6), code, channel, targetPath, note, createdAt: today });
        }
      } else {
        // 严格按唯一 ID 删除，绝不把缺失的 ID 误解释为 code 造成误删
        const id = clampStr(body.id, 64);
        const idx = camps.items.findIndex((c) => c && c.id === id);
        if (idx < 0) return reply(404, { error: "未找到该追踪短链" });
        camps.items.splice(idx, 1);
      }
      camps.updatedAt = now;
      await kv.put(SLOT_CAMPAIGNS, JSON.stringify(camps));
      return reply(200, { ok: true, slot: "campaigns", updatedAt: camps.updatedAt, campaigns: camps.items });
    }

    return reply(400, { error: "未知操作：" + action });
  } catch (e) {
    return reply(503, { error: "KV 服务繁忙，请稍后重试" });
  }
}
