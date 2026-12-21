# Day 119 noon — Anchored recovery reader (isolated lab, NO_GO)

2026-12-18, Week 17 / Day 119. Base 0abf4faf1221f364bd54e9e4ab1083bc4740e64d.
Day 118 code test CI 50027674155 completed successfully. Day 119 morning article exists; noon/evening absent at initial directory read.

## Contract
- New opt-in `recoverAnchoredLookup`, reusing `readLookupSnapshot`, `decodeAuditRow` and `verifyStoredLookup`; existing readers and release review modules untouched.
- Caller independently provisions trusted head, expected scope and integer millisecond clock; candidate cannot supply its own trust. Compare exact revision, purpose, trace, policy/resource version, digest and validity metadata. Validity is [notBefore, expiresAt).
- SHA-256 over UTF-8 of fixed tuple [domain, traceId, raw projection, [[event_id, trace_id, raw audit payload]]]. Single scoped audit; limit each payload to 65,536 JS code units and encoded tuple to 1 MiB. This bounds hashing, not SQLite materialization. Not full JCS or whole-file integrity.
- UNKNOWN and invalid anchor fail before database access. Open readOnly, capture one transaction once, close, compare digest, verify same rows. No model/tool call or fallback to unanchored acceptance.
- Matching lab pin is not signed execution attestation, authenticated authority, current authorization or durable rollback fence.

## Regression
Existing D fixture provisions an independent frozen pin from untouched snapshot before evening mutations. Check digest against independent test encoding; positive, ten metadata/validity rejections, UNKNOWN and missing database; compare logical rows. Retain four process crashes, 28 existing recoveries and Day 118 checks.
Run npm run test:day117-crash or npm run test:runtime-integration.
Coherent timestamp / paired audit-ID rewrite and full old snapshot + old anchor replay are evening tasks, not included yet.

No real provider, key, secret, production release or remote effect. Historical Day 109–112 integration and Day 113 complete baseline remain unverified. CI status to be read for actual commit; no pass claimed by this document.
Reference: https://nodejs.org/download/release/v22.12.0/docs/api/crypto.html
