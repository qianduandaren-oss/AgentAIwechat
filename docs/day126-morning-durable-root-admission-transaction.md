# Day 126 morning — Durable Root Admission Transaction (isolated NO_GO)
Date: 2026-12-25 (Week 18)
Starting main: 3b3e74196c1031a7cf166f38b2939887d3ab4c66.
Runtime Tests 51562008171 and Baseline Evidence 51562008122 succeeded. Baseline job 159359276876 logs show all seven PASS, exitCode 0, evidenceValid=true, CANDIDATE_PASS, publishAuthorized=false for that SHA only.

## Problem and reuse
Day 125 root-ingress.ts authenticates the client, checks explicit scope ACL and exact (deploymentId, revision, policySha256) permits, consumes nonce keyed by clientId+nonce, advances a pin and appends an audit record. Rebuilding its Maps/Sets loses nonce history; a still-valid signed request can receive MATCH again. Preserve the wire protocol and Day 124 root receipt. Reuse Day 83 Pin contract, Day 123 lookupWatermark and Day 96 BEGIN IMMEDIATE authorization-fence pattern; do not combine separate async CAS and nonce stores.

## Planned storage
One independently administered SQLite file, separate from business/local cache files. Explicit trusted provision, separate open-existing path, persisted root identity/schema and ACL revision. No implicit seeding on restart or missing state. Proposed relations:
- root_meta: singleton root identity, root key ID, schema version, ACL revision.
- client_keys / client_scopes: (clientId, clientKeyId) public key registry and explicit scope grants.
- permits: (deploymentId, revision, policySha256) exact trusted fixture grants.
- watermarks: deploymentId primary key, revision, policySha256.
- consumed_nonces: UNIQUE(clientId, nonce), expiresAt; no GC in initial bounded lab; fail closed at capacity.
- admission_audit: sequence, clientId, clientKeyId, scope, revision, digest, ACL revision, decision; no secret or full signed wire.

## Transaction and failure semantics
Strict parse/copy bounded canonical wire outside the transaction. BEGIN IMMEDIATE; read current registered key, verify signature, read current ACL and exact permit, recheck server clock and cancellation after lock acquisition, reject duplicates/capacity. Compare existing pin: missing -> MISSING, lower -> ROLLBACK, equal and different digest -> CONFLICT, equal and same -> MATCH, higher -> ADVANCED. Consume nonce and append audit for admitted decisions (including negative root decisions); advance only on ADVANCED. COMMIT. Sign the existing Day 124 receipt after commit; if signing fails or reply is lost, no business SQL and no undo. New nonce must undergo fresh authorization. Revocation and permit changes must share this write transaction domain. On lock/SQL error fail closed; roll back only an active transaction, never undo a confirmed commit. No await or external I/O under lock; bounded lock wait and synthetic trusted clock for lab. A failed commit with unknown outcome does not authorize business execution. SQLite atomicity is conditional on filesystem/durability assumptions; it is not whole-file rollback protection.
Reference: https://www.sqlite.org/lang_transaction.html

## Planned noon/evening acceptance (NOT_RUN)
1. Fresh authorized pin2: advance and exactly one nonce/audit row; reopen same DB, reject exact signed replay; fresh nonce may MATCH.
2. Two independent connections: same nonce at most one admitted decision; revoke-first denies; observe-first persists and later requests deny.
3. Forced audit INSERT abort after nonce/pin write: all changes roll back. Lock contention denies without business SQL.
4. Post-commit signing failure: pin/nonce/audit persist; retry old nonce denied, new authenticated nonce may MATCH.
5. Missing/uninitialized DB or closed store: no automatic seed and no fallback. Whole root DB rollback negative control remains; don't claim anti-rollback.
6. Existing Day 117 D point SQL probe, seven fixed baseline checks, and Week 18 checkpoint. Distinguish deterministic interleaving/reopen from actual process-kill/power-loss tests.

Today morning is design only. Real IAM, independent online evidence grants, trusted clock, protected backup/restore, root anti-rollback, complete admin audit and old entry migration remain unverified. publishAuthorized=false.
