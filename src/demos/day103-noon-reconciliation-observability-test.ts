import {strict as assert} from "node:assert";
import {DatabaseSync} from "node:sqlite";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {SQLiteDay102ReconciliationQueueLab as Queue} from "../runtime/recovery-writer-reconciliation-queue.js";
import type {Day99FrozenIntent} from "../runtime/recovery-writer-historical-evidence-archive-lab.js";

const dir=mkdtempSync(join(tmpdir(),"day103-")),path=join(dir,"queue.sqlite");
let now=1000,reads=0;
const q=new Queue(path,()=>{reads++;return now;},()=>100),db=new DatabaseSync(path);
const mode="isolated_lab" as const, scope={tenantId:"t",runId:"run"},actor={principal:"reconciler",revision:1};
const make=(effect:string,tenantId="t"):Day99FrozenIntent=>({tenantId,runId:"run",originalActor:"worker",intent:{
  deploymentId:"d",releaseId:"r",attemptId:"a",barrierId:"b",resourceId:"B",providerId:"video",
  commandId:effect,effectId:effect,idempotencyKey:effect,originalFence:41,targetFloor:42,
  commandSha256:"a".repeat(64),barrierCommandSha256:"b".repeat(64)}});
const f=make("retry"),g=make("leased"),h=make("pending"),other=make("hidden","other");
const all=[f,g,h];
const counts=()=>JSON.stringify(db.prepare("SELECT * FROM d102_queue ORDER BY tenant,effect").all())+
  JSON.stringify(db.prepare("SELECT * FROM d102_queue_audit ORDER BY seq").all());
try{
  const empty=q.observe(mode,scope,[],0,now);
  assert.equal(empty.metrics!.activeBacklog,0);
  assert.equal(empty.metrics!.expiredLeaseRatio,null);
  assert.equal(empty.metrics!.oldestBacklogAgeMs,null);
  for(const x of [...all,other]){
    assert.equal(q.enqueue(mode,x).status,"enqueued");
    assert.equal(q.setGrant(mode,{tenantId:x.tenantId,runId:x.runId,effectId:x.intent.effectId},actor.principal,0,true),true);
  }
  assert.equal(q.observe(mode,scope,[f,g,h,make("missing")],0,now).missing,1);
  assert.equal(q.observe(mode,scope,[f,g],0,now).metrics,null);
  assert.equal(q.observe(mode,scope,[f,g,h,other],0,now).reason,"invalid_inventory");
  assert.equal(q.observe(mode,scope,[f,f,g,h],0,now).reason,"invalid_inventory");
  const first=q.claim(mode,f,actor).lease!;
  assert.equal(q.complete(mode,first,"signed_unknown").status,"retry_wait");
  now=3100;
  const second=q.claim(mode,f,actor).lease!;
  assert.equal(q.complete(mode,second,"signed_unknown").status,"retry_wait");
  const l=q.claim(mode,g,actor).lease!;
  now=l.until;
  const before=counts(),clockBefore=reads;
  const m=q.observe(mode,scope,all,1000,now);
  assert.equal(reads,clockBefore+1);
  assert.equal(counts(),before);
  assert.equal(m.metrics!.activeBacklog,3);
  assert.equal(m.metrics!.oldestBacklogAgeMs,now-1000);
  assert.equal(m.metrics!.expiredLeaseRatio,1);
  assert.equal(m.metrics!.windowClaims,3);
  assert.equal(m.metrics!.windowRetries,2);
  assert.equal(m.metrics!.dueByTime,3);
  assert.equal(m.publishAuthorized,false);
  const reopened=new Queue(path,()=>now);
  try{assert.equal(JSON.stringify(reopened.observe(mode,scope,all,1000,now)),JSON.stringify(m));}
  finally{reopened.close();}
  now=1000;
  assert.equal(q.observe(mode,scope,all,0,now).metrics,null);
  now=l.until;
  assert.equal(q.observe(mode,scope,[{...f,originalActor:"wrong"},g,h],0,now).metrics,null);
  db.exec("DELETE FROM d102_queue_audit WHERE effect='pending' AND event='enqueue'");
  assert.equal(q.observe(mode,scope,all,0,now).invalid,1);
  const pre=reads;
  assert.equal(q.observe("production_release",null as unknown as typeof scope,[],0,0).reason,"metrics_not_evaluated");
  assert.equal(reads,pre);
  db.exec("DROP TABLE d102_queue_audit");
  assert.equal(q.observe(mode,scope,all,0,now).reason,"snapshot_unavailable");
  console.log("Day 103 scoped reconciliation metrics fixture: PASS (NO_GO)");
}finally{db.close();q.close();rmSync(dir,{recursive:true,force:true});}
