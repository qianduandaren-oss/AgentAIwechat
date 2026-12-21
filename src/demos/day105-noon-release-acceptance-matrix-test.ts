import {strict as assert} from "node:assert";
import {DAY105_BASELINE,DAY105_POLICY,projectDay105Acceptance,type Day105Report,type Day105Input,type Day105Scope} from "../runtime/recovery-writer-release-acceptance-matrix.js";
import {day103Unavailable,type Day103Metrics} from "../runtime/recovery-writer-reconciliation-observability.js";

const scope:Day105Scope={tenantId:"tenant",runId:"run",binding:"frozen-v1",policy:DAY105_POLICY,effectIds:["effect-1"]};
const flags={observationTrusted:false as const,automaticResend:false as const,publishAuthorized:false as const};
const metrics:Day103Metrics={pending:0,leased:0,retryWait:0,manualReview:0,candidateRecorded:1,
  activeBacklog:0,unresolved:0,oldestBacklogAgeMs:null,expiredLeases:0,expiredLeaseRatio:null,
  dueByTime:0,dueBudgetExhausted:0,budgetExhausted:0,windowClaims:1,windowRetries:0,windowManual:0,windowCandidates:1};
const report:Day105Report={blockers:["prior_blocker"],inflightReason:"fixture_inventory_classified_not_authority",
  effects:[{classification:"historical_applied",reason:"fixture_commit_before_install",appliedObserved:true,...flags}],
  candidateOldEffectCountMismatch:false,archiveReason:"fixture_archive_matches_not_authority",
  missingTerminalCandidates:0,unexpectedArchiveCandidates:0,conflictingEffects:0,
  providerReason:"fixture_provider_candidates_match_not_authority",
  providerChecks:[{effectId:"effect-1",reason:"fixture_provider_local_event_match_not_authority",matches:true,signatureVerified:true}],
  queueReason:"fixture_queue_candidates_recorded_not_authority",
  queueChecks:[{effectId:"effect-1",claim:"claimed",completion:"candidate_recorded"}],
  monitoring:{...day103Unavailable("fixture_metrics_not_authority"),metrics},
  alerts:[],lifecycle:{...flags,status:"sample_applied",opened:0,resolved:0}};
const input:Day105Input={scope,report,baseline:DAY105_BASELINE,journal:[{effectId:"effect-1",reason:"fixture_journal_pair_observed"}]};
const project=(i:Day105Input)=>projectDay105Acceptance("isolated_lab",scope,i);
const row=(i:Day105Input,id:string)=>project(i).rows.find(x=>x.id===id)!;
const v=project(input);
assert.equal(v.rows.length,6);
assert.ok(v.rows.every(x=>x.observation==="matched"&&x.regression==="verified_pinned_baseline"&&x.production==="unverified"));
assert.ok(v.blockers.includes("prior_blocker"));
assert.equal(v.publishAuthorized,false);
assert.equal(v.automaticResend,false);
assert.equal(v.action,"hold");
assert.equal(row({...input,baseline:{...DAY105_BASELINE,commit:"wrong"}},"R1").regression,"unverified");
assert.equal(row({...input,journal:undefined},"R2").observation,"unknown");
assert.equal(row({...input,journal:[...input.journal!,...input.journal!]},"R2").observation,"blocked");
assert.equal(row({...input,scope:{...scope,tenantId:"other"}},"R1").observation,"unknown");
assert.equal(row({...input,scope:{...scope,effectIds:["effect-1","effect-1"]}},"R1").observation,"unknown");
assert.equal(row({...input,report:undefined},"R5").observation,"unknown");
assert.equal(row({...input,report:{...report,providerChecks:[]}},"R3").observation,"blocked");
assert.equal(row({...input,report:{...report,providerChecks:[...report.providerChecks,...report.providerChecks]}},"R3").observation,"blocked");
assert.equal(row({...input,report:{...report,queueChecks:[{effectId:"unexpected",claim:"claimed",completion:"candidate_recorded"}]}},"R4").observation,"blocked");
const unavailable={...report,monitoring:day103Unavailable("snapshot_unavailable"),alerts:["metrics_unavailable" as const]};
assert.equal(row({...input,report:unavailable},"R5").observation,"unknown");
assert.equal(row({...input,report:unavailable},"R6").observation,"unknown");
const active:Day105Report={...report,monitoring:{...report.monitoring,metrics:{...metrics,candidateRecorded:0,
  pending:1,activeBacklog:1,unresolved:1,oldestBacklogAgeMs:300000}},alerts:["backlog_age_high"]};
assert.equal(row({...input,report:active},"R5").observation,"blocked");
// Even if a UI attaches an ACK flag, an active alert is not recovered.
const acked={...active,acknowledged:true};
assert.equal(row({...input,report:acked},"R6").observation,"blocked");
const badCounts={...report,monitoring:{...report.monitoring,metrics:{...metrics,candidateRecorded:0}}};
assert.equal(row({...input,report:badCounts},"R5").observation,"blocked");
const prod=projectDay105Acceptance("production_release",new Proxy(scope,{get(){throw Error("scope read");}}),
  new Proxy(input,{get(){throw Error("input read");}}));
assert.equal(prod.reason,"matrix_not_evaluated");
assert.ok(prod.rows.every(x=>x.observation==="unknown"&&x.regression==="unverified"));
assert.equal(prod.publishAuthorized,false);
console.log("Day 105 noon: fixed advisory acceptance matrix retains HOLD (NO_GO)");
