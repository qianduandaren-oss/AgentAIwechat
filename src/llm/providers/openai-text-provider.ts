import type { LLMProvider, LLMRequest, LLMGenerateOptions } from "../types.js";

type ErrorCode = "CONFIG" | "UNSUPPORTED" | "AUTH" | "RATE_LIMIT" |
  "SERVER" | "HTTP" | "NETWORK" | "CANCELLED" | "PROTOCOL";

export class TextProviderError extends Error {
  constructor(readonly code: ErrorCode, readonly httpStatus?: number) {
    super("TEXT_PROVIDER_" + code);
    this.name = "TextProviderError";
  }
}

type Config = { apiKey: string; model: string; maxCompletionTokens: number };
const endpoint = "https://api.openai.com/v1/chat/completions";
const record = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const count = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

export class OpenAITextProvider implements LLMProvider {
  private readonly config: Readonly<Config>;
  constructor(config: Config, private readonly transport: typeof fetch) {
    if (!config.apiKey.trim() || !config.model.trim() ||
        !Number.isInteger(config.maxCompletionTokens) ||
        config.maxCompletionTokens < 1 || config.maxCompletionTokens > 256) {
      throw new TextProviderError("CONFIG");
    }
    this.config = Object.freeze({ ...config });
  }

  async generate(request: LLMRequest, options: LLMGenerateOptions = {}) {
    const signal = options.signal;
    const checkAbort = () => {
      if (signal?.aborted) throw new TextProviderError("CANCELLED");
    };
    checkAbort();
    const messages = request.messages;
    if (request.task !== "agent_finalize" || request.context !== undefined ||
        request.responseSchema !== undefined || request.tools !== undefined ||
        !Array.isArray(messages) || messages.length === 0 || messages.length > 16 ||
        messages.some(m => !m || !["system", "user", "assistant"].includes(m.role) ||
          typeof m.content !== "string" || !m.content.trim() ||
          m.name !== undefined || m.toolCallId !== undefined) ||
        !messages.some(m => m.role === "user") ||
        messages.reduce((n, m) => n + m.content.length, 0) > 4096) {
      throw new TextProviderError("UNSUPPORTED");
    }
    let response: Response;
    try {
      response = await this.transport(endpoint, {
        method: "POST", redirect: "error", signal,
        headers: { Authorization: "Bearer " + this.config.apiKey,
          "Content-Type": "application/json" },
        body: JSON.stringify({ model: this.config.model, stream: false, store: false,
          max_completion_tokens: this.config.maxCompletionTokens,
          messages: messages.map(({ role, content }) => ({ role, content })) })
      });
    } catch {
      checkAbort();
      throw new TextProviderError("NETWORK");
    }
    checkAbort();
    if (!response.ok) {
      const s = response.status;
      throw new TextProviderError(s === 401 || s === 403 ? "AUTH" :
        s === 429 ? "RATE_LIMIT" : s >= 500 ? "SERVER" : "HTTP", s);
    }
    let raw: unknown;
    try { raw = await response.json(); }
    catch { checkAbort(); throw new TextProviderError("PROTOCOL"); }
    checkAbort();
    if (!record(raw) || !Array.isArray(raw.choices) || raw.choices.length !== 1 ||
        typeof raw.id !== "string" || !raw.id.trim() ||
        typeof raw.model !== "string" || !raw.model.trim()) {
      throw new TextProviderError("PROTOCOL");
    }
    const choice: unknown = raw.choices[0];
    if (!record(choice) || choice.finish_reason !== "stop" ||
        !record(choice.message)) throw new TextProviderError("PROTOCOL");
    const m = choice.message;
    if (m.role !== "assistant" || typeof m.content !== "string" || !m.content.trim() ||
        (m.refusal != null) || m.tool_calls != null || m.function_call != null) {
      throw new TextProviderError("PROTOCOL");
    }
    const u = raw.usage;
    if (u != null && (!record(u) || !count(u.prompt_tokens) ||
        !count(u.completion_tokens) || !count(u.total_tokens) ||
        u.total_tokens !== u.prompt_tokens + u.completion_tokens)) {
      throw new TextProviderError("PROTOCOL");
    }
    return {
      output: [{ type: "text" as const, text: m.content }],
      provider: { id: raw.id, model: raw.model },
      usageSource: u == null ? "unknown" as const : "provider" as const,
      ...(record(u) ? { usage: { input_tokens: u.prompt_tokens,
        output_tokens: u.completion_tokens } } : {})
    };
  }
}
