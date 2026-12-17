import { DatabaseSync } from "node:sqlite";
import { decodeAuditRow, type AuditRow } from "../security/sqlite-audit-sink.js";
import { verifyStoredLookup, type LookupScope, type RecoveryKnowledge } from "./sqlite-business-evidence.js";
import type { LookupReport } from "./business-outcome.js";

/** Trusted configured file, synthetic read-only lookup only; no writer or runtime creation. */
export function recoverReadonlyLookup(
  path: string, scope: LookupScope, knowledge: RecoveryKnowledge
): Promise<LookupReport> {
  let rows: AuditRow[] = [];
  return verifyStoredLookup(scope, knowledge, () => {
    const db = new DatabaseSync(path, { readOnly: true });
    try {
      db.exec("BEGIN");
      try {
        const projection = db.prepare("SELECT payload FROM lookup_evidence WHERE trace_id = ?")
          .get(scope.traceId) as { payload: string } | undefined;
        rows = db.prepare("SELECT event_id, trace_id, payload FROM agent_audit_events WHERE trace_id = ? ORDER BY seq")
          .all(scope.traceId) as AuditRow[];
        db.exec("COMMIT");
        return projection;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    } finally { db.close(); }
  }, () => rows.map(decodeAuditRow));
}
