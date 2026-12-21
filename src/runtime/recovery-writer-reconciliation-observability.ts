/** Day 103: pure local fixture metrics. Never business authority. */
export interface Day103Row {
  effect:string; state:string; attempts:number; epoch:number; next_at:number;
  owner:string|null; grant_revision:number|null; lease_until:number|null;
  last_at:number; last_reason:string; binding:string;
}
export interface Day103Audit {
  seq:number; effect:string; epoch:number; actor:string; at:number; event:string; reason:string;
}
export interface Day103Metrics {
  pending:number; leased:number; retryWait:number; manualReview:number; candidateRecorded:number;
  activeBacklog:number; unresolved:number; oldestBacklogAgeMs:number|null;
  expiredLeases:number; expiredLeaseRatio:number|null; dueByTime:number; dueBudgetExhausted:number;
  budgetExhausted:number; windowClaims:number; windowRetries:number;
  windowManual:number; windowCandidates:number;
}
const n=(x:unknown):x is number=>typeof x==="number"&&Number.isSafeInteger(x)&&x>=0;
const id=(x:unknown):x is string=>typeof x==="string"&&/^[A-Za-z0-9._:-]{1,256}$/.test(x);
const retry=new Set(["signed_unknown","receipt_missing","query_timeout"]);
const manual=new Set(["signature_invalid","receipt_binding_mismatch","head_rollback_suspect","head_fork_suspect",
  "head_continuity_unproven","event_inclusion_unproven","anchor_missing_or_invalid","policy_changed",
  "policy_scope_or_key_denied","provider_local_event_conflict","provider_cross_comparison_unavailable",
  "unclassified_diagnostic","budget_exhausted"]);
