/** Day 104 evening: consume an existing advisory report, not a Worker or Provider. */
import {day103Alerts,type attachDay103Observability} from "./recovery-writer-reconciliation-observability-release-boundary.js";
import type {Day104Sample,SQLiteDay104AlertLifecycleLab} from "./recovery-writer-alert-lifecycle.js";

type Prior=ReturnType<typeof attachDay103Observability>;
type Mode="isolated_lab"|"production_release";
type Meta=Omit<Day104Sample,"available"|"alerts">;
const advisory=(status:string)=>({status,opened:0,resolved:0,publishAuthorized:false as const,
  observationTrusted:false as const,automaticResend:false as const});

/** The caller must bind scope, policy and sample sequence to its actual monitored snapshot.
 * No authenticated producer, report signature or cross-snapshot transaction is provided. */
export function attachDay104AlertLifecycle(prior:Prior,mode:Mode,store:SQLiteDay104AlertLifecycleLab,meta:Meta){
  let lifecycle=advisory("alerts_not_evaluated");
  if(mode==="isolated_lab"){
    if(prior.monitoring.reason==="metrics_not_evaluated")lifecycle=advisory("invalid_monitoring_report");
    else{
      const metrics=prior.monitoring.metrics;
      try{lifecycle=store.apply(mode,{...meta,available:metrics!==null,alerts:day103Alerts(metrics)});}
      catch{lifecycle=advisory("alert_store_unavailable");}
    }
  }
  return {...prior,lifecycle,action:"hold" as const,
    blockers:[...new Set([...prior.blockers,"incident:"+lifecycle.status,"production_release_not_authorized"])],
    publishAuthorized:false as const,observationTrusted:false as const,automaticResend:false as const};
}
