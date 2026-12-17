import { DatabaseSync } from "node:sqlite";
import { verifyFreshLookup, type FreshLookupPolicy, type LookupRunEvidence, type LookupReport } from "./business-outcome.js";
import type { AgentRunSuccess } from "./run-result.js";
import type { AgentMessage } from "../llm/types.js";
import type { AuditEvent } from "../security/audit-log.js";
import { SQLiteAuditSink } from "../security/sqlite-audit-sink.js";

export interface LookupScope {
  traceId: string;
  policyVersion: string;
  resourceVersion: string;
  policy: FreshLookupPolicy;
}
export type RecoveryKnowledge = "confirmed_read_only" | "unknown";
const policyKeys = ["goal", "tool", "keyword", "resourceId", "resourceType", "actorId", "agentId", "sourceId", "fact"] as const;
const nonempty = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0 && v.length <= 4096;
function obj(v: unknown): Record<string, unknown> | undefined {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : undefined;
}
function samePolicy(v: unknown, p: FreshLookupPolicy): boolean {
  const o = obj(v);
  return !!o && Object.keys(o).length === policyKeys.length &&
    policyKeys.every(k => nonempty(p[k]) && o[k] === p[k]);
}
function validScope(s: LookupScope): boolean {
  return nonempty(s.traceId) && nonempty(s.policyVersion) && nonempty(s.resourceVersion) && samePolicy(s.policy, s.policy);
}
function message(v: unknown, role: "assistant" | "tool"): v is AgentMessage {
  const m = obj(v);
  return !!m && Object.keys(m).length === 4 && m.role === role && nonempty(m.content) &&
    nonempty(m.name) && nonempty(m.toolCallId);
}

/** Synthetic fresh read only; trusted local DB and server-owned expected scope.
 * No authorization, remote effect reconciliation, or runtime resume.
 */
export class SQLiteBusinessEvidence {
  private readonly db: DatabaseSync;
  constructor(path: string) {
    this.db = new DatabaseSync(path);
    try {
      this.db.exec("PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;");
      this.db.exec("CREATE TABLE IF NOT EXISTS lookup_evidence (trace_id TEXT PRIMARY KEY, payload TEXT NOT NULL)");
    } catch (e) { this.db.close(); throw e; }
  }
  close(): void { this.db.close(); }

  save(run: AgentRunSuccess, audit: readonly AuditEvent[], scope: LookupScope): void {
    if (!validScope(scope) || run.result.trace.traceId !== scope.traceId ||
        verifyFreshLookup(run, audit, scope.policy).decision !== "ACCEPTED") throw new Error("UNVERIFIED_LOOKUP");
    const calls = run.result.messages.filter(m => m.role === "assistant" && m.toolCallId !== undefined);
    const observations = run.result.messages.filter(m => m.role === "tool");
    const project = (m: AgentMessage) => ({ role: m.role, content: m.content, name: m.name, toolCallId: m.toolCallId });
    const messages = [project(calls[0]), project(observations[0])];
    if (!message(messages[0], "assistant") || !message(messages[1], "tool") ||
        !nonempty(run.result.text)) throw new Error("INVALID_PROJECTION");
    const event = audit.find(e => e.traceId === scope.traceId);
    if (!event || !nonempty(event.id)) throw new Error("MISSING_AUDIT");
    const payload = JSON.stringify({
      schema: 1, scope, auditId: event.id,
      text: run.result.text, messages
    });
    this.db.prepare("INSERT INTO lookup_evidence(trace_id,payload) VALUES (?,?)").run(scope.traceId, payload);
  }

  async recover(scope: LookupScope, knowledge: RecoveryKnowledge, auditSink: SQLiteAuditSink): Promise<LookupReport> {
    return verifyStoredLookup(scope, knowledge,
      () => this.db.prepare("SELECT payload FROM lookup_evidence WHERE trace_id = ?").get(scope.traceId) as { payload: string } | undefined,
      () => auditSink.listByTrace(scope.traceId));
  }
}

/** Shared decoder and verifier; caller controls the storage/read boundary. */
export async function verifyStoredLookup(
  scope: LookupScope, knowledge: RecoveryKnowledge,
  readProjection: () => { payload: string } | undefined,
  readAudit: () => readonly AuditEvent[] | Promise<readonly AuditEvent[]>
): Promise<LookupReport> {
  const hold = (reason: string): LookupReport => ({ decision: "NOT_ACCEPTED", reason, traceId: scope.traceId });
  if (knowledge !== "confirmed_read_only") return hold("EFFECT_UNKNOWN");
  if (!validScope(scope)) return hold("INVALID_SCOPE");
  try {
    const row = readProjection();
    if (!row) return hold("EVIDENCE_MISSING");
    const e = obj(JSON.parse(row.payload));
    const s = obj(e?.scope);
    if (!e || e.schema !== 1 || s?.traceId !== scope.traceId ||
        s.policyVersion !== scope.policyVersion || s.resourceVersion !== scope.resourceVersion ||
        !samePolicy(s.policy, scope.policy) || !nonempty(e.auditId) || !nonempty(e.text) ||
        !Array.isArray(e.messages) || e.messages.length !== 2 ||
        !message(e.messages[0], "assistant") || !message(e.messages[1], "tool")) return hold("EVIDENCE_MISMATCH");
    const audit = await readAudit();
    if (audit.length !== 1 || audit[0].id !== e.auditId) return hold("AUDIT_MISSING_OR_MISMATCH");
    const run: LookupRunEvidence = { status: "completed", result: {
      text: e.text, messages: [e.messages[0], e.messages[1]],
      trajectory: { goal: scope.policy.goal }, trace: { traceId: scope.traceId }
    } };
    return verifyFreshLookup(run, audit, scope.policy);
  } catch { return hold("EVIDENCE_UNREADABLE"); }
}
