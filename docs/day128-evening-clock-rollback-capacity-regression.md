# Day 128 evening — Clock rollback and capacity regression

2026-12-27 · Week 19 · opt-in v2 lab, NO_GO for production.

Run `npm run test:day117-crash` or `npm run test:runtime-integration`. The existing crash matrix awaits the Day 128 retention suite.

## Contract
- A DELETE trigger abort must roll back the preceding time_floor update and preserve the canonical digest; remove the fixture trigger before digesting.
- Reject invalid batch values; batch=1 removes exactly one eligible hot record in deterministic order; retain the still-valid nonce and all history.
- Close/reopen the temporary file: floor and digest persist; clock rollback and freshly signed historical nonce are rejected.
- A pinned synthetic witness signing the pre-prune digest must not authorize the post-prune database; a current proof with clock below floor is uncertain; a current proof with valid clock allows the original handler.
- Seed 9995 logically consistent expired audit rows directly as a capacity fixture (not signed request throughput). A real signed admission advances 9999 to 10000, then pruning makes hot count zero without freeing audit capacity. Reject the next unique request with no state or receipt changes.

Code checkpoint: fdbdc95c0b13454e906aab2d4f4badb6529e91f7. Verify CI by exact SHA. These checks are not a power-loss test, performance benchmark, independent witness deployment, trusted time source, anomaly detection or proof of online sealing. No v1 migration, history archival or production bypass removal. Root-wide rollback still requires independent evidence. Day 129: independent audit anchor and recovery proof.
