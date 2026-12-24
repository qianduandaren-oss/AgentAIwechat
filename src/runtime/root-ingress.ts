/** Day 125: single-process root ingress lab; not a network IAM or durable transaction. */
import { createPublicKey, verify } from "node:crypto";
import { ROOT_DOMAIN, rootSigningFields, type RootRequest, type RootDecision,
  type SignedRootConfig } from "./external-root-lookup-authority.js";
import type { RecoveryWriterTrustWatermark as Pin } from "./recovery-writer-trust-watermark-contract.js";

export const INGRESS_DOMAIN = "agent.lookup.root.ingress.v1";
type Signer = (bytes: Uint8Array) => string; // trusted injected Ed25519 signer, canonical base64
type Client = Readonly<{ clientId:string; clientKeyId:string; publicKeyPem:string; scopes:readonly string[] }>;
const id = (v:unknown): v is string => typeof v === "string" && /^[A-Za-z0-9._:-]{1,128}$/.test(v);
const hash = (v:unknown): v is string => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
const integer = (v:unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const encode = (v:unknown) => new TextEncoder().encode(JSON.stringify(v));
const decodeSignature = (s:unknown) => {
  if(typeof s !== "string" || !/^[A-Za-z0-9+/]{86}==$/.test(s)) throw Error("INGRESS_UNAUTHENTICATED");
  const raw = atob(s);
  if(raw.length !== 64 || btoa(raw) !== s) throw Error("INGRESS_UNAUTHENTICATED");
  return Uint8Array.from(raw,c=>c.charCodeAt(0));
};
const validPin = (p:Pin) => id(p.deploymentId) && integer(p.revision) && p.revision > 0 && hash(p.policySha256);
const pinCopy = (p:Pin):Pin => Object.freeze({deploymentId:p.deploymentId,revision:p.revision,policySha256:p.policySha256});
const pinKey = (p:Pin) => JSON.stringify([p.deploymentId,p.revision,p.policySha256]);
const principalKey = (clientId:string, keyId:string) => JSON.stringify([clientId,keyId]);

export function signRootIngress(request:RootRequest, clientId:string, clientKeyId:string,
  issuedAt:number, expiresAt:number, sign:Signer):Uint8Array {
  const payload = [INGRESS_DOMAIN,request.rootId,request.keyId,clientId,clientKeyId,
    "observe",request.deploymentId,request.revision,request.policySha256,request.nonce,issuedAt,expiresAt];
  return encode([payload,sign(encode(payload))]);
}
export function createSignedRootIngressTransport(config:{
  clientId:string; clientKeyId:string; clock:()=>number; sign:Signer;
  send:(wire:Uint8Array,signal:AbortSignal)=>Promise<Uint8Array>
}):SignedRootConfig["transport"] {
  const {clientId,clientKeyId,clock,sign,send}=config;
  if(!id(clientId)||!id(clientKeyId)) throw Error("INGRESS_CONFIG_INVALID");
  return {async fetch(request,signal) {
    signal.throwIfAborted();
    const now=clock();
    if(!integer(now)||!integer(now+30_000)) throw Error("INGRESS_CLOCK_INVALID");
    const wire=signRootIngress(request,clientId,clientKeyId,now,now+30_000,sign);
    signal.throwIfAborted();
    return send(wire,signal);
  }};
}

/** Trusted fixture setup and admin methods must never be exposed to untrusted RPC.
 * Synchronous single-isolate critical section; a real implementation needs a durable
 * transaction over ACL, permit, nonce, watermark and audit. No expiry GC in this lab.
 */
export function createRootAdmissionLab(config:{
  rootId:string; rootKeyId:string; clock:()=>number; signReceipt:Signer;
  clients:readonly Client[]; seeds:readonly Pin[]; permits:readonly Pin[]
}) {
  const {rootId,rootKeyId,clock,signReceipt}=config;
  if(!id(rootId)||!id(rootKeyId)) throw Error("INGRESS_CONFIG_INVALID");
  const clients=new Map<string,{pem:string;scopes:Set<string>}>();
  for(const c of config.clients) {
    const k=principalKey(c.clientId,c.clientKeyId);
    if(!id(c.clientId)||!id(c.clientKeyId)||clients.has(k)||!c.scopes.every(id)||
      !c.publicKeyPem.startsWith("-----BEGIN PUBLIC KEY-----")||
      createPublicKey(c.publicKeyPem).asymmetricKeyType!=="ed25519") throw Error("INGRESS_CONFIG_INVALID");
    clients.set(k,{pem:c.publicKeyPem,scopes:new Set(c.scopes)});
  }
  const pins=new Map<string,Pin>();
  for(const seed of config.seeds) {
    if(!validPin(seed)||pins.has(seed.deploymentId)) throw Error("INGRESS_CONFIG_INVALID");
    pins.set(seed.deploymentId,pinCopy(seed));
  }
  const permits=new Set<string>();
  for(const p of config.permits) {
    if(!validPin(p)) throw Error("INGRESS_CONFIG_INVALID");
    permits.add(pinKey(p));
  }
  const nonces=new Set<string>();
  const audit:Array<Readonly<{clientId:string;clientKeyId:string;deploymentId:string;revision:number;policySha256:string;aclRevision:number;decision:RootDecision}>>=[];
  let aclRevision=0;
  return {
    revoke(clientId:string,clientKeyId:string) {
      clients.delete(principalKey(clientId,clientKeyId)); aclRevision++;
    },
    // Trusted fixture inspection only; do not expose this to untrusted RPC.
    auditRecords() { return Object.freeze(audit.slice()); },
    snapshot(deploymentId:string) {
      return {pin:pins.get(deploymentId),nonceCount:nonces.size,auditCount:audit.length,aclRevision};
    },
    handle(wire:Uint8Array,signal:AbortSignal):Uint8Array {
      signal.throwIfAborted();
      if(!(wire instanceof Uint8Array)||wire.byteLength===0||wire.byteLength>8192) throw Error("INGRESS_WIRE_INVALID");
      const raw=new TextDecoder("utf-8",{fatal:true}).decode(Uint8Array.from(wire));
      const parsed:unknown=JSON.parse(raw);
      if(!Array.isArray(parsed)||parsed.length!==2||!Array.isArray(parsed[0])||
        parsed[0].length!==12||JSON.stringify(parsed)!==raw) throw Error("INGRESS_WIRE_INVALID");
      const [domain,root,kid,clientId,clientKeyId,op,scope,revision,digest,nonce,issuedAt,expiresAt]=parsed[0] as unknown[];
      if(domain!==INGRESS_DOMAIN||root!==rootId||kid!==rootKeyId||op!=="observe"||
        !id(clientId)||!id(clientKeyId)||!id(scope)||!integer(revision)||revision===0||
        !hash(digest)||!hash(nonce)||!integer(issuedAt)||!integer(expiresAt)||
        expiresAt<=issuedAt||expiresAt-issuedAt>60_000) throw Error("INGRESS_WIRE_INVALID");
      const now=clock();
      if(!integer(now)||!integer(now+30_000)||now<issuedAt||now>=expiresAt) throw Error("INGRESS_EXPIRED");
      const client=clients.get(principalKey(clientId,clientKeyId));
      if(!client||!verify(null,encode(parsed[0]),client.pem,decodeSignature(parsed[1])))
        throw Error("INGRESS_UNAUTHENTICATED");
      // No await, user callback or remote I/O between ACL lookup and commit.
      if(!client.scopes.has(scope)) throw Error("INGRESS_FORBIDDEN");
      const next=pinCopy({deploymentId:scope,revision,policySha256:digest});
      if(!permits.has(pinKey(next))) throw Error("INGRESS_EVIDENCE_DENIED");
      const nonceKey=JSON.stringify([clientId,nonce]);
      if(nonces.has(nonceKey)) throw Error("INGRESS_REPLAY");
      if(nonces.size>=10_000) throw Error("INGRESS_CAPACITY");
      signal.throwIfAborted();
      const current=pins.get(scope);
      const decision:RootDecision=!current?"MISSING":revision<current.revision?"ROLLBACK":
        revision===current.revision?(digest===current.policySha256?"MATCH":"CONFLICT"):"ADVANCED";
      nonces.add(nonceKey);
      if(decision==="ADVANCED") pins.set(scope,next);
      audit.push(Object.freeze({clientId,clientKeyId,deploymentId:scope,revision,
        policySha256:digest,aclRevision,decision}));
      // Receipt signing follows commit. If it fails, the caller sees an unknown
      // outcome; neither the watermark nor consumed nonce is rolled back.
      const request:RootRequest={...next,domain:ROOT_DOMAIN,rootId,keyId:rootKeyId,nonce};
      const payload=rootSigningFields(request,decision,now,now+30_000);
      return encode({payload,signatureBase64:signReceipt(encode(payload))});
    }
  };
}
