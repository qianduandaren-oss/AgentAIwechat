/** Day 127: sealed/offline startup experiment; NOT online checkpointing or a production fence. */
import { DatabaseSync } from "node:sqlite";
import { createHash, createPublicKey, randomBytes, verify } from "node:crypto";
import { openSQLiteRootAdmission, provisionSQLiteRootAdmission, NONCE_RETENTION_GRACE_MS } from "./root-ingress.js";

const DOMAIN="agent.lookup.root.recovery-witness.v1";
const STATE_DOMAIN="agent.lookup.root.state.v1";
const encode=(v:unknown)=>new TextEncoder().encode(JSON.stringify(v));
const sha=(v:unknown)=>createHash("sha256").update(encode(v)).digest("hex");
const id=(v:unknown)=>typeof v==="string"&&/^[A-Za-z0-9._:-]{1,128}$/.test(v);
const hash=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const integer=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0;
const positive=(v:unknown)=>integer(v)&&v>0;
const pem=(v:unknown)=>typeof v==="string"&&v.length<=4096&&/^[\x0a\x0d\x20-\x7e]+$/.test(v)&&
  v.startsWith("-----BEGIN PUBLIC KEY-----")&&createPublicKey(v).asymmetricKeyType==="ed25519";
const decision=(v:unknown)=>["MATCH","ADVANCED","ROLLBACK","CONFLICT","MISSING"].includes(v as string);
type Check=(v:unknown)=>boolean;
type Spec={name:string;columns:string[];order:string;checks:Check[]};
const specs:Spec[]=[
  {name:"root_meta",columns:["singleton","root_id","root_key_id","schema_version","acl_revision"],order:"singleton",checks:[v=>v===1,id,id,v=>v===1,integer]},
  {name:"root_client_keys",columns:["client_id","key_id","pem"],order:"client_id,key_id",checks:[id,id,pem]},
  {name:"root_client_scopes",columns:["client_id","key_id","scope"],order:"client_id,key_id,scope",checks:[id,id,id]},
  {name:"root_permits",columns:["scope","revision","digest"],order:"scope,revision,digest",checks:[id,positive,hash]},
  {name:"root_watermarks",columns:["deployment_id","revision","digest"],order:"deployment_id",checks:[id,positive,hash]},
  {name:"root_nonces",columns:["client_id","nonce","expires_at"],order:"client_id,nonce",checks:[id,hash,positive]},
  {name:"root_admission_audit",columns:["seq","client_id","key_id","scope","revision","digest","acl_revision","decision","nonce"],order:"seq",checks:[positive,id,id,id,positive,hash,integer,decision,hash]}
];
const schema=(db:DatabaseSync)=>db.prepare(
  "SELECT type,name,tbl_name,sql FROM main.sqlite_schema ORDER BY type,name LIMIT 100"
).all().map(raw=>{
  const r=raw as Record<string,unknown>;
  return [r.type,r.name,r.tbl_name,r.sql];
});
// Derive the expected schema ONLY from trusted versioned code on a new scratch DB.
// Never derive the expected schema or witness checkpoint from the candidate.
function expectedSchema(version:1|2|3){
  const scratch=new DatabaseSync(":memory:");
  try{
    provisionSQLiteRootAdmission(scratch,{rootId:"schema-fixture",rootKeyId:"schema-key",
      clients:[],seeds:[],permits:[]},version);
    return schema(scratch);
  }finally{scratch.close();}
}

/** No writers / exclusive ownership is a trusted operational precondition.
 * Fixed table/column/PK order, one stable snapshot. Bounded fixture size.
 * Throws rather than returning a partial digest.
 */
type RootCommitments={stateDigest:string;auditCount:number;auditHead:string;prefixHead:string;adminCount?:number;adminHead?:string;adminPrefixHead?:string};
export function canonicalRootStateDigest(db:DatabaseSync,rootId:string,rootKeyId:string,version:1|2|3=1):string {
  return readRootCommitments(db,rootId,rootKeyId,version).stateDigest;
}
/** Day 129: both commitments from the exact same validated transaction.
 * prefixCount is the independent anchor's prior auditCount.
 */
