/** Day 101: isolated signed Provider receipt review. No production authority. */
import { createHash, createPublicKey, randomBytes, verify } from "node:crypto";
import { classifyDay98InflightEffect } from "./recovery-writer-inflight-effect-reconciliation.js";
import { day99CanonicalIntent, type Day99FrozenIntent } from "./recovery-writer-historical-evidence-archive-lab.js";
export const DAY101_DOMAIN="agent-ai/recovery/provider-receipt/v1" as const;
export interface Day101Head { journalId:string; ordinal:number; digest:string }
export type Day101Result =
  | {kind:"applied"; commitOrdinal:number}
  | {kind:"not_applied"; final:boolean; noLateCommitGuarantee:boolean}
  | {kind:"unknown"};
export interface Day101Request { frozen:Day99FrozenIntent; challenge:string; requestedAt:number }
export interface Day101Payload {
  domain:typeof DAY101_DOMAIN; frozen:Day99FrozenIntent; keyId:string;
  challenge:string; issuedAt:number; expiresAt:number; receiptId:string;
  result:Day101Result; head:Day101Head;
}
export interface Day101Reply { payload:Day101Payload; signatureBase64:string }
export interface Day101Policy {
  tenantId:string; providerId:string; deploymentId:string; resourceId:string;
  keyId:string; revision:number; active:boolean; publicKeyPem:string; spkiSha256:string;
  minimum:Day101Head|null;
  /** Independently supplied LAB membership assertion, not a real inclusion proof. */
  membership:{head:Day101Head; eventDigest:string}|null;
}
export interface Day101Input {
  mode:"isolated_lab"|"production_release"; frozen:Day99FrozenIntent;
  now:()=>number; readPolicy:()=>Promise<Day101Policy|null>;
  query:(q:Day101Request)=>Promise<Day101Reply|null>;
}
const id=(v:unknown):v is string=>typeof v==="string"&&/^[A-Za-z0-9._:-]{1,256}$/.test(v);
const sha=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const pos=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>0;
const hash=(s:string)=>createHash("sha256").update(new TextEncoder().encode(s)).digest("hex");
const frozenBytes=(f:Day99FrozenIntent)=>JSON.stringify([f.tenantId,f.runId,f.originalActor,day99CanonicalIntent(f.intent)]);
const headBytes=(h:Day101Head)=>JSON.stringify([h.journalId,h.ordinal,h.digest]);
const validHead=(h:Day101Head)=>!!h&&id(h.journalId)&&pos(h.ordinal)&&sha(h.digest);
const validFrozen=(f:Day99FrozenIntent)=>!!f&&[f.tenantId,f.runId,f.originalActor].every(id)&&
  classifyDay98InflightEffect(f.intent,undefined,[]).reason==="observation_unavailable";
function resultBytes(r:Day101Result):unknown[] {
  if(r.kind==="applied"&&pos(r.commitOrdinal))return ["applied",r.commitOrdinal];
  if(r.kind==="not_applied"&&typeof r.final==="boolean"&&typeof r.noLateCommitGuarantee==="boolean")
    return ["not_applied",r.final,r.noLateCommitGuarantee];
  if(r.kind==="unknown")return ["unknown"];
  throw Error("invalid_result");
}
export function encodeDay101Receipt(p:Day101Payload):Uint8Array {
  return new TextEncoder().encode(JSON.stringify([p.domain,frozenBytes(p.frozen),p.keyId,p.challenge,
    p.issuedAt,p.expiresAt,p.receiptId,resultBytes(p.result),headBytes(p.head)]));
}
/** Stable historical event digest excludes query nonce and time. */
export function day101EventDigest(p:Pick<Day101Payload,"frozen"|"receiptId"|"head"|"result">):string {
  return hash(JSON.stringify([DAY101_DOMAIN,"fixture-event",frozenBytes(p.frozen),p.receiptId,
    p.head.journalId,resultBytes(p.result)]));
}
const policyBytes=(p:Day101Policy)=>JSON.stringify([p.tenantId,p.providerId,p.deploymentId,p.resourceId,
  p.keyId,p.revision,p.active,p.publicKeyPem,p.spkiSha256,p.minimum?headBytes(p.minimum):null,
  p.membership?[headBytes(p.membership.head),p.membership.eventDigest]:null]);
export interface Day101Review { reason:string; signatureVerified:boolean; matchedEventDigest?:string; matchedHead?:Day101Head; observationTrusted:false; automaticResend:false; publishAuthorized:false }
const hold=(reason:string,signatureVerified=false):Day101Review=>({reason,signatureVerified,
  observationTrusted:false as const,automaticResend:false as const,publishAuthorized:false as const});
