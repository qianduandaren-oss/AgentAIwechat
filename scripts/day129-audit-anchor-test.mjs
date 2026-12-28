// Day 129 noon: disposable v2 root and separate anchor files, synthetic keys.
import assert from "node:assert/strict";
import {mkdtempSync,rmSync,copyFileSync,existsSync} from "node:fs";
import {spawnSync} from "node:child_process";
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
  checkUnsealedCrashRegression();
}

/** Day 129 evening: process death at durable boundaries, uncertain CAS and rollback control. */
function checkUnsealedCrashRegression(){
  const dir=mkdtempSync(join(tmpdir(),"agent-day129-evening-"));
  let db,anchorDb,peerDb;
  try {
    const rootFile=join(dir,"root.sqlite"),anchorFile=join(dir,"anchor.sqlite");
    const identity={rootId:"epoch-crash-root",rootKeyId:"root-key"};
    const pin={deploymentId:"scope-a",revision:1,policySha256:"a".repeat(64)};
    const client=generateKeyPairSync("ed25519"),root=generateKeyPairSync("ed25519");
    let receipts=0;
    const cfg={...identity,clock:()=>1000,signReceipt:bytes=>{
      receipts++;return sign(null,bytes,root.privateKey).toString("base64");
    }};
    const wire=signRootIngress({...pin,domain:ROOT_DOMAIN,...identity,keyId:identity.rootKeyId,nonce:"d".repeat(64)},
      "client","key",1000,31000,bytes=>sign(null,bytes,client.privateKey).toString("base64"));
    const signal=new AbortController().signal;
    const snapshot=()=>canonicalRootAuditCommitments(db,identity.rootId,identity.rootKeyId,0);
    const reopen=()=>{
      db=new DatabaseSync(rootFile);anchorDb=new DatabaseSync(anchorFile);
      return new SQLiteEpochAnchor(anchorDb);
    };
    const close=()=>{db?.close();db=undefined;anchorDb?.close();anchorDb=undefined;};
    let anchor=reopen();
    provisionSQLiteRootAdmission(db,{...identity,seeds:[pin],permits:[pin],clients:[
      {clientId:"client",clientKeyId:"key",publicKeyPem:client.publicKey.export({type:"spki",format:"pem"}),scopes:[pin.deploymentId]}
    ]},2);
    const genesis=snapshot();
    provisionEpochAnchor(anchorDb,identity,genesis);
    const initial=anchor.read();
    close();
    const assertClosedFiles=()=>{
      for(const file of [rootFile,anchorFile])
        for(const suffix of ["-wal","-journal","-shm"])
          assert.equal(existsSync(file+suffix),false);
    };
    assertClosedFiles();
    copyFileSync(rootFile,rootFile+".old");copyFileSync(anchorFile,anchorFile+".old");
    const restoreBoth=()=>{close();assertClosedFiles();copyFileSync(rootFile+".old",rootFile);
      copyFileSync(anchorFile+".old",anchorFile);anchor=reopen();};
    // The child opens an epoch, optionally commits a signed admission, optionally seals,
    // then is killed without closing either connection. Its receipt key is ephemeral;
    // the parent inspects durable state, not the child's receipt signature.
    const childSource=`
      import {DatabaseSync} from "node:sqlite";
      import {generateKeyPairSync,sign} from "node:crypto";
      import {SQLiteEpochAnchor,openAnchoredRootEpoch} from ${JSON.stringify(new URL("../dist/runtime/root-audit-anchor.js",import.meta.url).href)};
      const [rootFile,anchorFile,mode,encoded]=process.argv.slice(1);
      const db=new DatabaseSync(rootFile),a=new DatabaseSync(anchorFile);
      const key=generateKeyPairSync("ed25519").privateKey;
      const session=openAnchoredRootEpoch(db,{rootId:"epoch-crash-root",rootKeyId:"root-key",
        clock:()=>1000,signReceipt:b=>sign(null,b,key).toString("base64")},new SQLiteEpochAnchor(a));
      if(mode!=="open")session.handle(Buffer.from(encoded,"base64"),new AbortController().signal);
      if(mode==="sealed")session.seal();
      process.kill(process.pid,"SIGKILL");
    `;
    const crash=mode=>{
      close();
      const result=spawnSync(process.execPath,["--input-type=module","-e",childSource,
        rootFile,anchorFile,mode,Buffer.from(wire).toString("base64")],{encoding:"utf8",timeout:10000});
      assert.ifError(result.error);
      assert.equal(result.signal,"SIGKILL",result.stderr);
      anchor=reopen();
    };
    crash("open");
    assert.equal(anchor.read().phase,"OPEN");
    assert.equal(snapshot().stateDigest,genesis.stateDigest);
    assert.throws(()=>openAnchoredRootEpoch(db,cfg,anchor),/ANCHOR_UNCERTAIN/);
    restoreBoth(); // test fixture reset only; never a recovery procedure
    crash("committed");
    assert.equal(anchor.read().phase,"OPEN");
    assert.equal(snapshot().auditCount,1);
    assert.notEqual(snapshot().stateDigest,genesis.stateDigest);
    close();assertClosedFiles();
    copyFileSync(rootFile+".old",rootFile);
    anchor=reopen();
    assert.equal(snapshot().stateDigest,genesis.stateDigest);
    assert.throws(()=>openAnchoredRootEpoch(db,cfg,anchor),/ANCHOR_UNCERTAIN/);
    restoreBoth();
    crash("sealed");
    const sealed=anchor.read(),current=snapshot();
    assert.equal(sealed.phase,"SEALED");
    assert.equal(sealed.auditCount,1);
    assert.equal(sealed.stateDigest,current.stateDigest);
    close();assertClosedFiles();copyFileSync(rootFile+".old",rootFile);anchor=reopen();
    // Missing anchored audit prefix fails the canonical integrity check before digest comparison.
    assert.equal(snapshot().auditCount,0);
    assert.throws(()=>openAnchoredRootEpoch(db,cfg,anchor),/ROOT_RECOVERY_INTEGRITY_FAILED/);
    assert.deepEqual(anchor.read(),sealed);
    // Both-file rollback is intentionally accepted: trust-domain independence is unproven.
    restoreBoth();
    assert.deepEqual(anchor.read(),initial);
    const replay=openAnchoredRootEpoch(db,cfg,anchor);
    replay.handle(wire,signal);
    assert.equal(snapshot().auditCount,1);
    assert.equal(receipts,1);
    replay.seal();
    // Real second connection: stale CAS and held writer lock cannot change the record.
    peerDb=new DatabaseSync(anchorFile);
    const peer=new SQLiteEpochAnchor(peerDb);
    const prior=anchor.read();
    peerDb.exec("BEGIN IMMEDIATE");
    try {assert.throws(()=>anchor.begin(prior),/locked|busy/i);}
    finally {peerDb.exec("ROLLBACK");}
    assert.deepEqual(anchor.read(),prior);
    const opened=peer.begin(prior);
    assert.throws(()=>anchor.begin(prior),/ANCHOR_CAS_CONFLICT/);
    assert.deepEqual(anchor.read(),opened);
    peerDb.close();peerDb=undefined;
    restoreBoth();
    // Lost begin acknowledgement: durable OPEN but no returned session.
    const originalBegin=anchor.begin.bind(anchor);
    anchor.begin=expected=>{originalBegin(expected);throw Error("fixture lost OPEN response");};
    assert.throws(()=>openAnchoredRootEpoch(db,cfg,anchor),/fixture lost OPEN response/);
    assert.equal(anchor.read().phase,"OPEN");
    assert.equal(snapshot().stateDigest,genesis.stateDigest);
    close();anchor=reopen();
    assert.throws(()=>openAnchoredRootEpoch(db,cfg,anchor),/ANCHOR_UNCERTAIN/);
    restoreBoth();
    // Lost seal acknowledgement: the live session is closed, durable record decides.
    const session=openAnchoredRootEpoch(db,cfg,anchor);
    session.handle(wire,signal);
    const originalSeal=anchor.seal.bind(anchor);
    anchor.seal=(expected,next)=>{originalSeal(expected,next);throw Error("fixture lost SEALED response");};
    assert.throws(()=>session.seal(),/fixture lost SEALED response/);
    assert.throws(()=>session.handle(wire,signal),/ANCHOR_SESSION_CLOSED/);
    close();anchor=reopen();
    assert.equal(anchor.read().phase,"SEALED");
    assert.equal(anchor.read().stateDigest,snapshot().stateDigest);
    const next=openAnchoredRootEpoch(db,cfg,anchor);
    next.seal();
    console.log("Day 129 evening: SIGKILL boundaries, root-only rollback, dual rollback counterexample, competing CAS and lost acknowledgements passed.");
  } finally {
    peerDb?.close();db?.close();anchorDb?.close();rmSync(dir,{recursive:true,force:true});
  }
}
