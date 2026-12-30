/** Day 130: trusted local admin only. No remote IAM or root signer rotation. */
import type {DatabaseSync} from "node:sqlite";
import {createPublicKey,verify} from "node:crypto";
const id=(v:unknown):v is string=>typeof v==="string"&&/^[A-Za-z0-9._:-]{1,128}$/.test(v);
const hash=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const safe=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0;
type Identity={rootId:string;rootKeyId:string};
export type Approval={actor:string;approval:string;operationId:string;expectedRevision:number};
type Key={clientId:string;keyId:string;pem:string;scopes:readonly string[]};
type Tx=<T>(fn:()=>T)=>T;
const bytes=(v:unknown)=>new TextEncoder().encode(JSON.stringify(v));
export function stageKeyFields(identity:Identity,key:Key,approval:Approval){
  return ["agent.root.stage-key.v1",identity.rootId,identity.rootKeyId,key.clientId,key.keyId,key.pem,
    [...key.scopes].sort(),approval.actor,approval.approval,approval.operationId,approval.expectedRevision];
}
export function installLifecycleSchema(db:DatabaseSync){
  db.exec(`
    CREATE TABLE root_key_history(client_id TEXT NOT NULL,key_id TEXT NOT NULL,pem TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('STAGED','ACTIVE','RETIRED','REVOKED')),scopes_json TEXT NOT NULL,PRIMARY KEY(client_id,key_id));
    CREATE TABLE root_revoked_permits(scope TEXT NOT NULL,revision INTEGER NOT NULL,digest TEXT NOT NULL,PRIMARY KEY(scope,revision,digest));
    CREATE TABLE root_admin_audit(seq INTEGER PRIMARY KEY,operation_id TEXT NOT NULL UNIQUE,actor TEXT NOT NULL,approval TEXT NOT NULL,kind TEXT NOT NULL,detail TEXT NOT NULL);
  `);
}
export function seedLifecycle(db:DatabaseSync){
  const keys=db.prepare("SELECT client_id,key_id,pem FROM root_client_keys ORDER BY client_id,key_id").all() as {client_id:string;key_id:string;pem:string}[];
  for(const k of keys){
    const scopes=db.prepare("SELECT scope FROM root_client_scopes WHERE client_id=? AND key_id=? ORDER BY scope").all(k.client_id,k.key_id).map(r=>(r as {scope:string}).scope);
    db.prepare("INSERT INTO root_key_history VALUES(?,?,?,'ACTIVE',?)").run(k.client_id,k.key_id,k.pem,JSON.stringify(scopes));
  }
}
export function lifecycleMethods(db:DatabaseSync,identity:Identity,tx:Tx,
  authorize?:(approval:Approval,kind:string,detail:unknown)=>unknown){
  const status=(client:string,key:string)=>db.prepare("SELECT status,pem,scopes_json FROM root_key_history WHERE client_id=? AND key_id=?").get(client,key) as {status:string;pem:string;scopes_json:string}|undefined;
  const dropActive=(client:string,key:string)=>{
    db.prepare("DELETE FROM root_client_scopes WHERE client_id=? AND key_id=?").run(client,key);
    db.prepare("DELETE FROM root_client_keys WHERE client_id=? AND key_id=?").run(client,key);
  };
  function admin(a:Approval,kind:string,detail:unknown,apply:()=>void){
    return tx(()=>{
      if(!id(a.actor)||!id(a.approval)||!hash(a.operationId)||!safe(a.expectedRevision)||a.expectedRevision>=10000)throw Error("ADMIN_INVALID");
      const meta=db.prepare("SELECT root_id,root_key_id,schema_version,acl_revision FROM root_meta WHERE singleton=1").get() as {root_id:string;root_key_id:string;schema_version:number;acl_revision:number}|undefined;
      if(!meta||meta.root_id!==identity.rootId||meta.root_key_id!==identity.rootKeyId||meta.schema_version!==3)throw Error("ADMIN_IDENTITY");
      if(meta.acl_revision!==a.expectedRevision)throw Error("ADMIN_STALE_REVISION");
      if(db.prepare("SELECT 1 FROM root_admin_audit WHERE operation_id=?").get(a.operationId))throw Error("ADMIN_REPLAY");
      const n=Number((db.prepare("SELECT COUNT(*) AS n FROM root_admin_audit").get() as {n:number}|undefined)?.n);
      if(n>=10000||n!==meta.acl_revision)throw Error("ADMIN_CAPACITY_OR_HISTORY");
      const evidence=authorize?authorize(a,kind,detail):detail;
      apply();
      const next=a.expectedRevision+1;
      db.prepare("INSERT INTO root_admin_audit VALUES(?,?,?,?,?,?)").run(next,a.operationId,a.actor,a.approval,kind,JSON.stringify(evidence));
      db.prepare("UPDATE root_meta SET acl_revision=? WHERE singleton=1").run(next);
      return next;
    });
  }
  return Object.freeze({
    stage(key:Key,a:Approval,proofBase64:string){
      if(!id(key.clientId)||!id(key.keyId)||typeof key.pem!=="string"||key.pem.length>4096||
        !Array.isArray(key.scopes)||key.scopes.length>100||!key.scopes.every(id)||new Set(key.scopes).size!==key.scopes.length||
        typeof proofBase64!=="string"||!/^[A-Za-z0-9+/]{86}==$/.test(proofBase64))throw Error("ADMIN_INVALID");
      const pub=createPublicKey(key.pem);
      const der=pub.export({type:"spki",format:"der"});
      const lines=btoa(Array.from(der,b=>String.fromCharCode(b)).join("")).match(/.{1,64}/g);
      const canonicalPem="-----BEGIN PUBLIC KEY-----\n"+(lines??[]).join("\n")+"\n-----END PUBLIC KEY-----\n";
      if(pub.asymmetricKeyType!=="ed25519"||canonicalPem!==key.pem||
        btoa(atob(proofBase64))!==proofBase64||
        !verify(null,bytes(stageKeyFields(identity,key,a)),key.pem,Uint8Array.from(atob(proofBase64),c=>c.charCodeAt(0))))throw Error("ADMIN_POP_INVALID");
      const scopes=JSON.stringify([...key.scopes].sort());
      return admin(a,"STAGE",[key.clientId,key.keyId,key.pem,scopes],()=>{
        if(status(key.clientId,key.keyId))throw Error("ADMIN_KEY_ID_USED");
        if(Number((db.prepare("SELECT COUNT(*) AS n FROM root_key_history").get() as {n:number}|undefined)?.n)>=10000)throw Error("ADMIN_CAPACITY");
        db.prepare("INSERT INTO root_key_history VALUES(?,?,?,'STAGED',?)").run(key.clientId,key.keyId,key.pem,scopes);
      });
    },
    cutover(client:string,oldKey:string,newKey:string,a:Approval){
      if(!id(client)||!id(oldKey)||!id(newKey)||oldKey===newKey)throw Error("ADMIN_INVALID");
      return admin(a,"CUTOVER",[client,oldKey,newKey],()=>{
        const old=status(client,oldKey),next=status(client,newKey);
        if(old?.status!=="ACTIVE"||next?.status!=="STAGED")throw Error("ADMIN_KEY_STATE");
        // No implicit scope inheritance. The approved staged list is the new list.
        const scopes=JSON.parse(next.scopes_json) as string[];
        if(Number((db.prepare("SELECT COUNT(*) AS n FROM root_client_scopes").get() as {n:number}|undefined)?.n)
          -Number((db.prepare("SELECT COUNT(*) AS n FROM root_client_scopes WHERE client_id=? AND key_id=?").get(client,oldKey) as {n:number}|undefined)?.n)
          +scopes.length>10000)throw Error("ADMIN_CAPACITY");
        dropActive(client,oldKey);
        db.prepare("UPDATE root_key_history SET status='RETIRED' WHERE client_id=? AND key_id=?").run(client,oldKey);
        db.prepare("UPDATE root_key_history SET status='ACTIVE' WHERE client_id=? AND key_id=?").run(client,newKey);
        db.prepare("INSERT INTO root_client_keys VALUES(?,?,?)").run(client,newKey,next.pem);
        for(const scope of scopes)db.prepare("INSERT INTO root_client_scopes VALUES(?,?,?)").run(client,newKey,scope);
      });
    },
    revokeKey(client:string,key:string,a:Approval){
      if(!id(client)||!id(key))throw Error("ADMIN_INVALID");
      return admin(a,"REVOKE_KEY",[client,key],()=>{
        const k=status(client,key);
        if(!k||k.status==="REVOKED")throw Error("ADMIN_KEY_STATE");
        dropActive(client,key);
        db.prepare("UPDATE root_key_history SET status='REVOKED' WHERE client_id=? AND key_id=?").run(client,key);
      });
    },
    revokePermit(scope:string,revision:number,digest:string,a:Approval){
      if(!id(scope)||!safe(revision)||revision===0||!hash(digest))throw Error("ADMIN_INVALID");
      return admin(a,"REVOKE_PERMIT",[scope,revision,digest],()=>{
        if(Number((db.prepare("SELECT COUNT(*) AS n FROM root_revoked_permits").get() as {n:number}|undefined)?.n)>=10000)throw Error("ADMIN_CAPACITY");
        if(Number(db.prepare("DELETE FROM root_permits WHERE scope=? AND revision=? AND digest=?").run(scope,revision,digest).changes)!==1)throw Error("ADMIN_PERMIT_STATE");
        db.prepare("INSERT INTO root_revoked_permits VALUES(?,?,?)").run(scope,revision,digest);
      });
    }
  });
}
