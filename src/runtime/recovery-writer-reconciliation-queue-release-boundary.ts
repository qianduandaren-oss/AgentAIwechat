/** Day 102 evening: bounded original-query worker + advisory release diagnostics. */
import { SQLiteDay102ReconciliationQueueLab, type Day102Lease } from "./recovery-writer-reconciliation-queue.js";
import { reviewDay101ProviderReceipt, type Day101Input, type Day101Review } from "./recovery-writer-provider-receipt-contract.js";
import { reviewDay101ProviderReleaseBoundary } from "./recovery-writer-provider-receipt-release-boundary.js";
import { day99CanonicalIntent, type Day99FrozenIntent } from "./recovery-writer-historical-evidence-archive-lab.js";
import type { Day99ArchiveSnapshot } from "./recovery-writer-historical-evidence-archive-release-boundary.js";
import type { Day98InflightRow } from "./recovery-writer-inflight-effect-reconciliation.js";
import type { Day95LifecycleReleaseInput } from "./recovery-writer-audit-gateway-lifecycle-release-boundary.js";
import type { Day97BarrierObservation } from "./recovery-writer-remote-revocation-release-boundary.js";
import type { Day96LabObservation } from "./recovery-writer-atomic-authorization-release-boundary.js";

export class Day102QueryTimeout extends Error {}
export interface Day102Work { provider:Day101Input; actor:{principal:string;revision:number} }
type Check={effectId:string;claim:string;diagnostic?:string;completion?:string};
const key=(f:Day99FrozenIntent)=>JSON.stringify([f.tenantId,f.runId,f.originalActor,day99CanonicalIntent(f.intent)]);
const copy=<T>(x:T):T=>JSON.parse(JSON.stringify(x)) as T;
const report=(queueReason:string,queueChecks:Check[]=[])=>({queueReason,queueChecks,
  queueObservationTrusted:false as const,automaticResend:false as const,publishAuthorized:false as const});
type Prior=Awaited<ReturnType<typeof reviewDay101ProviderReleaseBoundary>>;
function finish(prior:Prior,queueReason:string,checks:Check[]=[]){
  return {...prior,...report(queueReason,checks),action:"hold" as const,
    blockers:[...new Set([...prior.blockers,"queue:"+queueReason,
      ...checks.filter(c=>c.completion!=="candidate_recorded").map(c=>"queue:"+(c.completion??c.claim)),
      "queue_remote_query_authority_unverified","queue_snapshot_rollback_unverified","production_release_not_authorized"])]};
}

/** Only the explicit lab inventory can schedule original receipt queries.
 * The queue is already seeded/granted by the fixture control plane.
 * The release boundary consumes the same in-process diagnostics; it never queries twice.
 */
export async function reviewDay102QueueReleaseBoundary(input:Day95LifecycleReleaseInput,
  barrier:Day97BarrierObservation|undefined,rows:readonly Day98InflightRow[]|undefined,
  archive:Day99ArchiveSnapshot|undefined,expected:readonly Day99FrozenIntent[],
  work:readonly Day102Work[],queue:SQLiteDay102ReconciliationQueueLab,atomic?:Day96LabObservation){
  const reviews=new Map<string,Day101Review>();
  if(input?.intent!=="isolated_review")
    return finish(await reviewDay101ProviderReleaseBoundary(input,barrier,undefined,undefined,undefined,atomic,reviews),
      "queue_not_evaluated");
  let frozen:Day99FrozenIntent[], plans:Day102Work[], localRows:readonly Day98InflightRow[]|undefined,
    localArchive:Day99ArchiveSnapshot|undefined;
  try{
    frozen=copy([...expected]);localRows=rows?copy(rows):undefined;localArchive=archive?copy(archive):undefined;
    const byId=new Map<string,Day99FrozenIntent>();
    for(const f of frozen){
      const i=f.intent;
      if(byId.has(i.effectId)||i.deploymentId!==input.scope.deploymentId||i.releaseId!==input.scope.releaseId||
        i.attemptId!==input.scope.attemptId)throw Error("invalid inventory");
      byId.set(i.effectId,f);
    }
    if(!byId.size||work.length!==byId.size)throw Error("coverage");
    const seen=new Set<string>();
    plans=work.map(w=>{
      const p=w.provider, id=p.frozen.intent.effectId,f=byId.get(id);
      if(!f||seen.has(id)||p.mode!=="isolated_lab"||key(f)!==key(p.frozen))throw Error("binding");
      seen.add(id);
      return {actor:{...w.actor},provider:{mode:"isolated_lab",frozen:f,now:p.now,readPolicy:p.readPolicy,query:p.query}};
    });
  }catch{
    return finish(await reviewDay101ProviderReleaseBoundary(input,barrier,rows,archive,undefined,atomic,reviews),
      "queue_inventory_coverage_or_binding_conflict");
  }
  const checks:Check[]=[], claimed:{check:Check;lease:Day102Lease;provider:Day101Input;review:Day101Review}[]=[];
  for(const w of plans){
    const p=w.provider,check:Check={effectId:p.frozen.intent.effectId,claim:"claim_failed"};
    checks.push(check);
    try{
      const c=queue.claim("isolated_lab",p.frozen,w.actor);
      check.claim=c.status;
      if(!c.lease)continue;
      const lease=c.lease;
      let timeout=false, lost=false;
      const v=await reviewDay101ProviderReceipt({...p,query:async req=>{
        if(!queue.checkLease("isolated_lab",lease)){lost=true;throw Error("lease unavailable");}
        try{return await p.query(req);}
        catch(e){if(e instanceof Day102QueryTimeout)timeout=true;throw e;}
      }});
      const review={...v,reason:lost?"queue_lease_lost_before_query":timeout?"query_timeout":v.reason};
      check.diagnostic=review.reason;
      reviews.set(key(p.frozen),review);
      claimed.push({check,lease,provider:p,review});
    }catch{check.diagnostic="queue_worker_failed";}
  }
  // Existing upstream blockers are retained, even when archive is missing or no query was eligible.
  const prior=await reviewDay101ProviderReleaseBoundary(input,barrier,localRows,localArchive,
    plans.map(w=>w.provider),atomic,reviews);
  for(const c of claimed){
    const compared=prior.providerChecks.find(x=>x.effectId===c.check.effectId);
    let reason=c.review.reason;
    if(compared&&!compared.matches)reason=compared.reason;
    // A signature-only match cannot complete a task whose cross-comparison was skipped.
    if(compared?.matches)reason="fixture_signature_anchor_membership_match_not_authority";
    else if(!compared&&reason==="fixture_signature_anchor_membership_match_not_authority")
      reason="provider_cross_comparison_unavailable";
    c.check.diagnostic=reason;
    try{c.check.completion=queue.complete("isolated_lab",c.lease,reason).status;}
    catch{c.check.completion="completion_failed";}
  }
  return finish(prior,checks.every(c=>c.completion==="candidate_recorded")?
    "fixture_queue_candidates_recorded_not_authority":"queue_pending_or_review_required",checks);
}
