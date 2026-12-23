import { answer } from "../lib/chatbot.js";
import { triage } from "../lib/triage.js";

const calls = [];
const origFetch = globalThis.fetch;
globalThis.fetch = async (url, opt = {}) => {
  const u = String(url);
  const body = opt.body ? JSON.parse(opt.body) : {};
  calls.push({ url: u, model: body.model || "", sysLen: String((body.messages && body.messages[0] && body.messages[0].content) || (body.system) || "").length });
  if (u.includes("api.openai.com") || u.includes("openai")) {
    return new Response(JSON.stringify({ choices: [{ message: { content: "openai-should-not-run" }, finish_reason: "stop" }] }), { status: 200, headers: { "content-type": "application/json" } });
  }
  if (u.includes("deepseek.com")) {
    const wantJson = body.response_format && body.response_format.type === "json_object";
    const content = wantJson
      ? JSON.stringify({ ok: true, lv: 3, cat: "咨询", topic: "手续费", why: "规则咨询", reply: "吃单方付百分之一手续费。" })
      : "手续费是吃单方支付百分之一。";
    return new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: "stop" }] }), { status: 200, headers: { "content-type": "application/json" } });
  }
  if (u.includes("anthropic.com")) {
    return new Response(JSON.stringify({ content: [{ text: "这是 Claude 回答。" }], stop_reason: "end_turn" }), { status: 200, headers: { "content-type": "application/json" } });
  }
  if (u.includes("generativelanguage.googleapis.com")) {
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ ok: true, lv: 2, cat: "功能问题", topic: "显示", why: "页面问题", reply: "" }) }] } }] }), { status: 200, headers: { "content-type": "application/json" } });
  }
  return new Response("unexpected " + u, { status: 500 });
};

function assert(name, cond, extra) {
  if (!cond) {
    console.error("FAIL", name, extra || "");
    process.exitCode = 1;
  } else console.log("ok", name);
}

calls.length = 0;
const chat = await answer(
  { OPENAI_API_KEY: "sk-test", DEEPSEEK_API_KEY: "ds-test" },
  [{ role: "user", content: "手续费多少" }],
  { engine: "deepseek" }
);
assert("chat answers via deepseek", chat.engine === "deepseek" && /手续费/.test(chat.answer || ""), chat);
assert("chat did not call openai", !calls.some((c) => /openai/.test(c.url)), calls);

calls.length = 0;
const chatClaude = await answer(
  { OPENAI_API_KEY: "sk-test", ANTHROPIC_API_KEY: "cl-test" },
  [{ role: "user", content: "怎么挂单" }],
  {}
);
assert("non-CN chat uses claude", chatClaude.engine === "claude", chatClaude);
assert("non-CN chat did not call openai", !calls.some((c) => /openai/.test(c.url)), calls);

calls.length = 0;
const tri = await triage(
  { OPENAI_API_KEY: "sk-test", DEEPSEEK_API_KEY: "ds-test" },
  "请问 OTC 手续费怎么算",
  0,
  "CN"
);
assert("triage uses deepseek json", tri.ai === true && tri.lv === 3, tri);
assert("triage did not call openai", !calls.some((c) => /openai/.test(c.url)), calls);
assert("triage prompt is truncated", calls.some((c) => c.url.includes("deepseek") && c.sysLen > 0 && c.sysLen < 20000), calls);

globalThis.fetch = origFetch;
if (process.exitCode) {
  console.error("runtime tests failed");
  process.exit(1);
}
console.log("runtime tests passed");