const match="fixture_signature_anchor_membership_match_not_authority";
const flags={observationTrusted:false as const,publishAuthorized:false as const,automaticResend:false as const};
export function day103Unavailable(reason:string,missing=0,unexpected=0,invalid=0){
  return {reason,missing,unexpected,invalid,metrics:null as Day103Metrics|null,...flags};
}
/** expected is validated and scoped by the trusted lab caller. No raw identifiers returned. */
export function projectDay103Metrics(expected:ReadonlyMap<string,string>,rows:readonly Day103Row[],
  audit:readonly Day103Audit[],now:number,start:number,end:number){
  if(!n(now)||!n(start)||!n(end)||start>end||end>now)
    return day103Unavailable("invalid_window_or_clock");
  const byId=new Map<string,Day103Row>(),events=new Map<string,Day103Audit[]>();
  let missing=0,unexpected=0,invalid=0,seq=0;
  for(const row of rows){
    if(!expected.has(row.effect)){unexpected++;continue;}
    if(byId.has(row.effect)){invalid++;continue;}
    byId.set(row.effect,row);
  }
  for(const e of audit){
    if(!expected.has(e.effect)||!byId.has(e.effect)){unexpected++;continue;}
    if(!n(e.seq)||e.seq<=seq){invalid++;continue;}
    seq=e.seq;
    const list=events.get(e.effect)??[];list.push(e);events.set(e.effect,list);
  }
  const m:Day103Metrics={pending:0,leased:0,retryWait:0,manualReview:0,candidateRecorded:0,
    activeBacklog:0,unresolved:0,oldestBacklogAgeMs:null,expiredLeases:0,expiredLeaseRatio:null,
    dueByTime:0,dueBudgetExhausted:0,budgetExhausted:0,windowClaims:0,windowRetries:0,
    windowManual:0,windowCandidates:0};
  for(const [effect,binding] of expected){
    const row=byId.get(effect);if(!row){missing++;continue;}
    const es=events.get(effect)??[];
    let state="",epoch=0,last=-1,previous=-1,enqueue=-1,claimAt=-1,why="",owner="";
    let good=row.binding===binding&&n(row.attempts)&&n(row.epoch)&&n(row.next_at)&&n(row.last_at);
    for(const e of es){
      if(!n(e.at)||e.at>now||e.at<previous||!n(e.epoch)||!id(e.actor)){good=false;break;}
      previous=e.at;
      if(e.event==="enqueue"&&state===""&&e.epoch===0&&e.reason==="enqueued"&&e.actor==="fixture-control"){
        state="pending";enqueue=e.at;
      }else if(e.event==="grant"&&state!==""&&e.epoch===0&&(e.reason==="enabled"||e.reason==="revoked")){
        continue;
      }else if(e.event==="claim"&&["pending","leased","retry_wait"].includes(state)&&
        e.epoch===epoch+1&&e.epoch<=3&&e.reason==="claimed"&&
        (state!=="leased"||e.at>=claimAt+30000)&&
        (state!=="retry_wait"||e.at>=last+2000*2**(epoch-1))){
        state="leased";epoch=e.epoch;claimAt=e.at;owner=e.actor;
      }else if(state==="leased"&&e.epoch===epoch&&
        ((e.event==="retry_wait"&&epoch<3&&retry.has(e.reason)&&e.at<claimAt+30000&&e.actor===owner)||
         (e.event==="candidate_recorded"&&e.reason===match&&e.at<claimAt+30000&&e.actor===owner)||
         (e.event==="manual_review"&&manual.has(e.reason)&&
          ((e.at<claimAt+30000&&e.actor===owner&&(!retry.has(e.reason))&&
            (e.reason!=="budget_exhausted"||epoch===3))||
           (e.reason==="budget_exhausted"&&epoch===3&&e.at>=claimAt+30000))))){
        state=e.event;
      }else{good=false;break;}
      last=e.at;why=e.reason;
      if(e.at>=start&&e.at<end){
        if(e.event==="claim")m.windowClaims++;
        if(e.event==="retry_wait")m.windowRetries++;
        if(e.event==="manual_review")m.windowManual++;
        if(e.event==="candidate_recorded")m.windowCandidates++;
      }
    }
    good=good&&enqueue>=0&&state===row.state&&epoch===row.epoch&&epoch===row.attempts&&
      last===row.last_at&&why===row.last_reason;
    if(state==="leased")good=good&&row.owner===owner&&n(row.grant_revision)&&row.grant_revision>0&&
      row.lease_until===claimAt+30000&&n(row.lease_until)&&row.next_at<=claimAt;
    else good=good&&row.owner===null&&row.grant_revision===null&&row.lease_until===null&&
      (state==="retry_wait"?row.next_at>=last+2000*2**(epoch-1)&&row.next_at<=last+2000*2**(epoch-1)+1000:row.next_at===last);
    if(!good){invalid++;continue;}
    if(state==="pending")m.pending++;
    if(state==="leased")m.leased++;
    if(state==="retry_wait")m.retryWait++;
    if(state==="manual_review"){m.manualReview++;if(why==="budget_exhausted")m.budgetExhausted++;}
    if(state==="candidate_recorded")m.candidateRecorded++;
    if(["pending","leased","retry_wait"].includes(state)){
      m.activeBacklog++;
      m.oldestBacklogAgeMs=Math.max(m.oldestBacklogAgeMs??0,now-enqueue);
      const expired=state==="leased"&&row.lease_until!==null&&row.lease_until<=now;
      if(expired)m.expiredLeases++;
      if(expired||(state!=="leased"&&row.next_at<=now)){
        m.dueByTime++;if(epoch>=3)m.dueBudgetExhausted++;
      }
    }
  }
  if(missing||unexpected||invalid)return day103Unavailable("snapshot_incomplete_or_invalid",missing,unexpected,invalid);
  m.unresolved=m.activeBacklog+m.manualReview;
  m.expiredLeaseRatio=m.leased?m.expiredLeases/m.leased:null;
  return {...day103Unavailable("fixture_metrics_not_authority"),metrics:m};
}
