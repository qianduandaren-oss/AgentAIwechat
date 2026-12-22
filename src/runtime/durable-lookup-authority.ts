/** Day 123: reuse the Day 83 durable CAS store for isolated lookup review.
 * The caller owns a separate, independently provisioned trust database.
 * No production authentication/authorization or global latest-version guarantee.
 */
import { createHash } from "node:crypto";
import { recoverWithLookupAuthority } from "./lookup-authority.js";
import { createSignedLookupAuthority, type SignedLookupConfig } from "./signed-lookup-authority.js";
import type { LookupAnchor } from "./sqlite-anchored-evidence-reader.js";
import type { LookupScope, RecoveryKnowledge } from "./sqlite-business-evidence.js";
import type { LookupReport } from "./business-outcome.js";
import type { RecoveryWriterTrustWatermark, RecoveryWriterTrustWatermarkStore }
  from "./recovery-writer-trust-watermark-contract.js";

const digest = (fields: readonly unknown[]): string =>
  createHash("sha256").update(new TextEncoder().encode(JSON.stringify(fields))).digest("hex");

export function lookupWatermark(namespace: string, head: Readonly<LookupAnchor>): RecoveryWriterTrustWatermark {
  if (!/^[A-Za-z0-9._:-]{1,128}$/.test(namespace)) throw Error("WATERMARK_NAMESPACE_INVALID");
  const scope = [namespace, head.purpose, head.traceId, head.policyVersion, head.resourceVersion];
  return Object.freeze({
    deploymentId: "lookup-v1:" + digest(["agent.lookup.watermark.scope.v1", ...scope]),
    revision: head.revision,
    policySha256: digest(["agent.lookup.watermark.anchor.v1", ...scope,
      head.revision, head.sha256, head.notBefore, head.expiresAt])
  });
}

async function observe(store: RecoveryWriterTrustWatermarkStore,
  next: RecoveryWriterTrustWatermark): Promise<string | undefined> {
  const current = await store.load(next.deploymentId);
  if (!current) return "WATERMARK_MISSING";
  if (current.deploymentId !== next.deploymentId || !Number.isSafeInteger(current.revision) ||
      current.revision < 0 || typeof current.policySha256 !== "string" ||
      !/^[a-f0-9]{64}$/.test(current.policySha256)) return "WATERMARK_INVALID";
  if (next.revision < current.revision) return "WATERMARK_ROLLBACK";
  if (next.revision === current.revision)
    return next.policySha256 === current.policySha256 ? undefined : "WATERMARK_CONFLICT";
  // No retries or fallback: a competing update must not be ignored.
  return await store.compareAndSwap(current, next) === "advanced" ? undefined : "WATERMARK_CAS_CONFLICT";
}

/** Only constructs the signed adapter from trusted config, never from a reply.
 * Stable authorityId is the namespace; keyId/nonce do not reset the watermark.
 * The returned function is an opt-in lab entry point; old entries remain.
 */
export function createDurableSignedLookupRecovery(config: SignedLookupConfig,
  store: RecoveryWriterTrustWatermarkStore) {
  const authority = createSignedLookupAuthority(config);
  const { authorityId, clock } = config;
  return (path: string, scope: LookupScope, knowledge: RecoveryKnowledge,
    candidate: LookupAnchor | undefined, timeoutMs: number): Promise<LookupReport> =>
    recoverWithLookupAuthority(path, scope, knowledge, candidate, authority,
      timeoutMs, clock, head => observe(store, lookupWatermark(authorityId, head)));
}
