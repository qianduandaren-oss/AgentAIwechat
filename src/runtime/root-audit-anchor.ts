/** Day 129: trusted single-writer, two SQLite files lab.
 * Not a remote authority, distributed fence, or crash reconciliation protocol.
 * The operator must enforce exclusive ownership and independent anchor custody.
 */
import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";
import { canonicalRootAuditCommitments, canonicalRootV3Commitments } from "./root-recovery-startup.js";
import { openSQLiteRootAdmission } from "./root-ingress.js";
import {createAdminCommandGate,type AdminPolicy,type AdminContext,type HistoricalPolicyAt} from "./root-admin-command.js";
import {snapshotAdminPolicy} from "./root-admin-policy.js";

type Commitment=Readonly<{auditCount:number;auditHead:string;stateDigest:string;adminCount?:number;adminHead?:string}>;
type Identity=Readonly<{rootId:string;rootKeyId:string}>;
export type EpochAnchor=Readonly<Identity & Commitment & {
  schemaVersion:2|3;epoch:number;phase:"SEALED"|"OPEN";operationId:string|null;policyDigest?:string;transitionHead?:string;generation?:number;transitionTimeFloor?:number
}>;
const safe=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0;
const hash=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const id=(v:unknown):v is string=>typeof v==="string"&&/^[A-Za-z0-9._:-]{1,128}$/.test(v);
const encode=(a:EpochAnchor)=>JSON.stringify([a.rootId,a.rootKeyId,a.schemaVersion,a.epoch,
  a.phase,a.auditCount,a.auditHead,a.stateDigest,a.operationId,...(a.schemaVersion===3?[a.adminCount,a.adminHead]:[]),...(a.policyDigest===undefined?[]:["agent.root.anchor.policy.v1",a.policyDigest])]);
function decode(raw:string):EpochAnchor {
  const p:unknown=JSON.parse(raw);
  if(!Array.isArray(p)||(p.length!==9&&p.length!==11&&p.length!==13))throw Error("ANCHOR_INVALID");
  const [rootId,rootKeyId,version,epoch,phase,auditCount,auditHead,stateDigest,operationId,adminCount,adminHead,format,policyDigest]=p;
  if(p.length===13&&(version!==3||format!=="agent.root.anchor.policy.v1"||!hash(policyDigest)))throw Error("ANCHOR_INVALID");
  if(!id(rootId)||!id(rootKeyId)||(version!==2&&version!==3)||!safe(epoch)||!safe(auditCount)||auditCount>10000||
    !hash(auditHead)||!hash(stateDigest)||(version===3&&(!safe(adminCount)||adminCount>10000||!hash(adminHead)))||
    !((phase==="SEALED"&&operationId===null)||(phase==="OPEN"&&hash(operationId))))
    throw Error("ANCHOR_INVALID");
  const a:EpochAnchor=Object.freeze({rootId,rootKeyId,schemaVersion:version,epoch,phase,auditCount,auditHead,stateDigest,operationId,...(version===3?{adminCount,adminHead}:{}),...(p.length===13?{policyDigest}:{})});
  if(encode(a)!==raw)throw Error("ANCHOR_INVALID");
  return a;
}
const equal=(a:EpochAnchor,b:EpochAnchor)=>encode(a)===encode(b)&&a.transitionHead===b.transitionHead&&a.generation===b.generation&&a.transitionTimeFloor===b.transitionTimeFloor;
const matches=(a:Commitment,b:Commitment)=>a.auditCount===b.auditCount&&a.auditHead===b.auditHead&&a.stateDigest===b.stateDigest&&a.adminCount===b.adminCount&&a.adminHead===b.adminHead;

