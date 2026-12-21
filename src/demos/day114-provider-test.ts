import { OpenAITextProvider, TextProviderError } from "../llm/providers/openai-text-provider.js";
import { callLLM } from "../llm/client.js";
import { extractText } from "../llm/response-parser.js";
import { extractProviderTokenUsage } from "../observability/token-usage.js";
import type { LLMRequest } from "../llm/types.js";

const request: LLMRequest = { task: "agent_finalize",
  messages: [{ role: "user", content: "Synthetic lab input" }] };
const config = { apiKey: "fixture-not-a-key", model: "fixture-model", maxCompletionTokens: 64 };
const payload = { id: "fixture-1", model: "fixture-model", choices: [{
  finish_reason: "stop", message: { role: "assistant", content: "Lab result", refusal: null }
}], usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 } };
function assert(ok: unknown, name: string): asserts ok {
  if (!ok) throw new Error("Assertion failed: " + name);
}
async function rejects(fn: () => Promise<unknown>, code: string) {
  try { await fn(); } catch (e) {
    assert(e instanceof TextProviderError && e.code === code, code);
    assert(!e.message.includes(config.apiKey), "secret redaction");
    return;
  }
  throw new Error("Expected " + code);
}
let calls = 0;
const transport: typeof fetch = async (url, init) => {
  calls++;
  assert(url === "https://api.openai.com/v1/chat/completions", "endpoint");
  assert(init?.redirect === "error", "redirect");
  const body = JSON.parse(String(init?.body));
  assert(body.max_completion_tokens === 64 && body.stream === false && body.store === false, "request");
  return new Response(JSON.stringify(payload), { status: 200 });
};
const provider = new OpenAITextProvider(config, transport);
const raw = await callLLM(provider, request);
assert(extractText(raw) === "Lab result", "existing parser");
assert(extractProviderTokenUsage(raw)?.totalTokens === 14, "existing usage parser");
await rejects(() => provider.generate({ ...request, tools: [] }), "UNSUPPORTED");
await rejects(() => provider.generate({ ...request, context: {} }), "UNSUPPORTED");
await rejects(() => provider.generate({ ...request, task: "agent_turn" }), "UNSUPPORTED");
const abort = new AbortController(); abort.abort();
await rejects(() => provider.generate(request, { signal: abort.signal }), "CANCELLED");
assert(calls === 1, "no transport for rejected input");
for (const [status, code] of [[401, "AUTH"], [429, "RATE_LIMIT"], [503, "SERVER"]] as const) {
  let attempts = 0;
  const p = new OpenAITextProvider(config, async () => {
    attempts++; return new Response("fixture-not-a-key", { status });
  });
  await rejects(() => p.generate(request), code);
  assert(attempts === 1, "no hidden retry");
}
const fake = (value: unknown) => new OpenAITextProvider(config,
  async () => new Response(JSON.stringify(value)));
await rejects(() => fake({ choices: [] }).generate(request), "PROTOCOL");
await rejects(() => fake({ ...payload, choices: [{ ...payload.choices[0],
  finish_reason: "length" }] }).generate(request), "PROTOCOL");
const missingUsage = await fake({ ...payload, usage: undefined }).generate(request);
assert(missingUsage.usageSource === "unknown" && !extractProviderTokenUsage(missingUsage), "unknown usage");
await rejects(() => fake({ ...payload, usage: { prompt_tokens: -1 } }).generate(request), "PROTOCOL");
const controller = new AbortController();
const cancelling = new OpenAITextProvider(config, async (_url, init) => {
  assert(init?.signal === controller.signal, "signal propagated");
  controller.abort(); return new Response(JSON.stringify(payload));
});
await rejects(() => cancelling.generate(request, { signal: controller.signal }), "CANCELLED");
await rejects(() => new OpenAITextProvider(config, async () => {
  throw new Error(config.apiKey);
}).generate(request), "NETWORK");
// A refusal, unexpected tool call or empty text must not become a completed task.
for (const message of [
  { role: "assistant", content: "text", refusal: "declined" },
  { role: "assistant", content: "text", tool_calls: [] },
  { role: "assistant", content: " " }
]) {
  await rejects(() => fake({ ...payload, choices: [{ finish_reason: "stop", message }] })
    .generate(request), "PROTOCOL");
}
await rejects(() => fake({ ...payload, usage: { prompt_tokens: 10,
  completion_tokens: 4, total_tokens: 15 } }).generate(request), "PROTOCOL");
await rejects(() => new OpenAITextProvider(config, async () =>
  new Response("not json")).generate(request), "PROTOCOL");
await rejects(() => new OpenAITextProvider(config, async () =>
  new Response("forbidden", { status: 403 })).generate(request), "AUTH");
const pending = new AbortController();
const waiting = new OpenAITextProvider(config, async (_url, init) =>
  new Promise<Response>((_resolve, reject) => {
    assert(init?.signal === pending.signal, "pending signal propagated");
    pending.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
  }));
const inFlight = waiting.generate(request, { signal: pending.signal });
pending.abort();
await rejects(() => inFlight, "CANCELLED");
console.log("Day 114 text provider fixtures passed.");
