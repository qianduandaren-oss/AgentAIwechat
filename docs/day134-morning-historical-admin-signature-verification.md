# Day 134 早课｜Historical Admin Signature Verification（2027-01-02）

## Current state
- Starting main: 2f75510e9e391698dfc00598b976b3c971cecbe4. Runtime Tests and Baseline Evidence both completed/success on this SHA; artifacts not independently recomputed.
- root-admin-command.ts startup loop currently checks domain and historical version/digest, not each historical signature. Live command guard verifies Ed25519.
- SQLiteTransitionAnchor.journal() validates governance certificates and policy snapshots, but historyPolicy() only returns version/digest. Its intervals exclude transition epochs.
- openEpoch() checks SEALED, root commitments and policy pin, constructs the gate, then calls anchor.begin(prior).

## Design for noon (not implemented)
1. Expose a read-only historical snapshot resolver from the verified transition journal (snapshot.policy plus digest; reuse existing interval semantics). Fixed pinned v2 uses the trusted immutable snapshot; leave legacy unpinned v1 behavior unchanged and explicitly outside this verification claim.
2. Introduce a pure historical evidence verifier, with no live clock, no rootTx, no lifecycle dispatch. Strictly validate the persisted v2 envelope and bounded field/payload shape with the same rules as live validation, including canonical base64 signature and identity/domain/schema. Reconstruct the signed bytes as UTF-8 JSON.stringify(fields), not the full audit detail.
3. Resolve by signed epoch; require historical version/digest match and historical issuer/actor match; verify Ed25519 with that historical public key. No fallback to current key or any-digest allowlist. Compare signed operation ID, actor, approval, kind and expectedRevision+1 with persisted audit row seq and columns. Check static operation kind and scope as in live gate; do not claim full semantic replay, historical execution time proof, or historical session binding from fields alone.
4. Scan in seq order, bounded by existing root history capacity, reject malformed/missing evidence, unknown historical issuer, migration epoch, wrong digest, bad signature and row mismatch before anchor.begin. Do not mutate DB; fail closed; SEALED remains unchanged. Reuse current root commitment and exclusive single-writer assumptions. Existing legacy modes must not bypass new-mode verification.
5. Expiry: validate signed interval shape; do not evaluate old approval against current clock. root_admin_audit does not store a trusted per-row execution timestamp. A valid historical signature is not proof of timely historical execution or authorization of all state changes.

## Evening regression plan
- A / B / A with same issuer ID but rotated public keys, correct historical signature succeeds even after expiry.
- Wrong historical key, actor, epoch, digest, malformed signature, and row mismatch reject; transition-only epoch resolves to undefined.
- Separate pure verifier tests from persistent startup commitment tests. A changed row may fail ANCHOR_STATE_MISMATCH before reaching historical verification; do not mistake that for direct signature verifier coverage. Test a deliberately invalid signed evidence fixture with matching lab commitments to exercise the startup gate, not a production repair API.
- Verify root and anchor remain unchanged on rejection. Run build, test:day117-crash, test:runtime-integration, baseline and baseline:gate.
- Current scope: design only; no runtime changes or new tests. Production remains NO_GO. Historical semantic replay, trusted time evidence, fencing, independent anchor deployment, common rollback defense and OPEN reconciliation remain separate work.

Reference: https://nodejs.org/api/crypto.html#cryptoverifyalgorithm-data-key-signature-callback
