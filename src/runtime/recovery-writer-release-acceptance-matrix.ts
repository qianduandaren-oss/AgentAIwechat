/** Day 105: advisory projection only; no runtime capability, I/O or release authority. */
import {day103Alerts} from "./recovery-writer-reconciliation-observability-release-boundary.js";
import type {attachDay104AlertLifecycle} from "./recovery-writer-alert-lifecycle-release-boundary.js";
export const DAY105_POLICY="week15-v1";
export const DAY105_BASELINE={commit:"b98929bcf36378f0819f9570976832161d718364",run:47081841371} as const;
const requirements=[
  ["R1","Day 99 evening historical evidence archive release diagnostics","authenticated inventory and policy binding"],
  ["R2","Day 100 evening durable journal reconciliation bridge","independent remote journal and anti-rollback anchor"],
  ["R3","Day 101 noon signed Provider receipt and independent anchor","real key trust, identity, inclusion and continuity"],
  ["R4","Day 102 noon durable query-only reconciliation queue","remote read-only query and revocation guarantees"],
  ["R5","Day 103 noon scoped read-only reconciliation metrics","authenticated scope, production monitoring and SLO"],
  ["R6","Day 104 noon durable advisory alert lifecycle","authenticated producer/operator, IAM and reliable notification"]
] as const;
type Id=typeof requirements[number][0];
type State="matched"|"blocked"|"unknown";
type Prior=ReturnType<typeof attachDay104AlertLifecycle>;
export type Day105Report=Pick<Prior,"blockers"|"inflightReason"|"effects"|"candidateOldEffectCountMismatch"|
  "archiveReason"|"missingTerminalCandidates"|"unexpectedArchiveCandidates"|"conflictingEffects"|
  "providerReason"|"providerChecks"|"queueReason"|"queueChecks"|"monitoring"|"alerts"|"lifecycle">;
export interface Day105Scope {tenantId:string;runId:string;binding:string;policy:string;effectIds:readonly string[]}
export interface Day105JournalCheck {effectId:string;reason:string}
export interface Day105Input {
  scope:Day105Scope;
  report?:Day105Report;
  journal?:readonly Day105JournalCheck[];
  baseline?:{commit:string;run:number};
}
const id=(x:unknown):x is string=>typeof x==="string"&&/^[A-Za-z0-9._:-]{1,256}$/.test(x);
const unique=(xs:readonly string[])=>Array.isArray(xs)&&xs.length>0&&xs.every(id)&&new Set(xs).size===xs.length;
const covers=(expected:readonly string[],actual:readonly string[])=>unique(expected)&&unique(actual)&&
  expected.length===actual.length&&actual.every(x=>expected.includes(x));
const same=(a:Day105Scope,b:Day105Scope)=>a.policy===DAY105_POLICY&&b.policy===a.policy&&
  id(a.tenantId)&&id(a.runId)&&id(a.binding)&&a.tenantId===b.tenantId&&a.runId===b.runId&&
  a.binding===b.binding&&covers(a.effectIds,b.effectIds);
const n=(x:unknown):x is number=>typeof x==="number"&&Number.isSafeInteger(x)&&x>=0;
const status=(reason:string,match:string):State=>!reason||/not_evaluated|unavailable|missing|empty|read_failed/.test(reason)?
  "unknown":reason===match?"matched":"blocked";
const flags={action:"hold" as const,publishAuthorized:false as const,automaticResend:false as const,observationTrusted:false as const};
function finish(states:Partial<Record<Id,State>>,prior:readonly string[],reason:string,baseline=false){
  return {...flags,reason,rows:requirements.map(([id,step,productionGap])=>({
    id,observation:states[id]??"unknown",regression:baseline?"verified_pinned_baseline" as const:"unverified" as const,
    regressionEvidence:baseline?{...DAY105_BASELINE,step}:null,production:"unverified" as const,productionGap
  })),blockers:[...new Set([...prior,"acceptance:"+reason,"production_release_not_authorized"])]};
}
/** Scope and journal checks are fixture metadata supplied by a trusted caller, not authentication.
 * The pinned run is a historical regression reference, never proof about current code or runtime.
 * A matched row describes only its narrow fixture observation, not a business terminal state. */
