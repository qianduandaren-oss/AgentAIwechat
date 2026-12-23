/** Day 121: isolated lab authority port, not a production trust root. */
import { recoverAnchoredLookup, type LookupAnchor } from "./sqlite-anchored-evidence-reader.js";
import type { LookupScope, RecoveryKnowledge } from "./sqlite-business-evidence.js";
import type { LookupReport } from "./business-outcome.js";

export type AuthorityRequest = Readonly<Pick<LookupAnchor,
  "purpose" | "traceId" | "policyVersion" | "resourceVersion">>;
export interface LookupAuthority {
  getHead(request: AuthorityRequest, signal: AbortSignal): Promise<unknown>;
}
/** Optional authenticated-response interval, separate from the pinned anchor. */
/** A trusted observation may provide a final synchronous pre-read guard. */
export type TrustedHeadObservation = string | undefined | Readonly<{
  checkBeforeRead: () => string | undefined;
}>;
export type AuthorityResponseValidity = Readonly<{
  issuedAt: number; responseExpiresAt: number;
}>;
const bounded = (v: unknown): v is string =>
  typeof v === "string" && v.trim().length > 0 && v.length <= 4096;
const integer = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

function copyHead(raw: unknown): LookupAnchor | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
  const { purpose, traceId, policyVersion, resourceVersion, revision, sha256,
    notBefore, expiresAt } = raw as Record<string, unknown>;
  if (purpose !== "synthetic_lookup_review" || !bounded(traceId) ||
      !bounded(policyVersion) || !bounded(resourceVersion) ||
      !integer(revision) || revision === 0 || typeof sha256 !== "string" ||
      !/^[0-9a-f]{64}$/.test(sha256) || !integer(notBefore) ||
      !integer(expiresAt) || expiresAt <= notBefore) return;
  return Object.freeze({ purpose, traceId, policyVersion, resourceVersion,
    revision, sha256, notBefore, expiresAt });
}

/** Provisioned fixture only. No hashing of the candidate DB, no authentication claim. */
export function createLabLookupAuthority(provisioned: LookupAnchor): LookupAuthority {
  const head = copyHead(provisioned);
  if (!head) throw Error("AUTHORITY_HEAD_INVALID");
  return { async getHead(request, signal) {
    signal.throwIfAborted();
    if (request.purpose !== head.purpose || request.traceId !== head.traceId ||
        request.policyVersion !== head.policyVersion ||
        request.resourceVersion !== head.resourceVersion) return undefined;
    return { ...head };
  }};
}

type FetchResult = { kind: "ok"; head: unknown } |
  { kind: "timeout" } | { kind: "unavailable" };

/** Bound the caller's wait even when a cooperative abort is ignored.
 * Does not preempt synchronous CPU work or forcibly stop a remote operation.
 */
