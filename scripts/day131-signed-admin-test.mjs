// Day 131: opt-in signed admin commands in the real v3 root epoch.
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {generateKeyPairSync,sign} from "node:crypto";
import {provisionSQLiteRootAdmission} from "../dist/runtime/root-ingress.js";
import {stageKeyFields} from "../dist/runtime/root-key-lifecycle.js";
import {canonicalRootV3Commitments} from "../dist/runtime/root-recovery-startup.js";
import {provisionEpochAnchor,SQLiteEpochAnchor,openSignedAdminRootEpoch,openPinnedAdminRootEpoch,openAnchoredRootEpoch} from "../dist/runtime/root-audit-anchor.js";
import {snapshotAdminPolicy} from "../dist/runtime/root-admin-policy.js";
import {ADMIN_COMMAND_DOMAIN,PINNED_ADMIN_COMMAND_DOMAIN} from "../dist/runtime/root-admin-command.js";
const pem=k=>k.publicKey.export({type:"spki",format:"pem"});
const signature=(key,fields)=>sign(null,Buffer.from(JSON.stringify(fields)),key.privateKey).toString("base64");
function fixture(persistent=false,pinned=false){
  const dir=persistent?mkdtempSync(join(tmpdir(),"day131-admin-")):undefined;
  const rootFile=dir?join(dir,"root.sqlite"):":memory:";
  const anchorFile=dir?join(dir,"anchor.sqlite"):":memory:";
  let db=new DatabaseSync(rootFile),adb=new DatabaseSync(anchorFile);
  const root=generateKeyPairSync("ed25519"),old=generateKeyPairSync("ed25519"),next=generateKeyPairSync("ed25519"),issuer=generateKeyPairSync("ed25519");
  const identity={rootId:"signed-root",rootKeyId:"root-key"};
  const pin={deploymentId:"scope-a",revision:1,policySha256:"a".repeat(64)};
  let now=1000;
  const cfg={...identity,clock:()=>now,signReceipt:b=>sign(null,b,root.privateKey).toString("base64")};
  provisionSQLiteRootAdmission(db,{...identity,seeds:[pin],permits:[pin],clients:[
    {clientId:"client",clientKeyId:"old",publicKeyPem:pem(old),scopes:["scope-a"]}
  ]},3);
  const snap=()=>canonicalRootV3Commitments(db,identity.rootId,identity.rootKeyId);
  const policy={version:"policy-1",issuers:[{keyId:"issuer-1",actor:"admin",publicKeyPem:pem(issuer),
    kinds:["STAGE","CUTOVER","REVOKE_KEY","REVOKE_PERMIT"],clients:["client"],permitScopes:["scope-a"]}]};
  const digest=pinned?snapshotAdminPolicy(policy).digest:undefined;
  provisionEpochAnchor(adb,identity,snap(),3,digest);
  let anchor=new SQLiteEpochAnchor(adb);
  const open=()=>pinned?openPinnedAdminRootEpoch(db,cfg,anchor,policy):openSignedAdminRootEpoch(db,cfg,anchor,policy);
  const legacy=()=>openSignedAdminRootEpoch(db,cfg,anchor,policy);
  const raw=()=>openAnchoredRootEpoch(db,cfg,anchor,3);
  const approval=rev=>({actor:"admin",approval:"approved",operationId:(rev+1).toString(16).padStart(64,"0"),expectedRevision:rev});
  const fields=(session,kind,payload,rev)=>{
    const a=approval(rev);
    return [pinned?PINNED_ADMIN_COMMAND_DOMAIN:ADMIN_COMMAND_DOMAIN,identity.rootId,identity.rootKeyId,3,session.context.epoch,session.context.operationId,
      "issuer-1",policy.version,a.actor,a.approval,a.operationId,rev,1000,61000,kind,payload,...(pinned?[digest]:[])];
  };
  const wire=f=>JSON.stringify([f,signature(issuer,f)]);
  return {get db(){return db;},get adb(){return adb;},get anchor(){return anchor;},snap,open,legacy,raw,digest,approval,fields,wire,identity,next,issuer,pin,policy,setNow:n=>{now=n;},
    reopen(){assert.ok(dir);db.close();adb.close();db=new DatabaseSync(rootFile);adb=new DatabaseSync(anchorFile);anchor=new SQLiteEpochAnchor(adb);},
    close(){try{db.close();adb.close();}finally{if(dir)rmSync(dir,{recursive:true,force:true});}}};
}
export function checkSignedAdmin(){
  const x=fixture();
  try{
    const s=x.open();
    assert.equal("lifecycle" in s,false);
    assert.equal("revoke" in s,false);
    const key={clientId:"client",keyId:"next",pem:pem(x.next),scopes:["scope-a"]};
    const proof=signature(x.next,stageKeyFields(x.identity,key,x.approval(0)));
    assert.equal(s.executeAdmin(x.wire(x.fields(s,"STAGE",["client","next",key.pem,key.scopes,proof],0))),1);
    assert.equal(s.executeAdmin(x.wire(x.fields(s,"CUTOVER",["client","old","next"],1))),2);
    const permit=x.fields(s,"REVOKE_PERMIT",["scope-a",1,x.pin.policySha256],2);
    x.setNow(2000);
    const w=x.wire(permit);
    assert.equal(s.executeAdmin(w),3);
    const row=x.db.prepare("SELECT detail FROM root_admin_audit WHERE seq=3").get();
    assert.deepEqual(JSON.parse(row.detail)[2],JSON.parse(w));
    assert.equal(x.db.prepare("SELECT time_floor FROM root_meta").get().time_floor,2000);
    const sealed=s.seal();
    assert.equal(sealed.adminCount,3);
    const again=x.open();
    assert.equal(again.executeAdmin(x.wire(x.fields(again,"REVOKE_KEY",["client","next"],3))),4);
    assert.equal(again.seal().adminCount,4);
    assert.equal(x.db.prepare("SELECT status FROM root_key_history WHERE key_id='next'").get().status,"REVOKED");
  }finally{x.close();}
  for(const [name,mutate,error] of [
    ["tamper",(x,f)=>{const w=JSON.parse(x.wire(f));w[0][15][2]="b".repeat(64);return JSON.stringify(w);},/ADMIN_SIGNATURE_INVALID/],
    ["scope",(x,f)=>{f[15][0]="scope-b";return x.wire(f);},/ADMIN_SCOPE_DENIED/],
    ["epoch",(x,f)=>{f[4]+=1;return x.wire(f);},/ADMIN_COMMAND_INVALID/],
    ["expired",(x,f)=>{x.setNow(61000);return x.wire(f);},/ADMIN_EXPIRED/],
    ["future",(x,f)=>{x.setNow(999);return x.wire(f);},/ADMIN_EXPIRED/],
    ["stale",(x,f)=>{f[11]=1;return x.wire(f);},/ADMIN_STALE_REVISION/],
    ["actor",(x,f)=>{f[8]="other";return x.wire(f);},/ADMIN_SIGNATURE_INVALID/],
    ["audit-fault",(x,f)=>{x.setNow(2000);x.db.exec("CREATE TRIGGER day131_fault BEFORE INSERT ON root_admin_audit BEGIN SELECT RAISE(ABORT,'fixture admin fault'); END");return x.wire(f);},/fixture admin fault/]
  ]){
    const x=fixture();
    try{
      const before=x.snap(),s=x.open();
      const f=x.fields(s,"REVOKE_PERMIT",["scope-a",1,x.pin.policySha256],0);
      const w=mutate(x,f);
      assert.throws(()=>s.executeAdmin(w),error,name);
      if(name==="audit-fault")x.db.exec("DROP TRIGGER day131_fault");
      assert.deepEqual(x.snap(),before,name);
      assert.equal(x.db.prepare("SELECT time_floor FROM root_meta").get().time_floor,0,name);
      assert.equal(x.anchor.read().phase,"OPEN",name);
      assert.throws(()=>s.seal(),/ANCHOR_SESSION_CLOSED/,name);
    }finally{x.close();}
  }
  checkPersistentAdmin();
  checkPinnedPolicy();
  console.log("Day 131 signed admin: all four actions, audit evidence, time floor, tamper, scope, epoch, expiry, actor, stale revision, rollback passed.");
}

