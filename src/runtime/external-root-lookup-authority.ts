/** Day 124: opt-in external root lab. No deployed service or rollback-proof storage claim. */
import { createHash, createPublicKey, randomBytes, verify } from "node:crypto";
import { lookupWatermark } from "./durable-lookup-authority.js";
import { recoverWithLookupAuthority, type TrustedHeadObservation } from "./lookup-authority.js";
import { createSignedLookupAuthority, type SignedLookupConfig } from "./signed-lookup-authority.js";
import type { RecoveryWriterTrustWatermark } from "./recovery-writer-trust-watermark-contract.js";
import type { LookupAnchor } from "./sqlite-anchored-evidence-reader.js";
import type { LookupScope, RecoveryKnowledge } from "./sqlite-business-evidence.js";
import type { LookupReport } from "./business-outcome.js";

export type RootDecision = "MATCH" | "ADVANCED" | "ROLLBACK" | "CONFLICT" | "MISSING";
export interface MonotonicTrustRoot {
  observe(next: RecoveryWriterTrustWatermark, signal: AbortSignal): Promise<RootDecision>;
}
export const ROOT_DOMAIN = "agent.lookup.root.observation.v1";
export type RootRequest = Readonly<RecoveryWriterTrustWatermark & {
  domain: typeof ROOT_DOMAIN; rootId: string; keyId: string; nonce: string;
}>;
export interface SignedRootConfig {
  rootId: string; keyId: string; publicKeyPem: string; spkiSha256: string;
  clock: () => number;
  transport: { fetch(request: RootRequest, signal: AbortSignal): Promise<Uint8Array> };
}
const id = /^[A-Za-z0-9._:-]{1,128}$/;
const sha = /^[0-9a-f]{64}$/;
const integer = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const isDecision = (v: unknown): v is RootDecision =>
  v === "MATCH" || v === "ADVANCED" || v === "ROLLBACK" || v === "CONFLICT" || v === "MISSING";
