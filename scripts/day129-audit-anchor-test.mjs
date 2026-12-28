// Day 129 noon: disposable v2 root and separate anchor files, synthetic keys.
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {DatabaseSync} from "node:sqlite";
import {generateKeyPairSync,sign} from "node:crypto";
import {ROOT_DOMAIN} from "../dist/runtime/external-root-lookup-authority.js";
import {provisionSQLiteRootAdmission,signRootIngress} from "../dist/runtime/root-ingress.js";
import {canonicalRootAuditCommitments,canonicalRootStateDigest} from "../dist/runtime/root-recovery-startup.js";
import {provisionEpochAnchor,SQLiteEpochAnchor,openAnchoredRootEpoch} from "../dist/runtime/root-audit-anchor.js";

export function checkAuditAnchor(){
  const dir=mkdtempSync(join(tmpdir(),"agent-day129-"));
  let db,anchorDb;
  try{
    db=new DatabaseSync(join(dir,"root.sqlite"));
    const anchorFile=join(dir,"anchor.sqlite");
    anchorDb=new DatabaseSync(anchorFile);
    const client=generateKeyPairSync("ed25519"),root=generateKeyPairSync("ed25519");
    const identity={rootId:"epoch-root",rootKeyId:"root-key"};
    const pin={deploymentId:"scope-a",revision:1,policySha256:"a".repeat(64)};
    let now=1000,receiptAttempts=0;
    const cfg={...identity,clock:()=>now,signReceipt:bytes=>{
      receiptAttempts++;return sign(null,bytes,root.privateKey).toString("base64");
    }};
    provisionSQLiteRootAdmission(db,{...identity,seeds:[pin],permits:[pin],clients:[
      {clientId:"client",clientKeyId:"key",publicKeyPem:client.publicKey.export({type:"spki",format:"pem"}),scopes:[pin.deploymentId]}
    ]},2);
    const snapshot=(n=0)=>canonicalRootAuditCommitments(db,identity.rootId,identity.rootKeyId,n);
    const genesis=snapshot();
    assert.equal(genesis.stateDigest,canonicalRootStateDigest(db,identity.rootId,identity.rootKeyId,2));
    provisionEpochAnchor(anchorDb,identity,genesis);
    const anchor=new SQLiteEpochAnchor(anchorDb);
    const initial=anchor.read();
    assert.equal(initial.phase,"SEALED");
    const first=openAnchoredRootEpoch(db,cfg,anchor);
    const opened=anchor.read();
    assert.equal(opened.phase,"OPEN");
    assert.equal(opened.epoch,1);
    assert.throws(()=>anchor.begin(initial),/ANCHOR_CAS_CONFLICT/);
    assert.throws(()=>openAnchoredRootEpoch(db,cfg,anchor),/ANCHOR_UNCERTAIN/);
    const wire=signRootIngress({...pin,domain:ROOT_DOMAIN,...identity,keyId:identity.rootKeyId,nonce:"b".repeat(64)},
      "client","key",now,now+30000,bytes=>sign(null,bytes,client.privateKey).toString("base64"));
    const signal=new AbortController().signal;
    first.handle(wire,signal);
    const after=snapshot();
    assert.equal(after.auditCount,1);
    assert.equal(after.prefixHead,genesis.auditHead);
    assert.notEqual(after.auditHead,genesis.auditHead);
    const sealed=first.seal();
    assert.equal(sealed.phase,"SEALED");
    assert.equal(sealed.stateDigest,after.stateDigest);
    assert.throws(()=>first.handle(wire,signal),/ANCHOR_SESSION_CLOSED/);
    anchorDb.close();anchorDb=new DatabaseSync(anchorFile);
    const reopened=new SQLiteEpochAnchor(anchorDb);
    assert.deepEqual(reopened.read(),sealed);
    const second=openAnchoredRootEpoch(db,cfg,reopened);
    now=36000;
    assert.equal(second.pruneExpiredNonces().removed,1);
    const pruned=snapshot(1);
    assert.equal(pruned.auditHead,sealed.auditHead);
    assert.notEqual(pruned.stateDigest,sealed.stateDigest);
    assert.equal(second.seal().stateDigest,pruned.stateDigest);
    // Modify a historical row while retaining count; prefix verification must fail.
    const third=openAnchoredRootEpoch(db,cfg,reopened);
    db.prepare("UPDATE root_admission_audit SET digest=? WHERE seq=1").run("c".repeat(64));
    assert.throws(()=>third.seal(),/ANCHOR_PREFIX_MISMATCH/);
    assert.equal(reopened.read().phase,"OPEN");
    assert.throws(()=>third.pruneExpiredNonces(),/ANCHOR_SESSION_CLOSED/);
    assert.throws(()=>openAnchoredRootEpoch(db,cfg,reopened),/ANCHOR_UNCERTAIN/);
    assert.equal(receiptAttempts,1);
    console.log("Day 129 audit anchor: snapshot, prefix, stale CAS, durable OPEN, seal and closed session passed.");
  }finally{
    db?.close();anchorDb?.close();rmSync(dir,{recursive:true,force:true});
  }
}
