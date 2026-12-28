# Day 129 evening — Unsealed crash regression (NO_GO)

Date: 2026-12-28. Opt-in single-writer two-file lab. Code commit: 7f7534e4185b9362e64dd34e95df284844c0fa77.

Run `npm run test:day117-crash` or `npm run test:runtime-integration`. The existing crash matrix calls checkAuditAnchor(), which now runs checkUnsealedCrashRegression().

| Fixture | Expected assertion |
|---|---|
| Child SIGKILL after durable OPEN before local write | OPEN; genesis digest unchanged; ANCHOR_UNCERTAIN |
| Child SIGKILL after signed admission | OPEN; auditCount 1; changed digest |
| Restore root alone to genesis while OPEN | ANCHOR_UNCERTAIN despite genesis digest |
| Child SIGKILL after SEALED | SEALED; auditCount 1; matching digest |
| Restore root alone after SEALED | ANCHOR_STATE_MISMATCH |
| Restore both closed files | Original signed request accepted again: explicit negative control |
| Second connection holds BEGIN IMMEDIATE | Busy/locked; unchanged record |
| Second connection wins CAS | Stale CAS rejected |
| Lost OPEN response after successful begin | Durable OPEN; no session returned; reopen rejected |
| Lost SEALED response after successful seal | Session closed; durable SEALED; matching digest allows new epoch |

Child killed at completed operation boundaries, not during SQLite COMMIT. Child uses generated receipt key; no external receipt verifier. Lost acknowledgements are injected exceptions after actual CAS, not network faults. Two connections are deterministically interleaved. No remote independent anchor, fencing, crash reconciliation, online proof, power-loss test or bypass migration. The two-file rollback counterexample demonstrates why separate files alone cannot establish independent custody. The raw handler and anchor methods remain trusted operator surfaces. No production authorization; overall INCOMPLETE / NO_GO.

CI: [Runtime Tests](https://github.com/qianduandaren-oss/AgentAIwechat/actions/runs/52271694700), [Baseline Evidence](https://github.com/qianduandaren-oss/AgentAIwechat/actions/runs/52271694668). Inspect actual status for the code SHA; this document does not assert completion.
