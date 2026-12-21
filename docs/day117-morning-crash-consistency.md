# Day 117 morning — Crash Consistency & Recovery Replay
2026-12-16 · Week 17

## Baseline
Main before this lesson: 4ed4a86d8f22a2d3176411f21172e578945da5f5.
Actions 49514423412 completed/success for that head; 49514358813 runtime-tests completed/success (including build and runtime integration). Neither proves a process-kill test of the new evidence component.
Day 116 articles morning/noon/evening were read successfully; Day 117 slots did not exist when checked.

## Existing contracts
- `src/security/sqlite-audit-sink.ts`: individual autocommit INSERT, unique event_id, trace index.
- `src/runtime/sqlite-business-evidence.ts`: separate INSERT keyed by trace_id, save accepts only a verified fresh lookup; recover takes expected LookupScope, RecoveryKnowledge and SQLiteAuditSink. Unknown => EFFECT_UNKNOWN; missing projection => EVIDENCE_MISSING; audit mismatch => AUDIT_MISSING_OR_MISMATCH.
- Both use WAL, synchronous=FULL, busy_timeout=5000. Two writes in the same file through separate connections are not one transaction. Constructors create tables; recover is logically query-only, not an OS-enforced read-only connection.
- `src/demos/day115-e2e-test.ts` closes/reopens connections in one process; `src/demos/sqlite-recovery-integration-test.ts` tests two connections and checkpoint CAS, also in one process. Neither is the new process-kill experiment.

## Planned process-kill matrix (NOT_RUN)
Use one fresh disposable database per case, fixed synthetic task, existing fixture provider and actual runtime, no remote API. Wrap injected AuditSink to expose barriers immediately before/after its awaited write; hold immediately before/after evidence.save. Send actual traceId to parent before blocking; expected policy and versions are independently defined by the test harness. Parent waits for explicit IPC barrier, SIGKILLs only its own child, waits for exit, then starts a fresh reader process. Do not close database gracefully at the barrier. Fail on timeouts, unexpected exit or missing barrier; do not use sleep as evidence.
| Cut | Audit rows for trace | Projection | Expected read-only recovery |
|---|---:|---:|---|
| before audit INSERT (handler may already have run) | 0 | 0 | NOT_ACCEPTED / EVIDENCE_MISSING |
| after audit commit, before projection | 1 | 0 | NOT_ACCEPTED / EVIDENCE_MISSING |
| immediately before projection INSERT | 1 | 0 | NOT_ACCEPTED / EVIDENCE_MISSING |
| after projection commit, before reply | 1 | 1 | ACCEPTED / FRESH_LOOKUP_VERIFIED |
| complete evidence with knowledge unknown | 1 | 1 | NOT_ACCEPTED / EFFECT_UNKNOWN |

Run repeated recovery in fresh reader processes, compare decisions/reasons and scoped row counts; assert no model/tool execution path exists in reader. Do not infer tool never executed from absent audit. No power-loss guarantee, no remote-effect certification, no production authorization. If using separate DBs or concurrent mutation, additional identity and snapshot constraints are needed.
Noon: implement actual child-process harness reusing current components and fixtures; evening: run replay/negative evidence checks, preserve test results and limitations. Avoid changing original Runtime contracts or merging unrelated historical modules. Day 109–112 integration and complete Day 113 baseline remain open. No new code executed in morning; production NO_GO.
