# Day 115 早课｜End-to-End Agent Execution（2026-12-14）

## Source baseline
Inspected main at cda087d40d48485da902806cef09fa840a1638a3. GitHub Actions Runtime Tests run 49096532928 returned completed/success for this commit query; the job-level coverage and new seven-check baseline report were not verified here. No new build or live call was run.

Existing components: src/runtime/production-runtime.ts (ProductionAgentRuntime.runStructured), src/agent/agent-loop.ts (runAgentLoop), src/tools/registry.ts, src/tools/executor.ts, src/security/secure-tool-executor.ts, src/runtime/run-result.ts, src/runtime/run-budget.ts, src/demos/production-runtime-integration-test.ts. Reuse them rather than adding another Runtime.

## E2E contract
Use a synthetic internal course-knowledge lookup, not actual customer records. Provider is a deterministic, recording fixture; tool handler is an actual in-memory read with a call counter. No network, paid model, external writes or real credentials. Explicit permission rules, fresh runtime per case, deterministic call IDs. Read-only lookup returns a sourceId and a fact; the second provider turn must consume the matching tool observation before answering.

Execution chain: runStructured -> admission -> runAgentLoop -> model router/resilient invoker -> fixture provider -> extractToolCalls -> executeTool -> SecureToolExecutor -> handler -> sanitized tool observation -> next provider turn -> final result / trace / audit.

## Semantics gap (source inspection, not a reproduced failure yet)
SecureToolExecutor can return executed, denied or pending_approval without throwing. runAgentLoop ends the tool span as ok when executeTool resolves, then projects the result into history. A subsequent text answer can cause runStructured to return completed. Completed denotes the loop returned, not necessarily a permitted action executed or the business goal was achieved. A denied or pending tool response is not evidence of successful execution; never trust model-generated completion claims. Current run-result union has no dedicated pending approval state. Do not silently repurpose the existing status contract or replace the Runtime. First add a synthetic regression that observes both the runtime result and handler/audit evidence; distinguish business acceptance from execution completion. Avoid changing behavior of existing approval conversations until callers and tests are audited.

## Proposed noon regression matrix
- Allowed: two model requests, one read handler, matching assistant/tool toolCallId and observation actually consumed by fixture, final answer carries fact and source, audit executed and trace linkage.
- Explicitly disabled tool: zero handler calls, denied audit, no business success claim even if loop returns completed.
- Approval required: no approval supplied, zero handler calls, pending observation; no success claim. Do not grant approval in this lab.
- Budget exhausted before tool: zero handler calls, budget_exceeded; use the existing budget policy and explicit configured limits; verify actual behavior.
- Cancellation before dispatch: zero handler calls and no new model request when already aborted; inspect returned stopped status.
- Malformed response / invented source: fail business acceptance, not silently completed; test the response contract separately. Existing extractText/extractToolCalls are permissive on unsupported response shapes.

Use a fixture-only business acceptance assertion outside the Runtime; later generalize only after audit. Test request snapshots, execution count, audit outcome, trace identity, final factual result independently. Existing test:runtime-integration, test:provider-adapter, test:provider-conformance and Day 113 baseline remain intact.

## Limits
OpenAITextProvider only accepts agent_finalize without tools/context/schema; agent_turn supplies tools and cannot use it. The generic resilient invoker rejects direct OpenAITextProvider. Do not bypass this gate or register it as the default. Day 114 single-attempt lab is not a multi-worker durable budget/receipt ledger. Mock E2E checks orchestration, not live LLM planning quality, tenant isolation, atomic external effects or billing. Existing Day 109–112 design gaps and full baseline evidence remain to audit. Production NO_GO.
