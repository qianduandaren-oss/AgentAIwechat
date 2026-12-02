/** Day 102: query-only SQLite fixture. Not a production worker or authority. */
import { DatabaseSync } from "node:sqlite";
import { classifyDay98InflightEffect } from "./recovery-writer-inflight-effect-reconciliation.js";
import { day99CanonicalIntent, type Day99FrozenIntent } from "./recovery-writer-historical-evidence-archive-lab.js";

import {day103Unavailable,projectDay103Metrics,type Day103Row,type Day103Audit} from "./recovery-writer-reconciliation-observability.js";

type Mode="isolated_lab"|"production_release";
type State="pending"|"leased"|"retry_wait"|"manual_review"|"candidate_recorded";
type Scope={tenantId:string;runId:string;effectId:string};
type Actor={principal:string;revision:number};
export type Day102Lease=Scope & Actor & {epoch:number;until:number};
type Row={binding:string;state:State;attempts:number;epoch:number;next_at:number;
  owner:string|null;grant_revision:number|null;lease_until:number|null;last_at:number};
const MAX=3, LEASE_MS=30000;
const id=(v:unknown):v is string=>typeof v==="string"&&/^[A-Za-z0-9._:-]{1,256}$/.test(v);
const num=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0;
const scopeArgs=(s:Scope)=>[s.tenantId,s.runId,s.effectId] as const;
const validScope=(s:Scope)=>!!s&&scopeArgs(s).every(id);
const validActor=(a:Actor)=>!!a&&id(a.principal)&&num(a.revision)&&a.revision>0;
const scopeOf=(f:Day99FrozenIntent):Scope=>({tenantId:f.tenantId,runId:f.runId,effectId:f.intent.effectId});
const binding=(f:Day99FrozenIntent)=>JSON.stringify([f.originalActor,day99CanonicalIntent(f.intent)]);
const validFrozen=(f:Day99FrozenIntent)=>!!f&&!!f.intent&&validScope(scopeOf(f))&&id(f.originalActor)&&
  classifyDay98InflightEffect(f.intent,undefined,[]).reason==="observation_unavailable";
const result=(status:string,lease?:Day102Lease)=>({status,...(lease?{lease}:{}),
  automaticResend:false as const,publishAuthorized:false as const,observationTrusted:false as const});
const knownReasons=new Set(["signed_unknown","receipt_missing","query_timeout",
  "signature_invalid","receipt_binding_mismatch","head_rollback_suspect","head_fork_suspect",
  "head_continuity_unproven","event_inclusion_unproven","anchor_missing_or_invalid",
  "policy_changed","policy_scope_or_key_denied","provider_local_event_conflict","provider_cross_comparison_unavailable",
  "fixture_signature_anchor_membership_match_not_authority"]);
