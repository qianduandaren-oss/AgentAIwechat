# Day 122 morning | Authenticated Authority Response | 2026-12-21

## Starting evidence

- Main before this lesson: eed9525ba3a44895a3d9b6dddfc5edbaf2504091.
- Runtime Tests #50610507646 and Baseline Evidence #50610507704 completed successfully. Baseline job 156165588909 logs contain seven PASS entries, exitCode=0, evidenceValid=true, CANDIDATE_PASS, publishAuthorized=false for that SHA. Artifact 17359543571 metadata matches the SHA; ZIP bytes were not independently verified.
- Day 121 evening article was fetched. The three Day 122 article paths returned 404 before this run.

## Existing contracts to retain

- lookup-authority.ts: LookupAuthority.getHead(request, signal) returns unknown; the recovery wrapper snapshots scope, bounds the asynchronous wait, samples time after the response, validates shape and scope and delegates to recoverAnchoredLookup.
- sqlite-anchored-evidence-reader.ts: exact candidate/head revision, digest, scope and validity matching; one read-only snapshot, then business verification.
- recovery-writer-audit-gateway-contract.ts (Day 94): Ed25519, 32-byte locally generated challenge, explicit signed field order.
- recovery-writer-audit-gateway-pinned-watermark.ts: independent configured SPKI fingerprint and watermark; injected lab peer observation is not real channel authentication.
- recovery-writer-evidence-provenance.ts (Day 107): independently supplied scope, purpose, revision, validity and manifest digest.

Day 94/107 are release-review experiments with different domains and scopes. Do not reuse their signed payloads as lookup authorization or change their semantics.

## Proposed narrow v1 protocol (design only)

Keep the existing LookupAuthority port. A trusted caller creates a signed-response adapter with a fixed Ed25519 public key and independent SPKI SHA-256 pin, expected authority ID/key ID, fixed transport, clock and response limits. No response-driven key lookup, algorithm negotiation, URL selection or private-key storage in the client. Signer in the lab uses ephemeral generated keys and a head provisioned independently of the candidate DB.

For each call generate a fresh 32-byte random nonce (64 lowercase hex characters). Freeze the request: domain agent.lookup.authority.response.v1, authority/key IDs, purpose, traceId, policyVersion, resourceVersion, nonce. Transport accepts that request and the existing AbortSignal, returns bounded UTF-8 JSON bytes. Parse exactly once, validate shape, create a private primitive-field copy, reject malformed values and extra fields for this narrow schema. Verify and consume that same copy, not the original response. Max response 64 KiB (a future real transport must enforce while streaming, before materialization). Canonical signing input is UTF-8 JSON of a fixed-order array:
```text
[domain, authorityId, keyId, nonce,
 purpose, traceId, policyVersion, resourceVersion,
 revision, sha256, notBefore, expiresAt,
 issuedAt, responseExpiresAt]
```
All text and numeric fields are bounded; nonnegative safe integer epoch milliseconds, revision > 0, valid head interval. Domain/purpose/scope and configured IDs must match the request. Explicitly require Ed25519 key type, canonical Base64 encoding of exactly 64 signature bytes (decode and re-encode), verify with node:crypto verify(null, bytes, pinnedKey, signature). Sign all fields that drive acceptance. Compare head and response windows with a fresh trusted time sampled after transport; proposed lab policy: issuedAt <= now < responseExpiresAt, positive response TTL <= 60 s, and notBefore <= now < expiresAt. The fixture assumes aligned clocks; future skew policy must be explicit. Abort before returning if cancelled; outer wrapper remains responsible for bounded wait and ignoring late results.

An invalid envelope rejects from the adapter, mapped to AUTHORITY_UNAVAILABLE by the existing wrapper; no SQL or fallback. The adapter's internal reasons can be checked in isolated tests without leaking raw replies or keys. Valid signature and nonce bind one response to one query; a signer can still freshly sign an old revision. Durable trusted revision, revocation, real transport authentication and trusted clocks are separate work (Day 123+). The client must never hash the candidate DB to create its trusted head.

## Planned test matrix (not run)

- Correct provisioned signer, fresh nonce and matching scope: existing synthetic lookup acceptance.
- Tamper digest or expiry, foreign signer with same claimed key ID, wrong scope/domain, missing or malformed signature, expired reply: reject before SQL.
- Replay a previously correctly signed response into a new request: nonce mismatch.
- Correctly re-sign an old revision using current nonce: signature alone may pass; independent revision fence not yet implemented. Do not claim rollback protection from challenge alone.
- UNKNOWN, timeout, late response: retain Day 121 behavior. Positive SQL probe and zero exec/prepare on rejected requests, not a claim about OS open syscalls.

References: RFC 9421 (January 2024), sections 3.3.6 and 7.2.2, https://www.rfc-editor.org/rfc/rfc9421.html ; Node.js 22 crypto API https://nodejs.org/docs/latest-v22.x/api/crypto.html . This is a small application-specific lab encoding, not an RFC 9421 HTTP signature implementation.

## Scope

Morning documentation only. No executable change, actual external authority, real model, new test or production authorization. Keep old entry points under review; historical Day 109–112 gaps still not verified. Full engineering acceptance INCOMPLETE; production NO_GO.
