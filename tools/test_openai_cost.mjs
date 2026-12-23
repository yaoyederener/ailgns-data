import { resolveOpenAIModel, resolveChatOpenAIModel, openaiTimeoutMs, envFlag } from "../lib/openai.js";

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
eq("key alone does not default astra", resolveOpenAIModel({ OPENAI_API_KEY: "sk-test" }), "");
eq("ticket key alone does not default astra", resolveOpenAIModel({ OPENAI_API_KEY: "sk-test" }, true), "");
eq("explicit cheap chat model", resolveOpenAIModel({ OPENAI_API_KEY: "sk-test", OPENAI_MODEL: "gpt-4o-mini" }), "gpt-4o-mini");
eq("explicit ticket model", resolveOpenAIModel({ OPENAI_API_KEY: "sk-test", TICKET_OPENAI_MODEL: "gpt-4o-mini" }, true), "gpt-4o-mini");
eq("astra blocked without allow flag", resolveOpenAIModel({ OPENAI_API_KEY: "sk-test", OPENAI_MODEL: "gpt-6.3-astra" }), "");
eq("astra allowed with flag", resolveOpenAIModel({ OPENAI_API_KEY: "sk-test", OPENAI_MODEL: "gpt-6.3-astra", OPENAI_ALLOW_ASTRA: "1" }), "gpt-6.3-astra");
eq("chat last resort only when openai is the only key", resolveChatOpenAIModel({ OPENAI_API_KEY: "sk-test" }), "gpt-4o-mini");
eq("chat skips openai when deepseek exists", resolveChatOpenAIModel({ OPENAI_API_KEY: "sk-test", DEEPSEEK_API_KEY: "ds" }), "");
eq("chat skips openai when claude exists", resolveChatOpenAIModel({ OPENAI_API_KEY: "sk-test", ANTHROPIC_API_KEY: "cl" }), "");
eq("timeout floor ignores 10s abort", openaiTimeoutMs({ OPENAI_TIMEOUT_MS: "10000" }, 25000), 25000);
eq("timeout override", openaiTimeoutMs({ OPENAI_TIMEOUT_MS: "30000" }, 25000), 30000);
eq("flag", envFlag("1"), true);

if (failed) {
  console.error(failed + " failed");
  process.exit(1);
}
console.log("all passed");
