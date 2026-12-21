# Day 103 morning — reconciliation observability (2026-12-02)

## Scope
Extend the existing Day 102 SQLite queue and release boundary, not a new scheduler. Metrics are read-only fixture diagnostics, never production authority. Production mode must short-circuit before dependency access. No provider query, grant change, claim, complete, replay or audit write from the reader.

## Metric contract
- Use explicit frozen inventory, exact tenant/run/effect/binding matching and one SQLite read transaction across d102_queue and d102_queue_audit. Separate missing, unexpected and invalid rows; never interpret unavailable/invalid snapshot as healthy zero. An empty valid expected inventory is not proof of global completeness.
- Sample injected time once; reject unsafe or regressed timestamps. Use enqueue audit time (exactly one valid enqueue per row), not last_at, to calculate oldest active backlog age. Null age for no active backlog.
- Active backlog = pending + leased + retry_wait. Unresolved = active backlog + manual_review. candidate_recorded is not verified business success.
- Due = eligible-by-time pending/retry_wait plus expired leases (not necessarily authorized or within claim budget); distinguish exhausted tasks. Expired current leases: state=leased and lease_until <= now. Ratio = expired/current leased, null for zero denominator. This is a point-in-time gauge, not historical lease expiration rate.
- Manual review count is a state gauge. Budget exhausted count is a subset of manual_review with last_reason=budget_exhausted. Windowed claim/retry/manual/candidate audit counts use [start,end), fixed allowed events and explicit denominators, not mutable current state. Historical expired/reclaimed lease rate requires a separately defined epoch-aware cohort; do not infer from stale response counts (rejected submissions do not write audit in Day 102).
- Validate consistency: unique enqueue, row state vs lease fields, attempts/epoch, last_at and relevant audit transition; reject malformed/future rows. Persisted audit seq is local, not a trusted anti-rollback anchor. Use tenant/run scope from trusted fixture control plane and avoid raw principal, binding, receipt, command, and arbitrary error labels.
- Read-only snapshot is local; no global clock, production SLA, authorization, finality or publication claim. Preserve previous blockers.

## Example
7 valid tasks: 2 pending, 2 leased (1 expired), 1 retry_wait, 1 manual_review, 1 candidate_recorded. Active backlog=5, unresolved=6, expired/current leased=1/2=50%, manual review=1. Oldest age from enqueue time, not last_at.

## Repair before metrics
Day 102 completion previously retained a signature-only match when upstream cross-comparison returned no check (e.g. absent archive), so complete could mark candidate_recorded without a local event match. Require explicit compared.matches to keep that success reason; otherwise map an unmatched signature-only success to provider_cross_comparison_unavailable and manual_review. Preserve UNKNOWN and timeout retry behavior. Existing release HOLD remains. Regression: valid signed receipt with missing archive, exactly one query, zero matches, manual_review, no publication. Prior misclassified persisted rows are not repaired by changing the code; inspect before relying on aggregate counts.

## Noon/evening acceptance
Noon: read-only scoped snapshot + pure metric projection; tests for empty/missing inventory, aged retries, exact expiry, no leased denominator, clock regression, cross-tenant isolation, restart, audit failure/inconsistent data. Verify no database writes or provider calls. First verify repair build/regression.
Evening: compose with existing release diagnostic without rerunning the worker; compare metric coverage, present advisory alert thresholds, keep HOLD and distinguish snapshots from authorization. Test that production does not read metrics dependencies. No credentials.
