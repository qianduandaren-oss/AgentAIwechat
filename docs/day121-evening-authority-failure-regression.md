# Day 121 evening — Authority failure regression (2026-12-20)

Scope: synthetic lookup review only; production NO_GO.

- Starting SHA b69d78ed0ba1cc9e8f6afd49808cb9cf2c042f0e; noon Runtime Tests #50578824523 and Baseline Evidence #50578824540 completed successfully. Baseline job 156067168246 logs show PASS and CANDIDATE_PASS, publishAuthorized=false.
- Pin rejection traceId before awaiting authority, so a later mutation of the ordinary scope object cannot change the report identity.
- Extend the existing disposable D-point fixture in scripts/day117-process-crash-test.mjs. Observe DatabaseSync.prototype.exec/prepare in a sequential try/finally; positive control must observe SQL. Failure matrix and late responses must observe zero SQL calls. This is not a constructor/open syscall or OS isolation probe.
- Timeout tests use a deferred promise ignoring abort, a 25 ms caller deadline and a 2 s watchdog. Settle only after TIMEOUT, with both resolve and reject variants, drain one event-loop turn, assert one request, one abort event, zero clock/SQL calls and unchanged result. No automatic retry/fallback.
- Test invalid clock (NaN/throw), expired anchor, invalid deadline and ordinary input mutation across await. notBefore is inclusive and expiresAt exclusive.
- Restore prototypes in finally and compare complete logical row contents. No new crash child processes. Preserve old entry points for compatibility; they are not proven to be inaccessible from production. Code search for recovery names returned no matches and is not evidence of absence; the old exports exist in the fetched source.
- Run npm run test:day117-crash, npm run test:runtime-integration and the fixed baseline. Test SHA 041eec18adea4c4136642ed551a7bef6b7cf7ff9, Runtime Tests #50610409719: Build, Runtime contract checks and Production runtime integration checks completed successfully at time of documentation; overall runtime and baseline #50610409709 not yet confirmed at that time. No fabricated results.
- Limits: event-loop blocking cannot be preempted; the clock and lab authority are trusted fixtures, not independent authenticated services. No real remote effects, persistent anti-rollback or production authorization.

Next: Day 122 authenticate authority responses with independently provisioned trust configuration, explicit scope binding and replay/freshness constraints; reuse Day 94–107 principles without promoting lab credentials to production.
