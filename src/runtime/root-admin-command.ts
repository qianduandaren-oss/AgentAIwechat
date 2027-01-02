/** Day 131: opt-in signed command gate for the existing v3 single-writer lab.
 * The issuer registry is supplied by the trusted operator, never by an Agent.
 */
import type {DatabaseSync} from "node:sqlite";
import {createPublicKey,verify} from "node:crypto";
import {lifecycleMethods,stageKeyFields,type Approval} from "./root-key-lifecycle.js";
import {rootTx} from "./root-ingress.js";
export const ADMIN_COMMAND_DOMAIN="agent.root.admin-command.v1";
export const PINNED_ADMIN_COMMAND_DOMAIN="agent.root.admin-command.v2";
const MAX_WINDOW=60000;
const id=(v:unknown):v is string=>typeof v==="string"&&/^[A-Za-z0-9._:-]{1,128}$/.test(v);
const hash=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const safe=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0;
const sig=(v:unknown):v is string=>typeof v==="string"&&/^[A-Za-z0-9+/]{86}==$/.test(v)&&btoa(atob(v))===v;
const kinds=["STAGE","CUTOVER","REVOKE_KEY","REVOKE_PERMIT"] as const;
type Kind=typeof kinds[number];
const isKind=(v:unknown):v is Kind=>typeof v==="string"&&kinds.some(k=>k===v);
type Identity={rootId:string;rootKeyId:string;clock:()=>number};
export type AdminContext=Readonly<{rootId:string;rootKeyId:string;schemaVersion:3;epoch:number;operationId:string;policyDigest?:string}>;
export type AdminPolicy=Readonly<{version:string;issuers:readonly Readonly<{
  keyId:string;actor:string;publicKeyPem:string;kinds:readonly Kind[];
  clients:readonly string[];permitScopes:readonly string[];
}>[]}>;
const bytes=(value:unknown)=>new TextEncoder().encode(JSON.stringify(value));
const strings=(v:unknown):v is string[]=>Array.isArray(v)&&v.length<=100&&v.every(id)&&new Set(v).size===v.length;
export type HistoricalPolicySnapshot=Readonly<{policy:AdminPolicy;digest:string}>;
export type HistoricalPolicyAt=(epoch:number)=>HistoricalPolicySnapshot|undefined;
export type AdminAuditRow=Readonly<{seq:number;operation_id:string;actor:string;approval:string;kind:string;detail:string}>;

