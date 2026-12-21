# Day 102 morning — durable reconciliation query queue (2026-12-01)

## Scope and integration
Day 101's reviewDay101ProviderReleaseBoundary aggregates providerChecks and preserves prior blockers. It may return no per-effect checks when inventory/archive coverage fails. A queue must NOT infer completeness from providerChecks alone. Day 99's Day99FrozenIntent and day99CanonicalIntent provide the binding; Day 101's reviewDay101ProviderReceipt is the isolated query diagnostic, not a business execution API. Preserve all prior blockers. Only isolated_lab is supported; production_release returns before storage or dependency access. No new runtime API in this morning's design.

## Proposed storage
Separate SQLite fixture tables (names to be finalized in the noon implementation):
- Queue: tenant/run/effect + operation=query_original_receipt, immutable canonical frozen binding (including original command digest, provider and original actor), state, attempts, nextAt, leaseOwner, leaseEpoch, leaseUntil, bounded lastReason. Unique identity within tenant/run/effect; equal binding deduplicates; conflicting binding is rejected and investigated. Do not reset backoff or manual review on duplicate enqueue.
- Audit: transition, queue identity, epoch, timestamp, sanitized reason. Never persist private keys, authorization headers, raw payloads, arbitrary URLs or callbacks. Use a separately scoped fixture query permission, not archive/dispatch permissions.

States: pending -> leased -> retry_wait | manual_review | candidate_recorded. Expired lease can be reclaimed if attempts remain; otherwise manual_review. candidate_recorded means local diagnostic recorded, NOT terminal business success, not proof of evidence authority. Manual review cannot authorize dispatch. No execute/create/refund operation in queue.

## Transaction contract
1. Enqueue from explicit frozen fixture inventory; record missing/duplicate or conflicting coverage as blocker; never silently drop missing effects.
2. BEGIN IMMEDIATE; select eligible task at nextAt <= trusted fixture now (including expired lease), verify scoped current query grant, advance monotonic leaseEpoch, increment attempts (count acquisitions), set owner/until, audit; commit. If exhausted, mark manual_review.
3. Outside transaction, use only configured read-only Provider lookup for original command. Rebuild current policy and a fresh challenge per attempt. Real external query capability and current authorization at resource boundary are not yet proved.
4. BEGIN IMMEDIATE; require exact task, owner, epoch, state=leased, now < leaseUntil and current scoped grant; update outcome and audit together. Expired/stale worker cannot complete, even when its signature is valid. Lease is a local queue fence, NOT remote authorization or exactly-once query.
5. Timeout or signed_unknown -> bounded exponential backoff with jitter (deterministic injected clock/jitter for tests); signature/binding/rollback/fork failures or conflicting evidence -> manual_review; only fully matched experimental candidate -> candidate_recorded. Retry budget exhaustion -> manual_review; unknown error fails closed. No automatic requeue from manual_review. Persist diagnostics only; no Ledger/Command/Control mutation.
6. A query may be repeated after crash or lease expiry. The external query endpoint must actually be side-effect free; never call a create endpoint to discover a result. NO_GO in all modes. No production authorization, real provider calls, or proof of distributed lease safety.

## Noon acceptance contract
- Duplicate enqueue is idempotent; changed immutable binding is rejected.
- Two SQLite connections, single claim before expiry; expired claim yields new epoch; old worker completion rejected even with same owner ID.
- No completion at exact lease expiry, no query while waiting for nextAt, cap attempts including crashed claims; restart preserves state.
- Revoked/missing grant rejects claim/completion; audit insertion failure rolls back transition.
- Signed unknown/timeout schedule query-only retry; security/integrity failures go to manual_review; matching fixture records candidate only.
- Production guard precedes dependency reads; no dispatch/compensation, no publish authority.
- Time is injected fixture time; host wall-clock regression, rollback of whole DB, independent grant service race, and actual provider read-only guarantees remain unresolved.

## Evening plan
Compose queue diagnostics with Day 101 prior blockers and an explicit inventory coverage check. Use persisted test snapshots; never clear blockers because queue is empty or all candidates recorded. Test stale completion, budget exhaustion, missing inventory and security conflict. Keep production NO_GO.
