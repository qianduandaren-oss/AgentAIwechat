// Day 128: disposable v2 root, no real credentials or existing databases.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { generateKeyPairSync, sign, createHash } from "node:crypto";
import { ROOT_DOMAIN } from "../dist/runtime/external-root-lookup-authority.js";
import { provisionSQLiteRootAdmission, openSQLiteRootAdmission, signRootIngress } from "../dist/runtime/root-ingress.js";
import { canonicalRootStateDigest, openVerifiedRootAdmission, recoveryWitnessFields } from "../dist/runtime/root-recovery-startup.js";

export async function checkNonceRetention() {
  const db=new DatabaseSync(":memory:");
  try {
    const client=generateKeyPairSync("ed25519");
    const root=generateKeyPairSync("ed25519");
    const identity={rootId:"retention-root",rootKeyId:"root-key"};
    const pin={deploymentId:"scope-a",revision:1,policySha256:"a".repeat(64)};
    const signClient=bytes=>sign(null,bytes,client.privateKey).toString("base64");
    let now=1000;
    const cfg={...identity,clock:()=>now,signReceipt:bytes=>sign(null,bytes,root.privateKey).toString("base64")};
    provisionSQLiteRootAdmission(db,{...identity,seeds:[pin],permits:[pin],clients:[
      {clientId:"client",clientKeyId:"key",publicKeyPem:client.publicKey.export({type:"spki",format:"pem"}),scopes:[pin.deploymentId]}
    ]},2);
    assert.throws(()=>openSQLiteRootAdmission(db,cfg),/INGRESS_DB_IDENTITY/);
    assert.throws(()=>canonicalRootStateDigest(db,identity.rootId,identity.rootKeyId),/ROOT_RECOVERY_INTEGRITY_FAILED/);
    const handler=openSQLiteRootAdmission(db,cfg,2);
    const digest=()=>canonicalRootStateDigest(db,identity.rootId,identity.rootKeyId,2);
    const initial=digest();
    const wire=(nonce,issuedAt,expiresAt)=>signRootIngress(
      {...pin,domain:ROOT_DOMAIN,...identity,keyId:identity.rootKeyId,nonce},
      "client","key",issuedAt,expiresAt,signClient);
    const signal=new AbortController().signal;
    const original=wire("b".repeat(64),1000,31000);
    handler.handle(original,signal);
    assert.notEqual(digest(),initial);
    assert.equal(handler.snapshot(pin.deploymentId).nonceCount,1);
    now=35999;
    assert.deepEqual(handler.pruneExpiredNonces(),{removed:0,timeFloor:35999});
    const before=digest();
    now=36000;
    assert.deepEqual(handler.pruneExpiredNonces(),{removed:1,timeFloor:36000});
    assert.notEqual(digest(),before);
    assert.deepEqual(handler.snapshot(pin.deploymentId),{pin,nonceCount:0,auditCount:1,aclRevision:0});
    assert.throws(()=>handler.handle(original,signal),/INGRESS_EXPIRED/);
    assert.throws(()=>handler.handle(wire("b".repeat(64),36000,66000),signal),/INGRESS_REPLAY/);
    now=20000;
    assert.throws(()=>handler.handle(original,signal),/INGRESS_CLOCK_ROLLBACK/);
    assert.throws(()=>handler.pruneExpiredNonces(),/INGRESS_CLOCK_ROLLBACK/);
    now=36000;
    handler.handle(wire("c".repeat(64),36000,66000),signal);
    assert.equal(handler.snapshot(pin.deploymentId).nonceCount,1);
    assert.equal(handler.snapshot(pin.deploymentId).auditCount,2);
    digest();
    console.log("Day 128 nonce retention: v2 version gate, exact grace, historical replay and clock rollback passed.");
  } finally {db.close();}
  await checkPersistentRetention();
}

