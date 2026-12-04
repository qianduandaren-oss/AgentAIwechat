# Day 106 morning — Reproducible acceptance evidence manifest (2026-12-05)

## Verified baseline
Source commit 7330c0085fffc275a74e7d769fd8a684089234e2; push CI 47311887829 completed successfully. The runtime-tests job shows successful install, Build, Day 99 evening integration and Day 105 matrix steps. This is a historical isolated-lab baseline, not a new execution or production certification. Day 105 matrix's pinned baseline remains unchanged. Workflow blob 89ee3c81fd44d9f0e83b6ec331ddb67ddc6bee02 configures ubuntu-latest and Node 22 (not exact patch/runner image); lockfile blob 236c899321d81f63272019527f289da6ee797a80 is a Git blob identity, not a SHA-256 of raw file bytes.

## Day 106 contract (design only)
Build a separate advisory manifest from existing Day 105 output, not a second Worker. Use a fixed schema version and R1–R6 coverage, explicit source commit, workflow and run/attempt identity, requirement-to-test mappings, exact observed execution environment when available, and artifact descriptors (relative allowlisted names, byte lengths and SHA-256 of exact persisted bytes). Include the original blockers and all production gaps. Keep historical CI evidence separate from current locally observed artifacts. Missing execution metadata, artifacts, or checks must remain unknown; skipped is not passed. Never combine bytes from different commits or runs under an unqualified success claim. Do not invent a local artifact digest from CI metadata.

Planned noon implementation: typed pure builder and verifier of a bounded set of lab-generated artifacts; compute hashes from supplied byte buffers, deterministic descriptor ordering, fixed field order and explicit scope, reject duplicate/missing IDs, malformed names and mismatched lengths/digests. Use a separate manifest digest over serialized manifest bytes (no self-hash field); no arbitrary filesystem paths or shell commands from input. Record unavailable environment details explicitly; do not infer them from workflow labels. Exact byte integrity is not evidence of authorship, freshness, or trust. Do not change Day 105 matrix policy or elevate publishAuthorized. No real keys, tokens, raw signed receipts, operator IDs, or raw logs in portfolio exports.

Planned evening: consume existing Day 99–105 integrated lab output and assert no extra Provider queries, no state mutation, preserved blockers, production no-read and HOLD. A locally re-hashed tampered bundle can still pass its own integrity check; Day 107 will address trusted provenance and scope verification. No production release.

## Reproduction plan (commands, not new run results)
```sh
git checkout --detach 7330c0085fffc275a74e7d769fd8a684089234e2
npm ci
npm run build
npm run test:recovery-writer-release-acceptance-matrix
npm run test:recovery-writer-historical-evidence-archive-release-boundary
```
Use a clean disposable checkout and capture actual Node/npm/OS versions plus exit codes. Node 22 and ubuntu-latest are workflow configuration, not exact version pins. A reproducible procedure does not imply byte-identical SQLite state, timestamps or signatures across independent runs.
