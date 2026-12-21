# Day 107 evening — independently pinned lab evidence integration (2026-12-06)

## Reproduction
```sh
npm ci
npm run test:recovery-writer-evidence-provenance
npm run test:recovery-writer-historical-evidence-archive-release-boundary
```

The existing Day 99 composite fixture consumes the Day 105 acceptance matrix and Day 106 canonical bytes. The expected digest is fixed from the designated fixture before candidate verification, with independent fixture request, revision and clock. Source commit is deliberately synthetic ("a" repeated 40 times), not execution attestation.

Checks: current anchor and repeat read match; validity is half-open; old revision and wrong tenant reject; an alternate self-consistent bundle cannot replace the pinned digest; even mistakenly pinning its digest cannot bypass independent source commitment. A separately pinned revision 9 unavailable-observation bundle retains R5/R6 unknown, upstream blockers and HOLD. Production input proxies count accesses and must remain untouched. Existing Provider query count, observable queue/incident snapshots and resource effect count assertions still apply.

No production authorization, automatic resend, trusted observation or verified execution provenance. Independent provisioning here is a fixture assumption, not authenticated distribution or durable rollback protection. No claims of full database immutability or real CI artifact attestation. CI outcomes must be checked at the actual commit.

Day 108: deployment boundary and explicit separation of disposable lab from production, not enabling production.
