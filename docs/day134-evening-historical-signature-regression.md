# Day 134 晚练：Historical Signature Regression (2027-01-02)

Week 20 / Stateful Agent Runtime. Extends the existing Day 117 integration matrix via checkSignedAdmin. Code commit: 33ac4f79bb265fec5a8498b47e7eeead8234d7ba.

## Acceptance contract

- Real temporary SQLite root and anchor files, real ephemeral Ed25519 keys. Positive controls reopen and verify history after the original live expiry without changing root commitments.
- Fixed pin: wrong signer, mismatched approval column, signed future epoch. Transition mode: same issuer ID but wrong historical key, signed migration-only epoch.
- Ordinary tampering is rejected by ANCHOR_STATE_MISMATCH. Disposable fixture-only matching commitment allows the test to reach the inner historical gate; never expose fixture edits as a production recovery path.
- Expected inner errors: ADMIN_HISTORY_SIGNATURE_INVALID, ADMIN_HISTORY_ROW_MISMATCH, ADMIN_HISTORY_INVALID, ADMIN_HISTORY_POLICY_MISMATCH. After rejection the anchor must remain SEALED with unchanged epoch and root commitments.
- Prior migration tests (including A→B→A) remain in the matrix. Legacy unpinned v1 is outside the new guarantee.

## Reproduce

```sh
npm run build
npm run test:day117-crash
npm run test:runtime-integration
npm run baseline && npm run baseline:gate
```

Check GitHub Actions by the code SHA, not the documentation commit. Tests assert startup rejection, not production authorization. No new runtime interface/schema; test-only changes. Current assumption: trusted exclusive writer and independent custody. No proof of actual historical execution time, semantic replay, historical anchor operation IDs, cross-file rollback defense, remote anchor, production fencing or OPEN reconciliation. Production NO_GO.

Next: Day 135 historical authorization semantic replay, with a trusted starting state and explicit distinction between cryptographic validity and state transition legality.