export function canonicalRootAuditCommitments(db:DatabaseSync,rootId:string,rootKeyId:string,prefixCount=0):RootCommitments {
  return readRootCommitments(db,rootId,rootKeyId,2,prefixCount);
}
export function canonicalRootV3Commitments(db:DatabaseSync,rootId:string,rootKeyId:string,prefixCount=0,adminPrefixCount=0){
  const c=readRootCommitments(db,rootId,rootKeyId,3,prefixCount,adminPrefixCount);
  return {...c,adminCount:c.adminCount!,adminHead:c.adminHead!,adminPrefixHead:c.adminPrefixHead!};
}
function readRootCommitments(db:DatabaseSync,rootId:string,rootKeyId:string,version:1|2|3,prefixCount?:number,adminPrefixCount?:number):RootCommitments {
  const stateSpecs:Spec[]=version>=2?specs.map(s=>s.name==="root_meta"
    ?{...s,columns:[...s.columns,"time_floor"],checks:[...s.checks.slice(0,3),(v:unknown)=>v===version,integer,integer]}
    :s.name==="root_admission_audit"
    ?{...s,columns:[...s.columns,"expires_at"],checks:[...s.checks,positive]}
    :s):specs;
  if(version===3)stateSpecs.push(
    {name:"root_key_history",columns:["client_id","key_id","pem","status","scopes_json"],order:"client_id,key_id",checks:[id,id,pem,v=>["STAGED","ACTIVE","RETIRED","REVOKED"].includes(v as string),v=>typeof v==="string"&&v.length<=200000]},
    {name:"root_revoked_permits",columns:["scope","revision","digest"],order:"scope,revision,digest",checks:[id,positive,hash]},
    {name:"root_admin_audit",columns:["seq","operation_id","actor","approval","kind","detail"],order:"seq",checks:[positive,hash,id,id,v=>["STAGE","CUTOVER","REVOKE_KEY","REVOKE_PERMIT"].includes(v as string),v=>typeof v==="string"&&v.length<=200000]}
  );
  let begun=false;
  try{
    if(!id(rootId)||!id(rootKeyId)||(version!==1&&version!==2&&version!==3))throw Error("identity");
    db.exec("BEGIN IMMEDIATE"); begun=true;
    // The legacy handler uses unqualified table names; reject TEMP shadowing/attachments.
    const databases=db.prepare("PRAGMA database_list").all() as Record<string,unknown>[];
    if(databases.some(r=>r.name!=="main"&&r.name!=="temp")||
       db.prepare("SELECT name FROM temp.sqlite_schema LIMIT 1").all().length!==0)throw Error("connection");
    const integrity=db.prepare("PRAGMA main.integrity_check").all() as Record<string,unknown>[];
    if(integrity.length!==1||Object.values(integrity[0])[0]!=="ok"||
       db.prepare("PRAGMA main.foreign_key_check").all().length!==0)throw Error("integrity");
    const actualSchema=schema(db);
    if(JSON.stringify(actualSchema)!==JSON.stringify(expectedSchema(version)))throw Error("schema");
    const tables=stateSpecs.map(s=>{
      const rows=db.prepare("SELECT "+s.columns.join(",")+" FROM main."+s.name+
        " ORDER BY "+s.order+" LIMIT 10001").all().map(raw=>{
        const r=raw as Record<string,unknown>;
        const row=s.columns.map(c=>r[c]);
        if(!row.every((v,i)=>s.checks[i](v)))throw Error("row");
        return row;
      });
      if(rows.length>10000)throw Error("capacity");
      return rows;
    });
    const [meta,keys,scopes,,,nonces,audit]=tables;
    if(meta.length!==1||meta[0][1]!==rootId||meta[0][2]!==rootKeyId)throw Error("meta");
    const principals=new Set(keys.map(r=>JSON.stringify(r.slice(0,2))));
    if(scopes.some(r=>!principals.has(JSON.stringify(r.slice(0,2)))))throw Error("scope");
    const consumed=new Map(nonces.map(r=>[JSON.stringify(r.slice(0,2)),r[2]]));
    if(audit.some(r=>(r[6] as number)>(meta[0][4] as number)))throw Error("audit");
    if(version===1){
      if(audit.length!==nonces.length||audit.some(r=>!consumed.has(JSON.stringify([r[1],r[8]]))))throw Error("audit");
    }else{
      const historical=new Map(audit.map(r=>[JSON.stringify([r[1],r[8]]),r[9]]));
      for(const [key,expiry] of consumed)if(historical.get(key)!==expiry)throw Error("hot history");
      const floor=meta[0][5] as number;
      for(const [key,expiry] of historical)
        if(!consumed.has(key)&&(expiry as number)>floor-NONCE_RETENTION_GRACE_MS)throw Error("premature prune");
    }
    let adminCount:number|undefined,adminHead:string|undefined,adminPrefixHead:string|undefined;
    if(version===3){
      const [history,revoked,admin]=tables.slice(7);
      const activeKeys=history.filter(r=>r[3]==="ACTIVE").map(r=>r.slice(0,3));
      if(JSON.stringify(activeKeys)!==JSON.stringify(keys))throw Error("key projection");
      const expectedScopes:unknown[][]=[];
      for(const r of history){
        const list:unknown=JSON.parse(r[4] as string);
        if(!Array.isArray(list)||!list.every(id)||new Set(list).size!==list.length||
          JSON.stringify([...list].sort())!==r[4])throw Error("scope list");
        if(r[3]==="ACTIVE")for(const s of list)expectedScopes.push([r[0],r[1],s]);
      }
      const ordered=(rows:unknown[][])=>rows.map(r=>JSON.stringify(r)).sort();
      if(JSON.stringify(ordered(expectedScopes))!==JSON.stringify(ordered(scopes)))throw Error("scope projection");
      const revokedSet=new Set(revoked.map(r=>JSON.stringify(r)));
      if(tables[3].some(r=>revokedSet.has(JSON.stringify(r))))throw Error("permit projection");
      const known=new Set(history.map(r=>JSON.stringify(r.slice(0,2))));
      if(audit.some(r=>!known.has(JSON.stringify(r.slice(1,3)))))throw Error("historical key");
      if(admin.length!==meta[0][4])throw Error("admin revision");
      adminCount=admin.length;
      const n=adminPrefixCount??0;
      if(!integer(n)||n>admin.length)throw Error("admin prefix");
      adminHead=sha(["agent.root.admin.genesis.v1",rootId,rootKeyId,3]);
      if(n===0)adminPrefixHead=adminHead;
      for(let i=0;i<admin.length;i++){
        if(admin[i][0]!==i+1||JSON.stringify(JSON.parse(admin[i][5] as string))!==admin[i][5])throw Error("admin sequence");
        adminHead=sha(["agent.root.admin.link.v1",adminHead,admin[i]]);
        if(i+1===n)adminPrefixHead=adminHead;
      }
    }
    const digest=sha([version===1?STATE_DOMAIN:"agent.lookup.root.state.v"+version,rootId,rootKeyId,sha(actualSchema),
      stateSpecs.map((s,i)=>[s.name,s.columns,tables[i]])]);
    let auditHead="",prefixHead="";
    if(prefixCount!==undefined){
      if(!integer(prefixCount)||prefixCount>audit.length)throw Error("audit prefix length");
      auditHead=sha(["agent.root.audit.genesis.v1",rootId,rootKeyId,version]);
      if(prefixCount===0)prefixHead=auditHead;
      for(let i=0;i<audit.length;i++){
        if(audit[i][0]!==i+1)throw Error("audit sequence");
        auditHead=sha(["agent.root.audit.link.v1",auditHead,audit[i]]);
        if(i+1===prefixCount)prefixHead=auditHead;
      }
    }
    db.exec("COMMIT"); begun=false;
    return {stateDigest:digest,auditCount:audit.length,auditHead,prefixHead,...(version===3?{adminCount,adminHead,adminPrefixHead}:{})};
  }catch{
    if(begun)try{db.exec("ROLLBACK");}catch{/* caller must quarantine connection */}
    throw Error("ROOT_RECOVERY_INTEGRITY_FAILED");
  }
}

