/** Day 133: explicit transition anchor, trusted single writer / independent custody lab.
 * No migration of an old anchor, no recovery from OPEN, no distributed fencing.
 */
import type {DatabaseSync} from "node:sqlite";
import {createHash,randomBytes,verify} from "node:crypto";
import type {EpochAnchor,TransitionEpochStore} from "./root-audit-anchor.js";
import type {AdminPolicy} from "./root-admin-command.js";
import {snapshotAdminPolicy} from "./root-admin-policy.js";
import {canonicalRootV3Commitments} from "./root-recovery-startup.js";
export const TRANSITION_DOMAIN="agent.root.policy-transition.v1";
const FORMAT="agent.root.anchor.transition.v1";
const MAX_TRANSITIONS=128;
const safe=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0;
const hash=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const id=(v:unknown):v is string=>typeof v==="string"&&/^[A-Za-z0-9._:-]{1,128}$/.test(v);
const bytes=(v:unknown)=>new TextEncoder().encode(JSON.stringify(v));
const digest=(v:unknown)=>createHash("sha256").update(bytes(v)).digest("hex");
const sig=(v:unknown):v is string=>typeof v==="string"&&/^[A-Za-z0-9+/]{86}==$/.test(v)&&btoa(atob(v))===v;
const randomId=()=>Array.from(randomBytes(32),b=>b.toString(16).padStart(2,"0")).join("");
type State=EpochAnchor & Readonly<{schemaVersion:3;adminCount:number;adminHead:string;policyDigest:string;generation:number;transitionHead:string;transitionTimeFloor:number}>;
type Commitments=ReturnType<typeof canonicalRootV3Commitments>;
export type TransitionTrust=Readonly<{rootId:string;rootKeyId:string;initialPolicyDigest:string;governancePublicKeyPem:string}>;
type Snapshot=ReturnType<typeof snapshotAdminPolicy>;
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const committed=(a:EpochAnchor,b:Commitments)=>a.auditCount===b.auditCount&&a.auditHead===b.auditHead&&a.adminCount===b.adminCount&&a.adminHead===b.adminHead&&a.stateDigest===b.stateDigest;
function normalizedTrust(t:TransitionTrust){
  if(!id(t.rootId)||!id(t.rootKeyId)||!hash(t.initialPolicyDigest))throw Error("TRANSITION_TRUST_INVALID");
  // Reuse the strict public-key-only Ed25519 normalization; this synthetic policy grants no runtime access.
  const governance=snapshotAdminPolicy({version:"governance",issuers:[{keyId:"governance",actor:"governance",publicKeyPem:t.governancePublicKeyPem,kinds:["REVOKE_KEY"],clients:[],permitScopes:[]}]}).policy.issuers[0].publicKeyPem;
  return Object.freeze({rootId:t.rootId,rootKeyId:t.rootKeyId,initialPolicyDigest:t.initialPolicyDigest,governancePublicKeyPem:governance});
}
function policySnapshot(p:AdminPolicy,t:TransitionTrust):Snapshot{
  const s=snapshotAdminPolicy(p);
  if(s.policy.issuers.some(i=>i.publicKeyPem===t.governancePublicKeyPem))throw Error("TRANSITION_GOVERNANCE_NOT_INDEPENDENT");
  return s;
}
const genesisHead=(t:TransitionTrust)=>digest([FORMAT,t.rootId,t.rootKeyId,t.initialPolicyDigest,t.governancePublicKeyPem]);
function encode(a:EpochAnchor){
  return JSON.stringify([FORMAT,a.rootId,a.rootKeyId,a.schemaVersion,a.epoch,a.phase,a.operationId,a.auditCount,a.auditHead,a.adminCount,a.adminHead,a.stateDigest,a.policyDigest,a.generation,a.transitionHead,a.transitionTimeFloor]);
}
function decode(raw:string):State{
  const f=JSON.parse(raw);
  if(!Array.isArray(f)||f.length!==16)throw Error("TRANSITION_ANCHOR_INVALID");
  const [format,rootId,rootKeyId,schemaVersion,epoch,phase,operationId,auditCount,auditHead,adminCount,adminHead,stateDigest,policyDigest,generation,transitionHead,transitionTimeFloor]=f;
  if(format!==FORMAT||schemaVersion!==3||!id(rootId)||!id(rootKeyId)||!safe(epoch)||!safe(auditCount)||auditCount>10000||!safe(adminCount)||adminCount>10000||
    ![auditHead,adminHead,stateDigest,policyDigest,transitionHead].every(hash)||!safe(generation)||generation>MAX_TRANSITIONS||!safe(transitionTimeFloor)||
    !((phase==="SEALED"&&operationId===null)||(phase==="OPEN"&&hash(operationId))))throw Error("TRANSITION_ANCHOR_INVALID");
  const a:State=Object.freeze({rootId,rootKeyId,schemaVersion:3,epoch,phase,operationId,auditCount,auditHead,adminCount,adminHead,stateDigest,policyDigest,generation,transitionHead,transitionTimeFloor});
  if(encode(a)!==raw)throw Error("TRANSITION_ANCHOR_INVALID");
  return a;
}
function tx<T>(db:DatabaseSync,fn:()=>T):T{
  db.exec("BEGIN IMMEDIATE");
  try{const result=fn();db.exec("COMMIT");return result;}
  catch(e){try{db.exec("ROLLBACK");}catch{}throw e;}
}
export function provisionTransitionAnchor(db:DatabaseSync,root:DatabaseSync,trust:TransitionTrust,initial:AdminPolicy){
  const t=normalizedTrust(trust),s=policySnapshot(initial,t);
  if(s.digest!==t.initialPolicyDigest)throw Error("TRANSITION_POLICY_MISMATCH");
  const c=canonicalRootV3Commitments(root,t.rootId,t.rootKeyId);
  if(c.auditCount!==0||c.adminCount!==0)throw Error("ANCHOR_GENESIS_REQUIRED");
  const a=decode(encode({...c,rootId:t.rootId,rootKeyId:t.rootKeyId,schemaVersion:3,epoch:0,phase:"SEALED",operationId:null,policyDigest:s.digest,generation:0,transitionHead:genesisHead(t),transitionTimeFloor:0}));
  db.exec("PRAGMA synchronous=FULL");
  tx(db,()=>{
    if(db.prepare("SELECT name FROM main.sqlite_schema LIMIT 1").get())throw Error("TRANSITION_NEW_ANCHOR_REQUIRED");
    db.exec("CREATE TABLE root_policy_epoch(singleton INTEGER PRIMARY KEY CHECK(singleton=1),record TEXT NOT NULL,initial_policy TEXT NOT NULL); CREATE TABLE root_policy_transition(generation INTEGER PRIMARY KEY,operation_id TEXT UNIQUE NOT NULL,certificate TEXT NOT NULL,next_policy TEXT NOT NULL,committed_at INTEGER NOT NULL)");
    db.prepare("INSERT INTO main.root_policy_epoch VALUES(1,?,?)").run(encode(a),JSON.stringify(s.policy));
  });
}
/** Signed fields include both root commitments and the preceding migration chain head. */
export function policyTransitionFields(a:EpochAnchor,newDigest:string,operationId:string,issued:number,expires:number){
  return [TRANSITION_DOMAIN,a.rootId,a.rootKeyId,FORMAT,a.epoch,a.generation,(a.generation??-1)+1,a.policyDigest,newDigest,a.auditCount,a.auditHead,a.adminCount,a.adminHead,a.stateDigest,a.transitionHead,operationId,issued,expires];
}
function certificate(wire:string,t:TransitionTrust){
  if(typeof wire!=="string"||wire.length>8192)throw Error("TRANSITION_WIRE_INVALID");
  const e=JSON.parse(wire);
  if(!Array.isArray(e)||e.length!==2||!Array.isArray(e[0])||e[0].length!==18||!sig(e[1])||JSON.stringify(e)!==wire)throw Error("TRANSITION_WIRE_INVALID");
  const [f,signature]=e;
  if(f[0]!==TRANSITION_DOMAIN||f[1]!==t.rootId||f[2]!==t.rootKeyId||f[3]!==FORMAT||
    ![f[4],f[5],f[6],f[9],f[11],f[16],f[17]].every(safe)||!safe(f[4]+1)||!safe(f[5]+1)||f[6]!==f[5]+1||f[9]>10000||f[11]>10000||
    ![f[7],f[8],f[10],f[12],f[13],f[14],f[15]].every(hash)||f[7]===f[8]||f[17]<=f[16]||f[17]-f[16]>60000)throw Error("TRANSITION_COMMAND_INVALID");
  if(!verify(null,bytes(f),t.governancePublicKeyPem,Uint8Array.from(atob(signature),c=>c.charCodeAt(0))))throw Error("GOVERNANCE_SIGNATURE_INVALID");
  return f;
}
export class SQLiteTransitionAnchor implements TransitionEpochStore{
  private readonly trust:TransitionTrust;
  constructor(private readonly db:DatabaseSync,trust:TransitionTrust){
    this.trust=normalizedTrust(trust);
    db.exec("PRAGMA busy_timeout=100; PRAGMA synchronous=FULL");
  }
  private journal(){
    const row=this.db.prepare("SELECT record,initial_policy FROM main.root_policy_epoch WHERE singleton=1").get() as {record:string;initial_policy:string}|undefined;
    if(!row)throw Error("TRANSITION_ANCHOR_UNAVAILABLE");
    const a=decode(row.record),t=this.trust;
    if(a.rootId!==t.rootId||a.rootKeyId!==t.rootKeyId)throw Error("ANCHOR_IDENTITY");
    let s=policySnapshot(JSON.parse(row.initial_policy),t);
    if(s.digest!==t.initialPolicyDigest)throw Error("TRANSITION_HISTORY_INVALID");
    let head=genesisHead(t),floor=0,lastEpoch=0,count=0,auditCount=0,adminCount=0;
    const intervals:{after:number;through:number;snapshot:Snapshot}[]=[];
    const seen=new Set<string>();
    const rows=this.db.prepare("SELECT generation,operation_id,certificate,next_policy,committed_at FROM main.root_policy_transition ORDER BY generation LIMIT 129").all() as {generation:number;operation_id:string;certificate:string;next_policy:string;committed_at:number}[];
    if(rows.length>MAX_TRANSITIONS)throw Error("TRANSITION_CAPACITY");
    for(const r of rows){
      const f=certificate(r.certificate,t),next=policySnapshot(JSON.parse(r.next_policy),t);
      if(r.generation!==count+1||f[5]!==count||f[6]!==r.generation||f[4]<lastEpoch||f[7]!==s.digest||f[8]!==next.digest||f[14]!==head||f[15]!==r.operation_id||seen.has(r.operation_id)||
        !safe(r.committed_at)||r.committed_at<floor||r.committed_at<f[16]||r.committed_at>=f[17]||f[9]<auditCount||f[11]<adminCount)throw Error("TRANSITION_HISTORY_INVALID");
      intervals.push({after:lastEpoch,through:f[4],snapshot:s});
      seen.add(r.operation_id);count++;lastEpoch=f[4]+1;floor=r.committed_at;auditCount=f[9];adminCount=f[11];
      head=digest([head,r.certificate,r.committed_at]);s=next;
    }
    if(a.generation!==count||a.transitionHead!==head||a.transitionTimeFloor!==floor||a.policyDigest!==s.digest||a.epoch<lastEpoch||a.auditCount<auditCount||a.adminCount<adminCount||
      (a.phase==="OPEN"&&a.epoch===lastEpoch))throw Error("TRANSITION_HISTORY_INVALID");
    intervals.push({after:lastEpoch,through:a.epoch,snapshot:s});
    return {a,intervals,seen};
  }
  read(){return this.journal().a;}
  historySnapshot(){
    const {intervals}=this.journal();
    return (epoch:number)=>intervals.find(i=>safe(epoch)&&epoch>i.after&&epoch<=i.through)?.snapshot;
  }
  historyPolicy(){
    const resolve=this.historySnapshot();
    return (epoch:number)=>{
      const s=resolve(epoch);
      return s?{version:s.policy.version,digest:s.digest}:undefined;
    };
  }
  private write(expected:EpochAnchor,next:EpochAnchor){
    const checked=decode(encode(next));
    const changed=this.db.prepare("UPDATE main.root_policy_epoch SET record=? WHERE singleton=1 AND record=?").run(encode(checked),encode(expected)).changes;
    if(Number(changed)!==1)throw Error("ANCHOR_CAS_CONFLICT");
    return checked;
  }
  begin(expected:EpochAnchor){
    return tx(this.db,()=>{
      const current=this.read();
      if(encode(current)!==encode(expected))throw Error("ANCHOR_CAS_CONFLICT");
      if(current.phase!=="SEALED"||!safe(current.epoch+1))throw Error("ANCHOR_UNCERTAIN");
      return this.write(current,{...current,phase:"OPEN",epoch:current.epoch+1,operationId:randomId()});
    });
  }
  seal(expected:EpochAnchor,c:Parameters<TransitionEpochStore["seal"]>[1]){
    return tx(this.db,()=>{
      const current=this.read();
      if(encode(current)!==encode(expected))throw Error("ANCHOR_CAS_CONFLICT");
      if(current.phase!=="OPEN"||c.auditCount<current.auditCount||c.prefixHead!==current.auditHead||c.adminCount===undefined||c.adminCount<current.adminCount||c.adminPrefixHead!==current.adminHead)throw Error("ANCHOR_PREFIX_MISMATCH");
      return this.write(current,{...current,auditCount:c.auditCount,auditHead:c.auditHead,adminCount:c.adminCount,adminHead:c.adminHead,stateDigest:c.stateDigest,phase:"SEALED",operationId:null});
    });
  }
  /** Operator must freeze the root DB and own both files exclusively before invoking. */
  transition(root:DatabaseSync,nextPolicy:AdminPolicy,wire:string,clock:()=>number){
    const f=certificate(wire,this.trust),s=policySnapshot(nextPolicy,this.trust);
    return tx(this.db,()=>{
      const {a,seen}=this.journal();
      if(a.phase!=="SEALED")throw Error("ANCHOR_UNCERTAIN");
      if(a.generation>=MAX_TRANSITIONS)throw Error("TRANSITION_CAPACITY");
      if(seen.has(f[15]))throw Error("TRANSITION_REPLAY");
      if(!same(f,policyTransitionFields(a,s.digest,f[15],f[16],f[17])))throw Error("TRANSITION_STATE_MISMATCH");
      const c=canonicalRootV3Commitments(root,a.rootId,a.rootKeyId,a.auditCount,a.adminCount);
      if(!committed(a,c))throw Error("ANCHOR_STATE_MISMATCH");
      const now=clock();
      if(!safe(now)||now<a.transitionTimeFloor)throw Error("TRANSITION_CLOCK_ROLLBACK");
      if(now<f[16]||now>=f[17])throw Error("TRANSITION_EXPIRED");
      this.db.prepare("INSERT INTO main.root_policy_transition VALUES(?,?,?,?,?)").run(a.generation+1,f[15],wire,JSON.stringify(s.policy),now);
      return this.write(a,{...a,epoch:a.epoch+1,generation:a.generation+1,policyDigest:s.digest,transitionHead:digest([a.transitionHead,wire,now]),transitionTimeFloor:now});
    });
  }
}
