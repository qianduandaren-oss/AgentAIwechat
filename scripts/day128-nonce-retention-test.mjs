// Day 128: disposable v2 root, no real credentials or existing databases.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { generateKeyPairSync, sign } from "node:crypto";
import { ROOT_DOMAIN } from "../dist/runtime/external-root-lookup-authority.js";
import { provisionSQLiteRootAdmission, openSQLiteRootAdmission, signRootIngress } from "../dist/runtime/root-ingress.js";
import { canonicalRootStateDigest } from "../dist/runtime/root-recovery-startup.js";

export function checkNonceRetention() {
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
}
