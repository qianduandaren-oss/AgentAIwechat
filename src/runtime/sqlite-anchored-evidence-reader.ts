/** Day 119: isolated synthetic lookup review; never a production authority. */
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { decodeAuditRow } from "../security/sqlite-audit-sink.js";
import { readLookupSnapshot } from "./sqlite-evidence-reader.js";
import { verifyStoredLookup, type LookupScope, type RecoveryKnowledge } from "./sqlite-business-evidence.js";
import type { LookupReport } from "./business-outcome.js";

export interface LookupAnchor {
  purpose: "synthetic_lookup_review";
  traceId: string;
  policyVersion: string;
  resourceVersion: string;
  revision: number;
  sha256: string;
  notBefore: number;
  expiresAt: number;
}

type Snapshot = ReturnType<typeof readLookupSnapshot>;
const domain = "agent.lookup.snapshot.v1";
const bounded = (v: unknown, limit: number): v is string =>
  typeof v === "string" && v.length > 0 && v.length <= limit;
const integer = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

function validAnchor(a: LookupAnchor): boolean {
  return !!a && a.purpose === "synthetic_lookup_review" &&
    [a.traceId, a.policyVersion, a.resourceVersion].every(v => bounded(v, 4096)) &&
    integer(a.revision) && a.revision > 0 &&
    typeof a.sha256 === "string" && /^[0-9a-f]{64}$/.test(a.sha256) &&
    integer(a.notBefore) && integer(a.expiresAt) && a.expiresAt > a.notBefore;
}

/** Narrow single-audit-row encoding; preserves the exact stored JSON strings. */
export function hashLookupSnapshot(traceId: string, snapshot: Snapshot): string {
  const payload = snapshot.projection?.payload;
  if (!bounded(traceId, 4096) || !bounded(payload, 65536) ||
      !Array.isArray(snapshot.audit) || snapshot.audit.length !== 1) throw Error("INVALID_ANCHOR_SNAPSHOT");
  const row = snapshot.audit[0];
  if (!row || !bounded(row.event_id, 4096) || row.trace_id !== traceId ||
      !bounded(row.payload, 65536)) throw Error("INVALID_ANCHOR_SNAPSHOT");
  const bytes = new TextEncoder().encode(JSON.stringify([
    domain, traceId, payload, [[row.event_id, row.trace_id, row.payload]]
  ]));
  if (bytes.length > 1024 * 1024) throw Error("ANCHOR_SNAPSHOT_TOO_LARGE");
  return createHash("sha256").update(bytes).digest("hex");
}

/** head, scope, and now must come from the trusted lab caller, never from path/candidate.
 * Candidate metadata, including expiry, must match the independently pinned head.
 * No remote calls, runtime resume, signing, release authorization or resend.
 */
export async function recoverAnchoredLookup(
  path: string, scope: LookupScope, knowledge: RecoveryKnowledge,
  candidate: LookupAnchor | undefined, head: LookupAnchor | undefined, now: number
): Promise<LookupReport> {
  const hold = (reason: string): LookupReport => ({ decision: "NOT_ACCEPTED", reason, traceId: scope.traceId });
  if (knowledge !== "confirmed_read_only") return hold("EFFECT_UNKNOWN");
  if (!candidate || !head) return hold("ANCHOR_MISSING");
  if (!validAnchor(candidate) || !validAnchor(head) || !integer(now)) return hold("ANCHOR_INVALID");
  if (candidate.revision !== head.revision) return hold("ANCHOR_REVISION_MISMATCH");
  if (candidate.traceId !== scope.traceId || candidate.policyVersion !== scope.policyVersion ||
      candidate.resourceVersion !== scope.resourceVersion || head.traceId !== scope.traceId ||
      head.policyVersion !== scope.policyVersion || head.resourceVersion !== scope.resourceVersion)
    return hold("ANCHOR_SCOPE_MISMATCH");
  if (candidate.sha256 !== head.sha256 || candidate.notBefore !== head.notBefore ||
      candidate.expiresAt !== head.expiresAt) return hold("ANCHOR_PIN_MISMATCH");
  if (now < head.notBefore || now >= head.expiresAt) return hold("ANCHOR_OUTSIDE_VALIDITY");

  let captured: Snapshot;
  try {
    const db = new DatabaseSync(path, { readOnly: true });
    try { captured = readLookupSnapshot(db, scope.traceId); }
    finally { db.close(); }
  } catch { return hold("EVIDENCE_UNREADABLE"); }
  if (!captured.projection) return hold("EVIDENCE_MISSING");
  let actual: string;
  try { actual = hashLookupSnapshot(scope.traceId, captured); }
  catch { return hold("ANCHOR_SNAPSHOT_INVALID"); }
  if (actual !== head.sha256) return hold("ANCHOR_DIGEST_MISMATCH");
  // The verifier consumes the very same materialized rows. No second DB read.
  return verifyStoredLookup(scope, knowledge,
    () => captured.projection, () => captured.audit.map(decodeAuditRow));
}
