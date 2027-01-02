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
import {provisionEpochAnchor,SQLiteEpochAnchor,openSignedAdminRootEpoch,openPinnedAdminRootEpoch,openAnchoredRootEpoch,openTransitionAdminRootEpoch} from "../dist/runtime/root-audit-anchor.js";
import {snapshotAdminPolicy} from "../dist/runtime/root-admin-policy.js";
import {ADMIN_COMMAND_DOMAIN,PINNED_ADMIN_COMMAND_DOMAIN,verifyHistoricalAdminEvidence} from "../dist/runtime/root-admin-command.js";
import {provisionTransitionAnchor,SQLiteTransitionAnchor,policyTransitionFields} from "../dist/runtime/root-policy-transition.js";
const pem=k=>k.publicKey.export({type:"spki",format:"pem"});
const signature=(key,fields)=>sign(null,Buffer.from(JSON.stringify(fields)),key.privateKey).toString("base64");
function fixture(persistent=false,pinned=false,configure=()=>{}){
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
  configure(policy);
  const digest=pinned?snapshotAdminPolicy(policy).digest:undefined;
  provisionEpochAnchor(adb,identity,snap(),3,digest);
  let anchor=new SQLiteEpochAnchor(adb);
  const open=()=>pinned?openPinnedAdminRootEpoch(db,cfg,anchor,policy):openSignedAdminRootEpoch(db,cfg,anchor,policy);
  const legacy=()=>openSignedAdminRootEpoch(db,cfg,anchor,policy);
  const raw=()=>openAnchoredRootEpoch(db,cfg,anchor,3);
  const pinnedOpen=()=>openPinnedAdminRootEpoch(db,cfg,anchor,policy);
  const approval=rev=>({actor:"admin",approval:"approved",operationId:(rev+1).toString(16).padStart(64,"0"),expectedRevision:rev});
  const fields=(session,kind,payload,rev)=>{
    const a=approval(rev);
    return [pinned?PINNED_ADMIN_COMMAND_DOMAIN:ADMIN_COMMAND_DOMAIN,identity.rootId,identity.rootKeyId,3,session.context.epoch,session.context.operationId,
      "issuer-1",policy.version,a.actor,a.approval,a.operationId,rev,1000,61000,kind,payload,...(pinned?[digest]:[])];
  };
  const wire=f=>JSON.stringify([f,signature(issuer,f)]);
  return {get db(){return db;},get adb(){return adb;},get anchor(){return anchor;},snap,open,legacy,raw,pinnedOpen,digest,approval,fields,wire,identity,next,issuer,pin,policy,setNow:n=>{now=n;},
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
  checkPersistentPinnedPolicy();
  checkPolicyTransition();
  checkPolicyTransition(true);
  checkHistoricalAdminEvidence();
  checkPersistentHistoricalEvidence();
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

/** Day 132 evening: real file reopen, same-version policy substitution,
 * canonical equivalence and explicit protocol incompatibility. */
function checkPersistentPinnedPolicy(){
  const x=fixture(true,true,policy=>{
    policy.issuers[0].permitScopes.push("scope-c");
    policy.issuers.push({...policy.issuers[0],keyId:"issuer-2",
      actor:"other-admin",publicKeyPem:pem(generateKeyPairSync("ed25519")),
      kinds:["REVOKE_PERMIT"],clients:[],permitScopes:["scope-c"]});
  });
  try{
    const first=x.open();
    const wire=x.wire(x.fields(first,"REVOKE_KEY",["client","old"],0));
    assert.equal(first.executeAdmin(wire),1);
    const sealed=first.seal(),before=x.snap();
    x.reopen();
    assert.deepEqual(x.anchor.read(),sealed);
    assert.equal(sealed.policyDigest,x.digest);
    const p=x.policy.issuers[0];
    for(const [label,change,restore] of [
      ["key",()=>{p.publicKeyPem=pem(x.next);},()=>{p.publicKeyPem=pem(x.issuer);}],
      ["actor",()=>{p.actor="other";},()=>{p.actor="admin";}],
      ["scope",()=>{p.permitScopes.push("scope-b");},()=>{p.permitScopes.pop();}],
      ["client",()=>{p.clients.push("other-client");},()=>{p.clients.pop();}],
      ["kind",()=>{p.kinds.pop();},()=>{p.kinds.push("REVOKE_PERMIT");}],
      ["version",()=>{x.policy.version="policy-2";},()=>{x.policy.version="policy-1";}]
    ]){
      change();
      assert.notEqual(snapshotAdminPolicy(x.policy).digest,x.digest,label);
      assert.throws(()=>x.open(),/ANCHOR_POLICY_MISMATCH/,label);
      assert.deepEqual(x.anchor.read(),sealed,label);
      assert.deepEqual(x.snap(),before,label);
      restore();
    }
    for(const [label,change,restore] of [
      ["duplicate issuer",()=>x.policy.issuers.push({...p}),()=>x.policy.issuers.pop()],
      ["duplicate scope",()=>p.permitScopes.push("scope-a"),()=>p.permitScopes.pop()],
      ["unknown field",()=>{p.extra=true;},()=>{delete p.extra;}],
      ["private key",()=>{p.publicKeyPem=x.issuer.privateKey.export({type:"pkcs8",format:"pem"});},()=>{p.publicKeyPem=pem(x.issuer);}],
      ["wrong algorithm",()=>{p.publicKeyPem=pem(generateKeyPairSync("x25519"));},()=>{p.publicKeyPem=pem(x.issuer);}]
    ]){
      change();
      assert.throws(()=>x.open(),/ADMIN_POLICY_INVALID/,label);
      assert.deepEqual(x.anchor.read(),sealed,label);
      assert.deepEqual(x.snap(),before,label);
      restore();
    }
    p.kinds.reverse();
    p.permitScopes.reverse();
    p.publicKeyPem=p.publicKeyPem.replaceAll("\n","\r\n");
    x.policy.issuers.reverse();
    assert.equal(snapshotAdminPolicy(x.policy).digest,x.digest);
    assert.throws(()=>x.legacy(),/ANCHOR_POLICY_MODE/);
    assert.throws(()=>x.raw(),/ANCHOR_POLICY_MODE/);
    assert.deepEqual(x.anchor.read(),sealed);
    const second=x.open();
    assert.equal(second.executeAdmin(x.wire(x.fields(second,"REVOKE_PERMIT",["scope-a",1,x.pin.policySha256],1))),2);
    const final=second.seal();
    x.reopen();
    assert.deepEqual(x.anchor.read(),final);
    assert.equal(final.policyDigest,x.digest);
    assert.equal(final.adminCount,2);
    const rows=x.db.prepare("SELECT detail FROM root_admin_audit ORDER BY seq").all();
    for(const row of rows){
      const evidence=JSON.parse(row.detail);
      assert.equal(evidence[0],PINNED_ADMIN_COMMAND_DOMAIN);
      assert.equal(evidence[2][0][16],x.digest);
    }
    assert.equal(x.open().seal().policyDigest,x.digest);
  }finally{x.close();}
  for(const mode of ["wrong-domain","legacy-shape","wrong-digest"]){
    const y=fixture(true,true);
    try{
      const before=y.snap(),s=y.open();
      const f=y.fields(s,"REVOKE_PERMIT",["scope-a",1,y.pin.policySha256],0);
      if(mode==="wrong-domain")f[0]=ADMIN_COMMAND_DOMAIN;
      if(mode==="legacy-shape"){f[0]=ADMIN_COMMAND_DOMAIN;f.pop();}
      if(mode==="wrong-digest")f[16]="b".repeat(64);
      assert.throws(()=>s.executeAdmin(y.wire(f)),mode==="legacy-shape"?/ADMIN_WIRE_INVALID/:/ADMIN_COMMAND_INVALID/,mode);
      assert.deepEqual(y.snap(),before,mode);
      assert.throws(()=>s.seal(),/ANCHOR_SESSION_CLOSED/,mode);
      y.reopen();
      assert.deepEqual(y.snap(),before,mode);
      assert.equal(y.anchor.read().phase,"OPEN");
      assert.equal(y.anchor.read().policyDigest,y.digest);
      assert.throws(()=>y.open(),/ANCHOR_UNCERTAIN/);
    }finally{y.close();}
  }
  const old=fixture(true);
  try{
    const sealed=old.anchor.read(),before=old.snap();
    old.reopen();
    assert.throws(()=>old.pinnedOpen(),/ANCHOR_POLICY_MODE/);
    assert.deepEqual(old.anchor.read(),sealed);
    assert.deepEqual(old.snap(),before);
    const s=old.open();
    assert.equal(s.executeAdmin(old.wire(old.fields(s,"REVOKE_KEY",["client","old"],0))),1);
    const final=s.seal();
    old.reopen();
    assert.deepEqual(old.anchor.read(),final);
    assert.equal(final.policyDigest,undefined);
    assert.equal(old.open().seal().adminCount,1);
  }finally{old.close();}
  console.log("Day 132 persistent policy: six substitutions, five invalid policies, canonical equivalence, both mode boundaries, three command failures and v1 compatibility passed.");
}

function checkPolicyTransition(persistent=false){
  const dir=persistent?mkdtempSync(join(tmpdir(),"day133-transition-")):undefined;
  const rootFile=dir?join(dir,"root.sqlite"):":memory:",anchorFile=dir?join(dir,"anchor.sqlite"):":memory:";
  let db=new DatabaseSync(rootFile),adb=new DatabaseSync(anchorFile);
  try{
    const root=generateKeyPairSync("ed25519"),client=generateKeyPairSync("ed25519"),aKey=generateKeyPairSync("ed25519"),bKey=generateKeyPairSync("ed25519"),gov=generateKeyPairSync("ed25519");
    const identity={rootId:"transition-root",rootKeyId:"root-key"};
    const permit={deploymentId:"scope-a",revision:1,policySha256:"a".repeat(64)};
    let now=1000;
    const cfg={...identity,clock:()=>now,signReceipt:b=>sign(null,b,root.privateKey).toString("base64")};
    const policy=(version,k,keyId,kind)=>({version,issuers:[{keyId,actor:"admin",publicKeyPem:pem(k),kinds:[kind],clients:["client"],permitScopes:["scope-a"]}]});
    const A=policy("policy-1",aKey,"a","REVOKE_KEY"),B=policy("policy-2",bKey,"a","REVOKE_PERMIT");
    const da=snapshotAdminPolicy(A).digest,dbb=snapshotAdminPolicy(B).digest;
    const trust={...identity,initialPolicyDigest:da,governancePublicKeyPem:pem(gov)};
    provisionSQLiteRootAdmission(db,{...identity,seeds:[permit],permits:[permit],clients:[{clientId:"client",clientKeyId:"old",publicKeyPem:pem(client),scopes:["scope-a"]}]},3);
    const snap=()=>canonicalRootV3Commitments(db,identity.rootId,identity.rootKeyId);
    provisionTransitionAnchor(adb,db,trust,A);
    let anchor=new SQLiteTransitionAnchor(adb,trust);
    const reopen=()=>{db.close();adb.close();db=new DatabaseSync(rootFile);adb=new DatabaseSync(anchorFile);anchor=new SQLiteTransitionAnchor(adb,trust);};
    const count=()=>Number(adb.prepare("SELECT COUNT(*) AS n FROM root_policy_transition").get().n);
    const open=p=>openTransitionAdminRootEpoch(db,cfg,anchor,p);
    const command=(s,p,issuer,k,kind,payload,rev)=>{
      const f=[PINNED_ADMIN_COMMAND_DOMAIN,identity.rootId,identity.rootKeyId,3,s.context.epoch,s.context.operationId,issuer,p.version,"admin","approved",(rev+1).toString(16).padStart(64,"0"),rev,1000,61000,kind,payload,snapshotAdminPolicy(p).digest];
      return JSON.stringify([f,signature(k,f)]);
    };
    assert.throws(()=>openPinnedAdminRootEpoch(db,cfg,anchor,A),/ANCHOR_POLICY_MODE/);
    const first=open(A);
    assert.equal(first.executeAdmin(command(first,A,"a",aKey,"REVOKE_KEY",["client","old"],0)),1);
    const before=first.seal(),rootBefore=snap(),operation="c".repeat(64);
    const f=policyTransitionFields(before,dbb,operation,1000,61000);
    const wire=k=>JSON.stringify([f,signature(k,f)]);
    assert.throws(()=>anchor.transition(db,B,wire(aKey),()=>now),/GOVERNANCE_SIGNATURE_INVALID/);
    assert.deepEqual(anchor.read(),before);
    assert.throws(()=>anchor.transition(db,B,wire(gov),()=>61000),/TRANSITION_EXPIRED/);
    assert.deepEqual(anchor.read(),before);
    if(persistent){
      adb.exec("CREATE TRIGGER day133_fault BEFORE UPDATE OF record ON root_policy_epoch BEGIN SELECT RAISE(ABORT,'fixture transition fault'); END");
      assert.throws(()=>anchor.transition(db,B,wire(gov),()=>now),/fixture transition fault/);
      assert.equal(count(),0);
      assert.deepEqual(anchor.read(),before);
      assert.deepEqual(snap(),rootBefore);
      adb.exec("DROP TRIGGER day133_fault");
      reopen();
      assert.equal(count(),0);
      assert.deepEqual(anchor.read(),before);
      assert.deepEqual(snap(),rootBefore);
    }
    const after=anchor.transition(db,B,wire(gov),()=>now);
    if(persistent){reopen();assert.deepEqual(anchor.read(),after);assert.equal(count(),1);}
    assert.equal(after.generation,1);
    assert.equal(after.epoch,before.epoch+1);
    assert.equal(after.policyDigest,dbb);
    assert.notEqual(after.transitionHead,before.transitionHead);
    assert.deepEqual(snap(),rootBefore);
    assert.equal(anchor.historyPolicy()(before.epoch).digest,da);
    assert.equal(anchor.historyPolicy()(after.epoch),undefined);
    assert.throws(()=>anchor.transition(db,B,wire(gov),()=>now),/TRANSITION_REPLAY/);
    assert.throws(()=>open(A),/ANCHOR_POLICY_MISMATCH/);
    const second=open(B);
    const oldProof=policyTransitionFields(after,da,"d".repeat(64),1000,61000);
    assert.throws(()=>anchor.transition(db,A,JSON.stringify([oldProof,signature(gov,oldProof)]),()=>now),/ANCHOR_UNCERTAIN/);
    assert.equal(second.executeAdmin(command(second,B,"a",bKey,"REVOKE_PERMIT",["scope-a",1,permit.policySha256],1)),2);
    const final=second.seal();
    assert.equal(final.adminCount,2);
    assert.equal(anchor.historyPolicy()(final.epoch).digest,dbb);
    assert.equal(anchor.historySnapshot()(before.epoch).policy.issuers[0].publicKeyPem,pem(aKey));
    assert.equal(anchor.historySnapshot()(final.epoch).policy.issuers[0].publicKeyPem,pem(bKey));
    assert.equal(anchor.historySnapshot()(after.epoch),undefined);
    assert.equal(open(B).seal().adminCount,2);
    if(persistent){
      // Disposable fixture files only: isolate the inner startup evidence gate.
      const originalDetail=db.prepare("SELECT detail FROM root_admin_audit WHERE seq=2").get().detail;
      const originalState=snap();
      reopen();
      now=100000;
      assert.equal(open(B).seal().adminCount,2);
      now=1000;
      const validRecord=adb.prepare("SELECT record FROM root_policy_epoch WHERE singleton=1").get().record;
      const validAnchor=anchor.read();
      for(const [mode,error] of [
        ["wrong-historical-key",/ADMIN_HISTORY_SIGNATURE_INVALID/],
        ["migration-epoch",/ADMIN_HISTORY_POLICY_MISMATCH/]
      ]){
        const d=JSON.parse(originalDetail),f=d[2][0];
        if(mode==="migration-epoch")f[4]=after.epoch;
        d[2][1]=signature(mode==="wrong-historical-key"?aKey:bKey,f);
        db.prepare("UPDATE root_admin_audit SET detail=? WHERE seq=2").run(JSON.stringify(d));
        const changed=snap();
        assert.notEqual(changed.adminHead,originalState.adminHead);
        assert.throws(()=>open(B),/ANCHOR_STATE_MISMATCH/,mode);
        const rec=JSON.parse(validRecord);
        rec[7]=changed.auditCount;rec[8]=changed.auditHead;
        rec[9]=changed.adminCount;rec[10]=changed.adminHead;rec[11]=changed.stateDigest;
        adb.prepare("UPDATE root_policy_epoch SET record=? WHERE singleton=1").run(JSON.stringify(rec));
        reopen();
        const rejected=anchor.read();
        assert.equal(rejected.phase,"SEALED");
        assert.equal(rejected.stateDigest,snap().stateDigest);
        assert.throws(()=>open(B),error,mode);
        assert.deepEqual(anchor.read(),rejected,mode);
        assert.deepEqual(snap(),changed,mode);
        db.prepare("UPDATE root_admin_audit SET detail=? WHERE seq=2").run(originalDetail);
        adb.prepare("UPDATE root_policy_epoch SET record=? WHERE singleton=1").run(validRecord);
        reopen();
        assert.deepEqual(anchor.read(),validAnchor);
        assert.deepEqual(snap(),originalState);
      }
      console.log("Day 134 transition historical evidence: expired two-key history, wrong historical key, migration-only epoch and sealed rejection passed.");
      const sealed=anchor.read(),beforeSecond=snap();
      now=2000;
      const nextFields=policyTransitionFields(sealed,da,"e".repeat(64),500,60500);
      const nextWire=JSON.stringify([nextFields,signature(gov,nextFields)]);
      assert.throws(()=>anchor.transition(db,A,nextWire,()=>999),/TRANSITION_CLOCK_ROLLBACK/);
      assert.deepEqual(anchor.read(),sealed);
      const back=anchor.transition(db,A,nextWire,()=>now);
      reopen();
      assert.deepEqual(anchor.read(),back);
      assert.deepEqual(snap(),beforeSecond);
      assert.equal(count(),2);
      assert.equal(back.generation,2);
      const history=anchor.historyPolicy();
      assert.equal(history(before.epoch).digest,da);
      assert.equal(history(after.epoch),undefined);
      assert.equal(history(final.epoch).digest,dbb);
      assert.equal(history(back.epoch),undefined);
      assert.throws(()=>anchor.transition(db,A,nextWire,()=>now),/TRANSITION_REPLAY/);
      assert.throws(()=>open(B),/ANCHOR_POLICY_MISMATCH/);
      const current=open(A);
      assert.equal(anchor.historyPolicy()(current.context.epoch).digest,da);
      const last=current.seal();
      reopen();
      assert.deepEqual(anchor.read(),last);
      assert.equal(last.adminCount,2);
      const saved=adb.prepare("SELECT certificate FROM root_policy_transition WHERE generation=1").get().certificate;
      const e=JSON.parse(saved);
      e[1]=(e[1][0]==="A"?"B":"A")+e[1].slice(1);
      adb.prepare("UPDATE root_policy_transition SET certificate=? WHERE generation=1").run(JSON.stringify(e));
      reopen();
      assert.throws(()=>anchor.read(),/GOVERNANCE_SIGNATURE_INVALID/);
      assert.throws(()=>open(A),/GOVERNANCE_SIGNATURE_INVALID/);
      assert.deepEqual(snap(),beforeSecond);
      adb.prepare("UPDATE root_policy_transition SET certificate=? WHERE generation=1").run(saved);
      assert.deepEqual(anchor.read(),last);
      console.log("Day 133 persistent transition: rollback, reopen, two generations, interval gaps, clock rollback, replay and tampered certificate passed.");
    }
    console.log("Day 133 policy transition: independent governance, expiry, atomic pin, root unchanged, replay, old mode and historical policy intervals passed.");
  }finally{try{db.close();adb.close();}finally{if(dir)rmSync(dir,{recursive:true,force:true});}}
}

/** Day 134 noon: real Ed25519, pinned history, pure negative evidence checks. */
function checkHistoricalAdminEvidence(){
  const x=fixture(false,true);
  try{
    const session=x.open();
    const key={clientId:"client",keyId:"next",pem:pem(x.next),scopes:["scope-a"]};
    const proof=signature(x.next,stageKeyFields(x.identity,key,x.approval(0)));
    assert.equal(session.executeAdmin(x.wire(x.fields(session,"STAGE",["client","next",key.pem,key.scopes,proof],0))),1);
    assert.equal(session.executeAdmin(x.wire(x.fields(session,"CUTOVER",["client","old","next"],1))),2);
    assert.equal(session.executeAdmin(x.wire(x.fields(session,"REVOKE_PERMIT",["scope-a",1,x.pin.policySha256],2))),3);
    assert.equal(session.executeAdmin(x.wire(x.fields(session,"REVOKE_KEY",["client","next"],3))),4);
    const sealed=session.seal(),before=x.snap();
    const snapshot=snapshotAdminPolicy(x.policy),resolve=()=>snapshot;
    const rows=x.db.prepare("SELECT * FROM root_admin_audit ORDER BY seq").all();
    for(const row of rows)verifyHistoricalAdminEvidence(row,x.identity,resolve,sealed.epoch);
    const row=rows[0];
    const edited=(change)=>{const d=JSON.parse(row.detail);change(d);return {...row,detail:JSON.stringify(d)};};
    const check=(r,lookup=resolve,maxEpoch=sealed.epoch)=>verifyHistoricalAdminEvidence(r,x.identity,lookup,maxEpoch);
    assert.throws(()=>check(edited(d=>{d[2][1]=(d[2][1][0]==="A"?"B":"A")+d[2][1].slice(1);})),/ADMIN_HISTORY_SIGNATURE_INVALID/);
    assert.throws(()=>check({...row,approval:"other"}),/ADMIN_HISTORY_ROW_MISMATCH/);
    assert.throws(()=>check(edited(d=>{d[1][3]="[]";})),/ADMIN_HISTORY_ROW_MISMATCH/);
    assert.throws(()=>check(row,()=>undefined),/ADMIN_HISTORY_POLICY_MISMATCH/);
    assert.throws(()=>check(row,resolve,0),/ADMIN_HISTORY_INVALID/);
    assert.throws(()=>check(edited(d=>{d[2][0][15][4]=signature(x.issuer,["not-the-stage-proof"]);d[2][1]=signature(x.issuer,d[2][0]);})),/ADMIN_HISTORY_POP_INVALID/);
    assert.deepEqual(x.snap(),before);
    x.setNow(100000); // historical signatures remain valid after the live window expires
    assert.equal(x.open().seal().adminCount,4);
    assert.deepEqual(x.snap(),before);
    console.log("Day 134 historical evidence: all four kinds, expired history, invalid signature, wrong row, policy interval and STAGE proof passed.");
  }finally{x.close();}
}

/** Day 134 evening: fixed-pin persistent startup negative controls.
 * Direct fixture edits below are not a production recovery/resealing API.
 */
function checkPersistentHistoricalEvidence(){
  for(const [mode,error] of [
    ["bad-signature",/ADMIN_HISTORY_SIGNATURE_INVALID/],
    ["row-mismatch",/ADMIN_HISTORY_ROW_MISMATCH/],
    ["future-epoch",/ADMIN_HISTORY_INVALID/]
  ]){
    const x=fixture(true,true);
    try{
      const s=x.open();
      assert.equal(s.executeAdmin(x.wire(x.fields(s,"REVOKE_KEY",["client","old"],0))),1);
      s.seal();
      x.reopen();
      x.setNow(100000);
      const before=x.snap(),sealed=x.open().seal();
      assert.deepEqual(x.snap(),before);
      const row=x.db.prepare("SELECT * FROM root_admin_audit WHERE seq=1").get();
      const d=JSON.parse(row.detail);
      if(mode==="bad-signature"){
        const other=generateKeyPairSync("ed25519");
        d[2][1]=signature(other,d[2][0]);
      }else if(mode==="row-mismatch"){
        x.db.prepare("UPDATE root_admin_audit SET approval=? WHERE seq=1").run("other");
      }else{
        d[2][0][4]=sealed.epoch+1;
        d[2][1]=signature(x.issuer,d[2][0]);
      }
      x.db.prepare("UPDATE root_admin_audit SET detail=? WHERE seq=1").run(JSON.stringify(d));
      const changed=x.snap();
      assert.notEqual(changed.adminHead,before.adminHead,mode);
      assert.throws(()=>x.open(),/ANCHOR_STATE_MISMATCH/,mode);
      assert.deepEqual(x.anchor.read(),sealed);
      // Synthetic matching commitment: isolate the inner verification gate.
      const rec=JSON.parse(x.adb.prepare("SELECT record FROM root_epoch_anchor WHERE singleton=1").get().record);
      rec[5]=changed.auditCount;rec[6]=changed.auditHead;rec[7]=changed.stateDigest;
      rec[9]=changed.adminCount;rec[10]=changed.adminHead;
      x.adb.prepare("UPDATE root_epoch_anchor SET record=? WHERE singleton=1").run(JSON.stringify(rec));
      x.reopen();
      const rejected=x.anchor.read();
      assert.equal(rejected.phase,"SEALED");
      assert.equal(rejected.stateDigest,x.snap().stateDigest);
      assert.throws(()=>x.open(),error,mode);
      assert.deepEqual(x.anchor.read(),rejected,mode);
      assert.deepEqual(x.snap(),changed,mode);
    }finally{x.close();}
  }
  console.log("Day 134 persistent pinned history: expired positive control, integrity rejection, bad signature, row mismatch, future epoch and no OPEN passed.");
}
