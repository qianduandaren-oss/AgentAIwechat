// Day 130: real signed ingress in the existing opt-in root lab.
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {DatabaseSync} from "node:sqlite";
import {generateKeyPairSync,sign} from "node:crypto";
import {ROOT_DOMAIN} from "../dist/runtime/external-root-lookup-authority.js";
import {provisionSQLiteRootAdmission,signRootIngress,openSQLiteRootAdmission} from "../dist/runtime/root-ingress.js";
import {stageKeyFields} from "../dist/runtime/root-key-lifecycle.js";
import {canonicalRootV3Commitments} from "../dist/runtime/root-recovery-startup.js";
import {provisionEpochAnchor,SQLiteEpochAnchor,openAnchoredRootEpoch} from "../dist/runtime/root-audit-anchor.js";

export function checkKeyLifecycle(){
  const db=new DatabaseSync(":memory:"),anchorDb=new DatabaseSync(":memory:");
  try{
    const root=generateKeyPairSync("ed25519"),old=generateKeyPairSync("ed25519"),next=generateKeyPairSync("ed25519");
    const identity={rootId:"rotation-root",rootKeyId:"root-key"};
    const pin={deploymentId:"scope-a",revision:1,policySha256:"a".repeat(64)};
    const pem=k=>k.publicKey.export({type:"spki",format:"pem"});
    const cfg={...identity,clock:()=>1000,signReceipt:b=>sign(null,b,root.privateKey).toString("base64")};
    const signal=new AbortController().signal;
    const wire=(kid,key,nonce)=>signRootIngress({...pin,domain:ROOT_DOMAIN,...identity,keyId:identity.rootKeyId,nonce},
      "client",kid,1000,31000,b=>sign(null,b,key.privateKey).toString("base64"));
    provisionSQLiteRootAdmission(db,{...identity,seeds:[pin],permits:[pin],clients:[
      {clientId:"client",clientKeyId:"old",publicKeyPem:pem(old),scopes:[pin.deploymentId]}
    ]},3);
    assert.throws(()=>openSQLiteRootAdmission(db,cfg),/INGRESS_DB_IDENTITY/);
    const snap=(a=0,m=0)=>canonicalRootV3Commitments(db,identity.rootId,identity.rootKeyId,a,m);
    provisionEpochAnchor(anchorDb,identity,snap(),3);
    const anchor=new SQLiteEpochAnchor(anchorDb);
    const approval=(revision)=>({actor:"admin",approval:"fixture-approval",operationId:(revision+1).toString(16).padStart(64,"0"),expectedRevision:revision});
    const key={clientId:"client",keyId:"next",pem:pem(next),scopes:[pin.deploymentId]};
    const a=approval(0),proof=sign(null,Buffer.from(JSON.stringify(stageKeyFields(identity,key,a))),next.privateKey).toString("base64");
    const n="b".repeat(64),first=openAnchoredRootEpoch(db,cfg,anchor,3);
    first.handle(wire("old",old,n),signal);
    assert.equal(first.lifecycle.stage(key,a,proof),1);
    const staged=first.seal();
    assert.equal(staged.auditCount,1);
    assert.equal(staged.adminCount,1);
    const probe=openSQLiteRootAdmission(db,cfg,3);
    assert.throws(()=>probe.handle(wire("next",next,"c".repeat(64)),signal),/INGRESS_UNAUTHENTICATED/);
    const second=openAnchoredRootEpoch(db,cfg,anchor,3);
    assert.equal(second.lifecycle.cutover("client","old","next",approval(1)),2);
    const cut=second.seal();
    assert.equal(cut.auditHead,staged.auditHead);
    assert.notEqual(cut.adminHead,staged.adminHead);
    assert.notEqual(cut.stateDigest,staged.stateDigest);
    // Direct handler is only a trusted fixture probe; each real session fails closed.
    assert.throws(()=>probe.handle(wire("old",old,"c".repeat(64)),signal),/INGRESS_UNAUTHENTICATED/);
    assert.throws(()=>probe.handle(wire("next",next,n),signal),/INGRESS_REPLAY/);
    const third=openAnchoredRootEpoch(db,cfg,anchor,3);
    third.handle(wire("next",next,"d".repeat(64)),signal);
    assert.equal(third.lifecycle.revokePermit(pin.deploymentId,pin.revision,pin.policySha256,approval(2)),3);
    const sealed=third.seal();
    assert.equal(sealed.adminCount,3);
    assert.equal(sealed.auditCount,2);
    assert.throws(()=>probe.handle(wire("next",next,"e".repeat(64)),signal),/INGRESS_EVIDENCE_DENIED/);
    assert.equal(snap(1,1).adminPrefixHead,staged.adminHead);
    assert.equal(snap(1,1).prefixHead,staged.auditHead);
    console.log("Day 130 lifecycle: staged, cutover, old key denied, historical nonce, permit revoke, dual prefixes passed.");
  }finally{db.close();anchorDb.close();}
  checkPersistentRotation();
}

 // Evening: only disposable files and keys; raw SQL/probes are fixture-only.
