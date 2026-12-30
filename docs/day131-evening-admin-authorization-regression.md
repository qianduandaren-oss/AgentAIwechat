# Day 131 evening — Admin Authorization Regression (2026-12-30)

Opt-in signed v3 admin lab. Start at f5e43d8; keep runtime unchanged. Extend the existing `checkSignedAdmin()` entry in `scripts/day131-signed-admin-test.mjs` with disposable on-disk root and anchor SQLite files, generated Ed25519 keys, and injected clock. Each negative scenario gets its own fixture because failures close the epoch session.

| Case | Expected |
|---|---|
| Exact same command in same epoch after success | ADMIN_STALE_REVISION |
| Current revision and epoch, re-signed used operation ID | ADMIN_REPLAY |
| Old epoch/context | ADMIN_COMMAND_INVALID |
| Current epoch, old anchor operation ID | ADMIN_COMMAND_INVALID |
| Clock moves from persisted 2000 to 1999 after opening | ADMIN_CLOCK_ROLLBACK |
| Admin audit insert ABORT after changing permit and floor | Full local rollback, anchor stays OPEN |
| Historical signature changed after sealing | ANCHOR_STATE_MISMATCH before OPEN |
| Valid signature but unapproved kind | ADMIN_SCOPE_DENIED |
| Unknown issuer ID | ADMIN_SIGNATURE_INVALID |

Close and reopen both files after a successful seal; compare full commitments, anchor, time floor and persisted envelope. For failures after OPEN, compare state, verify session closure and reopen into ANCHOR_UNCERTAIN. Historical signature tampering tests the sealed hash commitment, not independent historical cryptographic replay.

Run `npm run test:day117-crash`, `npm run test:runtime-integration`, `npm run baseline && npm run baseline:gate`. Code SHA e56f03bde357abd6d73e6e20daa3f797accad0f3; consult CI bound to that SHA, not this document, for actual results.

## Limits
Same-directory test files are not independent custody. No power-loss, production IAM, policy-content pin, historical signature replay, issuer rotation, fencing, OPEN reconciliation, or old-entry isolation. Fixed external policy version is assumed immutable, and denial closes the session (availability trade-off). STAGE scope-level authorization and global single-active-key policy are not implemented. Production NO_GO.
