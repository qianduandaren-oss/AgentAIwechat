import {strict as assert} from "node:assert";
import {DatabaseSync} from "node:sqlite";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {SQLiteDay104AlertLifecycleLab as Lab,type Day104Sample} from "../runtime/recovery-writer-alert-lifecycle.js";
const dir=mkdtempSync(join(tmpdir(),"day104-")),path=join(dir,"alerts.sqlite");
const a=new Lab(path),b=new Lab(path),db=new DatabaseSync(path);
const mode="isolated_lab" as const,scope={tenantId:"t",runId:"run",monitorId:"monitor"};
const sample=(seq:number,alerts:Day104Sample["alerts"],available=true):Day104Sample=>({
  ...scope,binding:"fixture-inventory-v1",policyRevision:1,seq,sampledAt:seq*1000,available,alerts});
const backlog=()=>a.inspect(mode,scope).find(x=>x.code==="backlog_age_high")!;
const count=()=>Number((db.prepare("SELECT count(*) AS n FROM d104_transition").get() as {n:number}).n);
try{
  assert.equal(a.apply(mode,sample(1,["backlog_age_high"])).opened,1);
  assert.equal(b.apply(mode,sample(2,["backlog_age_high"])).opened,0);
  assert.equal(backlog().lastSeen,2000);
  assert.equal(a.apply(mode,sample(2,["backlog_age_high"])).status,"exact_replay");
  assert.equal(a.apply(mode,sample(2,[])).status,"sample_conflict");
  assert.equal(a.apply(mode,sample(1,[])).status,"stale_sample");
  assert.equal(a.apply(mode,{...sample(3,[]),sampledAt:1999}).status,"stale_sample");
  assert.equal(a.apply(mode,{...sample(3,[]),binding:"changed"}).status,"binding_conflict");
  assert.equal(a.apply(mode,{...sample(3,[]),policyRevision:2}).status,"binding_conflict");
  assert.equal(a.apply(mode,sample(3,[],false)).status,"invalid_sample");
  assert.equal(a.apply(mode,sample(3,["metrics_unavailable"])).status,"invalid_sample");
  assert.equal(a.apply(mode,sample(3,["backlog_age_high","backlog_age_high"])).status,"invalid_sample");
  assert.equal(a.apply(mode,sample(3,["metrics_unavailable"],false)).opened,1);
  assert.equal(backlog().state,"open");
  assert.equal(backlog().observation,"unknown");
  assert.equal(backlog().lastSeen,2000);
  assert.equal(b.apply(mode,sample(4,[])).resolved,2);
  assert.equal(backlog().state,"resolved");
  assert.equal(count(),4);
  assert.equal(a.apply(mode,sample(5,["backlog_age_high"])).opened,1);
  assert.equal(backlog().episode,2);
  assert.equal(backlog().acknowledged,0);
  const reopened=new Lab(path);
  try{assert.equal(reopened.apply(mode,sample(5,["backlog_age_high"])).status,"exact_replay");
    assert.equal(reopened.inspect(mode,scope)[0].episode,2);}
  finally{reopened.close();}
  assert.equal(a.inspect(mode,{...scope,tenantId:"other"}).length,0);
  assert.equal(a.apply("production_release",null as unknown as Day104Sample).status,"alerts_not_evaluated");
  db.exec("CREATE TRIGGER d104_fail BEFORE INSERT ON d104_transition BEGIN SELECT RAISE(ABORT,'fixture failure'); END");
  let failed=false;
  try{a.apply(mode,sample(6,[]));}catch{failed=true;}
  assert.equal(failed,true);
  assert.equal(backlog().state,"open");
  assert.equal(count(),5);
  db.exec("DROP TRIGGER d104_fail");
  assert.equal(b.apply(mode,sample(6,[])).resolved,1);
  assert.equal(count(),6);
  assert.equal(a.apply(mode,sample(6,[])).publishAuthorized,false);
  // Day 104 evening: scope grant, episode/revision CAS, durable ACK and rollback.
  a.apply(mode,sample(7,["backlog_age_high"]));
  const actor="operator-A";
  const request=()=>({...scope,code:"backlog_age_high" as const,expectedEpisode:backlog().episode,
    expectedRevision:backlog().revision,grantRevision:1});
  const ackCount=()=>Number((db.prepare("SELECT count(*) AS n FROM d104_ack_audit").get() as {n:number}).n);
  const first=request();
  assert.equal(a.acknowledge(mode,actor,first,7000).status,"permission_denied");
  assert.equal(a.setAckGrant(mode,scope,actor,0,true),true);
  assert.equal(b.acknowledge(mode,actor,{...first,tenantId:"other"},7000).status,"permission_denied");
  assert.equal(a.setAckGrant(mode,scope,actor,0,false),false);
  db.exec("CREATE TRIGGER d104_ack_fail BEFORE INSERT ON d104_ack_audit BEGIN SELECT RAISE(ABORT,'fixture failure'); END");
  let ackFailed=false;
  try{a.acknowledge(mode,actor,first,7000);}catch{ackFailed=true;}
  assert.equal(ackFailed,true);
  assert.equal(backlog().acknowledged,0);
  assert.equal(backlog().revision,first.expectedRevision);
  assert.equal(ackCount(),0);
  db.exec("DROP TRIGGER d104_ack_fail");
  assert.equal(b.acknowledge(mode,actor,first,7000).status,"acknowledged");
  assert.equal(backlog().state,"open");
  assert.equal(backlog().acknowledged,1);
  assert.equal(a.acknowledge(mode,actor,first,7000).status,"stale_incident");
  assert.equal(b.acknowledge(mode,actor,request(),7000).status,"already_acknowledged");
  assert.equal(ackCount(),1);
  const restart=new Lab(path);
  try{assert.equal(restart.inspect(mode,scope).find(x=>x.code==="backlog_age_high")!.acknowledged,1);}
  finally{restart.close();}
  a.apply(mode,sample(8,["metrics_unavailable"],false));
  assert.equal(backlog().acknowledged,1);
  assert.equal(backlog().observation,"unknown");
  a.apply(mode,sample(9,[]));
  b.apply(mode,sample(10,["backlog_age_high"]));
  assert.equal(backlog().acknowledged,0);
  assert.equal(a.acknowledge(mode,actor,first,10000).status,"stale_incident");
  const fresh=request();
  a.apply(mode,sample(11,["backlog_age_high"]));
  assert.equal(a.acknowledge(mode,actor,fresh,11000).status,"stale_incident");
  assert.equal(a.setAckGrant(mode,scope,actor,1,false),true);
  assert.equal(b.setAckGrant(mode,scope,actor,2,true),true);
  assert.equal(a.acknowledge(mode,actor,request(),11000).status,"permission_denied");
  assert.equal(b.acknowledge(mode,actor,{...request(),grantRevision:3},11000).status,"acknowledged");
  assert.equal(ackCount(),2);
  assert.equal(a.acknowledge("production_release",actor,null as unknown as ReturnType<typeof request>,0).status,"alerts_not_evaluated");
  assert.equal(backlog().state,"open");
  console.log("Day 104 alert lifecycle fixture: PASS (NO_GO)");
}finally{db.close();b.close();a.close();rmSync(dir,{recursive:true,force:true});}