async function fetchHead(authority: LookupAuthority, request: AuthorityRequest,
  timeoutMs: number): Promise<FetchResult> {
  const controller = new AbortController();
  const deadline = performance.now() + timeoutMs;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<FetchResult>(resolve => {
      timer = setTimeout(() => {
        resolve({ kind: "timeout" });
        controller.abort();
      }, timeoutMs);
    });
    const operation = Promise.resolve()
      .then(() => authority.getHead(request, controller.signal))
      .then<FetchResult, FetchResult>(head => ({ kind: "ok", head }),
        () => ({ kind: "unavailable" }));
    const result = await Promise.race([operation, timeout]);
    if (result.kind === "timeout" || performance.now() >= deadline) {
      controller.abort();
      return { kind: "timeout" };
    }
    return result;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** Trusted caller provisions the adapter, path, scope, deadline and clock.
 * Shape checks are not authentication. Never expose adapter selection to the model.
 */
export async function recoverWithLookupAuthority(
  path: string, scope: LookupScope, knowledge: RecoveryKnowledge,
  candidate: LookupAnchor | undefined, authority: LookupAuthority | undefined,
  timeoutMs: number, clock: () => number = Date.now,
  observeTrustedHead?: (head: Readonly<LookupAnchor>) => Promise<TrustedHeadObservation>
): Promise<LookupReport> {
  // Pin rejection identity before the asynchronous authority call as well.
  const traceId = scope.traceId;
  const hold = (reason: string): LookupReport =>
    ({ decision: "NOT_ACCEPTED", reason, traceId });
  if (knowledge !== "confirmed_read_only") return hold("EFFECT_UNKNOWN");
  if (!authority) return hold("AUTHORITY_MISSING");
  if (!integer(timeoutMs) || timeoutMs < 1 || timeoutMs > 30_000)
    return hold("AUTHORITY_DEADLINE_INVALID");
  if (!candidate) return hold("ANCHOR_MISSING");
  const pinnedCandidate = copyHead(candidate);
  if (!pinnedCandidate) return hold("ANCHOR_INVALID");
  const expected: LookupScope = { ...scope, policy: { ...scope.policy } };
  const request: AuthorityRequest = Object.freeze({
    purpose: "synthetic_lookup_review", traceId: expected.traceId,
    policyVersion: expected.policyVersion, resourceVersion: expected.resourceVersion
  });
  if (![request.traceId, request.policyVersion, request.resourceVersion].every(v => bounded(v)))
    return hold("INVALID_SCOPE");
  const result = await fetchHead(authority, request, timeoutMs);
  if (result.kind === "timeout") return hold("AUTHORITY_TIMEOUT");
  if (result.kind === "unavailable") return hold("AUTHORITY_UNAVAILABLE");
  let head: LookupAnchor | undefined;
  let now: number;
  let validity: AuthorityResponseValidity | undefined;
  try {
    head = copyHead(result.head);
    if (result.head && typeof result.head === "object" &&
        Object.hasOwn(result.head, "responseValidity")) {
      const raw = (result.head as Record<string, unknown>).responseValidity;
      if (!raw || typeof raw !== "object" || Array.isArray(raw))
        return hold("AUTHORITY_HEAD_INVALID");
      const { issuedAt, responseExpiresAt } = raw as Record<string, unknown>;
      if (!integer(issuedAt) || !integer(responseExpiresAt) || responseExpiresAt <= issuedAt)
        return hold("AUTHORITY_HEAD_INVALID");
      validity = { issuedAt, responseExpiresAt };
    }
    now = clock();
  } catch { return hold("AUTHORITY_HEAD_INVALID"); }
  if (!head || !integer(now)) return hold("AUTHORITY_HEAD_INVALID");
  // Recheck the signed interval at the pre-read boundary, without changing
  // the anchor's own expiry (which is part of its exact candidate binding).
  if (validity && (now < validity.issuedAt || now >= validity.responseExpiresAt))
    return hold("AUTHORITY_RESPONSE_OUTSIDE_VALIDITY");
  if (head.traceId !== request.traceId || head.policyVersion !== request.policyVersion ||
      head.resourceVersion !== request.resourceVersion) return hold("ANCHOR_SCOPE_MISMATCH");
  // Day 123: trusted caller may require a durable observation before any
  // business read. Keep this outside the timed transport; late replies
  // cannot execute it. This hook alone is not proof of authentication.
  if (observeTrustedHead) {
    if (!validity) return hold("WATERMARK_AUTHENTICATED_INTERVAL_REQUIRED");
    if (now < head.notBefore || now >= head.expiresAt)
      return hold("ANCHOR_OUTSIDE_VALIDITY");
    let observation: TrustedHeadObservation;
    try {
      observation = await observeTrustedHead(head);
      if (typeof observation === "string") return hold(observation);
      now = clock();
    } catch { return hold("WATERMARK_UNAVAILABLE"); }
    if (!integer(now)) return hold("AUTHORITY_HEAD_INVALID");
    if (now < validity.issuedAt || now >= validity.responseExpiresAt)
      return hold("AUTHORITY_RESPONSE_OUTSIDE_VALIDITY");
    if (now < head.notBefore || now >= head.expiresAt)
      return hold("ANCHOR_OUTSIDE_VALIDITY");
    if (observation !== undefined) {
      try {
        const blocked = observation.checkBeforeRead();
        if (blocked !== undefined) return hold(blocked);
      } catch { return hold("ROOT_UNAVAILABLE"); }
    }
  }
  return recoverAnchoredLookup(path, expected, knowledge, pinnedCandidate, head, now);
}
