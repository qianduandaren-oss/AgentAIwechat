/** Day 104 noon: durable advisory incident lifecycle, trusted isolated-lab input only. */
import {DatabaseSync} from "node:sqlite";
import type {Day103Alert} from "./recovery-writer-reconciliation-observability-release-boundary.js";

type Mode="isolated_lab"|"production_release";
export type Day104Scope={tenantId:string;runId:string;monitorId:string};
export type Day104Sample=Day104Scope & {binding:string;policyRevision:number;seq:number;sampledAt:number;
  available:boolean;alerts:readonly Day103Alert[]};
type Incident={code:Day103Alert;episode:number;revision:number;state:"open"|"resolved";
  observation:"present"|"unknown"|"absent";openedAt:number;lastSeen:number;resolvedAt:number|null;acknowledged:number};
type Cursor={binding:string;policyRevision:number;seq:number;sampledAt:number;payload:string};
const codes:readonly Day103Alert[]=["metrics_unavailable","backlog_age_high","lease_expired","manual_review_pending","retry_budget_exhausted"];
const id=(v:unknown):v is string=>typeof v==="string"&&/^[A-Za-z0-9._:-]{1,256}$/.test(v);
const int=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0;
const validScope=(s:Day104Scope)=>!!s&&id(s.tenantId)&&id(s.runId)&&id(s.monitorId);
const key=(s:Day104Scope)=>JSON.stringify([s.tenantId,s.runId,s.monitorId]);
const result=(status:string,opened=0,resolved=0)=>({status,opened,resolved,publishAuthorized:false as const,
  automaticResend:false as const,observationTrusted:false as const});
export class SQLiteDay104AlertLifecycleLab {
  private readonly db:DatabaseSync;
  constructor(path:string){
    this.db=new DatabaseSync(path);
    this.db.exec(`PRAGMA busy_timeout=250;
      CREATE TABLE IF NOT EXISTS d104_cursor(
        scope TEXT PRIMARY KEY,binding TEXT NOT NULL,policyRevision INTEGER NOT NULL,
        seq INTEGER NOT NULL,sampledAt INTEGER NOT NULL,payload TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS d104_incident(
        scope TEXT NOT NULL,code TEXT NOT NULL,episode INTEGER NOT NULL,revision INTEGER NOT NULL,
        state TEXT NOT NULL,observation TEXT NOT NULL,openedAt INTEGER NOT NULL,lastSeen INTEGER NOT NULL,
        resolvedAt INTEGER,acknowledged INTEGER NOT NULL,PRIMARY KEY(scope,code));
      CREATE TABLE IF NOT EXISTS d104_transition(
        scope TEXT NOT NULL,code TEXT NOT NULL,episode INTEGER NOT NULL,event TEXT NOT NULL,
        sampleSeq INTEGER NOT NULL,at INTEGER NOT NULL,PRIMARY KEY(scope,code,episode,event));`);
  }
  close(){this.db.close();}
  private tx<T>(fn:()=>T):T{
    this.db.exec("BEGIN IMMEDIATE");
    try{const v=fn();this.db.exec("COMMIT");return v;}
    catch(e){try{this.db.exec("ROLLBACK");}catch{/* preserve error */}throw e;}
  }
  private incident(scope:string,code:Day103Alert){
    return this.db.prepare("SELECT * FROM d104_incident WHERE scope=? AND code=?").get(scope,code) as Incident|undefined;
  }
  private save(scope:string,i:Incident){
    this.db.prepare(`INSERT INTO d104_incident VALUES(?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(scope,code) DO UPDATE SET episode=excluded.episode,revision=excluded.revision,
      state=excluded.state,observation=excluded.observation,openedAt=excluded.openedAt,lastSeen=excluded.lastSeen,
      resolvedAt=excluded.resolvedAt,acknowledged=excluded.acknowledged`).run(scope,i.code,i.episode,i.revision,
      i.state,i.observation,i.openedAt,i.lastSeen,i.resolvedAt,i.acknowledged);
  }
  private event(scope:string,i:Incident,event:string,s:Day104Sample){
    this.db.prepare("INSERT INTO d104_transition VALUES(?,?,?,?,?,?)").run(scope,i.code,i.episode,event,s.seq,s.sampledAt);
  }
  /** Canonical alert set, latest exact replay only. Binding is trusted fixture input, not an authenticated digest. */
  apply(mode:Mode,s:Day104Sample){
    if(mode!=="isolated_lab")return result("alerts_not_evaluated");
    if(!validScope(s)||typeof s.binding!=="string"||s.binding.length===0||s.binding.length>65536||
      !int(s.policyRevision)||s.policyRevision===0||!int(s.seq)||s.seq===0||!int(s.sampledAt)||
      typeof s.available!=="boolean"||!Array.isArray(s.alerts)||s.alerts.some(a=>!codes.includes(a))||
      new Set(s.alerts).size!==s.alerts.length)return result("invalid_sample");
    const active=new Set(s.alerts);
    if(s.available?active.has("metrics_unavailable"):active.size!==1||!active.has("metrics_unavailable"))
      return result("invalid_sample");
    const scope=key(s),payload=JSON.stringify([s.binding,s.policyRevision,s.seq,s.sampledAt,s.available,[...active].sort()]);
    return this.tx(()=>{
      const prior=this.db.prepare("SELECT * FROM d104_cursor WHERE scope=?").get(scope) as Cursor|undefined;
      if(prior){
        if(prior.binding!==s.binding||prior.policyRevision!==s.policyRevision)return result("binding_conflict");
        if(s.seq===prior.seq)return result(payload===prior.payload?"exact_replay":"sample_conflict");
        if(s.seq<prior.seq||s.sampledAt<prior.sampledAt)return result("stale_sample");
      }
      let opened=0,resolved=0;
      for(const code of codes){
        const old=this.incident(scope,code);
        if(active.has(code)){
          if(!old||old.state==="resolved"){
            const next:Incident={code,episode:(old?.episode??0)+1,revision:1,state:"open",observation:"present",
              openedAt:s.sampledAt,lastSeen:s.sampledAt,resolvedAt:null,acknowledged:0};
            this.save(scope,next);this.event(scope,next,"opened",s);opened++;
          }else{
            this.save(scope,{...old,revision:old.revision+1,observation:"present",lastSeen:s.sampledAt});
          }
        }else if(old?.state==="open"){
          if(!s.available){
            if(old.observation!=="unknown")this.save(scope,{...old,revision:old.revision+1,observation:"unknown"});
          }else{
            const next:Incident={...old,revision:old.revision+1,state:"resolved",observation:"absent",resolvedAt:s.sampledAt};
            this.save(scope,next);this.event(scope,next,"resolved",s);resolved++;
          }
        }
      }
      this.db.prepare(`INSERT INTO d104_cursor VALUES(?,?,?,?,?,?) ON CONFLICT(scope) DO UPDATE SET
        seq=excluded.seq,sampledAt=excluded.sampledAt,payload=excluded.payload`).run(scope,s.binding,s.policyRevision,s.seq,s.sampledAt,payload);
      return result("sample_applied",opened,resolved);
    });
  }
  /** Read-only latest episode per code; transition history remains in audit. Trusted scoped caller only. */
  inspect(mode:Mode,s:Day104Scope){
    if(mode!=="isolated_lab"||!validScope(s))return [];
    return this.db.prepare("SELECT code,episode,revision,state,observation,openedAt,lastSeen,resolvedAt,acknowledged FROM d104_incident WHERE scope=? ORDER BY code")
      .all(key(s)) as unknown as Incident[];
  }
}
