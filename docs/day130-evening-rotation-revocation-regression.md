# Day 130 evening — Rotation & Revocation Regression (2026-12-29)

Opt-in v3, trusted local single writer, no production authorization. The existing Day 130 test calls the new persistent regression from the Day 117 crash matrix.

## Regression contract
- Two disposable file databases per case; temporary Ed25519 keys and fixed clock.
- Inject RAISE(ABORT) at the admin audit INSERT, after cutover or permit deletion. Drop the fixture trigger before computing the canonical commitments. Compare all commitments, key status projection, permit count, receipt count; the session closes and the durable anchor stays OPEN after reopen.
- On a successful cutover, reopen both files. Retired key ID cannot be staged again; stale revision and reused operation ID fail. Old signatures and cross-key nonce reuse are denied without changing commitments or issuing receipts.
- A synthetic prior SEALED anchor fails against the new root state. Fresh nonce with the new key succeeds, exact permit revocation survives reopen and rejects the next valid request.
- Modify an existing admin actor in a live fixture: business audit and admin count remain unchanged but the admin prefix changes. Seal fails and reopening OPEN refuses service.
- Direct handlers and raw SQL are trusted test probes only; no production bypass is authorized.

## Run
`npm run test:day117-crash` and `npm run test:runtime-integration`. Test code SHA 3a3df66de96952b8baeb7081faccc8f9a0016b22; inspect CI by SHA, not this documentation commit.

## Boundaries
This is statement-fault injection and close/reopen, not a power-loss test, actual external trust domain, remote admin authentication, root signing key migration, fencing, v2 migration, full admin event replay, or historical capacity solution. Explicit key revocation success and multi-client/multi-active seed behavior require further coverage. Initial seed may contain multiple active keys; the tested cutover only retires its selected old key. Same-directory dual rollback remains a negative control from Day 129. Production NO_GO.
