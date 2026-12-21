import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { CHECKS, snapshot } from "./baseline-runner.mjs";

export function evaluateRegression(report, expected) {
  const blockers = [];
  if (!report || report.schemaVersion !== 1 ||
      report.evidenceValid !== true || report.status !== "PASS") {
    blockers.push("invalid_or_incomplete_report");
  }
  for (const key of ["commitSha", "packageHash", "lockHash"]) {
    const pattern = key === "commitSha" ? /^[a-f0-9]{40}$/ : /^[a-f0-9]{64}$/;
    if (!pattern.test(expected?.[key] ?? "") ||
        report?.[key] !== expected[key]) {
      blockers.push("mismatch:" + key);
    }
  }
  if (expected?.dirty !== false) blockers.push("dirty_or_unknown_worktree");
  const rows = Array.isArray(report?.checks) ? report.checks : [];
  for (const row of rows) {
    if (!row || !CHECKS.includes(row.script)) blockers.push("unknown_check");
  }
  for (const script of CHECKS) {
    const matches = rows.filter(row => row?.script === script);
    if (matches.length !== 1) {
      blockers.push(script + ":missing_or_duplicate");
      continue;
    }
    const item = matches[0];
    if (item.status !== "PASS" || item.exitCode !== 0 ||
        item.signal !== null || item.reason !== null ||
        !Number.isFinite(item.durationMs) || item.durationMs < 0) {
      blockers.push(script + ":not_verified");
    }
  }
  return {
    decision: blockers.length ? "HOLD" : "CANDIDATE_PASS",
    blockers,
    publishAuthorized: false
  };
}

export function compareBaselines(previous, current) {
  const status = (report, script) => {
    const matches = Array.isArray(report?.checks)
      ? report.checks.filter(row => row?.script === script) : [];
    return matches.length === 1 ? matches[0].status : "UNKNOWN";
  };
  return CHECKS.map(script => ({
    script, before: status(previous, script),
    after: status(current, script)
  })).filter(row => row.before !== row.after);
}

if (process.argv[1] &&
    import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const report = JSON.parse(readFileSync(
      "reports/baseline/baseline-report.json", "utf8"));
    const result = evaluateRegression(report, snapshot());
    console.log(JSON.stringify(result, null, 2));
    process.exitCode = result.decision === "CANDIDATE_PASS" ? 0 : 1;
  } catch {
    console.log(JSON.stringify({
      decision: "HOLD", blockers: ["report_or_snapshot_unavailable"],
      publishAuthorized: false
    }));
    process.exitCode = 1;
  }
}
