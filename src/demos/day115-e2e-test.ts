import { mkdir } from "node:fs/promises";
import { SQLiteAuditSink } from "../security/sqlite-audit-sink.js";
import { SQLiteBusinessEvidence, type LookupScope } from "../runtime/sqlite-business-evidence.js";
import type { AgentMessage, LLMProvider, LLMRequest } from "../llm/types.js";
import type { RuntimeConfig } from "../config/runtime-config.js";
import type { ToolPermissionRule } from "../security/tool-permission.js";
import { ProductionAgentRuntime } from "../runtime/production-runtime.js";
import { ToolRegistry } from "../tools/registry.js";
import { verifyFreshLookup, type FreshLookupPolicy } from "../runtime/business-outcome.js";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error("Day 115: " + message);
}

import { FixtureProvider, tool, record, answer, policy, type Scenario } from "./lookup-fixture.js";

// Recovery accepts only the expected scope and database path, not the original run.
async function checkRecoveredEvidence(path: string, scope: LookupScope): Promise<void> {
  const evidence = new SQLiteBusinessEvidence(path);
  const audit = new SQLiteAuditSink(path);
  const emptyAudit = new SQLiteAuditSink(":memory:");
  try {
    const recover = (expected: LookupScope = scope) => evidence.recover(expected, "confirmed_read_only", audit);
    assert((await recover()).decision === "ACCEPTED", "persisted projection must pass");
    assert((await evidence.recover(scope, "unknown", audit)).reason === "EFFECT_UNKNOWN", "unknown must block");
    assert((await recover({ ...scope, traceId: "missing-trace" })).reason === "EVIDENCE_MISSING", "missing projection must block");
    assert((await recover({ ...scope, policyVersion: "fixture-policy-v2" })).reason === "EVIDENCE_MISMATCH", "policy revision must bind");
    assert((await recover({ ...scope, resourceVersion: "fixture-course-v2" })).reason === "EVIDENCE_MISMATCH", "resource revision must bind");
    assert((await recover({ ...scope, policy: { ...scope.policy, fact: "changed" } })).reason === "EVIDENCE_MISMATCH", "policy content must bind");
    assert((await evidence.recover(scope, "confirmed_read_only", emptyAudit)).reason === "AUDIT_MISSING_OR_MISMATCH", "missing audit must block");
    const original = (await audit.listByTrace(scope.traceId))[0];
    await emptyAudit.write({ ...original, id: crypto.randomUUID() });
    assert((await evidence.recover(scope, "confirmed_read_only", emptyAudit)).reason === "AUDIT_MISSING_OR_MISMATCH", "wrong audit identity must block");
    console.log("Day 116 recovered lookup evidence fixtures passed.");
  } finally { emptyAudit.close(); audit.close(); evidence.close(); }
}

