# Day 108 evening — fail-closed bootstrap integration (2026-12-07)

Reuse the existing Day 99 composite SQLite regression, Day 105 matrix, Day 106 canonical bundle and Day 107 independently pinned fixture anchor. The trusted synchronous factory supplies already collected inputs only, not a Worker or live Provider. Its configuration must be test/mock with explicit isolated_lab mode. A successful lab evaluation is not execution attestation or release authorization.

Integration assertions:
- Production/unknown/missing mode: zero env reads and factory calls; profile mismatch and readiness failure: zero factory calls.
- Valid profile: exactly one factory invocation, matched anchor, HOLD; repeated checks remain read-only at the observed boundaries.
- Expiry at expiresAt: configReady and labInputsAvailable true but lab_evidence_rejected with anchor_outside_validity.
- Independently pinned unavailable monitoring bundle: lab_evaluated but observationTrusted false, R5/R6 remain unknown in the original bundle and blockers retained there. The bootstrap itself is not a matrix exporter.
- Synthetic factory exception: fixed lab_factory_failed without original detail.
- Existing end-of-case assertions check no extra Provider query, unchanged observable queue/incident snapshots and resource effect count.

Clean checkout reproduction:

```sh
npm ci
npm run build
npm run demo:runtime-config
npm run test:readiness
npm run test:recovery-writer-deployment-boundary
npm run test:recovery-writer-historical-evidence-archive-release-boundary
```

No new runtime module or CI entry is needed. Noon CI run 47745827429 completed successfully, including legacy configuration demo and Day 108 boundary checks. Evening assertions must be verified against the evening commit independently. The trusted launcher/factory, synthetic clock and fixture anchor are not actual OS isolation, secret manager, IAM, durable anti-rollback or production deployment. Snapshot comparisons are not a complete database write audit. No production authorization or automatic resend. Tomorrow: bounded model/tool/resource budget and accounting.
