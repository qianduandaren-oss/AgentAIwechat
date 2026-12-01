# Day 102 noon — durable reconciliation queue (2026-12-01)
 
- SQLiteDay102ReconciliationQueueLab extends the Day 99 frozen binding and Day 98 validation. One operation only: query_original_receipt (implicit in this dedicated table).
- Trusted fixture control plane enqueues explicit inventory entries and grants scoped query permission by revision CAS. Exact duplicate does not reset state; conflicting binding is rejected. Claim is per supplied frozen task, not a global scheduler. No network call inside a transaction.
- BEGIN IMMEDIATE serializes two connections. Claim increments both attempts and epoch; completion requires exact owner, epoch, grant revision, deadline, current permission. 30-second lease, three acquisitions maximum, including crashes. Expired third lease becomes manual_review on next authorized claim.
- Retry reasons signed_unknown, receipt_missing, query_timeout use 2s/4s backoff plus 0–1000ms injected jitter. All other non-matching or unknown reasons fail closed to manual_review. Matching fixture diagnostic records candidate only, not a real receipt or authority. The completion reason is provided by trusted lab caller; Day 101 query and cross-comparison integration are deferred to evening.
- Queue and audit mutations share a transaction. Only allowlisted diagnostic codes are persisted; no raw responses, secrets, business ledger or dispatch. Production mode short-circuits methods before input/storage access; constructor is a lab-only setup and opens SQLite.
- Local clock injection and per-row regression check are not distributed clock or rollback protection. No exactly-once network guarantee, no automatic resends, no release authorization.
 
Run npm run test:recovery-writer-reconciliation-queue (after npm ci). Tests cover dedup, conflicting bindings, grants, cross-tenant, two connections, exact expiry, same-owner stale epoch, restart, budget, revoke/regrant CAS and audit fault rollback. Production remains NO_GO.
