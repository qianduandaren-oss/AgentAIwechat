# Day 108 morning — fail-closed Recovery Writer deployment boundary (2026-12-07)

## Baseline and existing contracts
Day 107 main baseline: 92fa251078d8dd2b3a159ae01ed826e4fc7c15a4. GitHub Actions run 47636574107 completed successfully; job 146041027570 confirms Build, Day 99 composite integration and Day 105–107 tests. This is regression evidence for that commit, not production release authorization.

Existing src/config/runtime-config.ts defaults NODE_ENV to development and provider to mock. src/runtime/readiness.ts validates generic configuration and rejects mock in production, but a ready configuration does not imply a supported adapter or authorized recovery. src/llm/provider-factory.ts currently constructs only MockLLMProvider. src/index.ts launches the historical full demo; npm start is not a Recovery Writer production service. Correct the misleading historical runtime-config demo (previously "valid mock config" with production environment, bypassing readiness) to apply readiness before factory, use test for the positive case, and assert negative outcomes without echoing environment values. Do not change shared readiness or factory contracts.

## Planned Day 108 contract (not yet implemented)
A dedicated Recovery Writer lab composition boundary, not a general runtime replacement:
- Trusted launch configuration explicitly sets RECOVERY_DEPLOYMENT_MODE=isolated_lab, NODE_ENV=test, LLM_PROVIDER=mock. No defaults for these three launch gates. Missing, unknown, blank or inconsistent values reject. production_release always rejects before accessing lab configuration, evidence or dependency factories; NODE_ENV=production with lab mode also rejects. No production entrypoint.
- Generic loadRuntimeConfig and validateRuntimeReadiness are secondary checks after these gates. Use an allowlist of fixed configuration fields; never dump process.env or raw exceptions. No real credentials in this lab and no secret lookup. Future production secrets would be injected by a trusted secret manager, not committed, bundled or logged.
- Only after valid configuration may the dedicated lab boundary invoke an explicitly supplied disposable fixture dependency factory, then the existing Day 107 verifier. This is a proposed composition seam, not an OS security boundary. The lab factory must use mock dependencies, isolated disposable SQLite, and no real Provider network, queue or writer authority. The flag is trusted deployment config, never a client parameter. Enforce separate identity, mounts, filesystem permissions and network policy externally; do not claim these have been implemented.
- Expose only fixed reason codes and separate config readiness, lab dependency availability, evidence verdict and publish authority. All outcomes remain HOLD, publishAuthorized=false, automaticResend=false. A matched anchor does not attest execution. No new Worker, remote query or automatic resend.
- Liveness (process alive), readiness (allowed lab request can be handled), evidence verdict and release authorization are independent. Never convert generic readiness into release authorization.

## Planned checks
Missing mode / blank / unknown; production with throwing input/dependency sentinels (zero reads/calls); contradictory NODE_ENV/provider; malformed numeric config; explicit valid mock test profile; factory throws with sensitive-looking string (only fixed reason in output); Day 107 expired/unknown evidence remains rejected/unknown as appropriate; no provider query or observable queue/incident changes in existing composite integration. Separate entrypoint only; do not repurpose npm start. No live credentials or deployment.

## Reproduction baseline
```sh
npm ci
npm run build
npm run demo:runtime-config
npm run test:readiness
npm run test:recovery-writer-evidence-provenance
npm run test:recovery-writer-historical-evidence-archive-release-boundary
```
These commands are reproduction instructions for the new commit, not an assertion of execution. Root currently tracks dist and node_modules; avoid using checked-in build output as evidence and use a disposable checkout with npm ci. No dependency or build artifact cleanup in this morning change. No real IAM, authenticated anchor distribution, durable anti-rollback or production authorization.
