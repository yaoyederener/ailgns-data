import {
  resolveOpenAIModel,
  resolveChatOpenAIModel,
  openaiTimeoutMs,
  openaiReasoningEffort,
  isOpenAIReasoningModel,
  envFlag,
} from "../lib/openai.js";

let failed = 0;
function eq(name, got, want) {
  if (got !== want) {
    failed++;
    console.error("FAIL", name, "got", JSON.stringify(got), "want", JSON.stringify(want));
  } else {
    console.log("ok", name);
  }
}

eq("no key", resolveOpenAIModel({}), "");
eq("default chat flagship astra", resolveOpenAIModel({ OPENAI_API_KEY: "sk-test" }), "gpt-6.3-astra");
eq("default ticket flagship astra", resolveOpenAIModel({ OPENAI_API_KEY: "sk-test" }, true), "gpt-6.3-astra");
eq("emergency kill switch disables openai", resolveOpenAIModel({ OPENAI_API_KEY: "sk-test", OPENAI_DISABLE: "1" }), "");
eq("explicit chat model override", resolveOpenAIModel({ OPENAI_API_KEY: "sk-test", OPENAI_MODEL: "gpt-6.3-astra-pro" }), "gpt-6.3-astra-pro");
eq("explicit ticket model override", resolveOpenAIModel({ OPENAI_API_KEY: "sk-test", TICKET_OPENAI_MODEL: "gpt-6.3-astra-pro" }, true), "gpt-6.3-astra-pro");
eq("chat helper returns flagship", resolveChatOpenAIModel({ OPENAI_API_KEY: "sk-test", DEEPSEEK_API_KEY: "ds" }), "gpt-6.3-astra");
eq("reasoning model detection astra", isOpenAIReasoningModel("gpt-6.3-astra"), true);
eq("reasoning model detection non-reasoning", isOpenAIReasoningModel("gpt-4o-mini"), false);
eq("chat reasoning effort low", openaiReasoningEffort("chat"), "low");
eq("triage reasoning effort low", openaiReasoningEffort("triage"), "low");
eq("ticket draft reasoning effort medium", openaiReasoningEffort("ticket_draft"), "medium");
eq("timeout floor ignores 10s abort", openaiTimeoutMs({ OPENAI_TIMEOUT_MS: "10000" }, 22000), 22000);
eq("timeout override respected", openaiTimeoutMs({ OPENAI_TIMEOUT_MS: "30000" }, 22000), 30000);
eq("timeout cap aligns debox race", openaiTimeoutMs({ OPENAI_TIMEOUT_MS: "30000" }, 15000, 15000), 15000);
eq("timeout cap strictly honors low remaining budget", openaiTimeoutMs({ OPENAI_TIMEOUT_MS: "30000" }, 5000, 5000), 5000);
eq("flag", envFlag("1"), true);

if (failed) {
  console.error(failed + " failed");
  process.exit(1);
}
console.log("all passed");
