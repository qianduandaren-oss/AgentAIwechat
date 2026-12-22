# Day 123 evening — Restart & Rollback Regression (2026-12-22)

Isolated lab only; production NO_GO. Code already present on main at 17c5aa823c9247c81744aac59fa4bbba2601f956 when this documentation pass began. Preserve existing changes.

## Reproduction
```sh
npm run test:day117-crash
npm run test:runtime-integration
npm run baseline && npm run baseline:gate
```

The existing D-point fixture in scripts/day117-process-crash-test.mjs uses the Day 83 SQLite CAS store and Day 122 signed adapter. It closes and reopens a trust connection at revision 2; rejects fresh signatures of revision 1 and equal-revision changed commitments, and rejects a closed store. Two independent connections deterministically interleave a stale read of revision 1 with a successful advance to 3, then reject the stale CAS to 2. Late signed revision 4 after timeout touches neither database. SQL probes count exec/prepare by database.location("main"), with positive controls; they do not observe OS open calls. Finally the lab restores its closed revision-1 trust backup while business rows are also old: ACCEPTED is an intentional security counterexample. Only disposable fixture data is used.

## Evidence
Code SHA above: [Baseline Evidence 51028368174](https://github.com/qianduandaren-oss/AgentAIwechat/actions/runs/51028368174), job 157545777043, captured 2026-12-22T09:59:56.288Z, Node v22.24.0 Linux x64. All seven checks PASS exit 0; evidenceValid=true; CANDIDATE_PASS; blockers=[]; publishAuthorized=false. [Artifact 17533644337](https://github.com/qianduandaren-oss/AgentAIwechat/actions/runs/51028368174/artifacts/17533644337) association verified; ZIP not independently downloaded.
[Runtime Tests 51028368313](https://github.com/qianduandaren-oss/AgentAIwechat/actions/runs/51028368313), job 157545778218, completed success; raw log at 09:59:36.2398090Z: Day 123 evening: reopen, separate SQL probes, closed store, competing CAS, late reply and dual rollback control passed.

## Limits
Reopening is not a new process or power-loss test of the trust store. Interleaving is deterministic in one process, not simultaneous multi-process load. Separate databases are not an atomic transaction; an accepted observation is not a global latest-version guarantee. The store path is trusted configuration, not enforced isolation. Watermark I/O is outside transport timeout. Both files can be rolled back together; require an independently protected monotonic root for stronger guarantees. Legacy entrypoints remain. Real authority, clock, provider, key lifecycle, migration, and historical gaps Day 109–112 remain unverified. Do not reuse code SHA evidence for later documentation SHAs.