/** Day 134: read-only evidence checks, NOT historical execution replay. */
export function verifyHistoricalAdminEvidence(row:AdminAuditRow,identity:Pick<Identity,"rootId"|"rootKeyId">,resolve:HistoricalPolicyAt,maxEpoch:number):void{
  if(typeof row.detail!=="string"||row.detail.length>200000)throw Error("ADMIN_HISTORY_INVALID");
  let detail:unknown;
  try{detail=JSON.parse(row.detail);}catch{throw Error("ADMIN_HISTORY_INVALID");}
  if(!Array.isArray(detail)||detail.length!==3||detail[0]!==PINNED_ADMIN_COMMAND_DOMAIN||
    JSON.stringify(detail)!==row.detail||!Array.isArray(detail[2])||detail[2].length!==2||
    JSON.stringify(detail[2]).length>32000||!Array.isArray(detail[2][0])||detail[2][0].length!==17||
    !sig(detail[2][1]))throw Error("ADMIN_HISTORY_INVALID");
  const [f,signature]=detail[2];
  const [domain,r,k,version,epoch,anchorOp,issuerId,pv,actor,approval,op,rev,issued,expires,kind,p,policyDigest]=f;
  if(domain!==PINNED_ADMIN_COMMAND_DOMAIN||r!==identity.rootId||k!==identity.rootKeyId||version!==3||
    !safe(epoch)||epoch===0||!safe(maxEpoch)||epoch>maxEpoch||!hash(anchorOp)||!id(issuerId)||!id(pv)||
    !id(actor)||!id(approval)||!hash(op)||!safe(rev)||rev>=10000||!safe(issued)||!safe(expires)||
    expires<=issued||expires-issued>MAX_WINDOW||!isKind(kind)||!Array.isArray(p)||!hash(policyDigest))
    throw Error("ADMIN_HISTORY_INVALID");
  const historical=resolve(epoch);
  if(!historical||historical.policy.version!==pv||historical.digest!==policyDigest)
    throw Error("ADMIN_HISTORY_POLICY_MISMATCH");
  const issuer=historical.policy.issuers.find(i=>i.keyId===issuerId);
  if(!issuer||issuer.actor!==actor||
    !verify(null,bytes(f),issuer.publicKeyPem,Uint8Array.from(atob(signature),c=>c.charCodeAt(0))))
    throw Error("ADMIN_HISTORY_SIGNATURE_INVALID");
  if(!issuer.kinds.includes(kind)||!(kind==="REVOKE_PERMIT"?issuer.permitScopes:issuer.clients).includes(p[0]))
    throw Error("ADMIN_HISTORY_SCOPE_DENIED");
  let expected:unknown;
  if(kind==="STAGE"&&p.length===5&&id(p[0])&&id(p[1])&&typeof p[2]==="string"&&p[2].length<=4096&&strings(p[3])&&
    JSON.stringify([...p[3]].sort())===JSON.stringify(p[3])&&sig(p[4])){
    try{
      const pub=createPublicKey(p[2]),der=pub.export({type:"spki",format:"der"});
      const lines=btoa(Array.from(der,b=>String.fromCharCode(b)).join("")).match(/.{1,64}/g);
      const canonical="-----BEGIN PUBLIC KEY-----\n"+(lines??[]).join("\n")+"\n-----END PUBLIC KEY-----\n";
      if(pub.asymmetricKeyType!=="ed25519"||canonical!==p[2]||
        !verify(null,bytes(stageKeyFields(identity,{clientId:p[0],keyId:p[1],pem:p[2],scopes:p[3]},
          {actor,approval,operationId:op,expectedRevision:rev})),p[2],Uint8Array.from(atob(p[4]),c=>c.charCodeAt(0))))
        throw Error("ADMIN_HISTORY_POP_INVALID");
    }catch{throw Error("ADMIN_HISTORY_POP_INVALID");}
    expected=[p[0],p[1],p[2],JSON.stringify(p[3])];
  }else if(kind==="CUTOVER"&&p.length===3&&p.every(id)&&p[1]!==p[2])expected=p;
  else if(kind==="REVOKE_KEY"&&p.length===2&&p.every(id))expected=p;
  else if(kind==="REVOKE_PERMIT"&&p.length===3&&id(p[0])&&safe(p[1])&&p[1]>0&&hash(p[2]))expected=p;
  else throw Error("ADMIN_HISTORY_INVALID");
  if(row.seq!==rev+1||row.operation_id!==op||row.actor!==actor||row.approval!==approval||row.kind!==kind||
    JSON.stringify(detail[1])!==JSON.stringify(expected))throw Error("ADMIN_HISTORY_ROW_MISMATCH");
}
export function createAdminCommandGate(db:DatabaseSync,cfg:Identity,policy:AdminPolicy,policyDigest?:string,historyPolicyAt?:HistoricalPolicyAt,maxEpoch?:number){
  const commandDomain=policyDigest===undefined?ADMIN_COMMAND_DOMAIN:PINNED_ADMIN_COMMAND_DOMAIN;
  if(policyDigest!==undefined&&!hash(policyDigest))throw Error("ADMIN_POLICY_INVALID");
  const policyVersion=policy.version;
  if(!id(policyVersion)||!Array.isArray(policy.issuers)||policy.issuers.length===0||policy.issuers.length>100)
    throw Error("ADMIN_POLICY_INVALID");
  const issuers=new Map<string,AdminPolicy["issuers"][number]>();
  for(const i of policy.issuers){
    if(!id(i.keyId)||!id(i.actor)||issuers.has(i.keyId)||typeof i.publicKeyPem!=="string"||i.publicKeyPem.length>4096||
      createPublicKey(i.publicKeyPem).asymmetricKeyType!=="ed25519"||
      !Array.isArray(i.kinds)||i.kinds.length===0||!i.kinds.every(isKind)||!strings(i.clients)||!strings(i.permitScopes))
      throw Error("ADMIN_POLICY_INVALID");
    issuers.set(i.keyId,{...i,kinds:[...i.kinds],clients:[...i.clients],permitScopes:[...i.permitScopes]});
  }
  // Pinned v2: verify every row against the trusted historical snapshot before OPEN.
  if(policyDigest!==undefined){
    if(maxEpoch===undefined||!safe(maxEpoch))throw Error("ADMIN_HISTORY_INVALID");
    const fixed:HistoricalPolicySnapshot={policy,digest:policyDigest};
    const resolve=historyPolicyAt??(()=>fixed);
    const rows=db.prepare("SELECT seq,operation_id,actor,approval,kind,detail FROM root_admin_audit ORDER BY seq LIMIT 10001").all() as AdminAuditRow[];
    if(rows.length>10000)throw Error("ADMIN_HISTORY_INVALID");
    let previousEpoch=0;
    for(let i=0;i<rows.length;i++){
      const row=rows[i];
      if(row.seq!==i+1)throw Error("ADMIN_HISTORY_ROW_MISMATCH");
      verifyHistoricalAdminEvidence(row,cfg,resolve,maxEpoch);
      const epoch=JSON.parse(row.detail)[2][0][4] as number;
      if(epoch<previousEpoch)throw Error("ADMIN_HISTORY_INVALID");
      previousEpoch=epoch;
    }
  }else{
    // Legacy unpinned v1: retain the existing domain/version-only contract.
    for(const row of db.prepare("SELECT detail FROM root_admin_audit").all()){
      const detail=JSON.parse((row as {detail:string}).detail);
      const fields=Array.isArray(detail?.[2])?detail[2][0]:undefined;
      if(!Array.isArray(detail)||detail.length!==3||detail[0]!==commandDomain||
        !Array.isArray(fields)||fields[7]!==policyVersion)throw Error("ADMIN_UNSIGNED_HISTORY");
    }
  }
  const rootId=cfg.rootId,rootKeyId=cfg.rootKeyId,clock=cfg.clock;
  return (context:AdminContext,wire:string):number=>{
    if(typeof wire!=="string"||wire.length>32000)throw Error("ADMIN_WIRE_INVALID");
    let envelope:unknown;
    try{envelope=JSON.parse(wire);}catch{throw Error("ADMIN_WIRE_INVALID");}
    if(!Array.isArray(envelope)||envelope.length!==2||JSON.stringify(envelope)!==wire||
      !Array.isArray(envelope[0])||envelope[0].length!==(policyDigest===undefined?16:17)||!sig(envelope[1]))throw Error("ADMIN_WIRE_INVALID");
    const [f,signature]=envelope;
    const [domain,r,k,version,epoch,anchorOp,issuerId,pv,actor,approval,op,rev,issued,expires,kind,p]=f;
    if((policyDigest!==undefined&&(f[16]!==policyDigest||context.policyDigest!==policyDigest))||domain!==commandDomain||r!==rootId||k!==rootKeyId||version!==3||pv!==policyVersion||
      !safe(epoch)||epoch!==context.epoch||anchorOp!==context.operationId||
      !id(issuerId)||!id(actor)||!id(approval)||!hash(op)||!safe(rev)||!safe(issued)||!safe(expires)||
      expires<=issued||expires-issued>MAX_WINDOW||!isKind(kind)||!Array.isArray(p))throw Error("ADMIN_COMMAND_INVALID");
    const issuer=issuers.get(issuerId);
    const a:Approval={actor,approval,operationId:op,expectedRevision:rev};
    const guard=(actual:Approval,actualKind:string,detail:unknown)=>{
      if(actual!==a||actualKind!==kind)throw Error("ADMIN_COMMAND_MISMATCH");
      if(!issuer||issuer.actor!==actor||
        !verify(null,bytes(f),issuer.publicKeyPem,Uint8Array.from(atob(signature),c=>c.charCodeAt(0))))throw Error("ADMIN_SIGNATURE_INVALID");
      if(!issuer.kinds.includes(kind)||
        !(kind==="REVOKE_PERMIT"?issuer.permitScopes:issuer.clients).includes(p[0]))
        throw Error("ADMIN_SCOPE_DENIED");
      const now=clock();
      const floor=(db.prepare("SELECT time_floor FROM root_meta WHERE singleton=1").get() as {time_floor:number}|undefined)?.time_floor;
      if(!safe(now)||!safe(floor)||now<floor)throw Error("ADMIN_CLOCK_ROLLBACK");
      if(now<issued||now>=expires)throw Error("ADMIN_EXPIRED");
      db.prepare("UPDATE root_meta SET time_floor=? WHERE singleton=1").run(now);
      return [commandDomain,detail,envelope];
    };
    const lifecycle=lifecycleMethods(db,{rootId,rootKeyId},fn=>rootTx(db,fn),guard);
    // Dispatch only the signed, freshly parsed values. No second untrusted payload.
    if(kind==="STAGE"&&p.length===5&&id(p[0])&&id(p[1])&&typeof p[2]==="string"&&strings(p[3])&&
      JSON.stringify([...p[3]].sort())===JSON.stringify(p[3])&&sig(p[4]))
      return lifecycle.stage({clientId:p[0],keyId:p[1],pem:p[2],scopes:p[3]},a,p[4]);
    if(kind==="CUTOVER"&&p.length===3&&p.every(id))return lifecycle.cutover(p[0],p[1],p[2],a);
    if(kind==="REVOKE_KEY"&&p.length===2&&p.every(id))return lifecycle.revokeKey(p[0],p[1],a);
    if(kind==="REVOKE_PERMIT"&&p.length===3&&id(p[0])&&safe(p[1])&&p[1]>0&&hash(p[2]))
      return lifecycle.revokePermit(p[0],p[1],p[2],a);
    throw Error("ADMIN_PAYLOAD_INVALID");
  };
}
