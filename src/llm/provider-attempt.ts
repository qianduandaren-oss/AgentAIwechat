import { OpenAITextProvider, TextProviderError } from "./providers/openai-text-provider.js";
import type { LLMRequest } from "./types.js";

type Limits = {
  model: string;
  maxInputTokens: number;
  maxCompletionTokens: number;
  inputMicrosPerMillion: number;
  outputMicrosPerMillion: number;
  maxCostMicros: number;
  timeoutMs: number;
};
const positive = (n: number) => Number.isSafeInteger(n) && n > 0;
function cost(input: number, output: number, p: Limits): number {
  const numerator = BigInt(input) * BigInt(p.inputMicrosPerMillion) +
    BigInt(output) * BigInt(p.outputMicrosPerMillion);
  const rounded = (numerator + 999999n) / 1000000n;
  if (rounded > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("COST_OVERFLOW");
  return Number(rounded);
}

export type AttemptReport = {
  status: "BLOCKED" | "USAGE_RECORDED" | "UNKNOWN";
  reason: string;
  attempts: number;
  reservedMicros: number;
  heldMicros: number;
  estimatedCostMicros?: number;
  publishAuthorized: false;
};

// Isolated, single-use synthetic lab. No default factory registration.
// Upper input bound and prices are caller assumptions, not billing guarantees.
export class SingleTextAttempt {
  private used = false;
  private readonly limits: Readonly<Limits>;
  private readonly provider: OpenAITextProvider;
  constructor(limits: Limits, apiKey: string, transport: typeof fetch) {
    if (!limits.model.trim() || ![
      limits.maxInputTokens, limits.maxCompletionTokens, limits.inputMicrosPerMillion,
      limits.outputMicrosPerMillion, limits.maxCostMicros, limits.timeoutMs
    ].every(positive) || limits.timeoutMs > 2147483647 ||
      limits.maxCompletionTokens > 256) throw new Error("INVALID_LIMITS");
    this.limits = Object.freeze({ ...limits });
    this.provider = new OpenAITextProvider({
      model: limits.model, apiKey, maxCompletionTokens: limits.maxCompletionTokens
    }, transport);
  }

  async run(signal?: AbortSignal): Promise<AttemptReport> {
    const report = (status: AttemptReport["status"], reason: string,
      attempts = 0, reservedMicros = 0, heldMicros = 0,
      estimatedCostMicros?: number): AttemptReport => ({
        status, reason, attempts, reservedMicros, heldMicros,
        ...(estimatedCostMicros === undefined ? {} : { estimatedCostMicros }),
        publishAuthorized: false
      });
    if (this.used) return report("BLOCKED", "ATTEMPT_ALREADY_USED");
    if (signal?.aborted) return report("BLOCKED", "CANCELLED_BEFORE_DISPATCH");
    const p = this.limits;
    let reserved: number;
    try { reserved = cost(p.maxInputTokens, p.maxCompletionTokens, p); }
    catch { return report("BLOCKED", "INVALID_RESERVATION"); }
    if (reserved > p.maxCostMicros) return report("BLOCKED", "BUDGET_EXCEEDED");
    this.used = true; // reserve before the first await; concurrent calls cannot pass
    const controller = new AbortController();
    let reason = "CANCELLED";
    let timer: ReturnType<typeof setTimeout> | undefined;
    let rejectStop: (error: Error) => void = () => {};
    const stopped = new Promise<never>((_resolve, reject) => { rejectStop = reject; });
    const stop = (why: string) => {
      reason = why;
      rejectStop(new Error(why));
      controller.abort();
    };
    const cancel = () => stop("CANCELLED");
    signal?.addEventListener("abort", cancel, { once: true });
    timer = setTimeout(() => stop("TIMEOUT"), p.timeoutMs);
    try {
      const request: LLMRequest = { task: "agent_finalize",
        messages: [{ role: "user", content: "Reply with OK." }] };
      const raw = await Promise.race([
        this.provider.generate(request, { signal: controller.signal }), stopped
      ]);
      if (controller.signal.aborted)
        return report("UNKNOWN", reason, 1, reserved, reserved);
      const u = raw.usage;
      if (raw.provider.model !== p.model || !u)
        return report("UNKNOWN", "MODEL_OR_USAGE_UNVERIFIED", 1, reserved, reserved);
      const input = u.input_tokens;
      const output = u.output_tokens;
      if (typeof input !== "number" || typeof output !== "number" ||
          input > p.maxInputTokens || output > p.maxCompletionTokens)
        return report("UNKNOWN", "TOKEN_BOUND_VIOLATION", 1, reserved, reserved);
      const estimate = cost(input, output, p);
      // Price-based estimate only, never a receipt or confirmed actual charge.
      return report("USAGE_RECORDED", "PRICE_ESTIMATE_ONLY", 1, reserved, reserved, estimate);
    } catch (error) {
      return report("UNKNOWN", controller.signal.aborted ? reason :
        error instanceof TextProviderError ? error.code : "UNCLASSIFIED",
        1, reserved, reserved);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
    }
  }
}
