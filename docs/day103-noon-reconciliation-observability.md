# Day 103 noon — scoped reconciliation metrics (2026-12-02)

The trusted isolated fixture calls Queue.observe(mode, scope, expected, start, end). SELECT queue and audit in one deferred transaction; sample clock once. No Provider access or state writes. Explicit tenant/run inventory and exact frozen binding, missing/unexpected/invalid counts; invalid snapshots yield null metrics. Production exits before clock or inventory access.

The pure projector validates enqueue, allowed audit events, local ordered transitions, attempts/epoch, current owner and lease fields, row last time and reason, bounded retry timing and future timestamps. It cannot prove that the DB has not been rolled back or that prior candidate records represent a verified comparison. Counts are diagnostics, not authorization.

Active backlog = pending + leased + retry_wait. Unresolved adds manual_review. Age uses enqueue, not last_at. Expiry uses <= sampled time; expired/current leased is null for zero denominator. Due-by-time is not eligibility; dueBudgetExhausted is a subset. Event counts use [start,end). A valid empty scope is not proof of global inventory completeness.

Run npm run test:recovery-writer-reconciliation-observability. Fixture tests empty, missing/extra/duplicate/mismatched scope, older retries, exact expiry, one clock sample, no writes, other tenant exclusion, restart, clock regression, missing enqueue, failed reads and production bypass. No actual provider receipt, credentials or production release. Preserve NO_GO. Evening composes a separate advisory report without invoking the query worker again.
