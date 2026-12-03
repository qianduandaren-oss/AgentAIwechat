/** Day 104 noon: durable advisory incident lifecycle, trusted isolated-lab input only. */
import {DatabaseSync} from "node:sqlite";
import type {Day103Alert} from "./recovery-writer-reconciliation-observability-release-boundary.js";

type Mode="isolated_lab"|"production_release";
export type Day104Scope={tenantId:string;runId:string;monitorId:string};
export type Day104Sample=Day104Scope & {binding:string;policyRevision:number;seq:number;sampledAt:number;
  available:boolean;alerts:readonly Day103Alert[]};
export type Day104AckRequest=Day104Scope & {code:Day103Alert;expectedEpisode:number;expectedRevision:number;grantRevision:number};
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
        sampleSeq INTEGER NOT NULL,at INTEGER NOT NULL,PRIMARY KEY(scope,code,episode,event));
      CREATE TABLE IF NOT EXISTS d104_ack_grant(
        scope TEXT NOT NULL,principal TEXT NOT NULL,revision INTEGER NOT NULL,enabled INTEGER NOT NULL,
        PRIMARY KEY(scope,principal));
      CREATE TABLE IF NOT EXISTS d104_ack_grant_audit(
        scope TEXT NOT NULL,principal TEXT NOT NULL,revision INTEGER NOT NULL,enabled INTEGER NOT NULL,
        PRIMARY KEY(scope,principal,revision));
      CREATE TABLE IF NOT EXISTS d104_ack_audit(
        scope TEXT NOT NULL,code TEXT NOT NULL,episode INTEGER NOT NULL,revision INTEGER NOT NULL,
        principal TEXT NOT NULL,grantRevision INTEGER NOT NULL,sampleSeq INTEGER NOT NULL,at INTEGER NOT NULL,
        PRIMARY KEY(scope,code,episode));`);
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
  /** Trusted lab control plane only; separate from Day 102 queue grants. */
  setAckGrant(mode:Mode,s:Day104Scope,principal:string,expected:number,enabled:boolean):boolean{
    if(mode!=="isolated_lab"||!validScope(s)||!id(principal)||!int(expected)||
      expected>=Number.MAX_SAFE_INTEGER||typeof enabled!=="boolean")return false;
    const scope=key(s);
    return this.tx(()=>{
      if(!this.db.prepare("SELECT 1 FROM d104_cursor WHERE scope=?").get(scope))return false;
      const g=this.db.prepare("SELECT revision FROM d104_ack_grant WHERE scope=? AND principal=?")
        .get(scope,principal) as {revision:number}|undefined;
      if((g?.revision??0)!==expected)return false;
      this.db.prepare(`INSERT INTO d104_ack_grant VALUES(?,?,?,?) ON CONFLICT(scope,principal)
        DO UPDATE SET revision=excluded.revision,enabled=excluded.enabled`).run(scope,principal,expected+1,enabled?1:0);
      this.db.prepare("INSERT INTO d104_ack_grant_audit VALUES(?,?,?,?)").run(scope,principal,expected+1,enabled?1:0);
      return true;
    });
  }
  /** principal and at come from a trusted fixture boundary, not the request body. ACK is not resolution. */
  acknowledge(mode:Mode,principal:string,q:Day104AckRequest,at:number){
    if(mode!=="isolated_lab")return result("alerts_not_evaluated");
    if(!validScope(q)||!id(principal)||!codes.includes(q.code)||!int(q.expectedEpisode)||q.expectedEpisode===0||
      !int(q.expectedRevision)||q.expectedRevision===0||!int(q.grantRevision)||q.grantRevision===0||!int(at))
      return result("invalid_ack");
    const scope=key(q);
    return this.tx(()=>{
      const g=this.db.prepare("SELECT revision,enabled FROM d104_ack_grant WHERE scope=? AND principal=?")
        .get(scope,principal) as {revision:number;enabled:number}|undefined;
      if(!g||g.enabled!==1||g.revision!==q.grantRevision)return result("permission_denied");
      const old=this.incident(scope,q.code);
      if(!old||old.state!=="open"||old.episode!==q.expectedEpisode||old.revision!==q.expectedRevision)
        return result("stale_incident");
      if(old.acknowledged===1)return result("already_acknowledged");
      const cursor=this.db.prepare("SELECT seq,sampledAt FROM d104_cursor WHERE scope=?").get(scope) as
        {seq:number;sampledAt:number}|undefined;
      if(!cursor||at<cursor.sampledAt||old.revision>=Number.MAX_SAFE_INTEGER)return result("invalid_ack");
      const revision=old.revision+1;
      this.save(scope,{...old,revision,acknowledged:1});
      this.db.prepare("INSERT INTO d104_ack_audit VALUES(?,?,?,?,?,?,?,?)")
        .run(scope,q.code,old.episode,revision,principal,g.revision,cursor.seq,at);
      return result("acknowledged");
    });
  }
  /** Read-only latest episode per code; transition history remains in audit. Trusted scoped caller only. */
  inspect(mode:Mode,s:Day104Scope){
    if(mode!=="isolated_lab"||!validScope(s))return [];
    return this.db.prepare("SELECT code,episode,revision,state,observation,openedAt,lastSeen,resolvedAt,acknowledged FROM d104_incident WHERE scope=? ORDER BY code")
      .all(key(s)) as unknown as Incident[];
  }
}
