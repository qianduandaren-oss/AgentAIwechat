import { spawnSync } from "node:child_process";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const CHECKS = Object.freeze([
  "build",
  "test:runtime-contract",
  "test:runtime-integration",
  "test:model-routing",
  "test:sqlite-recovery",
  "test:recovery-writer-release-acceptance-matrix",
  "test:recovery-writer-deployment-boundary"
]);
export const hash = data =>
  createHash("sha256").update(data).digest("hex");

function git(args) {
  const r = spawnSync("git", args, {
    encoding: "utf8", timeout: 10000, shell: false
  });
  if (r.error || r.status !== 0) {
    throw new Error("GIT_SNAPSHOT_FAILED");
  }
  return r.stdout.trim();
}
export function snapshot() {
  if (resolve(git(["rev-parse", "--show-toplevel"])) !== process.cwd()) {
    throw new Error("RUN_FROM_REPOSITORY_ROOT");
  }
  return {
    commitSha: git(["rev-parse", "HEAD"]),
    dirty: git(["status", "--porcelain", "--untracked-files=all"]).length > 0,
    packageHash: hash(readFileSync("package.json")),
    lockHash: hash(readFileSync("package-lock.json"))
  };
}
export function runCheck(script, scripts) {
  if (!Object.hasOwn(scripts, script)) {
    return { script, status: "BLOCKED", reason: "SCRIPT_NOT_FOUND" };
  }
  const start = performance.now();
  const r = spawnSync("npm", ["run", script], {
    timeout: 120000, shell: false, stdio: "ignore"
  });
  return {
    script,
    status: r.error ? "BLOCKED" : r.status === 0 ? "PASS" : "FAIL",
    exitCode: r.status,
    signal: r.signal,
    durationMs: Math.round(performance.now() - start),
    reason: r.error?.code ?? null
  };
}
export function collectChecks(scripts, run = runCheck) {
  const results = [];
  for (const script of CHECKS) {
    if (results.length && results[0].status !== "PASS") {
      results.push({ script, status: "NOT_RUN",
        reason: "BUILD_PREREQUISITE_FAILED" });
    } else {
      results.push(run(script, scripts));
    }
  }
  return results;
}
export function runBaseline() {
  const before = snapshot();
  if (before.dirty) throw new Error("DIRTY_WORKTREE");
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  const checks = collectChecks(pkg.scripts ?? {});
  const after = snapshot();
  const evidenceValid = !after.dirty &&
    ["commitSha", "packageHash", "lockHash"].every(k => before[k] === after[k]);
  const report = {
    schemaVersion: 1,
    capturedAt: new Date().toISOString(),
    commitSha: before.commitSha,
    packageHash: before.packageHash,
    lockHash: before.lockHash,
    evidenceValid,
    environment: {
      nodeVersion: process.version, platform: process.platform,
      architecture: process.arch,
      typescriptRange: pkg.devDependencies?.typescript ?? null
    },
    checks,
    status: evidenceValid && checks.every(r => r.status === "PASS")
      ? "PASS" : "INCOMPLETE"
  };
  mkdirSync("reports/baseline", { recursive: true });
  writeFileSync("reports/baseline/baseline-report.json",
    JSON.stringify(report, null, 2) + "\n");
  console.table(checks);
  return report;
}
if (process.argv[1] &&
    import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    process.exitCode = runBaseline().status === "PASS" ? 0 : 1;
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
