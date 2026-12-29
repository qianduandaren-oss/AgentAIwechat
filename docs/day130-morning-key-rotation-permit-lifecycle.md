# Day 130 morning — Key Rotation & Permit Lifecycle (2026-12-29)

## Starting point
- main: 99a4ae1bc0604565f7e22d6c57a69eea8e913c37; Runtime Tests 52271915478 and Baseline Evidence 52271915446 completed successfully (workflow-level verification).
- v2 root-ingress: active key rows keyed by (client_id,key_id); revoke deletes key and scopes and increments acl_revision. Exact permits are provisioned as (scope,revision,digest); no dynamic lifecycle API. Nonce identity is (client_id,nonce), including historical audit checks.
- root-recovery-startup: v2 canonical full-state commitment includes schema and seven tables; audit genesis binds rootId, rootKeyId and schema version. root-audit-anchor: fixed root identity and v2; OPEN/SEALED CAS; no root key transition.
- external-root-lookup-authority: verifier pins rootId, keyId, Ed25519 public key and SPKI digest.

## Proposed lifecycle (design only)
Keep rootId and clientId stable; never recycle key IDs. Separate current authorization from verification of historically anchored evidence. A proposed v3 fresh-provisioned experiment has explicit key lifecycle (STAGED, ACTIVE, RETIRED, REVOKED; terminal IDs remain as tombstones), exact permit states (ACTIVE, REVOKED; no reuse of revoked identity), and monotonic auth revision. No v2 schema mutation or automatic migration. Old v2 default and test contracts stay intact.
- STAGED proves possession of the new private key through a domain-bound challenge and requires separately authorized control-plane approval. It cannot authorize ingress. Proof of possession alone does not grant scopes.
- Atomic cutover inside a trusted OPEN session: activate staged key with explicitly approved scopes, retire old key and advance auth revision once. No default overlap. New requests check active key and active exact permit in the same transaction as nonce, watermark and audit. Preserve historical nonce uniqueness across key versions. Retire/revoke does not erase audit, watermark or history.
- Permit removal is independent of key removal. No wildcard or implicit permit inheritance; reauthorization of a revoked exact triple requires an explicitly designed new generation (out of today's scope).
- Preserve existing admission audit history; proposed v3 lifecycle event history also commits exact actor/approval reference, operation ID, prior/new revision and changed records. State and lifecycle history must be captured in one stable transaction, with an independent anchor committing both histories. Unknown outcomes quarantine; do not reset OPEN. Admin authority is separate from agent/client signer.
- Historical signatures under retired public keys may be checked only as evidence when bound to independently anchored admission/seal history and applicable policy. Compromise invalidates reliance on unanchored signatures, even with a claimed old timestamp. No live ingress authorization from retired/revoked keys. Existing receipts issued before a seal are not automatically durable authorization.
- Root signer rotation is a separate trust transition: current v2 binds rootKeyId into signed ingress/receipts, metadata, state digest, audit genesis, anchor identity and verifier pin. Editing root_meta or replacing a PEM is unsafe. Future migration needs an independently authorized, monotonic transition binding prior sealed epoch, both key IDs and SPKI hashes, prior audit/state commitments, new commitment and cutover policy, plus new-key possession and relying-party pin update. Old-key signature alone is insufficient for compromise recovery. Preserve old audit domain and chain rather than rehashing as a new genesis. No root key migration implementation today.

## Planned regression matrix
- Staged key denied; approved active key allowed only for explicitly assigned scopes.
- Old key retired/revoked, even with unexpired signature: reject; reused key ID: reject.
- New active key reuses old consumed nonce: reject.
- Valid signature but exact permit revoked: reject; different digest at same revision: reject.
- Fault during cutover: roll back keys/scopes/auth revision/lifecycle record together; keep OPEN if outcome uncertain.
- Stale seal after key/permit change: reject; current seal and unchanged old audit prefix: match.
- v2 unchanged; v3 fresh lab only; root rotation, independent custody, fencing, migration and production authorization NOT implemented.
- Historical capacity remains bounded; lifecycle events must have explicit capacity and fail-closed behavior.

## References
- https://csrc.nist.gov/glossary/term/key_rotation
- https://csrc.nist.gov/glossary/term/key_revocation
- https://csrc.nist.gov/glossary/term/cryptoperiod

Status: architecture only, no new runtime or tests run. INCOMPLETE / NO_GO.
