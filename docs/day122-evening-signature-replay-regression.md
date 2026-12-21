# Day 122 evening — signed authority replay and validity handoff (2026-12-21)

Synthetic NO_GO experiment. Code SHA 80fd00d08a0b75395b33266198395945421339dd. Day 122 morning design and noon adapter remain in place; no production Runtime changes.

- Reuse the existing D-point process-crash regression. A previously valid signed response is replayed unchanged against a new nonce; the second request must reject without exec/prepare. Four wrong scope fields are modified **before** signing with the trusted lab key and rejected.
- Preserve the signed response interval as frozen responseValidity metadata, separate from the exact anchor. The authority wrapper validates and rechecks the interval using its pre-read clock; at responseExpiresAt or before issuedAt, reject AUTHORITY_RESPONSE_OUTSIDE_VALIDITY without SQL. Do not mutate the anchor expiry. Old lab adapters retain their existing contract; this is not a universal authentication guarantee or a deadline covering the entire SQL read.
- A deferred transport returns a correctly signed reply only after the 25 ms caller timeout. The test checks one call, aborted signal, no wrapper clock or SQL calls before/after late settlement. 2 s watchdog; no claim that an actual remote operation stops.
- Reuse the coherent two-revision fixture: accept current revision 2 with a fresh signature, roll back logical rows, re-sign previous revision 1 for a new nonce and assert ACCEPTED as a security counterexample. Persistent independent version floor still required.
- SQL spy measures exec/prepare only; fixture restores original rows. Existing SIGKILL matrix and production defaults unchanged.

Run: npm run test:day117-crash; npm run test:runtime-integration; npm run baseline && npm run baseline:gate.

Evidence as recorded at documentation time: noon SHA 5370207 baseline run 50724887117 completed successfully (seven checks exit 0; evidenceValid=true, CANDIDATE_PASS, publishAuthorized=false). Evening SHA 80fd00d08a0b75395b33266198395945421339dd Runtime Tests run 50776233482 Build, Runtime contract and Production runtime integration steps completed successfully; Baseline Evidence run 50776233403 was in progress. No production authorization. Final documentation SHA requires its own CI.

Repository incident: initial Git tree creation accidentally omitted base tree and briefly produced incomplete main commit 3ca2c4b. Restored full parent tree with the three intended changes in 80fd00d08a0b75395b33266198395945421339dd, without rewriting history. Recursive tree comparison against noon SHA verified 842 non-tree entries on each side, not truncated, only the three intended paths differ. The intermediate commit is not a valid checkout for use.

Open: real external trust service, streaming transport limits, trusted clock, key lifecycle, durable monotonic watermarks, old recovery entry-point migration, historical integration gaps. Full acceptance INCOMPLETE, production NO_GO. Reference: RFC 9421 section 7.2.2 (https://www.rfc-editor.org/rfc/rfc9421.html#section-7.2.2), principles only, not an HTTP Message Signatures implementation.