const retryReasons=new Set(["signed_unknown","receipt_missing","query_timeout"]);
export class SQLiteDay102ReconciliationQueueLab {
  private readonly db:DatabaseSync;
  constructor(path:string,private readonly clock:()=>number,private readonly jitter:()=>number=()=>0){
    this.db=new DatabaseSync(path);
    this.db.exec(`PRAGMA busy_timeout=250;
      CREATE TABLE IF NOT EXISTS d102_queue(
        tenant TEXT,run TEXT,effect TEXT,binding TEXT NOT NULL,
        state TEXT NOT NULL CHECK(state IN ('pending','leased','retry_wait','manual_review','candidate_recorded')),
        attempts INTEGER NOT NULL,epoch INTEGER NOT NULL,next_at INTEGER NOT NULL,
        owner TEXT,grant_revision INTEGER,lease_until INTEGER,last_at INTEGER NOT NULL,
        last_reason TEXT NOT NULL,PRIMARY KEY(tenant,run,effect));
      CREATE TABLE IF NOT EXISTS d102_query_grant(
        tenant TEXT,run TEXT,effect TEXT,principal TEXT,revision INTEGER NOT NULL,
        enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),PRIMARY KEY(tenant,run,effect,principal));
      CREATE TABLE IF NOT EXISTS d102_queue_audit(
        seq INTEGER PRIMARY KEY,tenant TEXT,run TEXT,effect TEXT,epoch INTEGER NOT NULL,
        actor TEXT NOT NULL,at INTEGER NOT NULL,event TEXT NOT NULL,reason TEXT NOT NULL);`);
  }
  close(){this.db.close();}
  private tx<T>(fn:()=>T):T{
    this.db.exec("BEGIN IMMEDIATE");
    try{const v=fn();this.db.exec("COMMIT");return v;}
    catch(e){try{this.db.exec("ROLLBACK");}catch{/* preserve error */}throw e;}
  }
  private now(){const n=this.clock();if(!num(n)||n>Number.MAX_SAFE_INTEGER-LEASE_MS-1000)throw Error("invalid_clock");return n;}
  private row(s:Scope){return this.db.prepare("SELECT * FROM d102_queue WHERE tenant=? AND run=? AND effect=?")
    .get(...scopeArgs(s)) as Row|undefined;}
  private grant(s:Scope,principal:string){return this.db.prepare("SELECT revision,enabled FROM d102_query_grant WHERE tenant=? AND run=? AND effect=? AND principal=?")
    .get(...scopeArgs(s),principal) as {revision:number;enabled:number}|undefined;}
  private authorized(s:Scope,a:Actor){const g=this.grant(s,a.principal);return g?.enabled===1&&g.revision===a.revision;}
  private audit(s:Scope,epoch:number,actor:string,at:number,event:string,reason:string){
    this.db.prepare("INSERT INTO d102_queue_audit(tenant,run,effect,epoch,actor,at,event,reason) VALUES(?,?,?,?,?,?,?,?)")
      .run(...scopeArgs(s),epoch,actor,at,event,reason);
  }
  /** Trusted control-plane scoped, SELECT-only diagnostic. Not a public read API. */
  observe(mode:Mode,scope:{tenantId:string;runId:string},expected:readonly Day99FrozenIntent[],
    start:number,end:number){
    if(mode!=="isolated_lab")return day103Unavailable("metrics_not_evaluated");
    let opened=false;
    try{
      if(!scope||!id(scope.tenantId)||!id(scope.runId))return day103Unavailable("invalid_scope");
      const inventory=new Map<string,string>();
      for(const f of expected){
        if(!validFrozen(f)||f.tenantId!==scope.tenantId||f.runId!==scope.runId||
          inventory.has(f.intent.effectId))return day103Unavailable("invalid_inventory");
        inventory.set(f.intent.effectId,binding(f));
      }
      this.db.exec("BEGIN");opened=true;
      const now=this.now();
      const rows=this.db.prepare("SELECT effect,binding,state,attempts,epoch,next_at,owner,grant_revision,lease_until,last_at,last_reason FROM d102_queue WHERE tenant=? AND run=?")
        .all(scope.tenantId,scope.runId) as unknown as Day103Row[];
      const audit=this.db.prepare("SELECT seq,effect,epoch,actor,at,event,reason FROM d102_queue_audit WHERE tenant=? AND run=? ORDER BY seq")
        .all(scope.tenantId,scope.runId) as unknown as Day103Audit[];
      const report=projectDay103Metrics(inventory,rows,audit,now,start,end);
      this.db.exec("COMMIT");opened=false;
      return report;
    }catch{
      if(opened)try{this.db.exec("ROLLBACK");}catch{/* fail closed */}
      return day103Unavailable("snapshot_unavailable");
    }
  }
  /** Trusted fixture inventory entry; no user-facing enqueue or dispatch endpoint. */
  enqueue(mode:Mode,f:Day99FrozenIntent){
    if(mode!=="isolated_lab")return result("queue_not_evaluated");
    if(!validFrozen(f))return result("invalid_intent");
    const s=scopeOf(f),b=binding(f);
    return this.tx(()=>{
      const prior=this.row(s);
      if(prior)return result(prior.binding===b?"exact_enqueue_replay":"intent_conflict");
      const now=this.now();
      this.db.prepare("INSERT INTO d102_queue VALUES(?,?,?,?,'pending',0,0,?,NULL,NULL,NULL,?,'enqueued')")
        .run(...scopeArgs(s),b,now,now);
      this.audit(s,0,"fixture-control",now,"enqueue","enqueued");
      return result("enqueued");
    });
  }
  /** Independent fixture query grant; revision is monotonic even across revoke/regrant. */
  setGrant(mode:Mode,s:Scope,principal:string,expected:number,enabled:boolean):boolean{
    if(mode!=="isolated_lab"||!validScope(s)||!id(principal)||!num(expected)||
      expected>=Number.MAX_SAFE_INTEGER||typeof enabled!=="boolean")return false;
    return this.tx(()=>{
      if(!this.row(s)||(this.grant(s,principal)?.revision??0)!==expected)return false;
      this.db.prepare(`INSERT INTO d102_query_grant VALUES(?,?,?,?,?,?)
        ON CONFLICT(tenant,run,effect,principal) DO UPDATE SET revision=excluded.revision,enabled=excluded.enabled`)
        .run(...scopeArgs(s),principal,expected+1,enabled?1:0);
      this.audit(s,0,principal,this.now(),"grant",enabled?"enabled":"revoked");
      return true;
    });
  }
  claim(mode:Mode,f:Day99FrozenIntent,a:Actor){
    if(mode!=="isolated_lab")return result("queue_not_evaluated");
    if(!validFrozen(f)||!validActor(a))return result("invalid_request");
    const s=scopeOf(f),b=binding(f);
    return this.tx(()=>{
      if(!this.authorized(s,a))return result("permission_denied");
      const row=this.row(s);
      if(!row||row.binding!==b)return result("intent_conflict");
      const now=this.now();
      if(now<row.last_at)return result("clock_regression");
      if(row.state==="manual_review"||row.state==="candidate_recorded")return result("not_eligible");
      if(row.state==="leased" ? now<(row.lease_until??Number.MAX_SAFE_INTEGER) : now<row.next_at)
        return result("not_eligible");
      if(row.attempts>=MAX){
        this.finish(s,row,a.principal,now,"manual_review",now,"budget_exhausted");
        return result("manual_review");
      }
      const epoch=row.epoch+1,until=now+LEASE_MS;
      this.db.prepare(`UPDATE d102_queue SET state='leased',attempts=attempts+1,epoch=?,owner=?,
        grant_revision=?,lease_until=?,last_at=?,last_reason='claimed' WHERE tenant=? AND run=? AND effect=?`)
        .run(epoch,a.principal,a.revision,until,now,...scopeArgs(s));
      this.audit(s,epoch,a.principal,now,"claim","claimed");
      return result("leased",{...s,principal:a.principal,revision:a.revision,epoch,until});
    });
  }
  private finish(s:Scope,row:Row,actor:string,now:number,state:State,next:number,reason:string){
    this.db.prepare(`UPDATE d102_queue SET state=?,next_at=?,owner=NULL,grant_revision=NULL,
      lease_until=NULL,last_at=?,last_reason=? WHERE tenant=? AND run=? AND effect=?`)
      .run(state,next,now,reason,...scopeArgs(s));
    this.audit(s,row.epoch,actor,now,state,reason);
  }
  /** Advisory local pre-query check; cannot fence a remote service across the network. */
  checkLease(mode:Mode,lease:Day102Lease):boolean{
    if(mode!=="isolated_lab"||!validScope(lease)||!validActor(lease)||!num(lease.epoch)||!num(lease.until))return false;
    return this.tx(()=>{
      if(!this.authorized(lease,lease))return false;
      const row=this.row(lease),now=this.now();
      return !!row&&row.state==="leased"&&row.owner===lease.principal&&
        row.grant_revision===lease.revision&&row.epoch===lease.epoch&&row.lease_until===lease.until&&
        now>=row.last_at&&now<lease.until;
    });
  }
  /** Reason is an internal fixture diagnostic, not an authenticated Provider result. */
  complete(mode:Mode,lease:Day102Lease,reason:string){
    if(mode!=="isolated_lab")return result("queue_not_evaluated");
    if(!validScope(lease)||!validActor(lease)||!num(lease.epoch)||!num(lease.until))
      return result("invalid_request");
    return this.tx(()=>{
      if(!this.authorized(lease,lease))return result("permission_denied");
      const row=this.row(lease),now=this.now();
      if(!row||row.state!=="leased"||row.owner!==lease.principal||
        row.grant_revision!==lease.revision||row.epoch!==lease.epoch||
        row.lease_until!==lease.until||now<row.last_at||now>=lease.until)return result("stale_lease");
      const safe=knownReasons.has(reason)?reason:"unclassified_diagnostic";
      let state:State="manual_review",next=now,why=safe;
      if(safe==="fixture_signature_anchor_membership_match_not_authority")state="candidate_recorded";
      else if(retryReasons.has(safe)){
        if(row.attempts>=MAX)why="budget_exhausted";
        else{
          const j=this.jitter();
          if(!num(j)||j>1000)throw Error("invalid_jitter");
          state="retry_wait";next=now+Math.min(30000,2000*2**(row.attempts-1)+j);
        }
      }
      this.finish(lease,row,lease.principal,now,state,next,why);
      return result(state);
    });
  }
}
