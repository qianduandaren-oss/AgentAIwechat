// Day 131: opt-in signed admin commands in the real v3 root epoch.
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {generateKeyPairSync,sign} from "node:crypto";
import {provisionSQLiteRootAdmission} from "../dist/runtime/root-ingress.js";
import {stageKeyFields} from "../dist/runtime/root-key-lifecycle.js";
import {canonicalRootV3Commitments} from "../dist/runtime/root-recovery-startup.js";
import {provisionEpochAnchor,SQLiteEpochAnchor,openSignedAdminRootEpoch} from "../dist/runtime/root-audit-anchor.js";
import {ADMIN_COMMAND_DOMAIN} from "../dist/runtime/root-admin-command.js";
const pem=k=>k.publicKey.export({type:"spki",format:"pem"});
const signature=(key,fields)=>sign(null,Buffer.from(JSON.stringify(fields)),key.privateKey).toString("base64");
function fixture(){
  const db=new DatabaseSync(":memory:"),adb=new DatabaseSync(":memory:");
  const root=generateKeyPairSync("ed25519"),old=generateKeyPairSync("ed25519"),next=generateKeyPairSync("ed25519"),issuer=generateKeyPairSync("ed25519");
  const identity={rootId:"signed-root",rootKeyId:"root-key"};
  const pin={deploymentId:"scope-a",revision:1,policySha256:"a".repeat(64)};
  let now=1000;
  const cfg={...identity,clock:()=>now,signReceipt:b=>sign(null,b,root.privateKey).toString("base64")};
  provisionSQLiteRootAdmission(db,{...identity,seeds:[pin],permits:[pin],clients:[
    {clientId:"client",clientKeyId:"old",publicKeyPem:pem(old),scopes:["scope-a"]}
  ]},3);
  const snap=()=>canonicalRootV3Commitments(db,identity.rootId,identity.rootKeyId);
  provisionEpochAnchor(adb,identity,snap(),3);
  const anchor=new SQLiteEpochAnchor(adb);
  const policy={version:"policy-1",issuers:[{keyId:"issuer-1",actor:"admin",publicKeyPem:pem(issuer),
    kinds:["STAGE","CUTOVER","REVOKE_KEY","REVOKE_PERMIT"],clients:["client"],permitScopes:["scope-a"]}]};
  const open=()=>openSignedAdminRootEpoch(db,cfg,anchor,policy);
  const approval=rev=>({actor:"admin",approval:"approved",operationId:(rev+1).toString(16).padStart(64,"0"),expectedRevision:rev});
  const fields=(session,kind,payload,rev)=>{
    const a=approval(rev);
    return [ADMIN_COMMAND_DOMAIN,identity.rootId,identity.rootKeyId,3,session.context.epoch,session.context.operationId,
      "issuer-1",policy.version,a.actor,a.approval,a.operationId,rev,1000,61000,kind,payload];
  };
  const wire=f=>JSON.stringify([f,signature(issuer,f)]);
  return {db,adb,anchor,snap,open,approval,fields,wire,identity,next,issuer,pin,setNow:n=>{now=n;},close:()=>{db.close();adb.close();}};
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
  console.log("Day 131 signed admin: all four actions, audit evidence, time floor, tamper, scope, epoch, expiry, actor, stale revision, rollback passed.");
}
