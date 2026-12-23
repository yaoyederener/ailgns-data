import fs from "fs";
import { answer, CORE_PREFIX, KNOWLEDGE, selectKbForQuery, selectUpdatesForQuery, kbExtraReset } from "../lib/chatbot.js";
import { triage } from "../lib/triage.js";
import { classifyGroupMessage, matchesRecentBotEcho } from "../functions/api/debox-hook.js";

const calls = [];
const origFetch = globalThis.fetch;
let forceClaude403 = false;
let forceOpenAI500 = false;
let forceOpenAILength = false;
let openAIDelayMs = 0;
let deepseekDelayMs = 0;

globalThis.fetch = async (url, opt = {}) => {
  const u = String(url);
  const body = opt.body ? JSON.parse(opt.body) : {};
  const sysText = Array.isArray(body.system)
    ? body.system.map((x) => x.text || "").join("")
    : String((body.messages && body.messages[0] && body.messages[0].content) || body.system || "");
  calls.push({
    url: u,
    model: body.model || "",
    sysLen: sysText.length,
    effort: body.reasoning_effort || "",
    cacheKey: body.prompt_cache_key || "",
    claudeCached: Array.isArray(body.system) && Boolean(body.system[0] && body.system[0].cache_control),
  });
  if (u.includes("api.openai.com") || u.includes("_oai")) {
    if (openAIDelayMs > 0) {
      await new Promise((res, rej) => {
        const t = setTimeout(res, openAIDelayMs);
        if (opt.signal) opt.signal.addEventListener("abort", () => { clearTimeout(t); const e = new Error("Aborted"); e.name = "AbortError"; rej(e); }, { once: true });
      });
    }
    if (forceOpenAI500) return new Response("upstream 500", { status: 500 });
    const wantJson = body.response_format && body.response_format.type === "json_object";
    const content = wantJson
      ? JSON.stringify({ ok: true, lv: 3, cat: "咨询", topic: "合规出金", why: "咨询出金规则", reply: "合规出金一般 24 小时内处理打款。" })
      : "OTC 吃单手续费为 1%，挂单和撤单免费，详见 https://ailgns.dev";
    return new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: forceOpenAILength ? "length" : "stop" }] }), { status: 200, headers: { "content-type": "application/json" } });
  }
  if (u.includes("anthropic.com")) {
    if (forceClaude403) return new Response("forbidden", { status: 403 });
    const isTriage = /工单分诊员/.test(sysText);
    const text = isTriage
      ? JSON.stringify({ ok: true, lv: 3, cat: "咨询", topic: "手续费", why: "咨询费率", reply: "吃单方支付 1% 手续费。" })
      : "这是 Claude Opus 5.6 的旗舰回答，挂单免费，吃单方付 1% 手续费，打开 https://ailgns.dev 查看。";
    return new Response(JSON.stringify({ content: [{ text }], stop_reason: "end_turn" }), { status: 200, headers: { "content-type": "application/json" } });
  }
  if (u.includes("deepseek.com")) {
    if (deepseekDelayMs > 0) {
      await new Promise((res, rej) => {
        const t = setTimeout(res, deepseekDelayMs);
        if (opt.signal) opt.signal.addEventListener("abort", () => { clearTimeout(t); const e = new Error("Aborted"); e.name = "AbortError"; rej(e); }, { once: true });
      });
    }
    const wantJson = body.response_format && body.response_format.type === "json_object";
    const content = wantJson
      ? JSON.stringify({ ok: true, lv: 3, cat: "咨询", topic: "手续费", why: "规则咨询", reply: "吃单方付 1% 手续费。" })
      : "这是 DeepSeek V4 Pro 旗舰兜底回答，吃单方支付 1% 手续费。";
    return new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: "stop" }] }), { status: 200, headers: { "content-type": "application/json" } });
  }
  return new Response("unexpected " + u, { status: 500 });
};

function createMemKv() {
  const map = new Map();
  return {
    async get(k, type) {
      if (!map.has(k)) return null;
      const v = map.get(k);
      return type === "json" ? JSON.parse(v) : v;
    },
    async put(k, v) { map.set(k, String(v)); },
    _map: map,
  };
}

function assert(name, cond, extra) {
  if (!cond) {
    console.error("FAIL", name, extra || "");
    process.exitCode = 1;
  } else console.log("ok", name);
}