/** Each rejected attempt uses its own disposable pair of databases: a failed
 * command deliberately invalidates the epoch session. */
function checkPersistentAdmin(){
  const permit=x=>["scope-a",1,x.pin.policySha256];
  for(const mode of ["same-session-replay","reissued-id","old-epoch","wrong-anchor-op","clock-rollback","audit-fault","tampered-history","wrong-kind","wrong-issuer"]){
    const x=fixture(true);
    try{
      if(mode==="wrong-kind")x.policy.issuers[0].kinds=["REVOKE_KEY"];
      const first=x.open();
      x.setNow(2000);
      const original=x.fields(first,"REVOKE_KEY",["client","old"],0);
      const wire=x.wire(original);
      assert.equal(first.executeAdmin(wire),1);
      if(mode==="same-session-replay"){
        const before=x.snap();
        assert.throws(()=>first.executeAdmin(wire),/ADMIN_STALE_REVISION/);
        assert.deepEqual(x.snap(),before);
        x.reopen();
        assert.equal(x.anchor.read().phase,"OPEN");
        assert.throws(()=>x.open(),/ANCHOR_UNCERTAIN/);
        continue;
      }
      const sealed=first.seal(),before=x.snap();
      x.reopen();
      assert.deepEqual(x.anchor.read(),sealed);
      assert.deepEqual(x.snap(),before);
      assert.equal(x.db.prepare("SELECT time_floor FROM root_meta").get().time_floor,2000);
      const row=x.db.prepare("SELECT detail FROM root_admin_audit WHERE seq=1").get();
      const evidence=JSON.parse(row.detail);
      assert.deepEqual(evidence[2],JSON.parse(wire));
      if(mode==="tampered-history"){
        const signature=evidence[2][1];
        evidence[2][1]=(signature[0]==="A"?"B":"A")+signature.slice(1);
        x.db.prepare("UPDATE root_admin_audit SET detail=? WHERE seq=1").run(JSON.stringify(evidence));
        const changed=x.snap();
        assert.equal(changed.adminCount,before.adminCount);
        assert.equal(changed.auditHead,before.auditHead);
        assert.notEqual(changed.adminHead,before.adminHead);
        assert.notEqual(changed.stateDigest,before.stateDigest);
        assert.throws(()=>x.open(),/ANCHOR_STATE_MISMATCH/);
        assert.deepEqual(x.anchor.read(),sealed);
        continue;
      }
      const second=x.open();
      const f=x.fields(second,"REVOKE_PERMIT",permit(x),1);
      let error;
      if(mode==="reissued-id"){f[10]=original[10];error=/ADMIN_REPLAY/;}
      if(mode==="old-epoch"){f[4]=original[4];f[5]=original[5];error=/ADMIN_COMMAND_INVALID/;}
      if(mode==="wrong-anchor-op"){f[5]=original[5];error=/ADMIN_COMMAND_INVALID/;}
      if(mode==="clock-rollback"){x.setNow(1999);error=/ADMIN_CLOCK_ROLLBACK/;}
      if(mode==="wrong-kind"){error=/ADMIN_SCOPE_DENIED/;}
      if(mode==="wrong-issuer"){f[6]="unknown-issuer";error=/ADMIN_SIGNATURE_INVALID/;}
      if(mode==="audit-fault"){
        x.setNow(3000);
        x.db.exec("CREATE TRIGGER day131_persist_fault BEFORE INSERT ON root_admin_audit BEGIN SELECT RAISE(ABORT,'fixture persistent admin fault'); END");
        error=/fixture persistent admin fault/;
      }
      assert.throws(()=>second.executeAdmin(x.wire(f)),error,mode);
      if(mode==="audit-fault")x.db.exec("DROP TRIGGER day131_persist_fault");
      assert.deepEqual(x.snap(),before,mode);
      assert.throws(()=>second.seal(),/ANCHOR_SESSION_CLOSED/,mode);
      x.reopen();
      assert.deepEqual(x.snap(),before,mode);
      assert.equal(x.db.prepare("SELECT time_floor FROM root_meta").get().time_floor,2000,mode);
      assert.equal(x.anchor.read().phase,"OPEN",mode);
      assert.throws(()=>x.open(),/ANCHOR_UNCERTAIN/,mode);
    }finally{x.close();}
  }
  console.log("Day 131 persistent admin: exact replay, reissued ID, stale epoch/anchor ID, clock rollback, audit fault, historical signature tamper, denied kind, unknown issuer passed.");
}