export async function reviewDay101ProviderReceipt(input:Day101Input) {
  if(input.mode!=="isolated_lab")return hold("provider_receipt_not_evaluated");
  let verified=false;
  try {
    const f=JSON.parse(JSON.stringify(input.frozen)) as Day99FrozenIntent;
    const requestedAt=input.now();
    if(!validFrozen(f)||!pos(requestedAt))return hold("invalid_request");
    const p=await input.readPolicy();
    if(!p)return hold("policy_missing");
    const policy=JSON.parse(JSON.stringify(p)) as Day101Policy;
    const before=policyBytes(policy);
    if(policy.active!==true||!pos(policy.revision)||!id(policy.keyId)||
      policy.tenantId!==f.tenantId||policy.providerId!==f.intent.providerId||
      policy.deploymentId!==f.intent.deploymentId||policy.resourceId!==f.intent.resourceId)
      return hold("policy_scope_or_key_denied");
    const key=createPublicKey(policy.publicKeyPem);
    if(key.asymmetricKeyType!=="ed25519"||!sha(policy.spkiSha256)||
      createHash("sha256").update(key.export({type:"spki",format:"der"})).digest("hex")!==policy.spkiSha256)
      return hold("key_pin_mismatch");
    const challenge=Array.from(randomBytes(32),b=>b.toString(16).padStart(2,"0")).join("");
    const reply=await input.query({frozen:JSON.parse(JSON.stringify(f)) as Day99FrozenIntent,challenge,requestedAt});
    if(!reply)return hold("receipt_missing");
    const payload=reply.payload, now=input.now();
    if(payload.domain!==DAY101_DOMAIN||!validFrozen(payload.frozen)||
      frozenBytes(payload.frozen)!==frozenBytes(f)||payload.keyId!==policy.keyId||
      payload.challenge!==challenge)return hold("receipt_binding_mismatch");
    if(!pos(now)||now<requestedAt||!pos(payload.issuedAt)||!pos(payload.expiresAt)||
      payload.issuedAt<requestedAt||payload.issuedAt>now||payload.expiresAt<=now||
      payload.expiresAt-payload.issuedAt>60000||now-requestedAt>60000)
      return hold("receipt_expired_or_time_invalid");
    if(!id(payload.receiptId)||!validHead(payload.head))return hold("receipt_schema_invalid");
    const sig=reply.signatureBase64;
    if(typeof sig!=="string"||!/^[A-Za-z0-9+/]{86}==$/.test(sig)||btoa(atob(sig))!==sig||
      !verify(null,encodeDay101Receipt(payload),policy.publicKeyPem,Uint8Array.from(atob(sig),c=>c.charCodeAt(0))))
      return hold("signature_invalid");
    verified=true;
    // Compare policy again; no claim of cross-domain atomicity. Snapshot payload before await.
    const v=JSON.parse(JSON.stringify(payload)) as Day101Payload;
    const current=await input.readPolicy();
    if(!current||policyBytes(current)!==before)return hold("policy_changed",true);
    const finish=input.now();
    if(!pos(finish)||finish<now||finish>=v.expiresAt||finish-requestedAt>60000)
      return hold("receipt_expired_or_time_invalid",true);
    const min=policy.minimum;
    if(!min||!validHead(min))return hold("anchor_missing_or_invalid",true);
    if(v.head.journalId!==min.journalId)return hold("journal_identity_mismatch",true);
    if(v.head.ordinal<min.ordinal)return hold("head_rollback_suspect",true);
    if(v.head.ordinal===min.ordinal&&v.head.digest!==min.digest)return hold("head_fork_suspect",true);
    if(v.head.ordinal>min.ordinal)return hold("head_continuity_unproven",true);
    if(v.result.kind==="unknown")return hold("signed_unknown",true);
    if(v.result.kind==="not_applied")return hold(v.result.final&&v.result.noLateCommitGuarantee?
      "signed_final_absence_authority_unproven":"finality_or_no_late_commit_missing",true);
    if(v.result.commitOrdinal>v.head.ordinal||!policy.membership||
      !validHead(policy.membership.head)||headBytes(policy.membership.head)!==headBytes(v.head)||
      policy.membership.eventDigest!==day101EventDigest(v))return hold("event_inclusion_unproven",true);
    return {...hold("fixture_signature_anchor_membership_match_not_authority",true),
      matchedEventDigest:day101EventDigest(v),matchedHead:{...v.head}};
  } catch {return hold("receipt_review_failed",verified);}
}
