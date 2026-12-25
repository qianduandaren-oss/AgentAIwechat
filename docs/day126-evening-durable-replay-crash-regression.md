# Day 126 evening — Durable replay and transaction fault regression (Week 18)

2026-12-25. Opt-in synthetic admission lab; production NO_GO.

Code under test: e531a6574728f3dc62aeb32792973b0f5544812c, scripts/day117-process-crash-test.mjs. Existing Day 126 noon root-ingress.ts unchanged. Noon SHA 14bf48ba77b35db55c0c87909ff8954c74f2fb56 Runtime Tests 51721437868 and Baseline Evidence 51721437894 completed successfully. Evening CI 51767662300 / 51767662458 must be evaluated against the new SHA, not inferred from noon.

## Assertions added

- Test-only BEFORE INSERT audit trigger RAISE(ABORT): explicit transaction rollback restores pin1, zero nonces/audit, no receipt signing.
- Second connection holds BEGIN IMMEDIATE: competing writer fails, state unchanged.
- Receipt signer throws after COMMIT: pin2 and both records persist.
- Close and reopen: same signed wire rejected as INGRESS_REPLAY; second connection also rejects.
- Fresh signed request via full recovery path: MATCH and positive business SQL probe.
- Revoke via one connection: other connection rejects and full recovery yields ROOT_UNAVAILABLE, zero business SQL.
- Negative control: restore only a disposable, closed root database from its pre-admission copy; ACL and nonce history revert and the same still-valid wire can advance again.

Commands: npm run test:day117-crash; npm run test:runtime-integration; npm run baseline && npm run baseline:gate.

## Week 18 checkpoint (Day 120–126)

120 baseline evidence and fixture repair; 121 independent authority and bounded waiting; 122 authenticated signature, nonce/scope and validity; 123 persistent watermark CAS and dual rollback counterexample; 124 independent root with signed receipt and no fallback; 125 signed client ingress, exact permit and revoke ordering; 126 same-transaction ACL/permit/nonce/watermark/audit and persistent regression. Next: Day 127–133, root recovery and operational boundary: integrity and recovery evidence, bounded request history, independent anchors, key lifecycle, observability, deployment review and release matrix.

Checkpoint: Day 126 completes the Week 18 lesson sequence, not production acceptance. AgentAIwechat has opt-in authority, signed adapter, durable watermark, external root and SQLite admission. Keep legacy entry points unchanged until migration proof. New CI must be checked by SHA. Still open: root database rollback, actual process/OS crash of root admission, durable independent authority, real IAM, trusted time, nonce lifecycle, legacy bypass and Day 109–112 historical gaps. Continue Day 127 without repeating prior lessons; prioritize unresolved evidence. No production authorization.

SQLite atomicity is not anti-rollback against restoration of a valid old database. Two connections in one process are not a multiprocess race; no actual power-loss or deployed service claim. SQL probes are not OS file-open probes. No credentials committed.

Reference: https://www.sqlite.org/lang_transaction.html
