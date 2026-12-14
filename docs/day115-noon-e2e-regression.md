# Day 115 午练｜Tool-Using E2E Regression（2026-12-14）

## Scope
Reuse ProductionAgentRuntime.runStructured, Agent Loop, ToolRegistry and SecureToolExecutor. Only LLM is replaced by a deterministic fixture; the course lookup handler is an actual in-memory read. Fresh Runtime per case; no network, live model, real data, approval or external writes.

## Test matrix
- allowed: two model calls, paired assistant/tool messages, one handler call, exact observed fact and source, executed audit event linked to trace, tool span. Business acceptance true.
- denied: disabled rule, zero handler calls, denied audit, completed dialogue with deliberately false success claim; business acceptance false.
- pending: requiresApproval, zero handler calls, allowed audit with reason pending_human_approval; completed dialogue, false success claim; business acceptance false.
- budget: fixture returns 104 tokens against limit 100, one model call and no tool execution, budget_exceeded.
- cancelled: signal already aborted, zero model/handler calls; stopped/cancelled. Fix run-result.ts to normalize the existing admission RunCancelledError in addition to AgentRunCancelledError, keeping HTTP status semantics.
- forged: real lookup executed but fixture invents source ID; reject business result.
- malformed: permissive legacy parser returns empty text with completed; reject business result. Explicit regression characterization, not endorsement of this behavior. Do not change shared parser blindly.

## Commands
npm run test:day115-e2e
npm run test:runtime-integration

The existing integration test runs its historical checks followed by the new suite. Fixture acceptance requires exact text, matching observation, actual handler count and trace-correlated audit. It is not a generic production verifier. Future verifier needs task-specific evidence policy, durable evidence, source validation and trustworthy output mapping.

## Verification
At commit 38eef4fd72b1ec56eda9b2caf6a0376028db55e2, GitHub Actions Runtime Tests run 49208815298 reported Build, Runtime contract checks and historical Production runtime integration checks successful; the new E2E suite was not yet wired into the latter. Subsequent commit 2e3e1484eb4e684bb4f5cc335278b521d82bd238 wires the suite into that integration entry. Its workflow run 49208864733 was queued when observed; do not mark the new seven scenarios PASS until the corresponding step/log confirms execution. Direct cloud git access was blocked by DNS resolution for github.com. No full seven-check baseline report obtained. Live Provider remains blocked. Production NO_GO.

Subsequent verification: run 49208864733 for commit 2e3e1484eb4e684bb4f5cc335278b521d82bd238, job 151383573389, reported Build, Runtime contract checks and Production runtime integration checks completed/success. The integration entry now awaits the Day 115 suite, so the seven assertions are covered by the successful step. Overall workflow was still in progress; raw job logs returned BlobNotFound and were not independently inspected. This is fixture E2E, not a live LLM or production release.
