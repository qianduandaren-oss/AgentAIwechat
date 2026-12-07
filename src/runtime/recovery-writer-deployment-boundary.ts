import {loadRuntimeConfig,type RuntimeConfig} from "../config/runtime-config.js";
import {validateRuntimeReadiness} from "./readiness.js";
import {verifyDay107Evidence,type Day107Request,type Day107Anchor,type Day107Bundle} from "./recovery-writer-evidence-provenance.js";

export interface Day108LabInputs {
  request: Day107Request;
  anchor: Day107Anchor;
  now: number;
  bundle: Day107Bundle;
}
export type Day108LabFactory = (config: RuntimeConfig) => Day108LabInputs;
const flags = {action:"hold" as const,publishAuthorized:false as const,
  automaticResend:false as const,observationTrusted:false as const,provenanceVerified:false as const};
const reject = (reason:string, configReady=false, labInputsAvailable=false) => ({
  ...flags,status:"rejected" as const,reason,configReady,labInputsAvailable
});
const integerKeys = ["LLM_TIMEOUT_MS","LLM_MAX_RETRIES","AGENT_MAX_STEPS",
  "AGENT_MAX_MODEL_CALLS","AGENT_MAX_TOKENS"] as const;

// The mode and factory are supplied by the trusted lab launcher, not an HTTP request.
// This is a synchronous composition seam, not an OS sandbox or a production service.
export function runDay108LabBoundary(mode:unknown, env:NodeJS.ProcessEnv, factory:Day108LabFactory) {
  if(mode!=="isolated_lab")return reject("deployment_mode_rejected");
  let config:RuntimeConfig;
  try {
    if(env.RECOVERY_DEPLOYMENT_MODE!=="isolated_lab" ||
       env.NODE_ENV!=="test" || env.LLM_PROVIDER!=="mock")
      return reject("lab_profile_conflict");
    // Do not forward process.env or credentials. Validate supplied numeric values before
    // generic parsing, which otherwise defaults blank strings and accepts coercion.
    const safe:NodeJS.ProcessEnv={NODE_ENV:"test",LLM_PROVIDER:"mock",LLM_MODEL:"mock-model"};
    const model=env.LLM_MODEL;
    if(model!==undefined && model!=="mock-model")return reject("lab_config_invalid");
    for(const key of integerKeys){
      const raw=env[key];
      if(raw===undefined)continue;
      if(typeof raw!=="string" || !/^[0-9]+$/.test(raw) ||
         !Number.isSafeInteger(Number(raw)) || Number(raw)<=0)
        return reject("lab_config_invalid");
      safe[key]=raw;
    }
    const cost=env.AGENT_MAX_COST_USD;
    if(cost!==undefined){
      if(typeof cost!=="string" || !/^[0-9]+(?:\.[0-9]+)?$/.test(cost) ||
         !Number.isFinite(Number(cost)) || Number(cost)<=0)
        return reject("lab_config_invalid");
      safe.AGENT_MAX_COST_USD=cost;
    }
    config=loadRuntimeConfig(safe);
    if(!validateRuntimeReadiness(config).ready)return reject("lab_readiness_rejected");
  }catch{return reject("lab_config_invalid");}
  let inputs:Day108LabInputs;
  try {inputs=factory(config);}
  catch{return reject("lab_factory_failed",true);}
  try {
    const evidence=verifyDay107Evidence("isolated_lab",inputs.request,inputs.anchor,inputs.now,inputs.bundle);
    if(evidence.status==="rejected")
      return {...reject("lab_evidence_rejected",true,true),evidenceStatus:evidence.status,evidenceReason:evidence.reason};
    return {...flags,status:"lab_evaluated" as const,configReady:true,labInputsAvailable:true,
      evidenceStatus:evidence.status,revision:evidence.revision};
  }catch{return reject("lab_inputs_invalid",true);}
}
