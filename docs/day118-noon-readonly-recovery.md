# Day 118 noon — Read-only Recovery Reader
2026-12-17 · Week 17

Baseline main 8b4b658057d8dfc9503caba789e5b9d676d2f420. Keep legacy writer and recover method, share verifyStoredLookup and decodeAuditRow; add recoverReadonlyLookup in src/runtime/sqlite-evidence-reader.ts. Its synchronous read callback opens an existing file with readOnly:true, BEGIN, scoped SELECT projection and scoped SELECT audit, COMMIT (or ROLLBACK on error), then closes before the verifier awaits decoded rows. Unknown knowledge and invalid scope are checked before opening. No writer construction, DDL, journal migration, model, or tool invocation. Both tables must be queryable; missing DB/schema maps to EVIDENCE_UNREADABLE; absent projection in existing schema to EVIDENCE_MISSING.

## Tests
Day 117 recovery child now uses the new reader; retain 4 SIGKILL points and 28 independent recovery calls (including nine negative pairs and restored positive control). Added absent-file and missing-table checks; assert file remains absent, sqlite_schema unchanged, UNKNOWN fails closed. Existing integration entry still awaits runCrashMatrix; use npm run test:day117-crash or npm run test:runtime-integration.

Test commit ec41a5fd9a335f3d631f750fc66ead318a041564, Actions https://github.com/qianduandaren-oss/AgentAIwechat/actions/runs/49971921967: dependency install, Build, Runtime contract checks, Production runtime integration checks all completed/success; job still in progress at query. No raw per-case logs read; local git ls-remote failed DNS. Full baseline and Day 109–112 integration gaps unverified. No production GO.

## Next
Test deterministic interleaved WAL commit between SELECTs and reject DML/DDL through read-only connection. Reader is SQL read-only, not OS-wide isolation; WAL/SHM may still need access. Legacy recover remains callable with separate connections; no blanket migration, no external authenticity/authorization or remote effect proof.
References: https://nodejs.org/download/release/v22.18.0/docs/api/sqlite.html ; https://www.sqlite.org/isolation.html .
