# Day 132 evening — Policy Substitution Regression (2026-12-31)

Opt-in v3 pinned policy lab. Test code commit d30674fbdfbc12deecfdfef012ec14f86322e53d. No runtime behavior change this evening.

## Contract
- Provision pin from trusted genesis; after a legitimate v2 command, close and reopen both SQLite files.
- Same-version replacement of issuer public key, actor, permit scopes, clients or operation kinds (and a changed version) must reject before OPEN with ANCHOR_POLICY_MISMATCH; root commitments and SEALED anchor stay identical.
- Duplicate issuer or scope, unknown issuer field, private key PEM and wrong key algorithm must reject with ADMIN_POLICY_INVALID.
- Reordering issuers, kinds and scopes and changing PEM line endings must preserve digest. Equivalent configuration can open, execute, seal and reopen. Both audit evidence rows retain v2 domain and the same pin.
- Legacy signed and raw entrypoints reject pinned anchors; pinned entrypoint rejects legacy anchors. Legacy v1 command path remains usable after reopen.
- Wrong command domain or digest rejects with ADMIN_COMMAND_INVALID; legacy 16-field command rejects with ADMIN_WIRE_INVALID. After rejection, root commitments unchanged, session closed, persisted OPEN remains and restart rejects with ANCHOR_UNCERTAIN.

## Reproduce
```sh
npm run build
npm run test:day117-crash
npm run test:runtime-integration
npm run baseline && npm run baseline:gate
```
Tests are in scripts/day131-signed-admin-test.mjs, through checkSignedAdmin -> checkPersistentPinnedPolicy. Verify CI against the code commit, not this documentation commit. Use only disposable databases and generated test keys.

## Boundaries
Synthetic same-process two-file lab; independent custody, exclusive writer and trusted genesis are assumptions. No policy migration, historical signature replay, remote IAM, fencing, dual-file rollback defense or OPEN reconciliation. Production NO_GO.