/** Day 132 core integration: real gate, independently provisioned anchor. */
function checkPinnedPolicy(){
  const x=fixture(false,true);
  try{
    const before=x.anchor.read(),state=x.snap(),p=x.policy.issuers[0];
    const digest=x.digest;
    assert.equal(snapshotAdminPolicy(x.policy).digest,digest);
    p.kinds.reverse();
    p.publicKeyPem=p.publicKeyPem.replaceAll("\n","\r\n");
    assert.equal(snapshotAdminPolicy(x.policy).digest,digest);
    p.permitScopes.push("scope-b");
    assert.notEqual(snapshotAdminPolicy(x.policy).digest,digest);
    assert.throws(()=>x.open(),/ANCHOR_POLICY_MISMATCH/);
    assert.deepEqual(x.anchor.read(),before);
    assert.deepEqual(x.snap(),state);
    p.permitScopes.pop();
    assert.throws(()=>x.legacy(),/ANCHOR_POLICY_MODE/);
    assert.throws(()=>x.raw(),/ANCHOR_POLICY_MODE/);
    const s=x.open();
    assert.equal(s.context.policyDigest,digest);
    p.permitScopes.length=0; // snapshot, not caller's mutable object
    const f=x.fields(s,"REVOKE_PERMIT",["scope-a",1,x.pin.policySha256],0);
    assert.equal(s.executeAdmin(x.wire(f)),1);
    assert.equal(s.seal().policyDigest,digest);
    p.permitScopes.push("scope-a");
    assert.equal(x.open().seal().policyDigest,digest);
  }finally{x.close();}
  const y=fixture(false,true);
  try{
    const before=y.snap(),s=y.open(),f=y.fields(s,"REVOKE_PERMIT",["scope-a",1,y.pin.policySha256],0);
    f[16]="b".repeat(64);
    assert.throws(()=>s.executeAdmin(y.wire(f)),/ADMIN_COMMAND_INVALID/);
    assert.deepEqual(y.snap(),before);
    assert.equal(y.anchor.read().phase,"OPEN");
    assert.throws(()=>s.seal(),/ANCHOR_SESSION_CLOSED/);
  }finally{y.close();}
  console.log("Day 132 pinned policy: canonical equivalence, substitution, downgrade, immutable session, valid command and wrong digest passed.");
}
