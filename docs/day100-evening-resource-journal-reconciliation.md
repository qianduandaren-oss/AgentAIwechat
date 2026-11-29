# Day 100 evening — Durable journal reconciliation (2026-11-29)

The noon build failed TS2339 because the repository's local assert shim lacks notEqual. Use assert.ok(a !== b), retaining the inequality assertion.

## Contract
- Day 97 reads paired effect/install events in one local SQLite transaction. No cross-resource snapshot or anti-rollback guarantee.
- Day 100 bridge accepts only isolated_lab; binds the frozen fixture intent to the original write and barrier. Fixture convention commandId=requestId and originalActor=principal; Provider metadata is a frozen fixture, not asserted by the journal.
- Missing effect => unknown, not final absence; missing install with applied => unresolved with appliedObserved. Mapping conflict/read failure returns no row and must remain a blocker, not silently dropped.
- Candidate receipt ID is a deterministic local event identifier, NOT a Provider receipt. Day 98 classifies; Day 99 archive stores synthetic candidate only. No real Ledger finalization, resend, or publish authorization.
- Tests: npm run test:recovery-writer-durable-resource-journal; npm run test:recovery-writer-resource-journal-reconciliation; npm run test:recovery-writer-historical-evidence-archive-release-boundary.
- The Day 99 regression keeps its original synthetic cases and adds one real local journal pair through the existing release review. Production remains NO_GO.
