/** Day 103 evening: advisory monitoring of an already evaluated release report. */
import {day103Unavailable,type Day103Metrics} from "./recovery-writer-reconciliation-observability.js";
import type {SQLiteDay102ReconciliationQueueLab} from "./recovery-writer-reconciliation-queue.js";
import type {reviewDay102QueueReleaseBoundary} from "./recovery-writer-reconciliation-queue-release-boundary.js";
import type {Day99FrozenIntent} from "./recovery-writer-historical-evidence-archive-lab.js";

type Prior=Awaited<ReturnType<typeof reviewDay102QueueReleaseBoundary>>;
type Snapshot=ReturnType<SQLiteDay102ReconciliationQueueLab["observe"]>;
export type Day103Alert="metrics_unavailable"|"backlog_age_high"|"lease_expired"|"manual_review_pending"|"retry_budget_exhausted";

/** Fixed teaching thresholds, not a production SLO or alert delivery system. */
export function day103Alerts(m:Day103Metrics|null):Day103Alert[]{
  if(!m)return ["metrics_unavailable"];
  const alerts:Day103Alert[]=[];
  if(m.oldestBacklogAgeMs!==null&&m.oldestBacklogAgeMs>=300000)alerts.push("backlog_age_high");
  if(m.expiredLeases>0)alerts.push("lease_expired");
  if(m.manualReview>0)alerts.push("manual_review_pending");
  if(m.budgetExhausted>0||m.dueBudgetExhausted>0)alerts.push("retry_budget_exhausted");
  return alerts;
}

/** Trusted fixture caller supplies the scope and frozen inventory for this sample.
 * Prior may be older or from a different snapshot: no claim of atomic cross-domain consistency.
 * Does not invoke the worker, Provider, or any release evaluator again.
 */
export function attachDay103Observability(prior:Prior,mode:"isolated_lab"|"production_release",
  queue:SQLiteDay102ReconciliationQueueLab,scope:{tenantId:string;runId:string},
  expected:readonly Day99FrozenIntent[],start:number,end:number){
  let sample:Snapshot=day103Unavailable("metrics_not_evaluated");
  if(mode==="isolated_lab"){
    try{sample=queue.observe(mode,scope,expected,start,end);}
    catch{sample=day103Unavailable("snapshot_unavailable");}
  }
  const alerts=mode==="isolated_lab"?day103Alerts(sample.metrics):[];
  return {...prior,monitoring:sample,alerts,action:"hold" as const,
    blockers:[...new Set([...prior.blockers,"monitoring:"+sample.reason,
      ...alerts.map(a=>"monitoring:"+a),"production_release_not_authorized"])],
    observationTrusted:false as const,publishAuthorized:false as const,automaticResend:false as const};
}