export function projectDay105Acceptance(mode:"isolated_lab"|"production_release",expected:Day105Scope,input?:Day105Input){
  if(mode!=="isolated_lab")return finish({},[],"matrix_not_evaluated");
  let blockers:readonly string[]=[];
  try{
    const r=input?.report;
    blockers=r?.blockers??[];
    const baseline=input?.baseline?.commit===DAY105_BASELINE.commit&&input.baseline.run===DAY105_BASELINE.run;
    if(!input||!same(expected,input.scope))return finish({},blockers,"scope_or_inventory_conflict",baseline);
    if(!r)return finish({},blockers,"report_unavailable",baseline);
    const e=expected.effectIds;
    const s:Partial<Record<Id,State>>={};
    s.R1=status(r.inflightReason,"fixture_inventory_classified_not_authority");
    if(s.R1==="matched"){
      s.R1=status(r.archiveReason,"fixture_archive_matches_not_authority");
      if(s.R1==="matched"&&(r.effects.length!==e.length||r.candidateOldEffectCountMismatch!==false||
        r.missingTerminalCandidates!==0||r.unexpectedArchiveCandidates!==0||r.conflictingEffects!==0))s.R1="blocked";
      else if(s.R1==="matched"&&r.effects.some(x=>x.classification==="invariant_violation"))s.R1="blocked";
      else if(s.R1==="matched"&&r.effects.some(x=>x.classification==="unresolved"))s.R1="unknown";
    }
    // The composed report does not carry Day 100 provenance. Never infer it from candidate counts.
    s.R2=!input.journal?"unknown":!covers(e,input.journal.map(x=>x.effectId))?"blocked":
      input.journal.every(x=>x.reason==="fixture_journal_pair_observed")&&
      r.effects.length===e.length&&r.effects.every(x=>x.classification==="historical_applied")&&s.R1==="matched"?"matched":
      input.journal.some(x=>x.reason==="journal_mapping_conflict")?"blocked":"unknown";
    s.R3=status(r.providerReason,"fixture_provider_candidates_match_not_authority");
    if(s.R3==="matched"&&(!covers(e,r.providerChecks.map(x=>x.effectId))||
      !r.providerChecks.every(x=>x.matches===true&&x.signatureVerified===true)||s.R1!=="matched"))s.R3="blocked";
    s.R4=status(r.queueReason,"fixture_queue_candidates_recorded_not_authority");
    if(s.R4==="matched"&&(!covers(e,r.queueChecks.map(x=>x.effectId))||
      !r.queueChecks.every(x=>x.completion==="candidate_recorded")||s.R3!=="matched"))s.R4="blocked";
    const m=r.monitoring.metrics;
    const metricsValid=m!==null&&r.monitoring.reason==="fixture_metrics_not_authority"&&
      [m.pending,m.leased,m.retryWait,m.manualReview,m.candidateRecorded,m.activeBacklog,m.unresolved].every(n)&&
      m.pending+m.leased+m.retryWait===m.activeBacklog&&m.activeBacklog+m.manualReview===m.unresolved&&
      m.unresolved+m.candidateRecorded===e.length&&r.monitoring.missing===0&&r.monitoring.unexpected===0&&r.monitoring.invalid===0;
    const alerts=metricsValid?day103Alerts(m):[];
    const consistent=metricsValid&&r.alerts.length===alerts.length&&new Set(r.alerts).size===alerts.length&&alerts.every(a=>r.alerts.includes(a));
    s.R5=m===null?"unknown":!consistent?"blocked":m.unresolved>0||alerts.length>0?"blocked":"matched";
    // ACK is deliberately not an input: it cannot establish recovery.
    s.R6=s.R5==="unknown"||r.lifecycle.status==="alerts_not_evaluated"?"unknown":
      !consistent||!["sample_applied","exact_replay"].includes(r.lifecycle.status)||alerts.length>0?"blocked":"matched";
    return finish(s,blockers,"fixture_matrix_not_authority",baseline);
  }catch{return finish({},blockers,"matrix_input_invalid");}
}
