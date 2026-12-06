import { loadRuntimeConfig } from "../config/runtime-config.js";
import { createLLMProvider } from "../llm/provider-factory.js";
import { assertRuntimeReady } from "../runtime/readiness.js";

// This legacy demo only checks generic configuration and the current factory.
// It is not the Recovery Writer deployment gate or production authorization.
function runCase(name: string, env: NodeJS.ProcessEnv, expected: boolean): void {
  let passed = false;
  try {
    const config = loadRuntimeConfig(env);
    assertRuntimeReady(config);
    createLLMProvider(config);
    passed = true;
  } catch {
    // Do not echo untrusted environment values or raw exception messages.
  }
  if (passed !== expected) throw new Error("Unexpected config demo outcome: " + name);
  console.log((passed ? "[PASS] " : "[FAIL FAST] ") + name);
}

runCase("valid mock test config", {
  NODE_ENV: "test",
  LLM_PROVIDER: "mock",
  LLM_MODEL: "mock-model",
  LLM_TIMEOUT_MS: "10000",
  LLM_MAX_RETRIES: "2"
}, true);

runCase("invalid timeout", {
  NODE_ENV: "test",
  LLM_PROVIDER: "mock",
  LLM_TIMEOUT_MS: "abc"
}, false);

runCase("mock in production", {
  NODE_ENV: "production",
  LLM_PROVIDER: "mock"
}, false);

runCase("unsupported provider", {
  NODE_ENV: "test",
  LLM_PROVIDER: "unknown"
}, false);

runCase("production config shape is not a real provider adapter", {
  NODE_ENV: "production",
  LLM_PROVIDER: "openai",
  LLM_MODEL: "gpt"
}, false);
