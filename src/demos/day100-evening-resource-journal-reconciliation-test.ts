import { strict as assert } from "node:assert";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SQLiteDay97ControllerLab, SQLiteDay97ResourceLab, type Day97OldWrite } from "../runtime/recovery-writer-remote-revocation-barrier-lab.js";
import { day96LabSha256 as hash } from "../runtime/recovery-writer-atomic-authorization-fence-lab.js";
import { observeDay100Journal } from "../runtime/recovery-writer-resource-journal-reconciliation.js";
import { classifyDay98InflightEffect } from "../runtime/recovery-writer-inflight-effect-reconciliation.js";
import type { Day99FrozenIntent } from "../runtime/recovery-writer-historical-evidence-archive-lab.js";

const dir=mkdtempSync(join(tmpdir(),"day100-journal-bridge-"));
const rp=join(dir,"resource.sqlite");
const controller=new SQLiteDay97ControllerLab(join(dir,"controller.sqlite"));
let resource=new SQLiteDay97ResourceLab(rp);
const raw=new DatabaseSync(rp);
try {
  const q:Day97OldWrite={deploymentId:"d",resourceId:"B",requestId:"req",principal:"worker",fence:41,command:"video"};
  assert.equal(resource.seed(q,7).status,"seeded");
  controller.begin({intent:"isolated_lab",deploymentId:"d",releaseId:"r",attemptId:"a",barrierId:"b",
    policyEpoch:8,policySha256:hash("p"),targets:[{resourceId:"B",floor:42}]},null);
  const c=controller.pending("d","b")[0];
  const frozen:Day99FrozenIntent={tenantId:"t",runId:"run",originalActor:q.principal,intent:{
    deploymentId:c.deploymentId,resourceId:c.resourceId,releaseId:c.releaseId,attemptId:c.attemptId,
    barrierId:c.barrierId,providerId:"fixture-video",commandId:q.requestId,effectId:"effect",idempotencyKey:"key",
    originalFence:q.fence,commandSha256:hash(q.command),targetFloor:c.floor,barrierCommandSha256:c.commandSha256}};
  const observe=()=>observeDay100Journal("isolated_lab",resource,frozen,q,c);
  const classify=(v:ReturnType<typeof observe>)=>{
    assert.ok(v.row);assert.equal(v.observationTrusted,false);assert.equal(v.automaticResend,false);
    assert.equal(v.publishAuthorized,false);
    return classifyDay98InflightEffect(v.row.intent,v.row.install,v.row.observations);
  };
  assert.equal(classify(observe()).classification,"unresolved");
  resource.write(q,"isolated_lab");
  const partial=classify(observe());
  assert.equal(partial.classification,"unresolved");assert.equal(partial.appliedObserved,true);
  resource.install(c,"isolated_lab");
  const both=observe();
  assert.equal(both.reason,"fixture_journal_pair_observed");
  assert.equal(both.row!.install!.installOrdinal,2);
  const o=both.row!.observations[0];assert.ok(o.kind==="applied");assert.equal(o.commitOrdinal,1);
  assert.equal(classify(both).classification,"historical_applied");
  assert.equal(observeDay100Journal("isolated_lab",resource,frozen,{...q,command:"wrong"},c).reason,"journal_mapping_conflict");
  assert.equal(observeDay100Journal("isolated_lab",resource,{...frozen,originalActor:"other"},q,c).reason,"journal_mapping_conflict");
  assert.equal(observeDay100Journal("isolated_lab",resource,frozen,q,{...c,attemptId:"other"}).reason,"journal_mapping_conflict");
  const never=new Proxy(resource,{get(){throw Error("production resource read");}});
  assert.equal(observeDay100Journal("production_release",never,frozen,q,c).reason,"journal_not_evaluated");
  resource.close();resource=new SQLiteDay97ResourceLab(rp);
  assert.deepEqual(observe(),both);
  raw.prepare("UPDATE d100_journal_head SET last_ordinal=3 WHERE deployment=? AND resource=?").run("d","B");
  const missing=classify(observe());assert.equal(missing.classification,"unresolved");
  assert.equal(resource.effectCount("d","B"),1);
  console.log("Day 100 journal reconciliation fixture: PASS (NO_GO)");
} finally {raw.close();resource.close();controller.close();rmSync(dir,{recursive:true,force:true});}
