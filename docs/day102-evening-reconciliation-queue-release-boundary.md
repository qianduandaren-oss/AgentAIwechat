# Day 102 evening — Leased original-receipt queries and release diagnostics

2026-12-01. Isolated Recovery Runtime exercise; production remains NO_GO.

- The caller supplies the explicit frozen inventory, one query-only Day 101 input and current query actor per effect. Duplicate effect IDs, mismatched deployment/release/attempt and mismatched frozen binding reject the entire plan before a Provider query. This is fixture coverage, not independently authenticated inventory.
- Queue rows and scoped grants are seeded separately by the lab control plane. Each claim counts against the existing three-claim budget. A local lease check immediately before the callback catches observable expiry or revocation; the remote call is outside the transaction. This does not fence a remote service or guarantee a remote deadline.
- The worker invokes the Day 101 signature/anchor check once per acquired lease. A typed fixture timeout becomes query_timeout. Missing archive data does not prevent the original-receipt lookup, but still blocks release diagnostics. No automatic dispatch or business terminal update is implemented.
- Day 101 composition consumes only the in-process diagnostic map in this path, without a second Provider query. The optional map is an advisory lab seam, not authenticated evidence. Day 99/98 and earlier blockers survive.
- The queue completes with the current owner, epoch, grant revision and deadline; local event conflict enters manual review, retryable reasons back off, and matching candidates may be recorded without conferring authority. If completion fails, returned query observations are still advisory; they are not a committed queue result. Terminal candidate rows are not automatically re-queried. The durable queue stores diagnostic codes, not signed replies or event proofs.
- No production queue access or Provider query; action=hold, publishAuthorized=false, automaticResend=false. External query side-effect freedom, authenticated inventory, independent rollback protection and cross-domain authorization remain unverified.

Regression commands:
```bash
npm run test:recovery-writer-reconciliation-queue
npm run test:recovery-writer-historical-evidence-archive-release-boundary
```

The second command now covers the signed Journal/archive fixture plus one-query composition, missing/incorrect inventory, UNKNOWN with missing archive, bounded retry, typed timeout, signed local event conflict, denied grant, revocation before query, expired lease completion, production skip, and unchanged simulated side effect count.