async function checkPersistentRetention() {
  const dir=mkdtempSync(join(tmpdir(),"agent-day128-"));
  const file=join(dir,"root.sqlite");
  let db;
  try {
    const client=generateKeyPairSync("ed25519"),root=generateKeyPairSync("ed25519");
    const witnessKeys=generateKeyPairSync("ed25519");
    const identity={rootId:"persistent-root",rootKeyId:"root-key"};
    const pin={deploymentId:"scope-a",revision:1,policySha256:"a".repeat(64)};
    const nonce=i=>i.toString(16).padStart(64,"0");
    let now=1000,receiptAttempts=0;
    const cfg={...identity,clock:()=>now,signReceipt:bytes=>{
      receiptAttempts++;return sign(null,bytes,root.privateKey).toString("base64");
    }};
    const wire=(n,issuedAt=now,expiresAt=issuedAt+30000)=>signRootIngress(
      {...pin,domain:ROOT_DOMAIN,...identity,keyId:identity.rootKeyId,nonce:nonce(n)},
      "client","key",issuedAt,expiresAt,bytes=>sign(null,bytes,client.privateKey).toString("base64"));
    const signal=new AbortController().signal;
    db=new DatabaseSync(file);
    provisionSQLiteRootAdmission(db,{...identity,seeds:[pin],permits:[pin],clients:[
      {clientId:"client",clientKeyId:"key",publicKeyPem:client.publicKey.export({type:"spki",format:"pem"}),scopes:[pin.deploymentId]}
    ]},2);
    let handler=openSQLiteRootAdmission(db,cfg,2);
    const digest=()=>canonicalRootStateDigest(db,identity.rootId,identity.rootKeyId,2);
    const floor=()=>db.prepare("SELECT time_floor FROM root_meta").get().time_floor;
    const original=wire(1);
    handler.handle(original,signal);
    handler.handle(wire(2),signal);
    handler.handle(wire(3,1000,61000),signal);
    const before=digest();
    now=36000;
    db.exec("CREATE TRIGGER day128_prune_fault BEFORE DELETE ON root_nonces BEGIN SELECT RAISE(ABORT,'fixture prune fault'); END");
    assert.throws(()=>handler.pruneExpiredNonces(1),/fixture prune fault/);
    db.exec("DROP TRIGGER day128_prune_fault");
    assert.equal(floor(),1000);
    assert.equal(digest(),before);
    assert.equal(receiptAttempts,3);
    for(const batch of [0,1001,1.5])assert.throws(()=>handler.pruneExpiredNonces(batch),/INGRESS_RETENTION_CONFIG/);
    assert.equal(digest(),before);
    assert.deepEqual(handler.pruneExpiredNonces(1),{removed:1,timeFloor:36000});
    assert.equal(db.prepare("SELECT 1 FROM root_nonces WHERE nonce=?").get(nonce(1)),undefined);
    assert.deepEqual(handler.pruneExpiredNonces(1),{removed:1,timeFloor:36000});
    assert.deepEqual(handler.pruneExpiredNonces(),{removed:0,timeFloor:36000});
    assert.deepEqual(handler.snapshot(pin.deploymentId),{pin,nonceCount:1,auditCount:3,aclRevision:0});
    const after=digest();
    assert.notEqual(after,before);
    db.close();db=undefined;
    db=new DatabaseSync(file);
    handler=openSQLiteRootAdmission(db,cfg,2);
    assert.equal(digest(),after);
    assert.equal(floor(),36000);
    now=20000;
    assert.throws(()=>handler.handle(original,signal),/INGRESS_CLOCK_ROLLBACK/);
    assert.throws(()=>handler.pruneExpiredNonces(),/INGRESS_CLOCK_ROLLBACK/);
    assert.equal(digest(),after);
    now=36000;
    assert.throws(()=>handler.handle(wire(1),signal),/INGRESS_REPLAY/);
    const publicKeyPem=witnessKeys.publicKey.export({type:"spki",format:"pem"});
    const spkiSha256=createHash("sha256").update(witnessKeys.publicKey.export({type:"spki",format:"der"})).digest("hex");
    const witness=(sealedDigest,generation)=>({keyId:"witness-key",publicKeyPem,spkiSha256,
      async fetch(req){
        const fields=recoveryWitnessFields(req,"witness-key",generation,sealedDigest,"SEALED",true,now,now+30000);
        return new TextEncoder().encode(JSON.stringify([fields,sign(null,new TextEncoder().encode(JSON.stringify(fields)),witnessKeys.privateKey).toString("base64")]));
      }});
    await assert.rejects(openVerifiedRootAdmission(db,cfg,witness(before,1),1000,2),/ROOT_RECOVERY_STATE_MISMATCH/);
    now=20000;
    await assert.rejects(openVerifiedRootAdmission(db,cfg,witness(after,2),1000,2),/ROOT_RECOVERY_UNCERTAIN/);
    now=36000;
    handler=await openVerifiedRootAdmission(db,cfg,witness(after,2),1000,2);
    assert.equal(receiptAttempts,3);
    handler.handle(wire(4),signal);
    assert.equal(receiptAttempts,4);
    // Fast capacity fixture: seed logically valid expired history, not 9995 real admissions.
    db.exec("BEGIN IMMEDIATE");
    try {
      const insert=db.prepare("INSERT INTO root_admission_audit(client_id,key_id,scope,revision,digest,acl_revision,decision,nonce,expires_at) VALUES(?,?,?,?,?,?,?,?,?)");
      for(let i=5;i<=9999;i++)insert.run("client","key",pin.deploymentId,1,pin.policySha256,0,"MATCH",nonce(i),31000);
      db.exec("COMMIT");
    }catch(e){db.exec("ROLLBACK");throw e;}
    assert.equal(handler.snapshot(pin.deploymentId).auditCount,9999);
    digest();
    handler.handle(wire(10000),signal);
    assert.equal(handler.snapshot(pin.deploymentId).auditCount,10000);
    now=71000;
    assert.deepEqual(handler.pruneExpiredNonces(1000),{removed:3,timeFloor:71000});
    assert.deepEqual(handler.snapshot(pin.deploymentId),{pin,nonceCount:0,auditCount:10000,aclRevision:0});
    const full=digest();
    assert.throws(()=>handler.handle(wire(10001),signal),/INGRESS_CAPACITY/);
    assert.equal(digest(),full);
    assert.equal(receiptAttempts,5);
    console.log("Day 128 persistent retention: prune rollback, bounded batches, reopen, sealed v2 gate and 10000 history cap passed.");
  }finally{
    try{db?.close();}finally{rmSync(dir,{recursive:true,force:true});}
  }
}
