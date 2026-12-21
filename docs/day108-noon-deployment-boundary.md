# Day 108 noon — fail-closed lab bootstrap (2026-12-07)

runDay108LabBoundary(mode, env, factory) first checks the independently supplied launcher mode, then checks explicit RECOVERY_DEPLOYMENT_MODE=isolated_lab, NODE_ENV=test and LLM_PROVIDER=mock. Missing, unknown or production mode returns before env reads or factory invocation. The lab profile has no default gate fields. Optional LLM_MODEL is fixed to mock-model; supplied integer settings must be positive safe decimal integers and supplied cost must be a finite positive decimal; omitted secondary settings use existing defaults. The allowlisted snapshot goes through loadRuntimeConfig and validateRuntimeReadiness. No arbitrary env or key is forwarded.

Only after config readiness can the synchronous trusted fixture factory supply the existing Day 107 request, anchor, clock and bundle. The boundary returns separate configReady, labInputsAvailable and evidence status; fixed codes replace thrown exceptions. All results are HOLD with publishAuthorized, automaticResend, observationTrusted and provenanceVerified false. A matched anchor is not execution attestation. The factory is trusted lab code, not a sandbox: the wrapper cannot guarantee that arbitrary injected code is side-effect-free or enforce resource cleanup. No live worker, actual deployment, network or IAM is added. Production remains NO_GO.

Reproduce in a clean checkout:

```sh
npm ci
npm run test:recovery-writer-deployment-boundary
npm run demo:runtime-config
npm run test:readiness
```

Tests cover no env reads in production/unknown modes, contradictory or missing explicit profiles, malformed and below-readiness numeric settings, allowlisted mock config and no secret access, valid anchor, expiry, and redacted factory exceptions. Evening will reuse the existing composite integration fixture and compare observable Provider/queue/incident state. No generic config/factory behavior changes in this noon implementation.
