# Day 114 早课｜Real Provider Integration（2026-12-13）

## Baseline
Inspected main at 3f9e4b8dcc3050aecee1eee6df3a80d7584a9e6f. GitHub Actions Runtime Tests run 48961412984 completed successfully; job steps confirm npm ci, build, runtime contract, production runtime integration, SQLite crash recovery, Day 105 acceptance matrix and Day 108 deployment boundary. This is CI evidence for that revision, not a new local baseline report or real-model evidence.

## Existing integration seams
- src/llm/types.ts: LLMProvider.generate(request, options?) returns Promise<unknown>; LLMGenerateOptions carries AbortSignal. Retain the interface and src/llm/client.ts callLLM.
- src/llm/provider-factory.ts: currently only mock. Do not enable live providers by default.
- src/llm/response-parser.ts: expects output blocks text/tool_call and structured; unknown shape currently becomes no calls/empty text. Validate external payload before returning it to the parser.
- src/agent/agent-loop.ts: history stores assistant tool call and tool result as paired messages with toolCallId. A real adapter must translate them faithfully, not flatten them to ordinary user text.
- src/observability/token-usage.ts: provider usage or estimated fallback. src/observability/model-pricing.ts: ZERO_PRICING exists. Missing usage/pricing must not be mistaken for verified zero cost.
- src/runtime/llm-invoker.ts and reliability-fallback.ts: cancellation propagated, retry/fallback classified partly by error-message regex. Do not add hidden retries in the adapter. Post-response run-budget accounting alone does not bound all billable attempts; uncertain outcomes must remain unknown.

## Day 114 implementation plan (not yet implemented)
1. Add a vendor adapter under src/llm/providers/ implementing the existing contract, with injected transport and explicit configuration; allowlisted trusted endpoint, no secrets in Git/logs.
2. Start with isolated text-only non-streaming fixtures; explicitly reject unsupported tool calls, structured requests and task/context features rather than silently dropping them. Later add validated tool-call mapping with IDs, argument object and matching history. Keep mock as default.
3. Normalize validated response into existing output blocks and usage; preserve provider/model/request identity in safe diagnostics. Invalid/empty/truncated payload is a protocol error, not a successful answer.
4. Classify auth, validation, rate limit, server, network, timeout and cancellation; no adapter auto-retry. Until attempt budget/reconciliation is in place, live smoke must be single-call with no runtime retry/fallback and explicit output cap.
5. Use deterministic transport fixtures for success, bad payload, 401, 429, 5xx, abort and no secret leakage. Live smoke only via explicitly provisioned lab credentials, synthetic input and separate spend cap; otherwise NOT_RUN. Existing Day 113 regression scripts remain unchanged.

## Boundaries and backlog
Do not replace existing Runtime, model router, recovery governance or release controls. Day 109–112 designs need reconciliation against current interfaces. Actual provider integration, seven-check baseline report and production authorization remain unverified; NO_GO. Morning is documentation-only; implementation and tests belong to the next exercises.
