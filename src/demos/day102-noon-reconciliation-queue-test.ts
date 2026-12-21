import {strict as assert} from "node:assert";
import {DatabaseSync} from "node:sqlite";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {SQLiteDay102ReconciliationQueueLab as Queue} from "../runtime/recovery-writer-reconciliation-queue.js";
import type {Day99FrozenIntent} from "../runtime/recovery-writer-historical-evidence-archive-lab.js";

const dir=mkdtempSync(join(tmpdir(),"day102-")),path=join(dir,"queue.sqlite");
let now=1000;
const mode="isolated_lab" as const, actor={principal:"reconciler",revision:1};
const frozen:Day99FrozenIntent={tenantId:"t",runId:"run",originalActor:"worker",intent:{
  deploymentId:"d",releaseId:"r",attemptId:"a",barrierId:"b",resourceId:"B",providerId:"video",
  commandId:"cmd",effectId:"effect",idempotencyKey:"key",originalFence:41,targetFloor:42,
  commandSha256:"a".repeat(64),barrierCommandSha256:"b".repeat(64)}};
const scope={tenantId:"t",runId:"run",effectId:"effect"};
const a=new Queue(path,()=>now,()=>100),b=new Queue(path,()=>now,()=>100),db=new DatabaseSync(path);
const read=(effect="effect")=>db.prepare("SELECT state,attempts,epoch,next_at,last_reason FROM d102_queue WHERE effect=?")
  .get(effect) as {state:string;attempts:number;epoch:number;next_at:number;last_reason:string};
try{
  assert.equal(a.enqueue("production_release",null as unknown as Day99FrozenIntent).status,"queue_not_evaluated");
  assert.equal(a.enqueue(mode,frozen).status,"enqueued");
  assert.equal(b.enqueue(mode,frozen).status,"exact_enqueue_replay");
  assert.equal(b.enqueue(mode,{...frozen,intent:{...frozen.intent,commandId:"changed"}}).status,"intent_conflict");
  assert.equal(a.claim(mode,frozen,actor).status,"permission_denied");
  assert.equal(a.setGrant(mode,scope,actor.principal,0,true),true);
  assert.equal(b.claim(mode,{...frozen,tenantId:"other"},actor).status,"permission_denied");
  const first=a.claim(mode,frozen,actor).lease!;
  assert.equal(first.epoch,1);
  assert.equal(b.claim(mode,frozen,actor).status,"not_eligible");
  assert.equal(a.complete(mode,first,"signed_unknown").status,"retry_wait");
  assert.equal(read().next_at,3100);
  assert.equal(b.enqueue(mode,frozen).status,"exact_enqueue_replay");
  assert.equal(b.claim(mode,frozen,actor).status,"not_eligible");
  now=3100;
  const reopened=new Queue(path,()=>now,()=>100);
  try{
    const second=reopened.claim(mode,frozen,actor).lease!;
    assert.equal(second.epoch,2);
    now=second.until;
    assert.equal(a.complete(mode,second,"query_timeout").status,"stale_lease");
    const third=b.claim(mode,frozen,actor).lease!;
    assert.equal(third.epoch,3);
    assert.equal(a.complete(mode,second,"fixture_signature_anchor_membership_match_not_authority").status,"stale_lease");
    assert.equal(read().attempts,3);
    now=third.until;
    assert.equal(reopened.claim(mode,frozen,actor).status,"manual_review");
    assert.equal(read().last_reason,"budget_exhausted");
    assert.equal(b.enqueue(mode,frozen).status,"exact_enqueue_replay");
    assert.equal(a.claim(mode,frozen,actor).status,"not_eligible");
  }finally{reopened.close();}
  function setup(effect:string){
    const f={...frozen,intent:{...frozen.intent,effectId:effect,commandId:effect,idempotencyKey:effect}};
    const s={...scope,effectId:effect};
    assert.equal(a.enqueue(mode,f).status,"enqueued");
    assert.equal(a.setGrant(mode,s,actor.principal,0,true),true);
    return {f,s};
  }
  const x=setup("candidate");
  db.exec("CREATE TRIGGER d102_fail BEFORE INSERT ON d102_queue_audit WHEN NEW.event='claim' BEGIN SELECT RAISE(ABORT,'fixture fault'); END");
  assert.throws(()=>a.claim(mode,x.f,actor),/fixture fault/);
  assert.equal(read("candidate").state,"pending");assert.equal(read("candidate").attempts,0);
  db.exec("DROP TRIGGER d102_fail");
  const lease=a.claim(mode,x.f,actor).lease!;
  assert.equal(a.setGrant(mode,x.s,actor.principal,1,false),true);
  assert.equal(b.complete(mode,lease,"signed_unknown").status,"permission_denied");
  assert.equal(a.setGrant(mode,x.s,actor.principal,1,true),false);
  assert.equal(a.setGrant(mode,x.s,actor.principal,2,true),true);
  assert.equal(a.complete(mode,{...lease,revision:3},"signed_unknown").status,"stale_lease");
  now=lease.until;
  const current=b.claim(mode,x.f,{...actor,revision:3}).lease!;
  db.exec("CREATE TRIGGER d102_fail BEFORE INSERT ON d102_queue_audit WHEN NEW.event='candidate_recorded' BEGIN SELECT RAISE(ABORT,'fixture fault'); END");
  assert.throws(()=>a.complete(mode,current,"fixture_signature_anchor_membership_match_not_authority"),/fixture fault/);
  assert.equal(read("candidate").state,"leased");
  db.exec("DROP TRIGGER d102_fail");
  const saved=a.complete(mode,current,"fixture_signature_anchor_membership_match_not_authority");
  assert.equal(saved.status,"candidate_recorded");assert.equal(saved.automaticResend,false);
  assert.equal(saved.observationTrusted,false);assert.equal(saved.publishAuthorized,false);
  assert.equal(b.claim(mode,x.f,{...actor,revision:3}).status,"not_eligible");
  const y=setup("conflict");
  assert.equal(a.complete(mode,b.claim(mode,y.f,actor).lease!,"head_rollback_suspect").status,"manual_review");
  const z=setup("unknown");
  assert.equal(a.complete(mode,b.claim(mode,z.f,actor).lease!,"arbitrary untrusted string").status,"manual_review");
  assert.equal(read("unknown").last_reason,"unclassified_diagnostic");
  assert.equal(a.complete("production_release",null as unknown as typeof current,"ignored").status,"queue_not_evaluated");
  console.log("Day 102 durable query-only queue fixture: PASS (NO_GO)");
}finally{db.close();b.close();a.close();rmSync(dir,{recursive:true,force:true});}