const encode = (fields: readonly unknown[]) => new TextEncoder().encode(JSON.stringify(fields));
export function rootSigningFields(r: RootRequest, decision: RootDecision,
  issuedAt: number, expiresAt: number): readonly unknown[] {
  return [r.domain, r.rootId, r.keyId, r.nonce, r.deploymentId, r.revision,
    r.policySha256, decision, issuedAt, expiresAt];
}
type RootReceipt = Readonly<{decision: RootDecision; issuedAt: number; expiresAt: number}>;
interface ReceiptRoot {
  observe(next: RecoveryWriterTrustWatermark, signal: AbortSignal): Promise<RootReceipt>;
}
function createSignedReceiptRoot(config: SignedRootConfig): ReceiptRoot {
  const { rootId, keyId, publicKeyPem, spkiSha256, clock } = config;
  if (!id.test(rootId) || !id.test(keyId) || !sha.test(spkiSha256) ||
      !publicKeyPem.startsWith("-----BEGIN PUBLIC KEY-----")) throw Error("ROOT_CONFIG_INVALID");
  const key = createPublicKey(publicKeyPem);
  if (key.asymmetricKeyType !== "ed25519" ||
      createHash("sha256").update(key.export({type:"spki",format:"der"})).digest("hex") !== spkiSha256)
    throw Error("ROOT_PIN_MISMATCH");
  const fetch = config.transport.fetch.bind(config.transport);
  return { async observe(next, signal) {
    signal.throwIfAborted();
    if (!id.test(next.deploymentId) || !integer(next.revision) || next.revision === 0 ||
        !sha.test(next.policySha256)) throw Error("ROOT_REQUEST_INVALID");
    const request: RootRequest = Object.freeze({ domain: ROOT_DOMAIN, rootId, keyId,
      deploymentId: next.deploymentId, revision: next.revision, policySha256: next.policySha256,
      nonce: Array.from(randomBytes(32), b => b.toString(16).padStart(2, "0")).join("") });
    const wire = await fetch(request, signal);
    signal.throwIfAborted();
    if (!(wire instanceof Uint8Array) || wire.byteLength === 0 || wire.byteLength > 65536)
      throw Error("ROOT_WIRE_INVALID");
    const raw: unknown = JSON.parse(new TextDecoder("utf-8", {fatal:true}).decode(Uint8Array.from(wire)));
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw Error("ROOT_WIRE_INVALID");
    const envelope = raw as Record<string,unknown>;
    if (Object.keys(envelope).length !== 2 || !Object.hasOwn(envelope,"payload") ||
        !Object.hasOwn(envelope,"signatureBase64") || !Array.isArray(envelope.payload) ||
        envelope.payload.length !== 10) throw Error("ROOT_WIRE_INVALID");
    const [domain,issuer,kid,nonce,scope,revision,digest,decision,issuedAt,expiresAt] = envelope.payload as unknown[];
    if (domain !== request.domain || issuer !== rootId || kid !== keyId || nonce !== request.nonce ||
        scope !== request.deploymentId || revision !== request.revision || digest !== request.policySha256 ||
        !isDecision(decision) || !integer(issuedAt) || !integer(expiresAt) ||
        expiresAt <= issuedAt || expiresAt - issuedAt > 60_000) throw Error("ROOT_BINDING_INVALID");
    const signature = envelope.signatureBase64;
    if (typeof signature !== "string" || !/^[A-Za-z0-9+/]{86}==$/.test(signature))
      throw Error("ROOT_SIGNATURE_INVALID");
    const decoded = atob(signature);
    if (decoded.length !== 64 || btoa(decoded) !== signature ||
        !verify(null, encode(rootSigningFields(request,decision,issuedAt,expiresAt)), publicKeyPem,
          Uint8Array.from(decoded,c=>c.charCodeAt(0)))) throw Error("ROOT_SIGNATURE_INVALID");
    const now = clock();
    if (!integer(now) || now < issuedAt || now >= expiresAt) throw Error("ROOT_OUTSIDE_VALIDITY");
    signal.throwIfAborted();
    return Object.freeze({decision, issuedAt, expiresAt});
  }};
}
/** Preserve the decision-only public port for existing lab callers. */
export function createSignedMonotonicRoot(config: SignedRootConfig): MonotonicTrustRoot {
  const root = createSignedReceiptRoot(config);
  return {async observe(next, signal) { return (await root.observe(next,signal)).decision; }};
}
type WaitResult = {kind:"reply"; receipt:RootReceipt} | {kind:"timeout"} | {kind:"unavailable"};
/** Independent caller deadline; abort is advisory, not a remote rollback. */
async function observeBounded(root: ReceiptRoot, next: RecoveryWriterTrustWatermark,
  timeoutMs: number, clock: () => number): Promise<TrustedHeadObservation> {
  if (!integer(timeoutMs) || timeoutMs < 1 || timeoutMs > 30_000) return "ROOT_DEADLINE_INVALID";
  const controller = new AbortController();
  const deadline = performance.now() + timeoutMs;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<WaitResult>(resolve => {
      timer = setTimeout(() => { resolve({kind:"timeout"}); controller.abort(); }, timeoutMs);
    });
    const operation = Promise.resolve().then(() => root.observe(next,controller.signal))
      .then<WaitResult,WaitResult>(receipt => ({kind:"reply",receipt}), () => ({kind:"unavailable"}));
    const result = await Promise.race([operation,timeout]);
    if (result.kind === "timeout" || performance.now() >= deadline) {
      controller.abort(); return "ROOT_TIMEOUT";
    }
    if (result.kind === "unavailable") return "ROOT_UNAVAILABLE";
    switch (result.receipt.decision) {
      case "MATCH": case "ADVANCED": {
        const {issuedAt,expiresAt} = result.receipt;
        return Object.freeze({checkBeforeRead: () => {
          const now = clock();
          return !integer(now) || now < issuedAt || now >= expiresAt
            ? "ROOT_RESPONSE_OUTSIDE_VALIDITY" : undefined;
        }});
      }
      case "ROLLBACK": return "ROOT_ROLLBACK";
      case "CONFLICT": return "ROOT_CONFLICT";
      case "MISSING": return "ROOT_MISSING";
      default: return "ROOT_INVALID";
    }
  } finally { if (timer !== undefined) clearTimeout(timer); }
}
/** Trusted configuration only. Separate signed root; no local-store fallback.
 * Root reply validity is rechecked before the business read, not a global transaction fence.
 */
export function createExternalRootLookupRecovery(authorityConfig: SignedLookupConfig,
  rootConfig: SignedRootConfig, rootTimeoutMs: number) {
  if (authorityConfig.spkiSha256 === rootConfig.spkiSha256)
    throw Error("ROOT_REQUIRES_SEPARATE_KEY");
  const authority = createSignedLookupAuthority(authorityConfig);
  const root = createSignedReceiptRoot(rootConfig);
  const rootClock = rootConfig.clock;
  const { authorityId, clock } = authorityConfig;
  return (path: string, scope: LookupScope, knowledge: RecoveryKnowledge,
    candidate: LookupAnchor | undefined, timeoutMs: number): Promise<LookupReport> =>
    recoverWithLookupAuthority(path, scope, knowledge, candidate, authority, timeoutMs, clock,
      head => observeBounded(root,lookupWatermark(authorityId,head),rootTimeoutMs,rootClock));
}
