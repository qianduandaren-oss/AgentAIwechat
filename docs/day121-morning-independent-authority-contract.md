# Day 121 morning — Independent Authority Contract (2026-12-20)

## Verified starting point
Main at cb93aa77b0d6edac896e1893ea942ab4afc3a1a9. Baseline Evidence run 50473597070 and Runtime Tests run 50473597030 completed successfully. Baseline job 155739983222 raw report has seven PASS/exitCode 0, evidenceValid=true, CANDIDATE_PASS, publishAuthorized=false. Artifact 17304650047 exists and is not expired; archive bytes not independently downloaded or rehashed.

## Existing contracts
- sqlite-anchored-evidence-reader.ts: recoverAnchoredLookup(path, scope, knowledge, candidate, head, now); head is caller-supplied, validates exact revision, digest, scope and validity, captures one read-only snapshot and invokes verifyStoredLookup on those rows.
- sqlite-business-evidence.ts: LookupScope carries traceId, policyVersion, resourceVersion and full policy; RecoveryKnowledge unknown must reject before reads.
- recovery-writer-audit-gateway-contract.ts and recovery-writer-audit-gateway-pinned-watermark.ts: lab Ed25519 challenge, separately provisioned policy, peer observation and pinned watermark; release scope differs and no GO branch exists.
- recovery-writer-evidence-provenance.ts: independent lab anchor binds purpose, scope, commit, exact revision and validity. Do not repurpose release contracts as lookup authorization.

## Proposed isolated lookup authority contract (design, not implemented)
Use a distinct read-only authority port taking only server-owned lookup identity (purpose, traceId, policyVersion, resourceVersion), and AbortSignal. No path, candidate digest, model-provided endpoint, or candidate key in the authority request. Transport returns untrusted bytes/unknown; a separately configured adapter validates bounded shape, authenticated source, signature/challenge as applicable, scope, validity and trusted current revision. Lab adapter clearly labeled, independent fixture pre-provisioned, not a real trust domain.
Only hand the existing reader a private validated head snapshot, the original candidate and trusted scope. Sample trusted clock at verification after I/O; reject invalid or expired head. No DB connection before unknown/failed authority checks. Use a bounded request deadline and cancellation; AbortSignal alone does not force a noncooperative adapter to stop, so also bound the caller's wait and ignore late responses. No fallback to local hash or old unanchored recovery; no model/tool invocation, resend, or release authorization. A valid historical head is not proof of latest head: durable independent monotonic state is future work. No remote requests during SQLite transaction.

## Planned acceptance matrix (NOT_RUN)
- Unknown knowledge: EFFECT_UNKNOWN, zero authority and DB calls.
- Missing/unavailable/timed-out/malformed authority: NOT_ACCEPTED, zero DB calls.
- Wrong purpose/trace/policy/resource or invalid/expired head: NOT_ACCEPTED.
- Candidate revision differs from independently returned current head: NOT_ACCEPTED using existing reader reason.
- Matching fixture head and original synthetic evidence: existing FRESH_LOOKUP_VERIFIED, not production authority.
- Delayed reply after deadline: no late acceptance, no fallback.
- Prior seven fixed baseline checks and existing fault matrix remain unchanged.

References: https://www.rfc-editor.org/rfc/rfc9334.html (role separation, freshness); https://nodejs.org/download/release/v22.15.0/docs/api/globals.html (AbortSignal).
No new runtime code or tests in morning; no live authority, no production credentials, no release authorization. Historical Day 109–112 gaps and older recovery entry points still require audit. Next: implement lab port/wrapper and deterministic failures using existing reader, then run regression.
