# Day 133 evening / Week 19 — durable policy transition regression

Date: 2027-01-01. Synthetic single-writer lab; production NO_GO.

## Regression contract
The existing checkPolicyTransition() remains and checkPolicyTransition(true) runs the same real v3 Runtime with temporary root.sqlite and anchor.sqlite files. Before A→B, inject an ABORT on the anchor record UPDATE (after certificate INSERT); require zero certificates, original SEALED anchor and unchanged root commitments both before and after reopening. Then commit A→B, reopen, retain the A-era management history, execute B's permitted operation and seal. Commit a separately governance-signed B→A as generation 2 (not restoration of a stale anchor). Verify clock rollback, replay, old-policy rejection, historical epoch intervals including migration gaps, and two retained admin records. Corrupt the first certificate signature, reopen and require both read and startup to reject; restore only in the disposable fixture.

Run:
```sh
npm run build
npm run test:day117-crash
npm run test:runtime-integration
npm run baseline && npm run baseline:gate
```
Test code commit 516bbc1620a87b03946019bfb4e4661ff90bf5b3. The first evening integration run failed because a test certificate exceeded the 60-second maximum window (60,500 ms); corrected expiry to 60,500 for a 500 ms issue time. Noon CI was completed/success; evening CI must be verified for the evening SHA. No power-loss or remote custody claim.

## Week 19 checkpoint (Day 127–133)
127 sealed startup and root commitments; 128 persistent time floor, bounded nonce retention; 129 independent OPEN/SEALED anchor and CAS; 130 client key rotation and permit revocation; 131 signed admin commands, ACL revision and replay defense; 132 canonical policy content pin; 133 governance-approved transitions, journal and historical epoch ownership. Existing Stateful Agent root Runtime and Day 117 regression matrix continue to evolve.
Next: Day 134 historical management signature verification; Week 20 historical policy/authorization evidence, trust custody, failure reconciliation and production readiness. Keep candidate evidence separate from release authorization. No old-anchor migration, governance key rotation, complete historical signature or semantic replay, enforced exclusive root custody, independent remote anchor, distributed fencing, dual-file rollback defense, OPEN reconciliation or full historical archive audit.
