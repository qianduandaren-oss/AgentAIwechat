# Day 118 morning — Evidence Read Boundary
2026-12-17 · Week 17 · design only

Baseline main: 286e8e0b704f2c85c0a1d92fb204a135e02c9448. Day 117 test commit 8187c5f4f537ba7311f476d0b85aaf9a45c5b819 Actions #49770502357 is now completed/success. Day 117 article directory contains all three slots; Day 118 directory was absent.

## Source review
- src/security/sqlite-audit-sink.ts and src/runtime/sqlite-business-evidence.ts use default read/write DatabaseSync constructors and initialization DDL/PRAGMA. Recover selects projection on one connection, then awaits auditSink.listByTrace on another; no common read transaction or file identity binding.
- scripts/day117-process-crash-test.mjs uses readOnly for snapshot/count helpers, not for the actual recovery constructors. Stable logical rows do not prove a write-incapable recovery path.
- src/runtime/business-outcome.ts is the existing narrow deterministic verifier; retain its decisions and reason contract for valid evidence.
- Day 93 recovery-writer-inventory-audit-anchor.ts and Day 94 recovery-writer-audit-gateway-pinned-watermark.ts are advisory release-review fixtures, not authenticated business evidence authorities. Day 107 recovery-writer-evidence-provenance.ts uses an independently supplied lab anchor; its flags explicitly deny production authorization. Reuse the independent-trust principle, not incompatible release scopes.

## Design
Separate writer initialization from recovery. Open exactly one existing trusted local DB with DatabaseSync(path, {readOnly:true}); no CREATE, journal-mode migration, writable fallback or model/tool invocation on the reader path. Require both tables; missing path/schema or query failure must produce NOT_ACCEPTED, without initializing anything. Keep UNKNOWN blocked. Use ordinary BEGIN, first SELECT establishes the snapshot, read both scoped tables on that connection, COMMIT or ROLLBACK and close in finally. Copy materialized rows and reuse existing decoding and verification rather than duplicating business rules. Retain legacy writer API until tested. Do not hold a read transaction across network awaits. Restrict path to trusted configuration; read-only SQL is not OS-wide filesystem isolation (WAL/SHM sidecars may need creation/access). Do not set immutable on a live DB. Snapshot consistency is not current authorization, authenticity, or a remote-effect receipt.

## Planned noon/evening matrix (NOT_RUN)
1. Absent database remains absent; incomplete schema remains unchanged.
2. INSERT/UPDATE/DELETE/DDL through a read-only connection fail; recovery opens no writer.
3. Separate WAL writer commits between two SELECTs: same-connection transaction sees coherent old pair; new transaction sees new pair. Use a deterministic barrier, not sleep. For old valid/new invalid pair, first read remains coherent and next read rejects.
4. Preserve Day 117 four crash points and 28 independent recovery calls, existing negative reasons and UNKNOWN behavior. Run npm run test:day117-crash and npm run test:runtime-integration after implementation.
5. Use independent expected scope; coherent replacement of all data still needs an external trust anchor. No new remote receipt, production release or paid API calls.

References: https://nodejs.org/download/release/v22.18.0/docs/api/sqlite.html ; https://www.sqlite.org/isolation.html ; https://www.sqlite.org/wal.html .
No runtime source changes or new tests run this morning. Day 109–112 integration gaps and full Day 113 baseline remain unverified. Production NO_GO.
