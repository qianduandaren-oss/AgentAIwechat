/** Day 122: authenticated response adapter for the isolated lookup lab.
 * A supplied pin is not evidence of real external deployment or a durable watermark.
 */
import { createHash, createPublicKey, randomBytes, verify } from "node:crypto";
import type { AuthorityRequest, LookupAuthority } from "./lookup-authority.js";
import type { LookupAnchor } from "./sqlite-anchored-evidence-reader.js";

export const LOOKUP_RESPONSE_DOMAIN = "agent.lookup.authority.response.v1";
const MAX_BYTES = 64 * 1024;
const MAX_AGE = 60_000;
const sha = /^[a-f0-9]{64}$/;
const id = /^[A-Za-z0-9._:-]{1,128}$/;
const integer = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const bounded = (v: unknown): v is string =>
  typeof v === "string" && v.trim().length > 0 && v.length <= 4096;
export type SignedLookupRequest = Readonly<AuthorityRequest & {
  domain: typeof LOOKUP_RESPONSE_DOMAIN; authorityId: string; keyId: string; nonce: string;
}>;
export interface SignedLookupTransport {
  fetch(request: SignedLookupRequest, signal: AbortSignal): Promise<Uint8Array>;
}
export interface SignedLookupConfig {
  authorityId: string;
  keyId: string;
  publicKeyPem: string;
  spkiSha256: string;
  transport: SignedLookupTransport;
  clock: () => number;
}

/** The only v1 signing encoding, with fixed positional fields. */
export function lookupSigningFields(request: SignedLookupRequest, head: LookupAnchor,
  issuedAt: number, responseExpiresAt: number): readonly unknown[] {
  return [request.domain, request.authorityId, request.keyId, request.nonce,
    head.purpose, head.traceId, head.policyVersion, head.resourceVersion,
    head.revision, head.sha256, head.notBefore, head.expiresAt, issuedAt, responseExpiresAt];
}
const bytes = (fields: readonly unknown[]): Uint8Array =>
  new TextEncoder().encode(JSON.stringify(fields));

function decodeSignature(value: unknown): Uint8Array {
  if (typeof value !== "string" || !/^[A-Za-z0-9+/]{86}==$/.test(value))
    throw Error("SIGNED_SIGNATURE_INVALID");
  const decoded = atob(value);
  if (decoded.length !== 64 || btoa(decoded) !== value) throw Error("SIGNED_SIGNATURE_INVALID");
  return Uint8Array.from(decoded, c => c.charCodeAt(0));
}

export function createSignedLookupAuthority(config: SignedLookupConfig): LookupAuthority {
  const { authorityId, keyId, publicKeyPem, spkiSha256, clock } = config;
  if (!id.test(authorityId) || !id.test(keyId) || !sha.test(spkiSha256) ||
      typeof publicKeyPem !== "string" || !publicKeyPem.startsWith("-----BEGIN PUBLIC KEY-----"))
    throw Error("SIGNED_CONFIG_INVALID");
  const key = createPublicKey(publicKeyPem);
  if (key.asymmetricKeyType !== "ed25519" ||
      createHash("sha256").update(key.export({ type: "spki", format: "der" })).digest("hex") !== spkiSha256)
    throw Error("SIGNED_KEY_PIN_MISMATCH");
  const fetch = config.transport.fetch.bind(config.transport);
  return { async getHead(scope, signal) {
    signal.throwIfAborted();
    if (scope.purpose !== "synthetic_lookup_review" ||
        ![scope.traceId, scope.policyVersion, scope.resourceVersion].every(bounded))
      throw Error("SIGNED_SCOPE_INVALID");
    const request: SignedLookupRequest = Object.freeze({
      domain: LOOKUP_RESPONSE_DOMAIN, authorityId, keyId,
      purpose: scope.purpose, traceId: scope.traceId,
      policyVersion: scope.policyVersion, resourceVersion: scope.resourceVersion,
      nonce: Array.from(randomBytes(32), b => b.toString(16).padStart(2, "0")).join("")
    });
    const wire = await fetch(request, signal);
    signal.throwIfAborted();
    if (!(wire instanceof Uint8Array) || wire.byteLength === 0 || wire.byteLength > MAX_BYTES)
      throw Error("SIGNED_WIRE_INVALID");
    // Parse one private copy; never use original transport data again.
    const raw: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(wire)));
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw Error("SIGNED_WIRE_INVALID");
    const envelope = raw as Record<string, unknown>;
    if (Object.keys(envelope).length !== 2 || !Object.hasOwn(envelope, "payload") ||
        !Object.hasOwn(envelope, "signatureBase64") || !Array.isArray(envelope.payload) ||
        envelope.payload.length !== 14) throw Error("SIGNED_WIRE_INVALID");
    const [domain, issuer, kid, nonce, purpose, traceId, policyVersion, resourceVersion,
      revision, sha256, notBefore, expiresAt, issuedAt, responseExpiresAt] = envelope.payload as unknown[];
    if (domain !== request.domain || issuer !== authorityId || kid !== keyId ||
        nonce !== request.nonce || purpose !== request.purpose || traceId !== request.traceId ||
        policyVersion !== request.policyVersion || resourceVersion !== request.resourceVersion)
      throw Error("SIGNED_BINDING_MISMATCH");
    if (purpose !== "synthetic_lookup_review" || !bounded(traceId) || !bounded(policyVersion) ||
        !bounded(resourceVersion) || !integer(revision) || revision === 0 ||
        typeof sha256 !== "string" || !sha.test(sha256) || !integer(notBefore) ||
        !integer(expiresAt) || expiresAt <= notBefore || !integer(issuedAt) ||
        !integer(responseExpiresAt) || responseExpiresAt <= issuedAt ||
        responseExpiresAt - issuedAt > MAX_AGE) throw Error("SIGNED_PAYLOAD_INVALID");
    const head: LookupAnchor = Object.freeze({ purpose, traceId, policyVersion, resourceVersion,
      revision, sha256, notBefore, expiresAt });
    if (!verify(null, bytes(lookupSigningFields(request, head, issuedAt, responseExpiresAt)),
        publicKeyPem, decodeSignature(envelope.signatureBase64))) throw Error("SIGNED_SIGNATURE_INVALID");
    const now = clock();
    if (!integer(now) || now < issuedAt || now >= responseExpiresAt || now < notBefore || now >= expiresAt)
      throw Error("SIGNED_OUTSIDE_VALIDITY");
    signal.throwIfAborted();
    return Object.freeze({ ...head,
      responseValidity: Object.freeze({ issuedAt, responseExpiresAt })
    });
  }};
}
