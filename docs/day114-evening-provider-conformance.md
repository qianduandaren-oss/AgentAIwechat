# Day 114 晚练｜Provider Conformance（2026-12-13）

## Scope
Reuse the existing OpenAITextProvider, LLMProvider and runtime resilience chain. The isolated SingleTextAttempt lab fixes synthetic input to "Reply with OK.", admits at most one attempt per instance, reserves an integer micro-USD estimate before the first await, and uses injected transport. It does not register a real provider in the default factory.

## Safety and accounting
- Prices in micro-USD per million tokens and caller-supplied input-token upper bound are assumptions, not verified live pricing or a provider-enforced input limit. BigInt computes rounded-up cost estimates; zero/negative/unsafe limits are rejected. Fixture: input 100, output 64, rates 1,000,000 / 2,000,000, reserve 228 micro-USD. Actual fixture usage 10/4 estimates 18 micro-USD.
- BLOCKED means this invocation never admitted a dispatch. USAGE_RECORDED means reported usage and model matched assumed bounds, not actual billing confirmation. UNKNOWN means missing/mismatched/over-bound usage, timeout, cancellation or failed request. Every admitted attempt holds the full reservation pending independent billing reconciliation, even when usage is reported. attempts counts local admission, not remote receipt.
- Single instance only: no persistent shared budget ledger, trusted pricing, provider-side quota, durable receipt reconciliation or multi-worker fence. A new object is not a continuation of that budget. No real hard cost-cap claim.
- Runtime's generic resilient invoker refuses direct OpenAITextProvider instances; TextProviderError codes do not trigger automatic retry or fallback. Rate limit/server/network classifications are retained for diagnostics, legacy generic errors keep existing behavior. The instanceof check is a narrow integration safeguard, not an authorization boundary; wrapped providers/custom invokers or direct calls must not bypass proper admission.
- Promise.race returns on deadline or cancellation, signals abort, and removes external listeners. Transport or remote service may still complete/charge. No real credential, paid request or live smoke performed; production NO_GO.

## Verification
Run npm run test:provider-conformance and npm run test:provider-adapter in an isolated repository checkout. Day 113 baseline remains independent.
Actual isolated cloud verification: Node v22.16.0, TypeScript 5.8.3, ES2022/Bundler/DOM strict compile of nine source files whose Git blob hashes matched connector contents. Test output: Day 114 provider conformance fixtures passed.
- provider-attempt.ts faecd9254e9601e138dfbcbe6a803a7711cd34ca
- day114-provider-conformance-test.ts 8a0008689f7c41d37b4ca092d72a00bafea8a9a6
- llm-invoker.ts 038e00ca127069bd7662115863e10e2e25cc332d
- reliability-fallback.ts ec9d910401ed66affe9e09e1446cb60d42aedcbe
Fixtures cover budget denial before transport, concurrent single use, cost estimate/held reservation, absent usage, 503, wrong model, exceeded input bound, timeout with late transport, pre/mid cancellation, typed failure classification, legacy fallback and typed no-retry/real adapter gate.
Full checkout blocked by DNS resolution of github.com; full project build and seven-check baseline not run in this environment. Real API smoke and Agent E2E NOT_RUN. Do not enable live default runtime until trusted prices/token bound, independent per-attempt budget/receipt ledger, cancellation semantics and live environment authorization are verified. Day 109–112 historical integration remains to audit.
