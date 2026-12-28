# Day 129 morning — Independent Audit Anchor & Recovery Proof
2026-12-28 · Week 19 · design only · opt-in v2 offline epoch experiment

## Existing boundary
Based on main ea6888341a5aa383b4050d8880e21351761a6368. Keep root-ingress.ts and root-recovery-startup.ts unchanged today. v2 has permanent historical nonce deduplication, time_floor and a 10000-row hard cap. canonicalRootStateDigest covers seven tables and schema. openVerifiedRootAdmission checks a signed challenge response, but the witness must already know that the current state is sealed with no pending writes; that knowledge is not implemented by the adapter.

## Two commitments
Use a separate audit-prefix chain for root_admission_audit ordered by seq, with exact column order [seq,client_id,key_id,scope,revision,digest,acl_revision,decision,nonce,expires_at]. Validate schema, field types, contiguous seq starting at 1 and maximum 10000 rows. Define H as SHA-256 of UTF-8 JSON arrays; H0=H(["agent.root.audit.genesis.v1",rootId,rootKeyId,2]); Hi=H(["agent.root.audit.link.v1",H(i-1),row_i]). Commit count and head, plus the existing full v2 state digest. The two values must describe the same quiescent state: exclusive ownership, no writers between reads, or one consistent snapshot via refactoring. Audit-only hashes miss revocations, time floor, permit and hot nonce changes. Chain is a teaching construction, not RFC 9162 Merkle proof; see https://www.rfc-editor.org/rfc/rfc9162.html#section-2.1.4.

## Independent anchor protocol (proposed)
Anchor binds rootId, rootKeyId, schemaVersion=2, epoch, phase, auditCount, auditHead, stateDigest and unique operationId when OPEN. Store anchor under a separate fault/access boundary, durable CAS on entire expected record, with monotonic epoch and no reset from a candidate DB. Trusted initialization only from known genesis. A single fenced owner, no bypasses, and trusted authorization are prerequisites.
- SEALED(e) -> OPEN(e+1, operationId): durable CAS acknowledged before ANY mutable handler/admin/maintenance operation. Do not emit SEALED/noPending=true while OPEN.
- While OPEN: existing SQLite transactions may commit; audit grows on admission, state changes on revoke/prune even without new audit. No other owners. An unknown CAS outcome requires reread from independent authority, not local inference.
- To seal in a normal uninterrupted authorized session: stop admission, drain all in-flight work, capture both commitments at stable state, prove old prefix matches previously anchored count/head, verify authorized session and CAS OPEN -> SEALED at same epoch. A prefix proof is necessary but not sufficient to establish authorized state. Do not reseal from a recovered candidate after loss of continuity. If any write or CAS outcome is unknown and continuity cannot be proven, quarantine.
- On recovery: only independent current SEALED plus new challenge-bound signed evidence and exact full-state digest, audit count/head and schema/root identity match may pass the offline gate. Before subsequent writes reopen the independent epoch; handing out a raw handler would bypass this requirement. Day 127 gate alone is insufficient for continuous protection.
- OPEN on restart: quarantine even when local DB matches old seal. Recovery/reconciliation and authenticated fencing are not implemented today. This sacrifices availability for safety.

## Acceptance plan (not executed)
1. Matching sealed state: verify; no writes before OPEN acknowledgment.
2. Old snapshot or modified audit: reject. Same audit head but changed ACL/time_floor: reject full digest mismatch.
3. Old valid signed proof/new challenge or stale independent CAS: reject.
4. Failure after OPEN before local write; failure after local commit before seal: remain OPEN, no recovery auto-seal.
5. Competing writer with stale epoch and unavailable anchor: reject.
6. Full history at 10000 remains full; anchor alone does not supply historical membership or archive/replay index.
7. Whole root and anchor rolled back together remains out of scope unless a further independent nonrollback trust boundary is provided.

No live deployment, real fencing, external persistence, crash reconciliation, key rotation, migration or capacity expansion is claimed. Production NO_GO.
