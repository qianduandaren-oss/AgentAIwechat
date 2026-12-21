# Day 101 morning — Provider-signed receipt and independent journal anchor (2026-11-30)

## Existing boundaries
- Day 100 observeDay100Journal produces local fixture evidence, not Provider-signed receipts.
- Day 98 classifyDay98InflightEffect classifies observations; Day 99 archive saves candidates. Neither establishes source authority.
- Day 94 gateway canonical encoding/Ed25519/challenge/pinned watermark and Day 95 key lifecycle are design precedents, not interchangeable signed domains.
- recovery-remote-receipt-review.ts assumes a trusted adapter; do not promote Day 100 candidates into that interface or bypass the finalizer's ACL.

## Proposed v1 contract (not yet an implemented API)
- Server-generated fresh random challenge bound to exact query scope and expiry; verify against outstanding server request. Domain agent-ai/recovery/provider-receipt/v1. Use explicit canonical encoding, bounded typed fields, strict signature decoding and Ed25519.
- Bind tenant/run/original actor, provider/key ID, deployment/release/attempt/barrier/resource, command/effect/idempotency key, command digest, original fence and target floor/barrier digest.
- Stable receipt identity and historical result are separate from a freshly signed query envelope. For applied, bind journal ID and commit ordinal; for final not_applied, require a Provider-supported no-late-commit guarantee. Unknown remains unknown. Bind result and journal head digest/ordinal into signed bytes; require a separately validated relation between historical event and reported head. A challenge authenticates a query response, not event time.
- Public key, authorized provider/resource scope, active key policy and independent minimum head come from server-owned dependencies, not reply. Verify key type and SPKI pin; check challenge, time bounds, scope and signature; check policy change and report conflicts. Do not claim cross-domain atomicity.
- Compare only the same persistent journal. Lower head than independent pin: rollback suspect; same ordinal/different digest: fork suspect; higher ordinal: require authenticated continuity proof, not just a larger integer. Exact pinned match proves fixture consistency only; anchor may be stale. Verify historical event membership, not merely ordinal less than head. Day 100 journal currently lacks a cryptographically linked head; use explicitly labelled synthetic digests in noon lab.
- Signature, freshness, event inclusion, independent anchor and current authority are separate. A fresh signature can sign rolled-back data. No automatic resend, true receipt finalization, production authority, or release.

## Noon/evening acceptance
Generate ephemeral Ed25519 keypairs in process; sign fixed v1 fixture envelope. Test wrong key, tampering, cross-domain/command binding, wrong challenge, expiry, signed lower head, equal-height conflicting digest, unproven higher head, missing event inclusion and absent anchor. Then compose read-only diagnostics with Day 98/99/100; preserve existing blockers and reject production before touching dependencies. Any exact match remains isolated HOLD/NO_GO; no secrets in repository.
