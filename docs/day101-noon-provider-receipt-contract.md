# Day 101 noon — signed Provider receipt fixture (2026-11-30)

The isolated review reuses Day 98 intent validation and Day 99 fixed intent encoding. Ed25519, a fresh random challenge, a bounded lifetime, independent SPKI pin and scoped key policy are checked separately from journal head and membership. Policy is snapshotted and reread after the asynchronous query; this does not establish atomic authorization or eliminate ABA across services.

The independently supplied minimum head and membership tuple (head, stable event digest) are synthetic test assertions; Day 100 has no cryptographic inclusion or continuity proof. A larger head is always unproven here. Signed final absence is still nonauthoritative, and signed UNKNOWN remains UNKNOWN. No actual Provider, receipt finalizer, archive write or release authorization is invoked. Never filter failed rows out of a reconciliation inventory.

Run: npm run test:recovery-writer-provider-receipt-contract. Ephemeral keys only; no credentials committed.