/** Explicit, one-time trusted provisioning. Never invoke on restore or an unknown candidate. */
export function provisionEpochAnchor(db:DatabaseSync,identity:Identity,genesis:Commitment,version:2|3=2,policyDigest?:string):void {
  if(policyDigest!==undefined&&(version!==3||!hash(policyDigest)))throw Error("ANCHOR_POLICY_INVALID");
  if(genesis.auditCount!==0||(version===3&&genesis.adminCount!==0))throw Error("ANCHOR_GENESIS_REQUIRED");
  const a=decode(encode({...identity,...genesis,schemaVersion:version,epoch:0,phase:"SEALED",operationId:null,policyDigest}));
  db.exec("PRAGMA synchronous=FULL; BEGIN IMMEDIATE");
  try {
    db.exec("CREATE TABLE root_epoch_anchor(singleton INTEGER PRIMARY KEY CHECK(singleton=1),record TEXT NOT NULL)");
    db.prepare("INSERT INTO root_epoch_anchor VALUES(1,?)").run(encode(a));
    db.exec("COMMIT");
  }catch(e){try{db.exec("ROLLBACK");}catch{}throw e;}
}
/** Trusted control-plane adapter; not a public API. One SQL UPDATE is the durable CAS. */
export class SQLiteEpochAnchor {
  constructor(private readonly db:DatabaseSync){
    db.exec("PRAGMA busy_timeout=100; PRAGMA synchronous=FULL");
  }
  read():EpochAnchor {
    const row=this.db.prepare("SELECT record FROM main.root_epoch_anchor WHERE singleton=1").get() as {record:string}|undefined;
    if(!row)throw Error("ANCHOR_UNAVAILABLE");
    return decode(row.record);
  }
  private cas(expected:EpochAnchor,next:EpochAnchor):EpochAnchor {
    const checked=decode(encode(next));
    // Refuse nested caller transactions: OPEN must be committed before we return.
    this.db.exec("BEGIN IMMEDIATE");
    try{
      const changed=this.db.prepare("UPDATE main.root_epoch_anchor SET record=? WHERE singleton=1 AND record=?")
        .run(encode(checked),encode(expected)).changes;
      if(Number(changed)!==1)throw Error("ANCHOR_CAS_CONFLICT");
      this.db.exec("COMMIT");
      return checked;
    }catch(e){try{this.db.exec("ROLLBACK");}catch{}throw e;}
  }
  begin(expected:EpochAnchor):EpochAnchor {
    if(expected.phase!=="SEALED"||!safe(expected.epoch+1))throw Error("ANCHOR_UNCERTAIN");
    const operationId=Array.from(randomBytes(32),b=>b.toString(16).padStart(2,"0")).join("");
    return this.cas(expected,{...expected,epoch:expected.epoch+1,phase:"OPEN",operationId});
  }
  // Only a live, exclusive trusted session may call this; no recovery-from-OPEN API.
  seal(expected:EpochAnchor,current:Commitment & {prefixHead:string;adminPrefixHead?:string}):EpochAnchor {
    if(expected.phase!=="OPEN"||current.auditCount<expected.auditCount||
      current.prefixHead!==expected.auditHead||(expected.schemaVersion===3&&(current.adminCount===undefined||current.adminCount<expected.adminCount!||current.adminPrefixHead!==expected.adminHead)))throw Error("ANCHOR_PREFIX_MISMATCH");
    return this.cas(expected,{...expected,auditCount:current.auditCount,auditHead:current.auditHead,
      stateDigest:current.stateDigest,...(expected.schemaVersion===3?{adminCount:current.adminCount,adminHead:current.adminHead}:{}),phase:"SEALED",operationId:null});
  }
}

export type RootConfig=Parameters<typeof openSQLiteRootAdmission>[1];
/** Offline epoch lab: exclusive ownership of root AND anchor is a precondition.
 * Direct legacy handler, raw DB access and untrusted callbacks must not escape the operator.
 * No automatic retry after uncertain writes. No asynchronous work is accepted here.
 */
