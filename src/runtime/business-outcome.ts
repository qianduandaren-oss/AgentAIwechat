import type { AgentRunResult } from "./run-result.js";
import type { AuditEvent } from "../security/audit-log.js";

export interface FreshLookupPolicy {
  goal: string;
  tool: string;
  keyword: string;
  resourceId: string;
  resourceType: string;
  actorId: string;
  agentId: string;
  sourceId: string;
  fact: string;
}

export type LookupDecision = "ACCEPTED" | "PENDING_APPROVAL" | "DENIED" | "NOT_ACCEPTED";
export interface LookupReport {
  decision: LookupDecision;
  reason: string;
  traceId?: string;
}

function object(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : undefined;
}

function parse(content: string): Record<string, unknown> | undefined {
  try { return object(JSON.parse(content)); } catch { return undefined; }
}

// Trusted in-process result, audit sink and task policy only; never accept model/client-supplied evidence.
// Narrow single fresh read policy; does not certify writes, cached reads or arbitrary natural-language answers.
export type LookupRunEvidence = Exclude<AgentRunResult, { status: "completed" }> | {
  status: "completed";
  result: {
    text: string;
    messages: Extract<AgentRunResult, { status: "completed" }>["result"]["messages"];
    trajectory: { goal: string };
    trace: { traceId: string };
  };
};

export function verifyFreshLookup(
  run: LookupRunEvidence, audit: readonly AuditEvent[], policy: FreshLookupPolicy
): LookupReport {
  if (run.status !== "completed") return { decision: "NOT_ACCEPTED", reason: run.stopReason };
  const result = run.result;
  const traceId = result.trace.traceId;
  const reject = (reason: string): LookupReport => ({ decision: "NOT_ACCEPTED", reason, traceId });
  if (!traceId || Object.values(policy).some(value => typeof value !== "string" || !value.trim()) ||
      result.trajectory.goal !== policy.goal) return reject("CONTEXT_MISMATCH");
  const messages = result.messages;
  const observations = messages.filter(m => m.role === "tool");
  const calls = messages.filter(m => m.role === "assistant" && m.toolCallId !== undefined);
  if (observations.length !== 1 || calls.length !== 1) return reject("AMBIGUOUS_OBSERVATION");
  const observation = observations[0];
  const call = calls[0];
  if (!observation.toolCallId || call.toolCallId !== observation.toolCallId ||
      call.name !== policy.tool || observation.name !== policy.tool ||
      messages.indexOf(call) + 1 !== messages.indexOf(observation)) return reject("CALL_MISMATCH");
  const payload = object(parse(call.content)?.toolCall);
  const args = object(payload?.arguments);
  if (payload?.id !== call.toolCallId || payload?.name !== policy.tool ||
      !args || Object.keys(args).length !== 1 || args.keyword !== policy.keyword) return reject("CALL_MISMATCH");
  const observed = parse(observation.content);
  if (!observed) return reject("INVALID_OBSERVATION");
  const events = audit.filter(e => e.traceId === traceId);
  // Current audit schema lacks toolCallId: only a single tool call and single scoped event are supported.
  if (events.length !== 1) return reject("AMBIGUOUS_AUDIT");
  const event = events[0];
  if (!event.id || event.action !== policy.tool || event.resourceId !== policy.resourceId ||
      event.resourceType !== policy.resourceType || event.actorId !== policy.actorId ||
      event.agentId !== policy.agentId) return reject("AUDIT_SCOPE_MISMATCH");
  if (observed.status === "denied" && event.outcome === "denied")
    return { decision: "DENIED", reason: "POLICY_DENIED", traceId };
  if (observed.status === "pending_approval" && event.outcome === "allowed" &&
      event.reason === "pending_human_approval")
    return { decision: "PENDING_APPROVAL", reason: "HUMAN_APPROVAL_REQUIRED", traceId };
  if (observed.status !== "executed" || observed.fromCache !== false ||
      typeof observed.idempotencyKey !== "string" || !observed.idempotencyKey.trim() ||
      event.outcome !== "executed" || event.reason !== "tool_executed")
    return reject("FRESH_EXECUTION_UNPROVEN");
  const record = object(observed.result);
  if (record?.sourceId !== policy.sourceId || record?.fact !== policy.fact)
    return reject("SOURCE_MISMATCH");
  if (result.text !== policy.fact + "；依据：" + policy.sourceId) return reject("ANSWER_MISMATCH");
  return { decision: "ACCEPTED", reason: "FRESH_LOOKUP_VERIFIED", traceId };
}