// 1. 验证全量 KNOWLEDGE 保留完整，但动态检索压缩 ~85%+
assert("KNOWLEDGE preserved intact", KNOWLEDGE.length > 100000, KNOWLEDGE.length);
assert("CORE_PREFIX compact (<11k chars)", CORE_PREFIX.length > 2000 && CORE_PREFIX.length < 11000, CORE_PREFIX.length);

// 2. 验证 20 条真实客户高频问题（含中/繁/英/韩）全部精准命中权威知识段且严格控长
const retrievalCases = [
  ["怎么出金人民币到银行卡", /合规出金人民币|储蓄卡/],
  ["合规出金有英文回执或发票吗", /FX Settlement|合规结汇与汇款回执/],
  ["LP 拼车怎么算分红，前面还有多少人排队", /541|前面还有多少人排队/],
  ["怎么批量转移我的域名", /批量转移|AilgnsNameBatchTransfer/],
  ["OTC 手续费多少，挂单收费吗", /一键挂单|价格保护|核心数字|OTC/],
  ["永续合约怎么充保证金", /Hyperliquid|永续合约/],
  ["美股怎么买，聚合闪兑支持哪些链", /聚合闪兑|美股|Ondo/],
  ["波场 USDT 怎么跨链到 Anubis 链", /GaleBridge|波场|TRON|跨链桥/],
  ["每天几点抢算力，怎么抢更快", /抢算力|00:00|12:00/],
  ["涡轮怎么激活领取", /涡轮助手/],
  ["怀疑钱包被盗怎么查授权取消授权", /授权检查|一键取消/],
  ["每日签到怎么领农场金币", /每日签到|182 万|百万大宝箱/],
  ["幸运随机空投怎么参加", /幸运随机空投|统一奖池/],
  ["每日预言家几点封卷揭晓", /每日预言家|15:00/],
  ["收益计算器在哪里看复投", /收益计算器/],
  ["怎么注册加入 AWAKE HELIX 社区，有邀请链接吗", /awakehelix\.io\/#\/community\?ref=/],
  ["华为手机怎么安装下载 App 到桌面", /添加到桌面|鸿蒙|MagicOS/],
  ["How to withdraw CNH to bank card?", /合规出金人民币/],
  ["수수료가 얼마인가요? OTC 거래 방법", /OTC|一键挂单|价格保护/],
  ["請問怎麼從流動性助手撤池拆回原幣？", /流动性助手|HelixRouter/],
];
for (const [q, re] of retrievalCases) {
  const sel = selectKbForQuery(q, 10000) + "\n" + selectUpdatesForQuery(q, 5, 2200);
  assert("retrieve: " + q, re.test(sel) && sel.length <= 13000, { len: sel.length, head: sel.slice(0, 120) });
}

// 3. 验证非 CN/HK 网页客服走半价旗舰 claude-opus-5-6（带 ephemeral 缓存），并验证 30 分钟 KV 共享缓存
const kv = createMemKv();
calls.length = 0;
const rOverseas = await answer(
  { OPENAI_API_KEY: "sk-test", ANTHROPIC_API_KEY: "cl-test", DEEPSEEK_API_KEY: "ds-test", TEAM_KV: kv },
  [{ role: "user", content: "OTC 挂单收费吗？" }],
  { isCnHk: false, cacheNs: "web", lang: "zh" }
);
assert("overseas uses claude-opus-5-6", rOverseas.engine === "claude-opus-5-6", rOverseas);
assert("overseas prompt compact (<24k chars)", calls[0].sysLen > 5000 && calls[0].sysLen < 24000, calls[0]);
assert("overseas claude prefix cached", calls[0].claudeCached === true, calls[0]);

// 相同通用问题第 2 次零调用秒返旗舰缓存
calls.length = 0;
const rCached = await answer(
  { OPENAI_API_KEY: "sk-test", ANTHROPIC_API_KEY: "cl-test", DEEPSEEK_API_KEY: "ds-test", TEAM_KV: kv },
  [{ role: "user", content: "OTC 挂单收费吗" }],
  { isCnHk: false, cacheNs: "web", lang: "zh" }
);
assert("2nd identical query hits flagship KV cache ($0)", rCached.cached === true && rCached.engine === "claude-opus-5-6:cache" && calls.length === 0, { rCached, calls });

// 含个人钱包/订单号/实时词的问题严禁走缓存
calls.length = 0;
const rPersonal = await answer(
  { OPENAI_API_KEY: "sk-test", ANTHROPIC_API_KEY: "cl-test", TEAM_KV: kv },
  [{ role: "user", content: "我的单 CNH-20261223-TEST 到账了吗？" }],
  { isCnHk: false, cacheNs: "web", lang: "zh" }
);
assert("personal query bypasses KV cache", !rPersonal.cached && calls.length === 1, { rPersonal, calls });

// kb:extra 更新后自动换 key 失效旧缓存
await kv.put("kb:extra", JSON.stringify([{ t: Date.now(), text: "测试新增知识补充规则" }]));
kbExtraReset();
calls.length = 0;
const rAfterKb = await answer(
  { OPENAI_API_KEY: "sk-test", ANTHROPIC_API_KEY: "cl-test", TEAM_KV: kv },
  [{ role: "user", content: "OTC 挂单收费吗？" }],
  { isCnHk: false, cacheNs: "web", lang: "zh" }
);
assert("kb:extra update auto-invalidates cache", !rAfterKb.cached && calls.length === 1, { rAfterKb, calls });

// 4. 验证 CN/HK 与 DeBox 群聊走 gpt-6.3-astra (low + prompt_cache_key)，且不调 Anthropic
calls.length = 0;
const rCn = await answer(
  { OPENAI_API_KEY: "sk-test", OPENAI_RELAY_URL: "https://autoask.dev/_oai/v1/chat/completions", ANTHROPIC_API_KEY: "cl-test", DEEPSEEK_API_KEY: "ds-test" },
  [{ role: "user", content: "Otc怎么卖ailgns" }],
  { isCnHk: true, cacheNs: "grpa", lang: "zh", timeoutMs: 15000, maxTokens: 700 }
);
assert("CN/DeBox uses flagship gpt-6.3-astra", rCn.engine === "gpt-6.3-astra", rCn);
assert("CN/DeBox never calls Anthropic", !calls.some((c) => c.url.includes("anthropic")), calls);
assert("Astra sends reasoning_effort=low + cacheKey", calls[0].effort === "low" && calls[0].cacheKey === "ailgns-chat-v3", calls[0]);
assert("CN/DeBox prompt compact (<24k chars)", calls[0].sysLen < 24000, calls[0]);

// 5. 验证 Claude 403 秒切 Astra；Astra 500 兜底旗舰 DeepSeek V4 Pro（非 flash）
forceClaude403 = true;
calls.length = 0;
const rFallAstra = await answer(
  { OPENAI_API_KEY: "sk-test", ANTHROPIC_API_KEY: "cl-test", DEEPSEEK_API_KEY: "ds-test" },
  [{ role: "user", content: "怎么挂单" }],
  { isCnHk: false }
);
assert("Claude 403 immediately falls back to gpt-6.3-astra (no 6x retry)", rFallAstra.engine === "gpt-6.3-astra" && calls.length === 2, { rFallAstra, calls });

forceOpenAI500 = true;
calls.length = 0;
const rFallDs = await answer(
  { OPENAI_API_KEY: "sk-test", DEEPSEEK_API_KEY: "ds-test" },
  [{ role: "user", content: "怎么挂单" }],
  { isCnHk: true }
);
assert("OpenAI 500 falls back to flagship deepseek-v4-pro", rFallDs.engine === "deepseek-v4-pro", { rFallDs, calls });
forceClaude403 = false;
forceOpenAI500 = false;

// 6. 验证工单分诊 lib/triage.js（CN/HK 用 Astra low，海外用 Claude Opus 5.6，且系统提示 < 12k 字）
calls.length = 0;
const triCn = await triage(
  { OPENAI_API_KEY: "sk-test", ANTHROPIC_API_KEY: "cl-test", DEEPSEEK_API_KEY: "ds-test" },
  "请问合规出金人民币一般多久到账",
  0,
  "CN"
);
assert("triage CN uses flagship gpt-6.3-astra(low) with compact kb", triCn.ai === true && calls[0].model === "gpt-6.3-astra" && calls[0].effort === "low" && calls[0].sysLen < 12000, { triCn, calls });

calls.length = 0;
const triUs = await triage(
  { OPENAI_API_KEY: "sk-test", ANTHROPIC_API_KEY: "cl-test", DEEPSEEK_API_KEY: "ds-test" },
  "请问 OTC 手续费怎么算",
  0,
  "CA"
);
assert("triage non-CN uses flagship claude-opus-5-6 with cached prompt", triUs.ai === true && calls[0].model === "claude-opus-5-6" && calls[0].claudeCached === true && calls[0].sysLen < 12000, { triUs, calls });

// 7. 验证群客服结束语已彻底清除，不再提示 @我 / @客服
const deboxSrc = fs.readFileSync(new URL("../functions/api/debox-hook.js", import.meta.url), "utf8");
assert("debox-hook removed normal suffix", !deboxSrc.includes("有其他问题直接发群里或 @我 就能答"));
assert("debox-hook timeout aligned with shared AbortController", deboxSrc.includes("timeoutMs: 15000") && deboxSrc.includes("groupCtl.abort()"));

// 8. 验证跨地区缓存隔离（海外 Claude 缓存不会被 CN/HK 命中）、英文个人问题不走缓存、截断回答绝不写缓存
const kv2 = createMemKv();
calls.length = 0;
await answer(
  { OPENAI_API_KEY: "sk-test", ANTHROPIC_API_KEY: "cl-test", TEAM_KV: kv2 },
  [{ role: "user", content: "什么是合规出金" }],
  { isCnHk: false, cacheNs: "web", lang: "zh" }
);
calls.length = 0;
const rCnIsolated = await answer(
  { OPENAI_API_KEY: "sk-test", ANTHROPIC_API_KEY: "cl-test", TEAM_KV: kv2 },
  [{ role: "user", content: "什么是合规出金" }],
  { isCnHk: true, cacheNs: "web", lang: "zh" }
);
assert("CN/HK cache key isolated from overseas Claude cache", !rCnIsolated.cached && rCnIsolated.engine === "gpt-6.3-astra" && calls.length === 1, { rCnIsolated, calls });

calls.length = 0;
const rEnPersonal = await answer(
  { OPENAI_API_KEY: "sk-test", ANTHROPIC_API_KEY: "cl-test", TEAM_KV: kv2 },
  [{ role: "user", content: "Where is my order today?" }],
  { isCnHk: false, cacheNs: "web", lang: "en" }
);
calls.length = 0;
const rEnPersonal2 = await answer(
  { OPENAI_API_KEY: "sk-test", ANTHROPIC_API_KEY: "cl-test", TEAM_KV: kv2 },
  [{ role: "user", content: "Where is my order today?" }],
  { isCnHk: false, cacheNs: "web", lang: "en" }
);
assert("English personal/live query bypasses shared KV cache", !rEnPersonal.cached && !rEnPersonal2.cached && calls.length === 1, { rEnPersonal2, calls });

forceOpenAILength = true;
calls.length = 0;
const rTrunc = await answer(
  { OPENAI_API_KEY: "sk-test", TEAM_KV: kv2 },
  [{ role: "user", content: "什么是域名稀有度" }],
  { isCnHk: true, cacheNs: "web", lang: "zh" }
);
forceOpenAILength = false;
calls.length = 0;
const rAfterTrunc = await answer(
  { OPENAI_API_KEY: "sk-test", TEAM_KV: kv2 },
  [{ role: "user", content: "什么是域名稀有度" }],
  { isCnHk: true, cacheNs: "web", lang: "zh" }
);
assert("truncated answer is never written to shared KV cache", rTrunc.truncated === true && !rAfterTrunc.cached && calls.length === 1, { rTrunc, rAfterTrunc });

// 9. 验证共享绝对截止时间与外层 AbortController 穿透取消（修复 Astra BLOCKER）
const realNow = Date.now;
let fakeNow = realNow();
Date.now = () => fakeNow;
try {
  // 场景 A：总预算 15s，OpenAI 耗掉 12s 返回 500，剩余仅 3s (<3.5s) → 直接停手绝不发 DeepSeek
  forceOpenAI500 = true;
  const origF = globalThis.fetch;
  globalThis.fetch = async (u, o) => {
    if (String(u).includes("openai")) fakeNow += 12000;
    return origF(u, o);
  };
  calls.length = 0;
  const rExhausted = await answer(
    { OPENAI_API_KEY: "sk-test", DEEPSEEK_API_KEY: "ds-test" },
    [{ role: "user", content: "怎么挂单" }],
    { isCnHk: true, timeoutMs: 15000 }
  );
  globalThis.fetch = origF;
  forceOpenAI500 = false;
  assert("shared deadline stops fallback when remaining budget <3.5s", rExhausted.error === "ai error" && calls.length === 1, { rExhausted, calls });
} finally {
  Date.now = realNow;
}

// 场景 B：外层 AbortController 触发时立刻中断在途请求，零泄漏
const extCtl = new AbortController();
openAIDelayMs = 3000;
setTimeout(() => extCtl.abort(), 120);
const tAbort0 = Date.now();
const rAborted = await answer(
  { OPENAI_API_KEY: "sk-test", DEEPSEEK_API_KEY: "ds-test" },
  [{ role: "user", content: "怎么挂单" }],
  { isCnHk: true, timeoutMs: 15000, signal: extCtl.signal }
);
openAIDelayMs = 0;
const abortElapsed = Date.now() - tAbort0;
assert("parent AbortSignal cancels in-flight fetch immediately (<600ms)", rAborted.error === "ai error" && abortElapsed < 600, { rAborted, abortElapsed });

// 场景 C：慢 KV 写入（6 秒延迟）交给 waitUntil 后台执行，已付费回答毫秒级立刻返回、绝不被外层 race 丢弃
const bgTasks = [];
const slowKv = {
  async get() { return null; },
  async put() { await new Promise((res) => setTimeout(res, 6000)); },
};
const tSlowPut0 = Date.now();
const rSlowPut = await answer(
  { OPENAI_API_KEY: "sk-test", TEAM_KV: slowKv },
  [{ role: "user", content: "什么是合规出金" }],
  { isCnHk: true, cacheNs: "grpa", lang: "zh", timeoutMs: 15000, waitUntil: (p) => bgTasks.push(p) }
);
const slowPutElapsed = Date.now() - tSlowPut0;
assert("slow KV.put (6s) runs via waitUntil without blocking paid response (<500ms)", Boolean(rSlowPut.answer) && slowPutElapsed < 500 && bgTasks.length === 1, { slowPutElapsed, bgLen: bgTasks.length });

// 场景 D：慢 KV 读取（4 秒延迟）受 1.2s 软超时护航，不会吞光 15s 总预算
const slowReadKv = {
  async get() { await new Promise((res) => setTimeout(res, 4000)); return null; },
  async put() {},
};
kbExtraReset();
const tSlowRead0 = Date.now();
const rSlowRead = await answer(
  { OPENAI_API_KEY: "sk-test", TEAM_KV: slowReadKv },
  [{ role: "user", content: "什么是创世域名" }],
  { isCnHk: true, cacheNs: "web", lang: "zh", timeoutMs: 15000, waitUntil: () => {} }
);
const slowReadElapsed = Date.now() - tSlowRead0;
assert("slow KV.get (4s) capped by soft budget (<3000ms) so model still succeeds", Boolean(rSlowRead.answer) && slowReadElapsed < 3000, { slowReadElapsed });

// 场景 E：实时价格英文/韩文查询绝不走共享缓存，空文本带图自动补齐提示词
calls.length = 0;
await answer(
  { OPENAI_API_KEY: "sk-test", ANTHROPIC_API_KEY: "cl-test", TEAM_KV: kv2 },
  [{ role: "user", content: "What is the current price of AiLGNS?" }],
  { isCnHk: false, cacheNs: "web", lang: "en" }
);
calls.length = 0;
const rLivePrice2 = await answer(
  { OPENAI_API_KEY: "sk-test", ANTHROPIC_API_KEY: "cl-test", TEAM_KV: kv2 },
  [{ role: "user", content: "What is the current price of AiLGNS?" }],
  { isCnHk: false, cacheNs: "web", lang: "en" }
);
assert("live price English query bypasses shared cache", !rLivePrice2.cached && calls.length === 1, { rLivePrice2, calls });

calls.length = 0;
const rEmptyImg = await answer(
  { OPENAI_API_KEY: "sk-test", ANTHROPIC_API_KEY: "cl-test" },
  [{ role: "user", content: "   " }],
  { isCnHk: false, image: "data:image/png;base64,iVBORw0KGgo=" }
);
assert("blank user text with image auto-fills fallback prompt", Boolean(rEmptyImg.answer), rEmptyImg);

// 场景 F：全站源码实时核对优先注入（域名明确仅支持 AiLGNS/DAI、停用 LGNS，VIP 完整保留全部 4 种付款币种）
const domainSel = selectKbForQuery("域名怎么注册？能用LGNS付吗？", 7500);
assert("domain retrieval puts live code-facts first with LGNS disabled", /源码实时核对.*域名/.test(domainSel.slice(0, 120)) && /已彻底停用 LGNS 付款/.test(domainSel) && !/可以用 DAI \/ AiLGNS \/ LGNS 付/.test(CORE_PREFIX), { head: domainSel.slice(0, 160) });
const vipSel = selectKbForQuery("VIP 会员支持哪些币付款？", 7500);
assert("VIP code-facts includes all 4 real payment methods from member.js", /AiLGNS\(Anubis\)/.test(vipSel) && /LGNS\(Polygon\)/.test(vipSel) && /DAI\(Polygon\)/.test(vipSel), { head: vipSel.slice(0, 260) });

// 场景 G：群聊自然互动识别 + 3 分钟活跃追问 + 通知栏 URL 拆分回声拦截 + 零 ReDoS 校验
assert("bot_talk recognizes model/compliment interaction", classifyGroupMessage("你怎么变聪明了，用的什么大模型", false, false).kind === "bot_talk");
assert("bot_talk recognizes correction interaction", classifyGroupMessage("回答错了，我都取消LGNS付款了", false, false).kind === "bot_talk");
assert("casual peer talk not hijacked as bot_talk", classifyGroupMessage("你怎么看今晚球赛", false, false).kind === "not_question" && classifyGroupMessage("你怎么看今天行情", false, false).kind !== "bot_talk");
assert("followup activates within 3m group window", classifyGroupMessage("不对吧，怎么找不到这个选项？", false, true).kind === "followup");
assert("followup still ignores pure chitchat even when active", classifyGroupMessage("哈哈666", false, true).kind === "chitchat");
const tRedos0 = Date.now();
classifyGroupMessage("赞".repeat(498) + "X", false, true);
assert("chitchat check runs in O(N) with zero ReDoS (<20ms)", Date.now() - tRedos0 < 20);
assert("non-active casual talk still ignored", classifyGroupMessage("晚上吃火锅去吧", false, false).kind === "not_question");
assert("echo matcher catches Android colon-split URL from bot reply", matchesRecentBotEcho(["打开 https://ailgns.dev → 点顶部「域名」→ 连接钱包 → 点「注册新域名」。"], "//ailgns.dev → 点顶部「域名」→ 连接钱包 → 点「注册新", "打开 https") === true);

// 场景 H：群友口语简称「谁有AI地址？」「aligns合约地址发一下」秒识别且 5 个核心代币合约常驻 CORE_PREFIX
assert(
  "CORE_PREFIX always carries all 5 live contracts from otc.js",
  CORE_PREFIX.includes("0x256EdB652db43E721EC6A12B6b51b6967D3bb8cB") &&
  CORE_PREFIX.includes("0x83fd06F0846d9D90B3016bF670Efe2E0B11cDe14") &&
  CORE_PREFIX.includes("0x4D1D808a081FdAc440703b3765FC61f8028C06B8") &&
  CORE_PREFIX.includes("0xeB51D9A39AD5EEF215dC0Bf39a8821ff804A0F01") &&
  CORE_PREFIX.includes("0xf140a92c156e76f5a1d3d6f96284b250330f8f4c")
);
assert("group recognizes '谁有AI地址？' as qa", classifyGroupMessage("谁有AI地址？", false, false).kind === "qa");
assert("group recognizes typo 'aligns合约地址发一下' as qa", classifyGroupMessage("aligns合约地址发一下", false, false).kind === "qa");
assert("shipping address casual talk not misclassified", classifyGroupMessage("收货地址发一下", false, false).kind === "not_question");
assert("ai shorthand does not false-match English word 'wait'", classifyGroupMessage("wait a minute?", false, false).kind === "not_question");

globalThis.fetch = origFetch;
if (process.exitCode) {
  console.error("runtime tests failed");
  process.exit(1);
}
console.log("all runtime tests passed");
