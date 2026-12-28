/** Day 129: trusted single-writer, two SQLite files lab.
 * Not a remote authority, distributed fence, or crash reconciliation protocol.
 * The operator must enforce exclusive ownership and independent anchor custody.
 */
import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";
import { canonicalRootAuditCommitments } from "./root-recovery-startup.js";
import { openSQLiteRootAdmission } from "./root-ingress.js";

type Commitment=Readonly<{auditCount:number;auditHead:string;stateDigest:string}>;
type Identity=Readonly<{rootId:string;rootKeyId:string}>;
export type EpochAnchor=Readonly<Identity & Commitment & {
  schemaVersion:2;epoch:number;phase:"SEALED"|"OPEN";operationId:string|null
}>;
const safe=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0;
const hash=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const id=(v:unknown):v is string=>typeof v==="string"&&/^[A-Za-z0-9._:-]{1,128}$/.test(v);
const encode=(a:EpochAnchor)=>JSON.stringify([a.rootId,a.rootKeyId,a.schemaVersion,a.epoch,
  a.phase,a.auditCount,a.auditHead,a.stateDigest,a.operationId]);
function decode(raw:string):EpochAnchor {
  const p:unknown=JSON.parse(raw);
  if(!Array.isArray(p)||p.length!==9)throw Error("ANCHOR_INVALID");
  const [rootId,rootKeyId,version,epoch,phase,auditCount,auditHead,stateDigest,operationId]=p;
  if(!id(rootId)||!id(rootKeyId)||version!==2||!safe(epoch)||!safe(auditCount)||auditCount>10000||
    !hash(auditHead)||!hash(stateDigest)||
    !((phase==="SEALED"&&operationId===null)||(phase==="OPEN"&&hash(operationId))))
    throw Error("ANCHOR_INVALID");
  const a:EpochAnchor=Object.freeze({rootId,rootKeyId,schemaVersion:2,epoch,phase,auditCount,auditHead,stateDigest,operationId});
  if(encode(a)!==raw)throw Error("ANCHOR_INVALID");
  return a;
}
const equal=(a:EpochAnchor,b:EpochAnchor)=>encode(a)===encode(b);
const matches=(a:Commitment,b:Commitment)=>a.auditCount===b.auditCount&&a.auditHead===b.auditHead&&a.stateDigest===b.stateDigest;

/** Explicit, one-time trusted provisioning. Never invoke on restore or an unknown candidate. */
export function provisionEpochAnchor(db:DatabaseSync,identity:Identity,genesis:Commitment):void {
  if(genesis.auditCount!==0)throw Error("ANCHOR_GENESIS_REQUIRED");
  const a=decode(encode({...identity,...genesis,schemaVersion:2,epoch:0,phase:"SEALED",operationId:null}));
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
  seal(expected:EpochAnchor,current:Commitment & {prefixHead:string}):EpochAnchor {
    if(expected.phase!=="OPEN"||current.auditCount<expected.auditCount||
      current.prefixHead!==expected.auditHead)throw Error("ANCHOR_PREFIX_MISMATCH");
    return this.cas(expected,{...expected,auditCount:current.auditCount,auditHead:current.auditHead,
      stateDigest:current.stateDigest,phase:"SEALED",operationId:null});
  }
}

type RootConfig=Parameters<typeof openSQLiteRootAdmission>[1];
/** Offline epoch lab: exclusive ownership of root AND anchor is a precondition.
 * Direct legacy handler, raw DB access and untrusted callbacks must not escape the operator.
 * No automatic retry after uncertain writes. No asynchronous work is accepted here.
 */
export function openAnchoredRootEpoch(db:DatabaseSync,config:RootConfig,anchor:SQLiteEpochAnchor){
  const prior=anchor.read();
  if(prior.phase!=="SEALED")throw Error("ANCHOR_UNCERTAIN");
  if(prior.rootId!==config.rootId||prior.rootKeyId!==config.rootKeyId)throw Error("ANCHOR_IDENTITY");
  const commitments=()=>canonicalRootAuditCommitments(db,config.rootId,config.rootKeyId,prior.auditCount);
  if(!matches(prior,commitments()))throw Error("ANCHOR_STATE_MISMATCH");
  const opened=anchor.begin(prior); // no local mutation before durable OPEN
  const handler=openSQLiteRootAdmission(db,config,2);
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
  return Object.freeze({
    handle:(wire:Uint8Array,signal:AbortSignal)=>run(()=>handler.handle(wire,signal)),
    revoke:(clientId:string,keyId:string)=>run(()=>handler.revoke(clientId,keyId)),
    pruneExpiredNonces:(batch=100)=>run(()=>handler.pruneExpiredNonces(batch)),
    seal:()=>run(()=>{
      active=false; // close the write surface before inspecting and sealing
      return anchor.seal(opened,commitments());
    })
  });
}
