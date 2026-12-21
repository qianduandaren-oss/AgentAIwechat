# Day 117 noon — Process Crash Injection
2026-12-16 · Week 17

Reuses Day 115 FixtureProvider, policy, ProductionAgentRuntime and Day 116 SQLiteAuditSink/SQLiteBusinessEvidence. Shared lookup fixture extracted without replacing existing tests. Native Node IPC harness is scripts/day117-process-crash-test.mjs; run npm run test:day117-crash or existing runtime integration test.

| Barrier | Audit rows | Projection rows | Expected recovery |
|---|---:|---:|---|
| A before audit INSERT | 0 | 0 | NOT_ACCEPTED / EVIDENCE_MISSING |
| B after audit INSERT | 1 | 0 | NOT_ACCEPTED / EVIDENCE_MISSING |
| C before projection INSERT | 1 | 0 | NOT_ACCEPTED / EVIDENCE_MISSING |
| D after projection INSERT | 1 | 1 | ACCEPTED / FRESH_LOOKUP_VERIFIED |
| D with unknown knowledge | 1 | 1 | NOT_ACCEPTED / EFFECT_UNKNOWN |

Each writer is a disposable fork in a fresh temp directory. It pauses on an IPC barrier; parent kills only that child and verifies close signal SIGKILL. Two fresh recovery processes read the same database with independently defined fixture scope. Compare full reports and row counts; an extra unknown recovery at D must fail closed. Recovery does not instantiate runtime or run a handler. Temp files removed in finally. Parent has child deadline; no sleeps used to infer commit positions.

A already follows the read-only handler; missing audit cannot certify no execution. Recovery constructors can modify schema/PRAGMA, so unchanged row counts are not an OS-enforced read-only guarantee. Boundaries are before/after individual INSERTs, not arbitrary instruction or power-loss tests. No real provider, customer data, external effect or production permission.

Test code commit 7866a89005ae3c7ef9ca3b986c12141e27b896b2; Actions run 49715275092. At initial check CI was running; verify individual Build and Production runtime integration checks before claiming PASS. Local isolated git ls-remote failed DNS. No new production implementation or workflow changes. Historical gaps and full baseline remain open. Production NO_GO.

Subsequent check of run 49715275092: Install dependencies, Build, Runtime contract checks and Production runtime integration checks completed/success. The integration entry awaits runCrashMatrix; all four crash barriers and nine recovery invocations are therefore covered by the successful step. Individual stdout logs not retrieved; overall CI was still in progress. Final docs-only head is not itself verified by that run.
