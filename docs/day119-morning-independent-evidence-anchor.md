# Day 119 morning — Independent evidence anchor (isolated lab, NO_GO)

Date: 2026-12-18. Week 17 / Day 119. Read main at 3470fb6cc63798cf8da6c6aaea690510c378e6b9. Day 118 code-test CI [50027674155](https://github.com/qianduandaren-oss/AgentAIwechat/actions/runs/50027674155) completed success; runtime-tests completed success. Day 118's three articles were read. Day 119 morning/noon/evening article paths and this doc were absent at initial lookup.

## Existing seams
- `sqlite-evidence-reader.ts` materializes projection and ordered audit rows from one read-only transaction.
- `sqlite-business-evidence.ts` exports `verifyStoredLookup`; its callbacks allow verification of the same captured snapshot without rereading SQLite. `business-outcome.ts` checks the narrow single fresh lookup, not provenance; audit timestamps and idempotency key values are not independently bound.
- Day 93 `recovery-writer-inventory-audit-anchor.ts` compares a candidate watermark, explicitly unauthenticated. Day 94 `recovery-writer-audit-gateway-pinned-watermark.ts` checks a configured key and pinned sequence in a test double, not external authority. Day 106 `recovery-writer-evidence-manifest.ts` constructs deterministic bytes; Day 107 `recovery-writer-evidence-provenance.ts` binds digest, purpose, revision and validity to an independently provisioned lab anchor. Keep those release-review contracts unchanged.

## Proposed narrow business lookup experiment (not implemented)
Use a domain-separated, versioned encoding with a fixed ordered tuple of strings/null and arrays: domain, traceId, exact stored projection payload, ordered audit row tuples (event_id, trace_id, exact payload). Preserve raw JSON strings; no parse/re-serialize before hashing. Bound input size and validate shape. No claim of full JCS or whole DB/file integrity. Scope includes policy and resource versions, and purpose synthetic_lookup_review. Pin exact expected head revision and SHA-256 from a separate test authority; do not trust the DB or a digest recomputed from suspect rows as its own anchor. Bind expected trace and scope; require nonexpired independent anchor and matching trusted head; reject missing, malformed, stale, mismatched or ahead-of-head candidates. No real key/authority in this experiment; fixtures only. A matching anchor is not a live execution attestation or authorization.

Read one snapshot once, close SQLite, check independent pin and hash the captured values, then use verifyStoredLookup and decodeAuditRow on those very same values. Avoid a second DB read after verification. Preserve old entrypoint and historical contracts. UNKNOWN must still fail closed without a DB read. A locally consistent modified audit timestamp or a changed audit ID paired with a matching projection auditId may pass the original business verifier; it must fail against the original independent digest. A valid old snapshot and its old anchor must fail when the independently provisioned current head differs. If the DB and authority both roll back/are compromised this test cannot detect it. Real authenticated authority, durable rollback-resistant head, revocation, trusted clock and key lifecycle remain future work.

## Planned checks
1. Untouched D fixture + correct pin: local business acceptance and lab anchor match; no release/resend authorization.
2. Coherent local rewrite that still passes verifyStoredLookup: reject anchored read.
3. Different trace/versions/purpose; absent pin; expired pin; rollback to an old digest/revision; higher unrecognized revision: reject.
4. Keep existing missing DB/table, UNKNOWN, read-only/WAL, four crash barriers and 28 independent recovery invocations; verify no extra business operations or logical row changes.
5. Exact snapshot hash and verification use the same captured bytes. No new Runtime, no production cutover, no real model.

No new code/test executed in this conceptual morning lesson. Historical Day 109–112 integration and complete Day 113 baseline remain unverified. Noon: implement the lab pin gate reusing existing reader/decoder/verifier; evening: adversarial regression and Week 17 checkpoint.
References: https://www.rfc-editor.org/rfc/rfc8785.html ; https://theupdateframework.github.io/specification/latest/ (version/expiry principles only, not a TUF implementation).
