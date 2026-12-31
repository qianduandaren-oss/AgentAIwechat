# Day 132 morning — Admin Policy Content Binding (2026-12-31)

## Baseline
Main a6e1993b686e775cb8d2a086ab324190b48aa669; Runtime Tests 52727345707 and Baseline Evidence 52727345801 completed/success. Workflow-level verification only. Read root-admin-command.ts and root-audit-anchor.ts; Day 131 evening article confirmed.

## Problem
The v3 signed-command gate snapshots issuer entries and checks policy.version; history checks the domain and signed fields[7], not policy content. openEpoch checks root commitments and constructs the gate before anchor.begin, but its anchor record does not independently pin the issuer policy. Same-version key/actor/scope changes can therefore be accepted as a configuration substitution under the trusted operator assumption. This is not a claim of remote exploitation or acceptance of an unchanged signature under a different key.

## Proposed contract (not implemented)
- Normalize a strictly validated immutable policy snapshot: fixed tuple [domain, version, issuer tuples]; each issuer tuple contains keyId, actor, SHA-256 of Ed25519 SPKI DER, sorted unique kinds, clients, permitScopes. Sort issuers by ASCII keyId, reject duplicates/unknown fields, bound lengths and counts, use explicit public-key input (reject private PEM). Derive verification keys and scope checks from the same snapshot. No locale-dependent sorting, no logging private keys.
- policyDigest = SHA-256(UTF-8 canonical policy tuple), lowercase hex. Domain agent.root.admin-policy.v1. Treat sets as unordered; preserve ordered command payload semantics. Reference RFC 8785 https://www.rfc-editor.org/rfc/rfc8785.html for canonicalization principles, not a claim of JCS compliance.
- New command domain agent.root.admin-command.v2 binds both version and digest in signed fields, never trusts a digest supplied by the caller as the trust source. Keep v1 fixtures unchanged; no silent downgrade.
- Independently pin policyDigest to trusted genesis for a new opt-in lab, with explicit anchor format version distinct from root schemaVersion 3. Preserve the digest through SEALED/OPEN CAS, check it before begin, use the same immutable snapshot during the session. Never initialize a pin from a candidate recovery database or silently overwrite it. Existing v3 anchors are not upgraded automatically; only fresh trusted genesis in this exercise. No policy rotation yet.
- Persist signed command evidence in original admin transaction; retain root audit chain and time_floor semantics. Verify history domain and policy digest (not a replacement for full historical re-verification). Preserve older histories and formats; reject mixed legacy commands in the new lab. No reset or re-seal on failure.

## Acceptance plan
Equivalent issuer/set order and equivalent public PEM encoding -> same digest; changes to version, issuer key, actor or permissions -> different digest; duplicate entries/invalid key -> reject. Same version changed scope/key and changed-version policy on restart -> reject before OPEN, root and anchor unchanged. Wrong command digest/domain in current OPEN -> reject and retain OPEN per existing semantics. Correct command -> execute once and seal, reopen matches independent pin. Explicit tests for caller mutation of original policy object and legacy compatibility. No production fencing, independent remote custody, policy migration/rotation or historical replay implemented.

Morning is design only; noon implementation and evening regression are proposed, not executed. Production NO_GO.
