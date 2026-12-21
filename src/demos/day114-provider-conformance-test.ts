import { SingleTextAttempt } from "../llm/provider-attempt.js";
import { OpenAITextProvider, TextProviderError } from "../llm/providers/openai-text-provider.js";
import { createResilientLLMInvoker } from "../runtime/llm-invoker.js";
import { classifyReliabilityFailure } from "../runtime/reliability-fallback.js";

function assert(ok: unknown, label: string): asserts ok {
  if (!ok) throw new Error("Assertion failed: " + label);
}
const limits = { model: "fixture-model", maxInputTokens: 100,
  maxCompletionTokens: 64, inputMicrosPerMillion: 1000000,
  outputMicrosPerMillion: 2000000, maxCostMicros: 228, timeoutMs: 1000 };
const payload = { id: "fixture", model: "fixture-model", choices: [{
  finish_reason: "stop", message: { role: "assistant", content: "OK" }
}], usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 } };
let calls = 0;
const transport: typeof fetch = async () => {
  calls++; return new Response(JSON.stringify(payload));
};
const make = (overrides = {}, t = transport) =>
  new SingleTextAttempt({ ...limits, ...overrides }, "fixture-not-a-key", t);

const denied = await make({ maxCostMicros: 227 }).run();
assert(denied.status === "BLOCKED" && calls === 0, "budget before transport");
const lab = make();
const [first, second] = await Promise.all([lab.run(), lab.run()]);
assert(first.status === "USAGE_RECORDED" && first.reservedMicros === 228 &&
  first.estimatedCostMicros === 18 && first.heldMicros === 228, "price estimate");
assert(second.status === "BLOCKED" && Number(calls) === 1, "single use concurrent");

const unknownUsage = await make({}, async () =>
  new Response(JSON.stringify({ ...payload, usage: undefined }))).run();
assert(unknownUsage.status === "UNKNOWN" && unknownUsage.heldMicros === 228,
  "missing usage holds reserve");
const server = await make({}, async () => new Response("unavailable", { status: 503 })).run();
assert(server.status === "UNKNOWN" && server.reason === "SERVER" && server.heldMicros === 228,
  "server error holds reserve");
const modelMismatch = await make({}, async () =>
  new Response(JSON.stringify({ ...payload, model: "other" }))).run();
assert(modelMismatch.status === "UNKNOWN", "model mismatch");
const over = await make({}, async () => new Response(JSON.stringify({
  ...payload, usage: { prompt_tokens: 101, completion_tokens: 4, total_tokens: 105 }
}))).run();
assert(over.status === "UNKNOWN" && over.reason === "TOKEN_BOUND_VIOLATION", "bound");
const timed = await make({ timeoutMs: 5 }, async () =>
  new Promise<Response>(resolve => setTimeout(() => resolve(new Response(JSON.stringify(payload))), 30))).run();
assert(timed.status === "UNKNOWN" && timed.reason === "TIMEOUT" && timed.heldMicros === 228,
  "timeout even if transport ignores signal");
const ac = new AbortController(); ac.abort();
assert((await make().run(ac.signal)).attempts === 0, "pre-cancel");
const mid = new AbortController();
const pending = make({}, async () => { mid.abort(); return new Response(JSON.stringify(payload)); });
assert((await pending.run(mid.signal)).reason === "CANCELLED", "mid-cancel");
for (const [code, kind] of [
  ["AUTH", "deterministic"], ["PROTOCOL", "deterministic"],
  ["CANCELLED", "deterministic"], ["SERVER", "server_error"],
  ["RATE_LIMIT", "rate_limit"], ["NETWORK", "network"]
] as const) {
  const d = classifyReliabilityFailure(new TextProviderError(code));
  assert(d.kind === kind && !d.shouldFallback, "typed failure: " + code);
}
assert(classifyReliabilityFailure(new Error("503 unavailable")).shouldFallback,
  "legacy behavior preserved");
const invoker = createResilientLLMInvoker({ provider: "mock", model: "fixture",
  timeoutMs: 1000, maxRetries: 2 });
const req = { task: "agent_finalize", messages: [{ role: "user", content: "OK" }] } as const;
const request = { task: req.task, messages: [...req.messages] };
const real = new OpenAITextProvider({ apiKey: "fixture-not-a-key", model: limits.model,
  maxCompletionTokens: 64 }, transport);
try { await invoker(real, request); throw new Error("expected rejection"); }
catch (e) { assert(e instanceof TextProviderError && e.code === "CONFIG", "runtime gate"); }
assert(Number(calls) === 1, "no paid adapter dispatch via generic invoker");
let typedCalls = 0;
try {
  await invoker({ async generate() { typedCalls++; throw new TextProviderError("SERVER"); } }, request);
  throw new Error("expected failure");
} catch (e) { assert(e instanceof TextProviderError && typedCalls === 1, "no typed retry"); }
console.log("Day 114 provider conformance fixtures passed.");
