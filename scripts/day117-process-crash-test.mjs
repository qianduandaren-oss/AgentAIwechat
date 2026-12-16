// Day 117: kill only the disposable writer we spawned, never an existing PID.
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { SQLiteAuditSink } from "../dist/security/sqlite-audit-sink.js";
import { SQLiteBusinessEvidence } from "../dist/runtime/sqlite-business-evidence.js";
import { policy } from "../dist/demos/lookup-fixture.js";

const self = fileURLToPath(import.meta.url);
const scopeFor = traceId => ({
  traceId, policyVersion: "fixture-policy-v1",
  resourceVersion: "fixture-course-v1", policy
});

async function writer(path, target) {
  const { FixtureProvider, tool, record } = await import("../dist/demos/lookup-fixture.js");
  const { ProductionAgentRuntime } = await import("../dist/runtime/production-runtime.js");
  const { ToolRegistry } = await import("../dist/tools/registry.js");
  const provider = new FixtureProvider("allowed");
  let calls = 0;
  const barrier = async (point, traceId) => {
    if (point !== target) return;
    assert.ok(traceId);
    assert.equal(calls, 1);
    assert.ok(process.send);
    process.send({ kind: "barrier", point, traceId, calls, modelCalls: provider.requests.length });
    // No graceful close, no continuation: the parent owns termination.
    await new Promise(() => { setInterval(() => {}, 1000); });
  };
  class PausingAudit extends SQLiteAuditSink {
    async write(event) {
      assert.equal(event.outcome, "executed");
      await barrier("A", event.traceId);
      await super.write(event);
      await barrier("B", event.traceId);
    }
  }
  const audit = new PausingAudit(path);
  const evidence = new SQLiteBusinessEvidence(path);
  const registry = new ToolRegistry();
  registry.register({
    name: tool, description: "Synthetic course lookup",
    inputSchema: { type: "object", properties: { keyword: { type: "string" } }, required: ["keyword"] }
  }, async args => {
    assert.equal(args.keyword, policy.keyword);
    calls++;
    return { ...record };
  });
  const runtime = new ProductionAgentRuntime(provider, registry, {
    runtimeConfig: {
      environment: "test",
      llm: { provider: "mock", model: "mock-model", timeoutMs: 1000, maxRetries: 1 },
      agent: { maxSteps: 4, maxModelCalls: 6, maxTokens: 50000, maxCostUsd: 1 }
    },
    permissionRules: [{ toolName: tool, riskLevel: "low", sideEffect: "none", enabled: true, requiresApproval: false }],
    auditSink: audit
  });
  const run = await runtime.runStructured(policy.goal);
  assert.equal(run.status, "completed");
  const traceId = run.result.trace.traceId;
  const events = await audit.listByTrace(traceId);
  assert.equal(events.length, 1);
  assert.equal(provider.requests.length, 2);
  await barrier("C", traceId);
  evidence.save(run, events, scopeFor(traceId));
  await barrier("D", traceId);
  throw new Error("writer escaped crash barrier");
}

function counts(path) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return {
      audit: Number(db.prepare("SELECT count(*) AS n FROM agent_audit_events").get().n),
      evidence: Number(db.prepare("SELECT count(*) AS n FROM lookup_evidence").get().n)
    };
  } finally { db.close(); }
}

async function recovery(path, traceId, knowledge) {
  const before = counts(path);
  const evidence = new SQLiteBusinessEvidence(path);
  const audit = new SQLiteAuditSink(path);
  let report;
  try { report = await evidence.recover(scopeFor(traceId), knowledge, audit); }
  finally { audit.close(); evidence.close(); }
  const after = counts(path);
  assert.deepEqual(after, before, "recovery changed row counts");
  await new Promise((ok, fail) => process.send({ kind: "report", report, before, after },
    error => error ? fail(error) : ok()));
  process.disconnect();
}

function child(args, crashPoint) {
  return new Promise((resolveResult, reject) => {
    const worker = fork(self, args, { execArgv: [], stdio: ["ignore", "inherit", "inherit", "ipc"] });
    let message, failure;
    const deadline = setTimeout(() => {
      failure = new Error("child timeout: " + args[0]);
      worker.kill("SIGKILL");
    }, 15000);
    worker.on("error", error => { failure = error; });
    worker.on("message", value => {
      if (message || (crashPoint ? value?.kind !== "barrier" || value.point !== crashPoint : value?.kind !== "report")) {
        failure = new Error("unexpected IPC message");
        worker.kill("SIGKILL");
        return;
      }
      message = value;
      if (crashPoint && !worker.kill("SIGKILL")) failure = new Error("failed to signal writer");
    });
    worker.once("close", (code, signal) => {
      clearTimeout(deadline);
      if (failure) return reject(failure);
      if (!message || (crashPoint ? code !== null || signal !== "SIGKILL" : code !== 0 || signal !== null))
        return reject(new Error("unexpected child exit: " + JSON.stringify({ code, signal, message })));
      resolveResult(message);
    });
  });
}

export async function runCrashMatrix() {
  const root = await mkdtemp(join(tmpdir(), "agent-day117-"));
  try {
    for (const [point, expected] of [
      ["A", { audit: 0, evidence: 0 }],
      ["B", { audit: 1, evidence: 0 }],
      ["C", { audit: 1, evidence: 0 }],
      ["D", { audit: 1, evidence: 1 }]
    ]) {
      const path = join(root, point + ".db");
      const stopped = await child(["writer", path, point], point);
      assert.equal(stopped.calls, 1);
      assert.equal(stopped.modelCalls, ["A", "B"].includes(point) ? 1 : 2);
      assert.deepEqual(counts(path), expected);
      const recover = knowledge => child(["recover", path, stopped.traceId, knowledge]);
      const first = await recover("confirmed_read_only");
      const second = await recover("confirmed_read_only");
      assert.deepEqual(first, second, "replay decision or counts changed");
      assert.deepEqual(first.before, expected);
      assert.equal(first.report.traceId, stopped.traceId);
      assert.equal(first.report.decision, point === "D" ? "ACCEPTED" : "NOT_ACCEPTED");
      assert.equal(first.report.reason, point === "D" ? "FRESH_LOOKUP_VERIFIED" : "EVIDENCE_MISSING");
      if (point === "D") {
        const unknown = await recover("unknown");
        assert.equal(unknown.report.decision, "NOT_ACCEPTED");
        assert.equal(unknown.report.reason, "EFFECT_UNKNOWN");
        assert.deepEqual(unknown.before, expected);
      }
      assert.deepEqual(counts(path), expected);
      console.log("Day 117 " + point + ": SIGKILL; " + first.report.reason + "; replay stable");
    }
    console.log("Day 117 process crash matrix passed.");
  } finally { await rm(root, { recursive: true, force: true }); }
}

if (process.argv[1] && resolve(process.argv[1]) === self) {
  const [mode, path, value, knowledge] = process.argv.slice(2);
  if (mode === "writer") await writer(path, value);
  else if (mode === "recover") await recovery(path, value, knowledge);
  else if (mode === undefined) await runCrashMatrix();
  else throw new Error("unknown mode");
}
