# Day 123 morning — Persistent Trusted Watermark (2026-12-22)

Status: design only; isolated lookup lab; no production authorization.

## Verified starting point

main: 736fd6cb030d208cf0996fb0c5015cb97ad73541. Runtime Tests 50776427701 and Baseline Evidence 50776427746 completed successfully. Baseline job 156691609388 logs: seven PASS, all exitCode 0, evidenceValid=true, CANDIDATE_PASS, publishAuthorized=false; artifact 17426697177 associated with that SHA (ZIP not independently checked).

## Reuse

- Day 83 recovery-writer-trust-watermark-contract.ts: explicit preprovisioned anchor, lower revision reject, same revision + different digest reject, equal replay, advancing CAS.
- Day 83 recovery-writer-sqlite-trust-watermark-store.ts: durable SQLite load, explicit provisionTrustedAnchor, BEGIN IMMEDIATE CAS, exact expected tuple and strictly increasing revision. Originally designed for Writer policy; reuse only as a separate isolated lab store, not a policy migration.
- Day 94 recovery-writer-audit-gateway-pinned-watermark.ts: pinned minimum and peer/signature fixture; not a persistent advance mechanism.
- Day 107 recovery-writer-evidence-provenance.ts: exact trusted revision and validity, not a stateful store.
- Day 119/121/122 anchored reader, authority port, signed adapter: existing scope, response validity, deadline, and single snapshot checks remain.

## Proposed lookup watermark

Store a stable domain-separated scope key, revision, and digest of the canonical anchor (purpose, traceId, policyVersion, resourceVersion, revision, sha256, notBefore, expiresAt). Derive the scope key from a stable independently configured authority namespace and the complete lookup scope using SHA-256, with a fixed prefix; do not include nonce or rotating keyId. Exclude per-request responseValidity and nonce from the anchor digest. Changing anchor validity requires a new revision under this proposed contract. Resource/policy version changes are separate scopes; cross-scope rollback is not covered and requires trusted configuration/provisioning. Do not derive store path or provisioning from candidate input. No TOFU; missing/corrupt store or row fails closed.

Authenticate head and verify freshness/scope before any trust-state update; keep update outside a transport operation that may complete after timeout. Advance only from the authenticated authority observation, not candidate DB data. Record it before business evidence read, even if the subsequently checked business evidence fails; this is a trusted-head observation, not business completion. Preserve existing exact candidate/head checks. A failed commit or CAS conflict is not permission to proceed; bounded reload/re-evaluate or hold. Equal revision must match entire canonical anchor. A committed update survives process restart when storage is intact. It is not proof against restoring the trust DB or its filesystem, signer compromise, fast-forward poisoning, or global recency after the check's linearization point. Do not claim atomicity across trust and evidence databases. A stricter current-at-acceptance guarantee needs separate coordination. Store write is control-plane state, not business-effect replay.

## Proposed checks (not run)

- Explicit provision r1; observe signed r2; close/reopen; freshly signed r1 rejected before candidate evidence SQL.
- Same revision + same anchor accepted at watermark boundary; same revision + changed digest/validity rejected.
- Missing anchor, store unavailable, CAS conflict: hold; no auto-provision or fallback.
- Two competing connections: one stale CAS cannot overwrite higher revision; re-evaluate or hold.
- Signed head advance with failed evidence must not lower trust state; late response must not advance trust state.
- Restore only evidence vs restore both databases: latter is a documented negative security example.
- Existing SQL probe must distinguish trust-store SQL from evidence SQL; do not claim zero OS opens.
- Rerun fixed seven checks, retain SHA-bound reports.

References: https://github.com/theupdateframework/specification/blob/master/tuf-spec.md and https://www.sqlite.org/atomiccommit.html (principles only, not TUF implementation).