export type RecoveryChallenge=Readonly<{rootId:string;rootKeyId:string;challenge:string}>;
export type SealStatus="SEALED"|"UNSEALED"|"UNKNOWN";
export function recoveryWitnessFields(r:RecoveryChallenge,witnessKeyId:string,generation:number,
  digest:string,status:SealStatus,noPending:boolean,issuedAt:number,expiresAt:number){
  return [DOMAIN,r.rootId,r.rootKeyId,witnessKeyId,r.challenge,generation,digest,status,noPending,issuedAt,expiresAt];
}
type Witness={
  keyId:string;publicKeyPem:string;spkiSha256:string;
  fetch:(request:RecoveryChallenge,signal:AbortSignal)=>Promise<Uint8Array>;
};
type RootConfig=Parameters<typeof openSQLiteRootAdmission>[1];
type Handler=ReturnType<typeof openSQLiteRootAdmission>;

/** One startup handoff for an offline sealed fixture.
 * The caller guarantees exclusive ownership before/during/after the gate.
 * The witness must be independent, current, and know no commits are pending;
 * this adapter does not implement the protocol that establishes that assertion.
 */
export async function openVerifiedRootAdmission(db:DatabaseSync,config:RootConfig,
  witness:Witness,timeoutMs=1000,version:1|2=1):Promise<Handler>{
  const {rootId,rootKeyId,clock,signReceipt}=config;
  const {keyId,publicKeyPem,spkiSha256}=witness;
  const fetch=witness.fetch.bind(witness);
  try{
    const key=createPublicKey(publicKeyPem);
    if(!id(keyId)||!hash(spkiSha256)||!pem(publicKeyPem)||
       createHash("sha256").update(key.export({type:"spki",format:"der"})).digest("hex")!==spkiSha256)
      throw Error("key");
  }catch{throw Error("ROOT_RECOVERY_EVIDENCE_INVALID");}
  if(!integer(timeoutMs)||timeoutMs<1||timeoutMs>30000)throw Error("ROOT_RECOVERY_UNAVAILABLE");
  const local=canonicalRootStateDigest(db,rootId,rootKeyId,version);
  const request:RecoveryChallenge=Object.freeze({rootId,rootKeyId,challenge:
    Array.from(randomBytes(32),b=>b.toString(16).padStart(2,"0")).join("")});
  const controller=new AbortController();
  const deadline=performance.now()+timeoutMs;
  let timer:ReturnType<typeof setTimeout>|undefined;
  let wire:Uint8Array;
  try{
    const timeout=new Promise<never>((_,reject)=>{
      timer=setTimeout(()=>{reject(Error("timeout"));controller.abort();},timeoutMs);
    });
    wire=await Promise.race([Promise.resolve().then(()=>fetch(request,controller.signal)),timeout]);
    if(performance.now()>=deadline)throw Error("timeout");
  }catch{controller.abort();throw Error("ROOT_RECOVERY_UNAVAILABLE");}
  finally{if(timer!==undefined)clearTimeout(timer);}
  let generation:number,digest:string,status:SealStatus,noPending:boolean,issuedAt:number,expiresAt:number;
  try{
    if(!(wire instanceof Uint8Array)||wire.byteLength===0||wire.byteLength>8192)throw Error("wire");
    const raw=new TextDecoder("utf-8",{fatal:true}).decode(Uint8Array.from(wire));
    const envelope:unknown=JSON.parse(raw);
    if(!Array.isArray(envelope)||envelope.length!==2||!Array.isArray(envelope[0])||
       envelope[0].length!==11||JSON.stringify(envelope)!==raw)throw Error("shape");
    const [domain,root,rootKid,kid,challenge,g,d,s,pending,i,e]=envelope[0] as unknown[];
    if(domain!==DOMAIN||root!==rootId||rootKid!==rootKeyId||kid!==keyId||
       challenge!==request.challenge||!positive(g)||!hash(d)||
       (s!=="SEALED"&&s!=="UNSEALED"&&s!=="UNKNOWN")||typeof pending!=="boolean"||
       !integer(i)||!integer(e)||e<=i||e-i>60000)throw Error("binding");
    const sig:unknown=envelope[1];
    if(typeof sig!=="string"||!/^[A-Za-z0-9+/]{86}==$/.test(sig))throw Error("signature");
    const decoded=atob(sig);
    if(decoded.length!==64||btoa(decoded)!==sig||
       !verify(null,encode(envelope[0]),publicKeyPem,Uint8Array.from(decoded,c=>c.charCodeAt(0))))throw Error("signature");
    generation=g as number;digest=d;status=s;noPending=pending;issuedAt=i;expiresAt=e;
    const now=clock();
    if(!integer(now)||now<issuedAt||now>=expiresAt)throw Error("expiry");
  }catch{throw Error("ROOT_RECOVERY_EVIDENCE_INVALID");}
  // A valid signature does not establish that an unsealed state is safe.
  if(status!=="SEALED"||!noPending)throw Error("ROOT_RECOVERY_UNCERTAIN");
  if(digest!==local||canonicalRootStateDigest(db,rootId,rootKeyId,version)!==local)
    throw Error("ROOT_RECOVERY_STATE_MISMATCH");
  const now=clock();
  if(!integer(now)||now<issuedAt||now>=expiresAt)throw Error("ROOT_RECOVERY_EVIDENCE_INVALID");
  // generation is signed and validated, but freshness depends on the independent
  // witness answering the challenge with its current generation, not local counters.
  void generation;
  if(version===2){
    const row=db.prepare("SELECT time_floor FROM main.root_meta WHERE singleton=1").get() as {time_floor:number}|undefined;
    if(!row||!integer(row.time_floor)||now<row.time_floor)throw Error("ROOT_RECOVERY_UNCERTAIN");
  }
  return openSQLiteRootAdmission(db,{rootId,rootKeyId,clock,signReceipt},version);
}
