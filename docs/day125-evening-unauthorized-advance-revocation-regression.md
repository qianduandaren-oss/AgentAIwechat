# Day 125 evening — Unauthorized Advance & Revocation Regression (2026-12-24)

Synthetic single-isolate lab; production NO_GO.

## Implementation

Reuse Day 124 signed response adapter, Day 125 signed ingress and D-point fixture. Audit now records clientId, clientKeyId, deploymentId, revision, policySha256, aclRevision and decision at the admission commit. auditRecords() returns a frozen copy of frozen records; trusted fixture inspection only. No changes to the wire protocol or legacy recovery path.

## Regression matrix

| Case | Assertion |
|---|---|
| Request signed before client key revocation, admitted afterwards | INGRESS_UNAUTHENTICATED, pin/nonce/admission audit unchanged |
| Revoked client via complete recovery | ROOT_UNAVAILABLE, zero business SQL |
| Observe commits before revocation | ADVANCED preserved; new requests rejected; audit shows aclRevision 0 rather than current 1 |
| Receipt signer throws after commit | ROOT_UNAVAILABLE, zero business SQL, pin2 and nonce/audit committed |
| Retry same signed request | INGRESS_REPLAY, no extra mutation or signing |
| New authenticated request for same pin | MATCH, positive business SQL control |
| Recreate in-memory lab with correct pin2 but empty nonce state | MATCH on original still-valid wire: explicit negative security control |

Run `npm run test:day117-crash`, `npm run test:runtime-integration`, `npm run baseline && npm run baseline:gate`. Code SHA [1424aaed](https://github.com/qianduandaren-oss/AgentAIwechat/commit/1424aaed0bbe1b142d09b5c594fce49dd0bc9711). Noon baseline [51505454273](https://github.com/qianduandaren-oss/AgentAIwechat/actions/runs/51505454273) completed successfully; seven exit codes zero, evidenceValid=true, CANDIDATE_PASS, publishAuthorized=false. Evening [Runtime Tests](https://github.com/qianduandaren-oss/AgentAIwechat/actions/runs/51561844612) and [Baseline Evidence](https://github.com/qianduandaren-oss/AgentAIwechat/actions/runs/51561844671) were in progress at first inspection; consult their own SHA-bound results.

## Limits

Sequential orderings in a single isolate, not concurrent distributed transactions. Revocation removes a registered key, so current handler returns UNAUTHENTICATED, not FORBIDDEN. Already committed observations are never rolled back. Successful-admission audit only, not complete rejection/revocation audit. The recreated lab is not a process restart; nonce, audit and ACL state are not durable. No online independent permit issuer, authenticated management API, multi-process atomicity, rollback-resistant root, trusted clock, full key lifecycle or production cutover. Zero business SQL is an exec/prepare probe, not an OS-level proof. Historical gaps remain. Candidate baseline does not authorize publishing.

Next: Day 126 durable admission transaction and Week 18 checkpoint. Preserve exact version permission, nonce retention and atomic authorization boundary.
