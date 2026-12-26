# Day 127 evening — Stale Root Recovery Regression (2026-12-26)

## Scope
Offline sealed startup, synthetic independent witness, disposable root files and existing Day 117 D-point integration. Runtime protocol unchanged. Code SHA 458621fda086680900e0d4e46454c6cf013e53fb. Noon SHA 2ba2268b640c0cb0c40da15caf0f702f4e6fbd75: Runtime Tests #51894030046 and Baseline Evidence #51894030172 completed successfully; baseline log records seven exit codes 0, evidenceValid=true, CANDIDATE_PASS and publishAuthorized=false.

## Regression contract
- Close a seeded root, copy its backup, advance and verify it equals the trusted seal, close, restore the old backup, reopen. integrity_check returns ok, digest differs from current seal, gate refuses. Full recovery via the rejected gate returns ROOT_UNAVAILABLE with zero business SQL and no receipt signature.
- Change one permit digest and one nonce expiry separately, keeping row counts unchanged. Both must change the logical digest and fail with ROOT_RECOVERY_STATE_MISMATCH. Restore fixture state after each test.
- Freshly sign wrong challenge, expired proof, and use wrong private key: ROOT_RECOVERY_EVIDENCE_INVALID. Signed UNSEALED or noPending=false: ROOT_RECOVERY_UNCERTAIN.
- Witness promise times out, signal aborted; late valid response cannot hand off a handler or sign a receipt. State remains unchanged.
- Change ACL revision during witness await, return original proof: second digest refuses. Restore test state.
- TEMP root_meta shadow: ROOT_RECOVERY_INTEGRITY_FAILED before witness fetch. Then remove shadow.
- Positive control retained: current sealed root hands off handler; full signed recovery with positive SQL; old seal no longer matches after serving.

Run npm run test:day117-crash or npm run test:runtime-integration. CI: https://github.com/qianduandaren-oss/AgentAIwechat/actions/runs/51931503931 and https://github.com/qianduandaren-oss/AgentAIwechat/actions/runs/51931503932 . Check current code SHA and logs; presence of assertions is not a test result. No live external witness, durable online seal protocol, trusted time, enforced OS ownership, startup bypass migration, or power loss test. Synchronous digest work is not bounded by the witness timeout; late fetch may still perform external work. SQL probe is not proof of no OS file opens. Production NO_GO.

Next: Day 128 nonce lifecycle, expiry boundary, capacity and relation to sealed audit state. No deletion without a trusted time and replay-retention contract.
