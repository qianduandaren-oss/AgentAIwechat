# Day 120 晚练 — Acceptance Gap Closure (2026-12-19)

## Root cause and narrow repair

The previous fixture requested maxSteps=4 and maxModelCalls=3, violating the existing readiness invariant. The repaired fixture uses 3/3, keeps the 0.6 warning threshold and all original routing assertions, and explicitly permits only its synthetic echo tool. It asserts exactly one handler execution, one executed audit and the first observation in the economy request. The old invalid configuration is separately constructed and must reject before calling providers. The first repair commit add99f8 also exposed TypeScript TS2367 due to assertion narrowing; fc3a085 isolates the negative providers. No production readiness, permissions, routing or budget policy is changed.

Four outdated tracked generated JS files (agent-loop, llm/client, mock-provider, tools/executor) were removed from the Git tree; src counterparts and all other tracked files were retained. /dist/ was already ignored. Build before running compiled examples. 39 other tracked dist files and 134 tracked node_modules files remain a legacy inventory concern (counts from the pre-change tree, minus the four removals). No wholesale cleanup.

## Evidence

- Noon baseline run 50441084555: 6/7, invalid evidence, HOLD.
- First repair run 50473446769: build exit 2, six NOT_RUN; emitted JS diagnostic succeeded but is not build proof. Runtime Tests 50473446783 recorded TS2367.
- Verified code SHA fc3a085b1f6afbc2b481c6c238076d20cdc034f7, Baseline Evidence run 50473476675, job 155739602152, completed/success. Report captured 2026-12-19T09:58:31.983Z, Node v22.24.0, Linux x64.
- Seven actual exit codes 0: build 3826 ms, runtime-contract 3770 ms, runtime-integration 6056 ms, model-routing 3914 ms, sqlite-recovery 3943 ms, release-acceptance-matrix 3909 ms, deployment-boundary 4232 ms.
- evidenceValid=true, status=PASS, Gate CANDIDATE_PASS, blockers=[], publishAuthorized=false. Original readiness rejection and cost-aware routing success appeared in raw diagnostic logs. Artifact 17303084959; API lists SHA-256 digest, ZIP not independently downloaded or hashed.
- Runtime Tests run 50473476728 build, contract and integration steps succeeded; overall not confirmed at time of drafting. This documentation commit requires its own evidence; do not reuse code-SHA report for a later SHA.

```sh
npm ci --include=dev --ignore-scripts --no-audit --no-fund
npm run test:baseline
npm run baseline && npm run baseline:gate
```

## Remaining boundaries

Seven-check candidate gate is not full production acceptance. Historical Day 109–112 gaps, real provider, independently authenticated authority and persisted anti-rollback state, old recovery entrypoints and deployment/cost acceptance remain open. No real credentials or customer data used. Production NO_GO. Separate diagnostic after gate is not a substitute for compilation (tsc may emit despite errors); only a passing baseline and gate count. Future diagnostics should improve bounded, redacted failure output and investigate residual tracked generated files without weakening dirty checks.