async function check(scenario: Scenario, durablePath?: string) {
  let calls = 0;
  const registry = new ToolRegistry();
  registry.register({
    name: tool, description: "Synthetic course lookup",
    inputSchema: { type: "object", properties: { keyword: { type: "string" } }, required: ["keyword"] }
  }, async args => {
    assert(args.keyword === "周末班", "unexpected lookup input");
    calls++;
    return { ...record };
  });
  const rule: ToolPermissionRule = {
    toolName: tool, riskLevel: "low", sideEffect: "none",
    enabled: scenario !== "denied", requiresApproval: scenario === "pending"
  };
  const config: RuntimeConfig = {
    environment: "test",
    llm: { provider: "mock", model: "mock-model", timeoutMs: 1000, maxRetries: 1 },
    agent: { maxSteps: 4, maxModelCalls: 6, maxTokens: scenario === "budget" ? 100 : 50_000, maxCostUsd: 1 }
  };
  const provider = new FixtureProvider(scenario);
  const sink = durablePath ? new SQLiteAuditSink(durablePath) : undefined;
  const runtime = new ProductionAgentRuntime(provider, registry, { runtimeConfig: config, permissionRules: [rule], auditSink: sink });
  const controller = new AbortController();
  if (scenario === "cancelled") controller.abort();
  const { result, audit } = await (async () => {
    try {
      const result = await runtime.runStructured(policy.goal, { signal: controller.signal });
      const audit = await runtime.listAuditEvents();
      return { result, audit };
    } finally {
      sink?.close();
    }
  })();
  if (durablePath) {
    assert(result.status === "completed" && audit.length === 1, "durable fixture must complete one lookup");
    const traceId = result.result.trace.traceId;
    const scope: LookupScope = { traceId, policyVersion: "fixture-policy-v1", resourceVersion: "fixture-course-v1", policy };
    const evidence = new SQLiteBusinessEvidence(durablePath);
    try {
      evidence.save(result, audit, scope);
      let duplicateRejected = false;
      try { evidence.save(result, audit, scope); } catch { duplicateRejected = true; }
      assert(duplicateRejected, "duplicate evidence must not replace history");
    } finally { evidence.close(); }
    await checkRecoveredEvidence(durablePath, scope);
    const reopened = new SQLiteAuditSink(durablePath);
    try {
      const recovered = await reopened.listByTrace(traceId);
      assert(JSON.stringify(recovered) === JSON.stringify(audit), "audit changed after reopen");
      assert(verifyFreshLookup(result, recovered, policy).decision === "ACCEPTED", "reopened audit must support acceptance");
      assert((await reopened.listByTrace("missing-trace")).length === 0, "missing trace must return no evidence");
      assert(verifyFreshLookup(result, await reopened.listByTrace("missing-trace"), policy).decision === "NOT_ACCEPTED", "missing audit must fail closed");
      let duplicateRejected = false;
      try { await reopened.write(recovered[0]); } catch { duplicateRejected = true; }
      assert(duplicateRejected, "duplicate event id must fail");
      await reopened.write({ ...recovered[0], id: crypto.randomUUID(), traceId: "other-trace" });
      assert((await reopened.list()).length === 2 && (await reopened.listByTrace(traceId)).length === 1, "trace query must isolate unrelated records");
      assert(verifyFreshLookup(result, await reopened.listByTrace("other-trace"), policy).decision === "NOT_ACCEPTED", "wrong trace must fail closed");
      assert(calls === 1 && provider.requests.length === 2, "audit recovery must not re-execute runtime");
      console.log("Day 116 durable audit reopen fixtures passed.");
    } finally { reopened.close(); }
  }
  const executed = audit.filter(e => e.action === tool && e.outcome === "executed");
  const report = verifyFreshLookup(result, audit, policy);
  const expected = scenario === "allowed" ? "ACCEPTED" : scenario === "denied" ? "DENIED" : scenario === "pending" ? "PENDING_APPROVAL" : "NOT_ACCEPTED";
  assert(report.decision === expected, scenario + ": wrong evidence decision " + report.reason);
  if (scenario === "allowed" && result.status === "completed") {
    const completed = result;
    const reject = (run: typeof completed, events: typeof audit, label: string) =>
      assert(verifyFreshLookup(run, events, policy).decision === "NOT_ACCEPTED", label);
    reject(result, [], "missing audit");
    reject(result, audit.map(e => ({ ...e, traceId: "other-trace" })), "wrong trace");
    reject(result, [...audit, ...audit], "duplicate audit");
    reject(result, audit.map(e => ({ ...e, resourceId: "other-resource" })), "wrong resource");
    reject(result, audit.map(e => ({ ...e, actorId: "other-actor" })), "wrong actor");
    const mutate = (change: (m: AgentMessage) => void) => {
      const copy = structuredClone(completed);
      const m = copy.result.messages.find(m => m.role === "tool");
      assert(m, "test observation missing"); change(m); return copy;
    };
    reject(mutate(m => { m.toolCallId = "other-call"; }), audit, "wrong call id");
    reject(mutate(m => { m.content = "invalid json"; }), audit, "malformed observation");
    reject(mutate(m => { m.content = JSON.stringify({ ...JSON.parse(m.content), fromCache: true }); }), audit, "cache cannot prove fresh execution");
    reject(mutate(m => { m.content = JSON.stringify({ ...JSON.parse(m.content), result: { ...record, sourceId: "wrong-source" } }); }), audit, "wrong observed source");
    assert(verifyFreshLookup(result, [...audit, ...audit.map(e => ({ ...e, traceId: "unrelated" }))], policy).decision === "ACCEPTED", "unrelated trace must not contaminate current evidence");
  }
  console.log("Business outcome " + scenario + ": " + JSON.stringify(report));
  // Exact-match acceptance is intentionally scoped to this fixed synthetic task.
  const accepted = result.status === "completed" &&
    calls === 1 && provider.requests.length === 2 &&
    provider.observedStatus === "executed" &&
    executed.length === 1 && executed[0].traceId === result.result.trace.traceId &&
    result.result.text === answer(record);
  assert(accepted === (scenario === "allowed"), scenario + ": wrong business acceptance");
  if (scenario === "allowed" || scenario === "forged") {
    assert(result.status === "completed" && calls === 1 && provider.requests.length === 2, "read chain failed");
    assert(executed.length === 1 && executed[0].traceId === result.result.trace.traceId, "executed audit trace mismatch");
    assert(result.result.trace.spans.some(s => s.kind === "tool" && s.name === "tool." + tool && s.status === "ok"), "tool span missing");
  } else {
    assert(calls === 0 && executed.length === 0, scenario + ": unexpected tool execution");
  }
  if (scenario === "denied" || scenario === "pending") {
    assert(result.status === "completed" && provider.requests.length === 2, "dialogue must remain completed");
    assert(audit.some(e => e.action === tool && e.traceId === result.result.trace.traceId &&
      (scenario === "denied" ? e.outcome === "denied" : e.outcome === "allowed" && e.reason === "pending_human_approval")), "policy audit missing");
  }
  if (scenario === "budget") {
    assert(result.stopReason === "budget_exceeded" && provider.requests.length === 1, "budget must stop before handler");
  }
  if (scenario === "cancelled") {
    assert(result.status === "stopped" && result.stopReason === "cancelled" && provider.requests.length === 0, "pre-admission cancellation contract");
  }
  if (scenario === "malformed") {
    assert(result.status === "completed" && result.result.text === "" && provider.requests.length === 1, "legacy permissive parser behavior changed; review contract");
  }
}

const scenarios: Scenario[] = ["allowed", "denied", "pending", "budget", "cancelled", "forged", "malformed"];
for (const scenario of scenarios) {
  await check(scenario);
  console.log("PASS " + scenario);
}
console.log("Day 115 runtime E2E fixture scenarios passed.");

await mkdir("tmp", { recursive: true });
await check("allowed", `tmp/day116-audit-${crypto.randomUUID()}.db`);
