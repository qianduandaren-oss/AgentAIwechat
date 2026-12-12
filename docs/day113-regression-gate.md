# Day 113 · Baseline Runner & Regression Gate (2026-12-12)

## Scope
This is an additive engineering audit layer. It does not replace ProductionAgentRuntime or the existing Day 105–108 recovery release boundary. The pre-change main head read from GitHub was d85dee29666e24e79decca2d8dee18c07ea2e3c7. The seven allowlisted npm commands were present in package.json. The package-lock.json exists (TypeScript locked at 5.9.3); npm ci compatibility is not yet verified.

## Running
Use a disposable clean Linux checkout without production credentials, network access or privileged capabilities. Review the allowlisted npm scripts, their pre/post hooks and transitive effects first. Node.js 22 is the fixture-test environment. From repository root:
```sh
npm ci
npm run test:baseline
npm run baseline && npm run baseline:gate
```
The last two commands must be chained; a failed runner must not permit reuse of a previous report. The generated reports/baseline/baseline-report.json is ignored by Git. The runner uses a fixed list, records exit codes and timing, marks remaining checks NOT_RUN after build failure, and binds the report to HEAD and SHA-256 of package.json and package-lock.json.

The gate checks the exact required set, rejects missing/duplicate/unknown checks, invalid status, nonzero exit, mismatched hashes and dirty checkout. compareBaselines reports transitions for diagnosis only. CANDIDATE_PASS is not release authority; publishAuthorized is always false. This is a local untrusted report; it has no signed provenance, freshness policy, complete environment attestation or process-tree containment. The npm scripts can run arbitrary code despite shell:false. Raw command output is intentionally not stored; obtain sanitized diagnostic evidence separately. Never execute this on a production host.

## Verification
The three exact source blobs were copied to a disposable cloud runtime and matched by Git blob SHA, syntax checked, and the fixture tests passed under Node v22.16.0. This verifies the gate logic and build-failure skip logic, not the real seven repository scripts or a production deployment. Cloud git clone failed because github.com could not resolve. Full TypeScript build, lockfile install, core regression and real provider checks remain NOT_RUN.

## Backlog
- Day 109–112 teaching proposals: reconcile with existing budget/routing, recovery acceptance matrix and deployment boundary before adding modules.
- Verify real repository build and seven checks in an isolated environment.
- README old Day 94 progress marker is not evidence of latest implementation; the latest verified historical script before this change was Day 108.
- Bind real CI artifacts to exact commit and environment, and preserve signed evidence through existing release governance. Production remains NO_GO.