type EpochStore=Pick<SQLiteEpochAnchor,"read"|"begin"|"seal">;
export type TransitionEpochStore=EpochStore & {historyPolicy(): (epoch:number)=>Readonly<{version:string;digest:string}>|undefined;historySnapshot():HistoricalPolicyAt};
function openEpoch(db:DatabaseSync,config:RootConfig,anchor:EpochStore,version:2|3,policy?:AdminPolicy,pinned=false,transition?:TransitionEpochStore){
  const prior=anchor.read();
  if(prior.phase!=="SEALED")throw Error("ANCHOR_UNCERTAIN");
  if((prior.transitionHead!==undefined)!==Boolean(transition))throw Error("ANCHOR_POLICY_MODE");
  if(prior.schemaVersion!==version||prior.rootId!==config.rootId||prior.rootKeyId!==config.rootKeyId)throw Error("ANCHOR_IDENTITY");
  const commitments=()=>version===3?canonicalRootV3Commitments(db,config.rootId,config.rootKeyId,prior.auditCount,prior.adminCount!):canonicalRootAuditCommitments(db,config.rootId,config.rootKeyId,prior.auditCount);
  if(!matches(prior,commitments()))throw Error("ANCHOR_STATE_MISMATCH");
  if(pinned!==(prior.policyDigest!==undefined))throw Error("ANCHOR_POLICY_MODE");
  const snapshot=pinned&&policy?snapshotAdminPolicy(policy):undefined;
  if(pinned&&(!snapshot||snapshot.digest!==prior.policyDigest))throw Error("ANCHOR_POLICY_MISMATCH");
  const gate=policy?createAdminCommandGate(db,config,snapshot?.policy??policy,snapshot?.digest,transition?.historySnapshot(),prior.epoch):undefined;
  const opened=anchor.begin(prior); // no local mutation before durable OPEN
  const context:AdminContext=Object.freeze({rootId:config.rootId,rootKeyId:config.rootKeyId,schemaVersion:3,epoch:opened.epoch,operationId:opened.operationId!,...(snapshot?{policyDigest:snapshot.digest}:{})});
  const handler=openSQLiteRootAdmission(db,config,version);
  let active=true,busy=false;
  function run<T>(fn:()=>T):T {
    if(!active||busy)throw Error("ANCHOR_SESSION_CLOSED");
    busy=true;
    try{
      if(!equal(anchor.read(),opened))throw Error("ANCHOR_SESSION_LOST");
      return fn();
    }catch(e){active=false;throw e;}
    finally{busy=false;}
  }
  const legacy=Object.freeze({
    handle:(wire:Uint8Array,signal:AbortSignal)=>run(()=>handler.handle(wire,signal)),
    revoke:(clientId:string,keyId:string)=>run(()=>handler.revoke(clientId,keyId)),
    pruneExpiredNonces:(batch=100)=>run(()=>handler.pruneExpiredNonces(batch)),
    lifecycle:handler.lifecycle?Object.freeze({
      stage:(...args:Parameters<NonNullable<typeof handler.lifecycle>["stage"]>)=>run(()=>handler.lifecycle!.stage(...args)),
      cutover:(...args:Parameters<NonNullable<typeof handler.lifecycle>["cutover"]>)=>run(()=>handler.lifecycle!.cutover(...args)),
      revokeKey:(...args:Parameters<NonNullable<typeof handler.lifecycle>["revokeKey"]>)=>run(()=>handler.lifecycle!.revokeKey(...args)),
      revokePermit:(...args:Parameters<NonNullable<typeof handler.lifecycle>["revokePermit"]>)=>run(()=>handler.lifecycle!.revokePermit(...args))
    }):undefined,
    seal:()=>run(()=>{
      active=false; // close the write surface before inspecting and sealing
      return anchor.seal(opened,commitments());
    })
  });
  const signed=Object.freeze({context,handle:legacy.handle,pruneExpiredNonces:legacy.pruneExpiredNonces,
    executeAdmin:(wire:string)=>run(()=>{if(!gate)throw Error("ADMIN_POLICY_REQUIRED");return gate(context,wire);}),seal:legacy.seal});
  return {legacy,signed};
}
export function openAnchoredRootEpoch(db:DatabaseSync,config:RootConfig,anchor:SQLiteEpochAnchor,version:2|3=2){
  return openEpoch(db,config,anchor,version).legacy;
}
/** Opt-in v3 facade; expose neither raw lifecycle nor legacy revoke to the caller. */
export function openSignedAdminRootEpoch(db:DatabaseSync,config:RootConfig,anchor:SQLiteEpochAnchor,policy:AdminPolicy){
  if(!policy)throw Error("ADMIN_POLICY_REQUIRED");
  return openEpoch(db,config,anchor,3,policy).signed;
}

/** Explicit pinned-policy mode: never upgrade a candidate or downgrade to legacy. */
export function openPinnedAdminRootEpoch(db:DatabaseSync,config:RootConfig,anchor:SQLiteEpochAnchor,policy:AdminPolicy){
  if(!policy)throw Error("ADMIN_POLICY_REQUIRED");
  return openEpoch(db,config,anchor,3,policy,true).signed;
}

/** Explicit transition-only facade, using the verified historical policy interval resolver. */
export function openTransitionAdminRootEpoch(db:DatabaseSync,config:RootConfig,anchor:TransitionEpochStore,policy:AdminPolicy){
  if(!policy)throw Error("ADMIN_POLICY_REQUIRED");
  return openEpoch(db,config,anchor,3,policy,true,anchor).signed;
}