function checkPersistentRotation(){
  for(const mode of ["cutover-fault","revoke-fault","sealed"]){
    const dir=mkdtempSync(join(tmpdir(),"day130-"));
    const rootFile=join(dir,"root.sqlite"),anchorFile=join(dir,"anchor.sqlite");
    let db,anchorDb;
    try{
      db=new DatabaseSync(rootFile); anchorDb=new DatabaseSync(anchorFile);
      const root=generateKeyPairSync("ed25519"),old=generateKeyPairSync("ed25519"),next=generateKeyPairSync("ed25519");
      const identity={rootId:"rotation-root",rootKeyId:"root-key"};
      const pin={deploymentId:"scope-a",revision:1,policySha256:"a".repeat(64)};
      const pem=k=>k.publicKey.export({type:"spki",format:"pem"});
      let receipts=0;
      const cfg={...identity,clock:()=>1000,signReceipt:b=>{receipts++;return sign(null,b,root.privateKey).toString("base64");}};
      const signal=new AbortController().signal;
      const wire=(kid,key,nonce)=>signRootIngress({...pin,domain:ROOT_DOMAIN,...identity,keyId:identity.rootKeyId,nonce},"client",kid,1000,31000,b=>sign(null,b,key.privateKey).toString("base64"));
      const approval=(revision,op=revision+1)=>({actor:"admin",approval:"fixture-approval",operationId:op.toString(16).padStart(64,"0"),expectedRevision:revision});
      const stage=(session,k,a)=>session.lifecycle.stage(k,a,sign(null,Buffer.from(JSON.stringify(stageKeyFields(identity,k,a))),next.privateKey).toString("base64"));
      const key={clientId:"client",keyId:"next",pem:pem(next),scopes:[pin.deploymentId]};
      const snap=(a=0,m=0)=>canonicalRootV3Commitments(db,identity.rootId,identity.rootKeyId,a,m);
      const statuses=()=>db.prepare("SELECT key_id,status FROM root_key_history ORDER BY key_id").all().map(r=>[r.key_id,r.status]);
      const reopen=()=>{db.close();db=undefined;anchorDb.close();anchorDb=undefined;db=new DatabaseSync(rootFile);anchorDb=new DatabaseSync(anchorFile);return new SQLiteEpochAnchor(anchorDb);};
      provisionSQLiteRootAdmission(db,{...identity,seeds:[pin],permits:[pin],clients:[{clientId:"client",clientKeyId:"old",publicKeyPem:pem(old),scopes:[pin.deploymentId]}]},3);
      provisionEpochAnchor(anchorDb,identity,snap(),3);
      let anchor=new SQLiteEpochAnchor(anchorDb);
      const used="b".repeat(64),fresh="c".repeat(64);
      const first=openAnchoredRootEpoch(db,cfg,anchor,3);
      first.handle(wire("old",old,used),signal);
      assert.equal(stage(first,key,approval(0)),1);
      const staged=first.seal();
      if(mode==="cutover-fault"||mode==="revoke-fault"){
        const before=snap();
        const session=openAnchoredRootEpoch(db,cfg,anchor,3);
        db.exec("CREATE TRIGGER day130_fault BEFORE INSERT ON root_admin_audit BEGIN SELECT RAISE(ABORT,'fixture admin audit fault'); END");
        assert.throws(()=>mode==="cutover-fault"?session.lifecycle.cutover("client","old","next",approval(1)):session.lifecycle.revokePermit(pin.deploymentId,pin.revision,pin.policySha256,approval(1)),/fixture admin audit fault/);
        db.exec("DROP TRIGGER day130_fault");
        assert.deepEqual(snap(),before);
        assert.deepEqual(statuses(),[["next","STAGED"],["old","ACTIVE"]]);
        assert.equal(db.prepare("SELECT COUNT(*) AS n FROM root_permits").get().n,1);
        assert.throws(()=>session.seal(),/ANCHOR_SESSION_CLOSED/);
        anchor=reopen();
        assert.deepEqual(snap(),before);
        assert.equal(anchor.read().phase,"OPEN");
        assert.throws(()=>openAnchoredRootEpoch(db,cfg,anchor,3),/ANCHOR_UNCERTAIN/);
        assert.equal(receipts,1);
        continue;
      }
      const second=openAnchoredRootEpoch(db,cfg,anchor,3);
      assert.equal(second.lifecycle.cutover("client","old","next",approval(1)),2);
      const cut=second.seal();
      anchor=reopen();
      assert.deepEqual(anchor.read(),cut);
      assert.deepEqual(statuses(),[["next","ACTIVE"],["old","RETIRED"]]);
      const probe=openSQLiteRootAdmission(db,cfg,3);
      const before=snap();
      const reused={...key,keyId:"old"};
      assert.throws(()=>stage(probe,reused,approval(2)),/ADMIN_KEY_ID_USED/);
      assert.throws(()=>probe.lifecycle.revokeKey("client","old",approval(1)),/ADMIN_STALE_REVISION/);
      assert.throws(()=>probe.lifecycle.revokeKey("client","old",approval(2,2)),/ADMIN_REPLAY/);
      assert.throws(()=>probe.handle(wire("old",old,fresh),signal),/INGRESS_UNAUTHENTICATED/);
      assert.throws(()=>probe.handle(wire("next",next,used),signal),/INGRESS_REPLAY/);
      assert.deepEqual(snap(),before);
      assert.equal(receipts,1);
      const staleDb=new DatabaseSync(":memory:");
      try{
        staleDb.exec("CREATE TABLE root_epoch_anchor(singleton INTEGER PRIMARY KEY CHECK(singleton=1),record TEXT NOT NULL)");
        staleDb.prepare("INSERT INTO root_epoch_anchor VALUES(1,?)").run(JSON.stringify([staged.rootId,staged.rootKeyId,3,staged.epoch,staged.phase,staged.auditCount,staged.auditHead,staged.stateDigest,staged.operationId,staged.adminCount,staged.adminHead]));
        assert.throws(()=>openAnchoredRootEpoch(db,cfg,new SQLiteEpochAnchor(staleDb),3),/ANCHOR_STATE_MISMATCH/);
      }finally{staleDb.close();}
      const third=openAnchoredRootEpoch(db,cfg,anchor,3);
      third.handle(wire("next",next,fresh),signal);
      assert.equal(third.lifecycle.revokePermit(pin.deploymentId,pin.revision,pin.policySha256,approval(2)),3);
      const sealed=third.seal();
      anchor=reopen();
      assert.deepEqual(anchor.read(),sealed);
      const denied=openSQLiteRootAdmission(db,cfg,3);
      const revoked=snap();
      assert.throws(()=>denied.handle(wire("next",next,"d".repeat(64)),signal),/INGRESS_EVIDENCE_DENIED/);
      assert.deepEqual(snap(),revoked);
      assert.equal(receipts,2);
      const fourth=openAnchoredRootEpoch(db,cfg,anchor,3);
      db.prepare("UPDATE root_admin_audit SET actor=? WHERE seq=1").run("other-admin");
      const changed=snap(sealed.auditCount,sealed.adminCount);
      assert.equal(changed.auditHead,sealed.auditHead);
      assert.equal(changed.adminCount,sealed.adminCount);
      assert.notEqual(changed.adminPrefixHead,sealed.adminHead);
      assert.throws(()=>fourth.seal(),/ANCHOR_PREFIX_MISMATCH/);
      assert.throws(()=>fourth.handle(wire("next",next,"e".repeat(64)),signal),/ANCHOR_SESSION_CLOSED/);
      anchor=reopen();
      assert.equal(anchor.read().phase,"OPEN");
      assert.throws(()=>openAnchoredRootEpoch(db,cfg,anchor,3),/ANCHOR_UNCERTAIN/);
    }finally{db?.close();anchorDb?.close();rmSync(dir,{recursive:true,force:true});}
  }
  console.log("Day 130 persistent regression: admin fault rollback, OPEN quarantine, retired key ID, stale revision/op, replay, permit revoke, stale seal and admin prefix passed.");
}
