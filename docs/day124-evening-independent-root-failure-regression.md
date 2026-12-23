# Day 124 evening — Independent root failure regression (synthetic NO_GO)

Date: 2026-12-23 (Asia/Shanghai). Code commit: eee8f902c9562b572b54fd1645b5054e12c9200b.

The opt-in signed root must remain the only watermark decision source. The public decision-only port remains compatible; internally the signed adapter retains the frozen receipt (decision, issuedAt, expiresAt). Only MATCH/ADVANCED create a final synchronous guard in the trusted-head observation. After the authority clock and head validity checks, the root clock is sampled again before invoking the business reader. Invalid, expired or not-yet-valid root time rejects; a throwing clock rejects. This is a pre-read guard, not a hard deadline for the entire SQL operation or a distributed transaction.

The existing D-point integration tests now include:
- A genuinely signed previous root response replayed against a different nonce: ROOT_UNAVAILABLE, no business SQL.
- Final root time equal to expiry, before issuedAt, or NaN: ROOT_RESPONSE_OUTSIDE_VALIDITY; throwing clock: ROOT_UNAVAILABLE. At issuedAt: ACCEPTED, positive SQL control.
- Deliberately non-cooperative remote fixture: caller returns ROOT_TIMEOUT and aborts; the fixture later commits revision 4, without changing the returned report or executing local SQL. Fresh observation rejects revision 2 and accepts the matching revision 4 anchor; no rollback of the root.
- Explicit root rollback to pin1 with old business rows: ACCEPTED, a negative security control.

Run npm run test:day117-crash and npm run test:runtime-integration; npm run baseline && npm run baseline:gate. Runtime Tests #51304494618: Build, Runtime contract checks, and Production runtime integration checks succeeded at inspection. Full workflow and Baseline Evidence #51304494617 were still running at that inspection. Prior noon baseline #51243046032 completed successfully with seven exit codes 0, evidenceValid=true, CANDIDATE_PASS, publishAuthorized=false; that evidence is not evidence for the evening SHA.

Root fixture is in-memory and independently keyed, not a deployed persistent external service. No proof of remote request authorization, multi-process durability, protected backup/restore, trusted clock, key rotation, network streaming bounds, cross-store atomicity, globally latest read or OS-level no-open. Legacy entry points remain. Production NO_GO, full acceptance INCOMPLETE.

## Verified evening evidence
Baseline Evidence #51304494617, job 158487604071 completed successfully. Raw report at 2026-12-23 18:03:15 CST binds code SHA eee8f902c9562b572b54fd1645b5054e12c9200b: seven PASS, all exitCode=0, evidenceValid=true, CANDIDATE_PASS, publishAuthorized=false. Uploaded artifact #17648729524; ZIP not independently downloaded or hashed. Runtime Tests #51304494618 was still running, with build, contract and integration steps successful. Documentation-only descendants are not covered by this SHA's baseline.
