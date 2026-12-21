/** Day 106: deterministic lab evidence export; integrity is not provenance or release authority. */
import {createHash} from "node:crypto";
import {DAY105_POLICY,DAY105_BASELINE,type Day105Scope,type projectDay105Acceptance} from "./recovery-writer-release-acceptance-matrix.js";

const encode=new TextEncoder();
const decode=new TextDecoder("utf-8",{fatal:true});
const json=(x:unknown)=>encode.encode(JSON.stringify(x));
const hash=(x:Uint8Array)=>createHash("sha256").update(x).digest("hex");
const eq=(a:Uint8Array,b:Uint8Array)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
const token=(x:unknown):x is string=>typeof x==="string"&&/^[A-Za-z0-9._:-]{1,256}$/.test(x);
const commit=(x:unknown):x is string=>typeof x==="string"&&/^[0-9a-f]{40}$/.test(x);
const digest=(x:unknown):x is string=>typeof x==="string"&&/^[0-9a-f]{64}$/.test(x);
const limit=1024*1024;
const names=["acceptance.json","reproduction.json"] as const;
const req=[
 ["R1","Day 99 evening historical evidence archive release diagnostics","authenticated inventory and policy binding"],
 ["R2","Day 100 evening durable journal reconciliation bridge","independent remote journal and anti-rollback anchor"],
 ["R3","Day 101 noon signed Provider receipt and independent anchor","real key trust, identity, inclusion and continuity"],
 ["R4","Day 102 noon durable query-only reconciliation queue","remote read-only query and revocation guarantees"],
 ["R5","Day 103 noon scoped read-only reconciliation metrics","authenticated scope, production monitoring and SLO"],
 ["R6","Day 104 noon durable advisory alert lifecycle","authenticated producer/operator, IAM and reliable notification"]
] as const;
type Matrix=ReturnType<typeof projectDay105Acceptance>;
export type Day106Acceptance=Pick<Matrix,"action"|"publishAuthorized"|"automaticResend"|"observationTrusted"|"reason"|"rows"|"blockers">;
export type Day106Mode="isolated_lab"|"production_release";
export interface Day106Local {
 sourceCommit:string|null;
 environment:{node:string|null;npm:string|null;os:string|null};
}
export interface Day106Input {scope:Day105Scope;local:Day106Local;acceptance:Day106Acceptance}
export interface Day106Artifact {name:string;bytes:Uint8Array}
const flags={action:"hold" as const,publishAuthorized:false as const,automaticResend:false as const,observationTrusted:false as const};
const stop=(reason:string)=>({...flags,status:"rejected" as const,reason});
function check(ok:unknown):asserts ok {if(!ok)throw Error("manifest_input_invalid");}
function normalized(i:Day106Input){
 const s=i.scope,l=i.local,a=i.acceptance;
 check(s.policy===DAY105_POLICY&&[s.tenantId,s.runId,s.binding].every(token));
 check(Array.isArray(s.effectIds)&&s.effectIds.length>0&&s.effectIds.length<=256&&s.effectIds.every(token)&&new Set(s.effectIds).size===s.effectIds.length);
 check(l.sourceCommit===null||commit(l.sourceCommit));
 check([l.environment.node,l.environment.npm,l.environment.os].every(x=>x===null||token(x)));
 check(a.action==="hold"&&a.publishAuthorized===false&&a.automaticResend===false&&a.observationTrusted===false&&token(a.reason));
 check(Array.isArray(a.rows)&&a.rows.length===req.length);
 const rows=req.map(([id,step,productionGap])=>{
  const matches=a.rows.filter(x=>x.id===id);
  check(matches.length===1);
  const x=matches[0];
  check(["matched","blocked","unknown"].includes(x.observation)&&x.production==="unverified"&&x.productionGap===productionGap);
  const verified=x.regression==="verified_pinned_baseline";
  check(verified||x.regression==="unverified");
  check(verified?(x.regressionEvidence?.commit===DAY105_BASELINE.commit&&x.regressionEvidence.run===DAY105_BASELINE.run&&x.regressionEvidence.step===step):x.regressionEvidence===null);
  return {id,observation:x.observation,regression:x.regression,regressionEvidence:verified?{...DAY105_BASELINE,step}:null,production:"unverified" as const,productionGap};
 });
 check(Array.isArray(a.blockers)&&a.blockers.length<=256&&a.blockers.every(token)&&new Set(a.blockers).size===a.blockers.length&&a.blockers.includes("production_release_not_authorized"));
 return {scope:{tenantId:s.tenantId,runId:s.runId,binding:s.binding,policy:s.policy,effectIds:[...s.effectIds].sort()},
  local:{sourceCommit:l.sourceCommit,environment:{node:l.environment.node,npm:l.environment.npm,os:l.environment.os},execution:"not_attested" as const},
  acceptance:{...flags,reason:a.reason,rows,blockers:[...a.blockers].sort()}};
}
// Historical run independently inspected on 2026-12-05; not the current local execution.
// No CI artifact bytes or exact environment were obtained.
function historicalCI(){
 return {sourceCommit:"7330c0085fffc275a74e7d769fd8a684089234e2",workflow:".github/workflows/runtime-tests.yml",
  run:47311887829,attempt:1,job:144969044573,conclusion:"success" as const,
  environment:{node:null,npm:null,os:null},artifacts:"not_obtained" as const,
  checks:req.map(([id,step])=>({id,step:step+" (isolated NO_GO)",status:"passed" as const})),
  additionalChecks:[{step:"Build",status:"passed" as const},{step:"Day 105 noon fixed advisory release acceptance matrix (isolated NO_GO)",status:"passed" as const}]};
}
type Normal=ReturnType<typeof normalized>;
function artifactBytes(n:Normal):Day106Artifact[]{
 return [{name:"acceptance.json",bytes:json({scope:n.scope,acceptance:n.acceptance})},
  {name:"reproduction.json",bytes:json(n.local)}];
}
/** Lab-only helper; no I/O. Persist these exact bytes if exporting to a disposable directory. */
export function prepareDay106Artifacts(i:Day106Input):Day106Artifact[]{return artifactBytes(normalized(i));}
function descriptors(n:Normal,artifacts:readonly Day106Artifact[]){
 check(Array.isArray(artifacts)&&artifacts.length===names.length);
 const expected=artifactBytes(n);
 return names.map(name=>{
  const found=artifacts.filter(a=>a.name===name);
  check(found.length===1);
  const bytes=found[0].bytes;
  check(bytes instanceof Uint8Array&&bytes.length>0&&bytes.length<=limit);
  check(eq(bytes,expected.find(x=>x.name===name)!.bytes));
  return {name,byteLength:bytes.length,sha256:hash(bytes)};
 });
}
export function buildDay106Manifest(mode:Day106Mode,i:Day106Input,artifacts:readonly Day106Artifact[]){
 if(mode!=="isolated_lab")return stop("manifest_not_evaluated");
 try{
  const n=normalized(i);
  const manifest={schemaVersion:1,kind:"isolated_lab_evidence_not_authority",...flags,...n,
   historicalCI:historicalCI(),artifacts:descriptors(n,artifacts)};
  const manifestBytes=json(manifest);
  check(manifestBytes.length<=limit);
  return {...flags,status:"built" as const,manifest,manifestBytes,manifestSha256:hash(manifestBytes)};
 }catch{return stop("manifest_input_invalid");}
}
/** Verify exact bytes, canonical schema and the two fixed structured artifacts.
 * expectedDigest is only a claimed digest here, not an independently trusted anchor.
 */
export function verifyDay106Manifest(mode:Day106Mode,manifestBytes:Uint8Array,expectedDigest:string,artifacts:readonly Day106Artifact[]){
 if(mode!=="isolated_lab")return stop("manifest_not_evaluated");
 try{
  if(!(manifestBytes instanceof Uint8Array)||manifestBytes.length===0||manifestBytes.length>limit||!digest(expectedDigest)||hash(manifestBytes)!==expectedDigest)return stop("manifest_digest_mismatch");
  const parsed=JSON.parse(decode.decode(manifestBytes)) as Day106Input;
  const rebuilt=buildDay106Manifest(mode,parsed,artifacts);
  if(rebuilt.status!=="built"||!eq(manifestBytes,rebuilt.manifestBytes))return stop("bundle_invalid");
  return {...flags,status:"integrity_matched" as const,provenanceVerified:false as const};
 }catch{return stop("bundle_invalid");}
}
