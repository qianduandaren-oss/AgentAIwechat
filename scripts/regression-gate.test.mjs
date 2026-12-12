import assert from "node:assert/strict";
import { CHECKS, collectChecks } from "./baseline-runner.mjs";
import { evaluateRegression, compareBaselines } from "./regression-gate.mjs";

const expected = {
  commitSha: "a".repeat(40), packageHash: "b".repeat(64),
  lockHash: "c".repeat(64), dirty: false
};
const fixture = () => ({
  schemaVersion: 1, evidenceValid: true, status: "PASS",
  commitSha: expected.commitSha, packageHash: expected.packageHash,
  lockHash: expected.lockHash,
  checks: CHECKS.map(script => ({
    script, status: "PASS", exitCode: 0, signal: null,
    reason: null, durationMs: 1
  }))
});
const evaluate = report => evaluateRegression(report, expected);
const valid = evaluate(fixture());
assert.equal(valid.decision, "CANDIDATE_PASS");
assert.equal(valid.publishAuthorized, false);
for (const key of ["commitSha", "packageHash", "lockHash"]) {
  const report = fixture(); report[key] = "wrong";
  assert.equal(evaluate(report).decision, "HOLD");
}
const missing = fixture(); missing.checks.pop();
assert.equal(evaluate(missing).decision, "HOLD");
const duplicate = fixture(); duplicate.checks.push(duplicate.checks[0]);
assert.equal(evaluate(duplicate).decision, "HOLD");
const failed = fixture(); failed.checks[0].status = "FAIL";
assert.equal(evaluate(failed).decision, "HOLD");
const inconsistent = fixture(); inconsistent.checks[0].exitCode = 1;
assert.equal(evaluate(inconsistent).decision, "HOLD");
assert.equal(evaluate({...fixture(), evidenceValid: false}).decision, "HOLD");
assert.equal(evaluateRegression(fixture(), {...expected, dirty: true}).decision, "HOLD");
assert.equal(evaluate(null).decision, "HOLD");
assert.equal(evaluate({...fixture(), checks: [null]}).decision, "HOLD");
assert.deepEqual(compareBaselines(fixture(), failed), [
  {script: "build", before: "PASS", after: "FAIL"}
]);
let calls = 0;
const skipped = collectChecks({}, script => {
  calls++; return {script, status: "FAIL"};
});
assert.equal(calls, 1);
assert.equal(skipped.length, CHECKS.length);
assert.ok(skipped.slice(1).every(x => x.status === "NOT_RUN"));
console.log("Baseline regression gate fixture assertions passed.");
