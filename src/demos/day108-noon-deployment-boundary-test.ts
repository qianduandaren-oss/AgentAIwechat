import {strict as assert} from "node:assert";
import {DAY105_POLICY,projectDay105Acceptance,type Day105Scope} from "../runtime/recovery-writer-release-acceptance-matrix.js";
import {buildDay106Manifest,prepareDay106Artifacts,type Day106Input} from "../runtime/recovery-writer-evidence-manifest.js";
import {runDay108LabBoundary,type Day108LabInputs,type Day108LabFactory} from "../runtime/recovery-writer-deployment-boundary.js";

const scope:Day105Scope={tenantId:"fixture-tenant",runId:"fixture-run",binding:"fixture-v1",policy:DAY105_POLICY,effectIds:["e1"]};
const sourceCommit="a".repeat(40); // synthetic, not a real execution attestation
const input:Day106Input={scope,acceptance:projectDay105Acceptance("isolated_lab",scope,{scope}),
  local:{sourceCommit,environment:{node:null,npm:null,os:null}}};
const artifacts=prepareDay106Artifacts(input);
const built=buildDay106Manifest("isolated_lab",input,artifacts);
if(built.status!=="built")throw Error("expected manifest");
const known:Day108LabInputs={
 request:{scope,purpose:"portfolio_review",sourceCommit,currentRevision:8},
 anchor:{scope,purpose:"portfolio_review",sourceCommit,revision:8,notBefore:1000,expiresAt:2000,manifestSha256:built.manifestSha256},
 now:1500,bundle:{manifestBytes:built.manifestBytes,artifacts}
};
const env={RECOVERY_DEPLOYMENT_MODE:"isolated_lab",NODE_ENV:"test",LLM_PROVIDER:"mock"};
let calls=0, reads=0;
const factory:Day108LabFactory=(config)=>{
 calls++;
 assert.equal(config.environment,"test");
 assert.equal(config.llm.provider,"mock");
 assert.equal(config.llm.model,"mock-model");
 assert.equal(config.llm.timeoutMs,1000);
 return known;
};
function checkRejected(result:ReturnType<typeof runDay108LabBoundary>,reason:string){
 if(result.status!=="rejected")throw Error("expected rejection");
 assert.equal(result.reason,reason);
 assert.equal(result.publishAuthorized,false);
 assert.equal(result.automaticResend,false);
}
const bomb=new Proxy(env,{get(){reads++;throw Error("fixture read");}});
for(const mode of ["production_release","",undefined,"unknown"]){
 checkRejected(runDay108LabBoundary(mode,bomb,factory),"deployment_mode_rejected");
}
assert.equal(reads,0);
for(const bad of [
 {},{...env,RECOVERY_DEPLOYMENT_MODE:""},{...env,RECOVERY_DEPLOYMENT_MODE:"production_release"},
 {...env,NODE_ENV:"production"},{...env,NODE_ENV:undefined},{...env,LLM_PROVIDER:"openai"},
 {...env,LLM_PROVIDER:undefined}
])checkRejected(runDay108LabBoundary("isolated_lab",bad,factory),"lab_profile_conflict");
for(const bad of [
 {...env,LLM_TIMEOUT_MS:""},{...env,LLM_TIMEOUT_MS:"abc"},{...env,LLM_TIMEOUT_MS:"1e3"},
 {...env,AGENT_MAX_TOKENS:"9007199254740992"},{...env,AGENT_MAX_COST_USD:"0"},
 {...env,AGENT_MAX_COST_USD:"Infinity"},{...env,LLM_MODEL:"not-the-mock-model"}
])checkRejected(runDay108LabBoundary("isolated_lab",bad,factory),"lab_config_invalid");
for(const bad of [{...env,LLM_TIMEOUT_MS:"99"},{...env,AGENT_MAX_STEPS:"13"},
 {...env,AGENT_MAX_TOKENS:"99"}])
 checkRejected(runDay108LabBoundary("isolated_lab",bad,factory),"lab_readiness_rejected");
assert.equal(calls,0);
const guarded=new Proxy({...env,LLM_TIMEOUT_MS:"1000"},{
 get(target,key){if(key==="API_KEY" || key==="OPENAI_API_KEY")throw Error("secret read");return Reflect.get(target,key);}
});
const good=runDay108LabBoundary("isolated_lab",guarded,factory);
assert.equal(calls,1);
assert.equal(good.status,"lab_evaluated");
assert.equal(good.configReady,true);
assert.equal(good.labInputsAvailable,true);
assert.equal(good.publishAuthorized,false);
assert.equal(good.observationTrusted,false);
assert.equal(good.provenanceVerified,false);
const expired=runDay108LabBoundary("isolated_lab",env,()=>({...known,now:2000}));
checkRejected(expired,"lab_evidence_rejected");
if(!("evidenceReason" in expired))throw Error("expected evidence reason");
assert.equal(expired.evidenceReason,"anchor_outside_validity");
const failure=runDay108LabBoundary("isolated_lab",env,()=>{throw Error("SYNTHETIC_SENSITIVE_VALUE");});
checkRejected(failure,"lab_factory_failed");
assert.equal(failure.configReady,true);
assert.equal(failure.labInputsAvailable,false);
assert.equal(JSON.stringify(failure).includes("SYNTHETIC_SENSITIVE_VALUE"),false);
checkRejected(runDay108LabBoundary("isolated_lab",bomb,factory),"lab_config_invalid");
assert.equal(calls,1);
console.log("Day 108 noon: explicit profile, lazy lab inputs, fixed failure codes and production no-read");
