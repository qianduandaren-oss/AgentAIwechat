import { DatabaseSync } from "node:sqlite";
import type { AuditEvent, AuditSink } from "./audit-log.js";

export type AuditRow = { event_id: string; trace_id: string | null; payload: string };

function validEvent(value: unknown): value is AuditEvent {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const e = value as Record<string, unknown>;
  const required = ["id", "actorId", "agentId", "action", "resourceId", "resourceType"];
  const optional = ["reason", "policy", "traceId"];
  const keys = new Set([...required, ...optional, "timestamp", "outcome"]);
  return Object.keys(e).every(key => keys.has(key)) &&
    required.every(key => typeof e[key] === "string" && (e[key] as string).trim().length > 0) &&
    optional.every(key => e[key] === undefined || typeof e[key] === "string") &&
    (e.traceId === undefined || (e.traceId as string).trim().length > 0) &&
    typeof e.timestamp === "number" && Number.isSafeInteger(e.timestamp) && e.timestamp >= 0 &&
    ["allowed", "denied", "executed", "failed"].includes(e.outcome as string);
}

export function decodeAuditRow(row: AuditRow): AuditEvent {
  const value: unknown = JSON.parse(row.payload);
  if (!validEvent(value) || value.id !== row.event_id ||
      (value.traceId ?? null) !== row.trace_id) throw new Error("INVALID_AUDIT_ROW");
  return value;
}

/** Synthetic-data lab only. Does not certify provenance or remote effects. */
export class SQLiteAuditSink implements AuditSink {
  private readonly db: DatabaseSync;

  constructor(filePath: string) {
    this.db = new DatabaseSync(filePath);
    try {
      this.db.exec("PRAGMA busy_timeout = 5000;");
      this.db.exec("PRAGMA journal_mode = WAL;");
      this.db.exec("PRAGMA synchronous = FULL;");
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS agent_audit_events (
          seq INTEGER PRIMARY KEY,
          event_id TEXT NOT NULL UNIQUE,
          trace_id TEXT,
          payload TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS agent_audit_trace
          ON agent_audit_events(trace_id, seq);
      `);
    } catch (error) {
      this.db.close();
      throw error;
    }
  }

  async write(event: AuditEvent): Promise<void> {
    if (!validEvent(event)) throw new Error("INVALID_AUDIT_EVENT");
    // One atomic insert; duplicate event IDs fail instead of replacing history.
    this.db.prepare(
      "INSERT INTO agent_audit_events(event_id, trace_id, payload) VALUES (?, ?, ?)"
    ).run(event.id, event.traceId ?? null, JSON.stringify(event));
  }

  async list(): Promise<AuditEvent[]> {
    return (this.db.prepare(
      "SELECT event_id, trace_id, payload FROM agent_audit_events ORDER BY seq"
    ).all() as AuditRow[]).map(decodeAuditRow);
  }

  async listByTrace(traceId: string): Promise<AuditEvent[]> {
    if (!traceId.trim()) throw new Error("INVALID_TRACE_ID");
    return (this.db.prepare(
      "SELECT event_id, trace_id, payload FROM agent_audit_events WHERE trace_id = ? ORDER BY seq"
    ).all(traceId) as AuditRow[]).map(decodeAuditRow);
  }

  close(): void { this.db.close(); }
}
