# Day 118 evening — Snapshot consistency regression (synthetic NO_GO)

Date: 2026-12-17. Reuses the Day 115–118 lookup fixture, verifier and crash harness.

- Production reader opens one existing SQLite database with readOnly=true, invokes readLookupSnapshot, closes the connection, then validates materialized rows. The helper requires a caller-owned connection; its exported test seam is not an authorization boundary.
- D fixture: two real connections, WAL verified, first SELECT completes before a synchronous test wrapper commits a replacement projection and audit event in a separate writer transaction. The shared helper must return the original pair; verification accepts it. A subsequent transaction sees the new pair, and the public reader rejects the deliberately wrong answer. Restore the original pair, check logical rows and positive control.
- Four valid DML/DDL probes (INSERT, UPDATE, DELETE, CREATE TABLE) on a read-only connection must fail with a readonly error; rows and schema stay unchanged. Inject a second-read error and ensure the same reader can start a fresh transaction after rollback.
- Preserve four SIGKILL barriers, 28 independent recovery invocations and missing-storage/negative-replay checks. New snapshot test runs in the existing parent on two separate connections, not two new processes.
- Run `npm run test:day117-crash` or `npm run test:runtime-integration`. The code test commit is e25ef8b566fe6e853522459f91aeaa14cccb086e; [CI run](https://github.com/qianduandaren-oss/AgentAIwechat/actions/runs/50027674155) is the verification source. Do not infer PASS merely from submission.
- Read-only SQLite connection is not OS-level isolation, stable snapshot is not fresh authorization, and consistent locally stored evidence is not independent provenance. Legacy writable recovery remains. Day 109–112 integration and complete Day 113 baseline remain unverified. No live model or remote effect; production NO_GO.

References: https://sqlite.org/isolation.html ; https://nodejs.org/download/release/v22.18.0/docs/api/sqlite.html
