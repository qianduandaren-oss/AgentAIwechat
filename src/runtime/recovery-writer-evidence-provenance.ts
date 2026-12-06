/** Day 107: independently provisioned lab anchor check, never execution attestation. */
import {DAY105_POLICY,type Day105Scope} from "./recovery-writer-release-acceptance-matrix.js";
import {verifyDay106Manifest,type Day106Mode,type Day106Artifact} from "./recovery-writer-evidence-manifest.js";

export interface Day107Request {
 scope:Day105Scope;
 purpose:"portfolio_review";
 sourceCommit:string;
 currentRevision:number;
}
export interface Day107Anchor {
 scope:Day105Scope;
 purpose:"portfolio_review";
 sourceCommit:string;
 revision:number;
 notBefore:number;
 expiresAt:number;
 manifestSha256:string;
}
export interface Day107Bundle {
 manifestBytes:Uint8Array;
 artifacts:readonly Day106Artifact[];
}
const flags={action:"hold" as const,publishAuthorized:false as const,automaticResend:false as const,observationTrusted:false as const,provenanceVerified:false as const};
const reject=(reason:string)=>({...flags,status:"rejected" as const,reason});
const token=(x:unknown):x is string=>typeof x==="string"&&/^[A-Za-z0-9._:-]{1,256}$/.test(x);
const commit=(x:unknown):x is string=>typeof x==="string"&&/^[0-9a-f]{40}$/.test(x);
const digest=(x:unknown):x is string=>typeof x==="string"&&/^[0-9a-f]{64}$/.test(x);
const integer=(x:unknown):x is number=>typeof x==="number"&&Number.isSafeInteger(x)&&x>=0;
function validScope(s:Day105Scope){
 return s.policy===DAY105_POLICY&&[s.tenantId,s.runId,s.binding].every(token)&&
  Array.isArray(s.effectIds)&&s.effectIds.length>0&&s.effectIds.length<=256&&
  s.effectIds.every(token)&&new Set(s.effectIds).size===s.effectIds.length;
}
function sameScope(a:Day105Scope,b:Day105Scope){
 return validScope(a)&&validScope(b)&&a.tenantId===b.tenantId&&a.runId===b.runId&&
  a.binding===b.binding&&a.policy===b.policy&&a.effectIds.length===b.effectIds.length&&
  a.effectIds.every(x=>b.effectIds.includes(x));
}
function snapshot(bytes:Uint8Array){
 if(!(bytes instanceof Uint8Array)||bytes.length===0||bytes.length>1024*1024)throw Error("invalid bytes");
 return new Uint8Array(bytes);
}
/** Request, anchor and now are independently provisioned by the trusted lab caller.
 * Not an HTTP input parser, IAM service, attestation verifier or durable rollback fence.
 */
export function verifyDay107Evidence(mode:Day106Mode,request:Day107Request,anchor:Day107Anchor,now:number,bundle:Day107Bundle){
 if(mode!=="isolated_lab")return reject("provenance_not_evaluated");
 try{
  if(request.purpose!=="portfolio_review"||anchor.purpose!==request.purpose)return reject("purpose_conflict");
  if(!sameScope(request.scope,anchor.scope))return reject("scope_conflict");
  if(!commit(request.sourceCommit)||!commit(anchor.sourceCommit)||request.sourceCommit!==anchor.sourceCommit)return reject("source_commit_conflict");
  if(!integer(request.currentRevision)||request.currentRevision===0||!integer(anchor.revision)||anchor.revision!==request.currentRevision)return reject("revision_conflict");
  if(!integer(now)||!integer(anchor.notBefore)||!integer(anchor.expiresAt)||anchor.expiresAt<=anchor.notBefore)return reject("invalid_validity");
  if(now<anchor.notBefore||now>=anchor.expiresAt)return reject("anchor_outside_validity");
  if(!digest(anchor.manifestSha256))return reject("anchor_digest_invalid");
  const bytes=snapshot(bundle.manifestBytes);
  if(!Array.isArray(bundle.artifacts)||bundle.artifacts.length!==2)return reject("bundle_invalid");
  const artifacts=bundle.artifacts.map(a=>({name:a.name,bytes:snapshot(a.bytes)}));
  const checked=verifyDay106Manifest(mode,bytes,anchor.manifestSha256,artifacts);
  if(checked.status!=="integrity_matched")return reject(checked.reason);
  // Decode only the same private snapshot whose canonical contents passed Day 106.
  const parsed=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes)) as {scope:Day105Scope;local:{sourceCommit:string|null}};
  if(!sameScope(request.scope,parsed.scope))return reject("scope_conflict");
  if(parsed.local.sourceCommit!==request.sourceCommit)return reject("source_commit_conflict");
  return {...flags,status:"trusted_lab_anchor_matched" as const,revision:anchor.revision};
 }catch{return reject("provenance_input_invalid");}
}
