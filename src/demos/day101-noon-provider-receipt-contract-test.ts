import { strict as assert } from "node:assert";
import { createHash, createPublicKey, generateKeyPairSync, sign } from "node:crypto";
import { DAY101_DOMAIN, day101EventDigest, encodeDay101Receipt, reviewDay101ProviderReceipt,
  type Day101Input, type Day101Payload, type Day101Policy, type Day101Request } from "../runtime/recovery-writer-provider-receipt-contract.js";
import type { Day99FrozenIntent } from "../runtime/recovery-writer-historical-evidence-archive-lab.js";
const now=Date.UTC(2026,10,30,4);
const makeKey=()=>generateKeyPairSync("ed25519",{
  publicKeyEncoding:{type:"spki",format:"pem"},privateKeyEncoding:{type:"pkcs8",format:"pem"}});
const keys=makeKey(), wrong=makeKey();
const frozen:Day99FrozenIntent={tenantId:"t",runId:"run",originalActor:"worker",intent:{
  deploymentId:"d",releaseId:"r",attemptId:"a",barrierId:"b",resourceId:"B",providerId:"video",
  commandId:"cmd",effectId:"effect",idempotencyKey:"key",originalFence:41,targetFloor:42,
  commandSha256:"a".repeat(64),barrierCommandSha256:"b".repeat(64)}};
const head={journalId:"J",ordinal:12,digest:"c".repeat(64)};
const payload=(q:Day101Request):Day101Payload=>({domain:DAY101_DOMAIN,frozen:q.frozen,keyId:"k1",
  challenge:q.challenge,issuedAt:now,expiresAt:now+30000,receiptId:"receipt-1",
  result:{kind:"applied",commitOrdinal:10},head:{...head}});
const policy:Day101Policy={tenantId:"t",providerId:"video",deploymentId:"d",resourceId:"B",keyId:"k1",
  revision:1,active:true,publicKeyPem:keys.publicKey,
  spkiSha256:createHash("sha256").update(createPublicKey(keys.publicKey).export({type:"spki",format:"der"})).digest("hex"),
  minimum:head,membership:{head,eventDigest:day101EventDigest(payload({frozen,challenge:"unused",requestedAt:now}))}};
const signed=(p:Day101Payload,key=keys.privateKey)=>({payload:p,
  signatureBase64:btoa(String.fromCharCode(...sign(null,encodeDay101Receipt(p),key)))});
const config=(overrides:Partial<Day101Input>={}):Day101Input=>({mode:"isolated_lab",frozen,
  now:()=>now,readPolicy:async()=>policy,query:async q=>signed(payload(q)),...overrides});
async function expect(reason:string,input=config(),signature=true){
  const v=await reviewDay101ProviderReceipt(input);
  assert.equal(v.reason,reason);assert.equal(v.signatureVerified,signature);
  assert.equal(v.observationTrusted,false);assert.equal(v.automaticResend,false);assert.equal(v.publishAuthorized,false);
}
await expect("fixture_signature_anchor_membership_match_not_authority");
await expect("signature_invalid",config({query:async q=>signed(payload(q),wrong.privateKey)}),false);
await expect("signature_invalid",config({query:async q=>{const s=signed(payload(q));return {...s,payload:{...s.payload,receiptId:"tampered"}};}}),false);
await expect("receipt_binding_mismatch",config({query:async q=>signed({...payload(q),challenge:"f".repeat(64)})}),false);
await expect("receipt_binding_mismatch",config({query:async q=>signed({...payload(q),frozen:{...frozen,intent:{...frozen.intent,commandId:"other"}}})}),false);
await expect("receipt_expired_or_time_invalid",config({query:async q=>signed({...payload(q),expiresAt:now})}),false);
await expect("head_rollback_suspect",config({query:async q=>signed({...payload(q),head:{...head,ordinal:11}})}));
await expect("head_fork_suspect",config({query:async q=>signed({...payload(q),head:{...head,digest:"d".repeat(64)}})}));
await expect("head_continuity_unproven",config({query:async q=>signed({...payload(q),head:{...head,ordinal:13}})}));
await expect("journal_identity_mismatch",config({query:async q=>signed({...payload(q),head:{...head,journalId:"other"}})}));
await expect("anchor_missing_or_invalid",config({readPolicy:async()=>({...policy,minimum:null})}));
await expect("event_inclusion_unproven",config({readPolicy:async()=>({...policy,membership:null})}));
await expect("event_inclusion_unproven",config({query:async q=>signed({...payload(q),result:{kind:"applied",commitOrdinal:9}})}));
await expect("signed_unknown",config({query:async q=>signed({...payload(q),result:{kind:"unknown"}})}));
await expect("finality_or_no_late_commit_missing",config({query:async q=>signed({...payload(q),result:{kind:"not_applied",final:true,noLateCommitGuarantee:false}})}));
await expect("signed_final_absence_authority_unproven",config({query:async q=>signed({...payload(q),result:{kind:"not_applied",final:true,noLateCommitGuarantee:true}})}));
await expect("policy_scope_or_key_denied",config({readPolicy:async()=>({...policy,active:false})}),false);
await expect("key_pin_mismatch",config({readPolicy:async()=>({...policy,spkiSha256:"0".repeat(64)})}),false);
let reads=0;
await expect("policy_changed",config({readPolicy:async()=>++reads===1?policy:{...policy,active:false,revision:2}}));
const never=new Proxy({mode:"production_release"} as Day101Input,{get(target,k){if(k==="mode")return target.mode;throw Error("production dependency read");}});
await expect("provider_receipt_not_evaluated",never,false);
console.log("Day 101 signed provider receipt fixture: PASS (NO_GO)");
