# Day 117 evening — Recovery Replay Verification
2026-12-16 · Week 17

Extend scripts/day117-process-crash-test.mjs, keeping four SIGKILL barriers and nine existing independent recovery calls. The D fixture alone is mutated in a disposable temp database. Nine negative cases: schema, policy version, trace, audit ID, answer, source, cache, malformed JSON, and missing audit. Each is recovered twice by new processes; compare full report, expected reason, trace, and logical row contents. Restore original rows and require a positive control. The total is 28 recovery calls (9 + 18 + 1), not 28 crash events. Recovery compares actual ordered columns and payloads as well as row counts. No new runtime or production changes.

| Case | Expected reason (NOT_ACCEPTED) |
|---|---|
| Schema, policy version, trace mismatch | EVIDENCE_MISMATCH |
| Audit ID or missing audit | AUDIT_MISSING_OR_MISMATCH |
| Answer | ANSWER_MISMATCH |
| Source | SOURCE_MISMATCH |
| Cache | FRESH_EXECUTION_UNPROVEN |
| Malformed JSON | EVIDENCE_UNREADABLE |

Run npm run test:day117-crash or npm run test:runtime-integration. The latter already awaits runCrashMatrix. Baseline noon CI #49715275092 completed success. Evening test commit 8187c5f4f537ba7311f476d0b85aaf9a45c5b819; at initial check no push workflow was returned yet. New assertions are not certified by noon CI. Logical row stability is not an OS-enforced read-only connection, cryptographic integrity or a consistent snapshot under concurrent writes. Recovery uses trusted local DB and independently supplied fixture scope. A coherent replacement of all evidence can evade consistency-only checks. No remote operation, real provider, production permission, or cross-database attestation. Production NO_GO.

Subsequent check: Actions run #49770502357 for 8187c5f has completed/success Install dependencies, Build, Runtime contract checks, and Production runtime integration checks. The integration entry awaits runCrashMatrix, now including all negative replay assertions. The overall job was still running; raw per-case logs were not checked. This run certifies the test-code commit, not the later documentation-only head.
