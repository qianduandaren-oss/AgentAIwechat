import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { day96LabSha256 as hash } from "../runtime/recovery-writer-atomic-authorization-fence-lab.js";
import { SQLiteDay97ControllerLab, SQLiteDay97ResourceLab,
  type Day97BarrierPlan, type Day97OldWrite } from "../runtime/recovery-writer-remote-revocation-barrier-lab.js";

const dir=mkdtempSync(join(tmpdir(),"day100-journal-"));
const cp=join(dir,"controller.sqlite"), rp=join(dir,"resource.sqlite");
const c=new SQLiteDay97ControllerLab(cp);
const a=new SQLiteDay97ResourceLab(rp);
let b=new SQLiteDay97ResourceLab(rp);
const raw=new DatabaseSync(rp);
const d="staging:day100", barrier="b1";
const old=(resourceId:string):Day97OldWrite=>({deploymentId:d,resourceId,requestId:"old",principal:"worker",fence:41,command:"dummy"});
const plan:Day97BarrierPlan={intent:"isolated_lab",deploymentId:d,releaseId:"rel",attemptId:"a1",
  barrierId:barrier,policyEpoch:8,policySha256:hash("p8"),targets:[{resourceId:"A",floor:42},{resourceId:"B",floor:42}]};
try {
  assert.equal(a.seed(old("A"),7).status,"seeded");
  assert.equal(a.seed(old("B"),7).status,"seeded");
  assert.equal(c.begin(plan,null).status,"revocation_pending");
  const [ca,cb]=c.pending(d,barrier);
  // Roll back a domain mutation even if journal append succeeds before head update fails.
  raw.exec("CREATE TRIGGER d100_fail BEFORE UPDATE ON d100_journal_head BEGIN SELECT RAISE(ABORT,'journal fixture failure'); END;");
  assert.throws(()=>a.write(old("B"),"isolated_lab"),/journal fixture failure/);
  assert.equal(b.effectCount(d,"B"),0);
  assert.equal(b.effectEvent(old("B")),null);
  assert.throws(()=>a.install(ca,"isolated_lab"),/journal fixture failure/);
  assert.equal(b.head(d,"A")!.floor,41);
  assert.equal(b.installEvent(ca),null);
  raw.exec("DROP TRIGGER d100_fail");
  assert.equal(a.write(old("B"),"isolated_lab").status,"effect_committed_fixture");
  const effect=b.effectEvent(old("B"))!;
  assert.equal(effect.ordinal,1);
  assert.equal(b.install(cb,"isolated_lab").status,"installed_fixture");
  const install=a.installEvent(cb)!;
  assert.equal(install.ordinal,2);
  assert.equal(install.journalId,effect.journalId);
  assert.equal(a.write(old("B"),"isolated_lab").status,"exact_effect_replay");
  assert.equal(a.install(cb,"isolated_lab").status,"exact_install_replay");
  assert.deepEqual(a.effectEvent(old("B")),effect);
  assert.deepEqual(b.installEvent(cb),install);
  assert.equal(a.effectEvent({...old("B"),command:"wrong"}),null);
  assert.equal(a.installEvent({...cb,floor:43}),null);
  assert.equal(a.install(ca,"isolated_lab").status,"installed_fixture");
  assert.equal(b.write(old("A"),"isolated_lab").status,"stale_fence");
  assert.equal(b.effectEvent(old("A")),null);
  assert.equal(a.installEvent(ca)!.ordinal,1);
  assert.notEqual(a.installEvent(ca)!.journalId,effect.journalId);
  assert.equal(b.write(old("B"),"production_release").publishAuthorized,false);
  b.close(); b=new SQLiteDay97ResourceLab(rp);
  assert.deepEqual(b.effectEvent(old("B")),effect);
  assert.deepEqual(b.installEvent(cb),install);
  const next={...plan,attemptId:"a2",barrierId:"b2",policyEpoch:9,policySha256:hash("p9"),
    targets:[{resourceId:"A",floor:43},{resourceId:"B",floor:43}]};
  assert.equal(c.begin(next,barrier).status,"revocation_pending");
  const [,nextB]=c.pending(d,"b2");
  assert.equal(b.install(nextB,"isolated_lab").status,"installed_fixture");
  assert.equal(a.installEvent(nextB)!.ordinal,3);
  assert.equal(a.installEvent(nextB)!.journalId,effect.journalId);
  // Simulate a pre-journal resource: existing domain rows, no ordering evidence.
  raw.prepare("DELETE FROM d100_journal_event WHERE deployment=? AND resource=?").run(d,"A");
  raw.prepare("DELETE FROM d100_journal_head WHERE deployment=? AND resource=?").run(d,"A");
  b.close(); b=new SQLiteDay97ResourceLab(rp);
  assert.equal(b.installEvent(ca),null);
  assert.equal(b.install(ca,"isolated_lab").status,"exact_install_replay");
  assert.equal(b.installEvent(ca),null);
  const [nextA]=c.pending(d,"b2");
  assert.throws(()=>b.install(nextA,"isolated_lab"),/journal_unavailable_or_inconsistent/);
  assert.equal(a.head(d,"A")!.floor,42);
  assert.equal(a.installEvent(nextA),null);
  // An inconsistent existing stream cannot supply order.
  raw.prepare("UPDATE d100_journal_head SET last_ordinal=4 WHERE deployment=? AND resource=?").run(d,"B");
  assert.equal(a.effectEvent(old("B")),null);
  assert.equal(a.installEvent(cb),null);
  console.log("Day 100 durable resource journal fixture: PASS (NO_GO)");
} finally { raw.close(); a.close(); b.close(); c.close(); rmSync(dir,{recursive:true,force:true}); }
