/** Day 125: single-process root ingress lab; not a network IAM or durable transaction. */
import { DatabaseSync } from "node:sqlite";
import { createPublicKey, verify } from "node:crypto";
import { ROOT_DOMAIN, rootSigningFields, type RootRequest, type RootDecision,
  type SignedRootConfig } from "./external-root-lookup-authority.js";
import { installLifecycleSchema, seedLifecycle, lifecycleMethods } from "./root-key-lifecycle.js";
import type { RecoveryWriterTrustWatermark as Pin } from "./recovery-writer-trust-watermark-contract.js";

export const INGRESS_DOMAIN = "agent.lookup.root.ingress.v1";
type Signer = (bytes: Uint8Array) => string; // trusted injected Ed25519 signer, canonical base64
type Client = Readonly<{ clientId:string; clientKeyId:string; publicKeyPem:string; scopes:readonly string[] }>;
const id = (v:unknown): v is string => typeof v === "string" && /^[A-Za-z0-9._:-]{1,128}$/.test(v);
const hash = (v:unknown): v is string => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
const integer = (v:unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const encode = (v:unknown) => new TextEncoder().encode(JSON.stringify(v));
const decodeSignature = (s:unknown) => {
  if(typeof s !== "string" || !/^[A-Za-z0-9+/]{86}==$/.test(s)) throw Error("INGRESS_UNAUTHENTICATED");
  const raw = atob(s);
  if(raw.length !== 64 || btoa(raw) !== s) throw Error("INGRESS_UNAUTHENTICATED");
  return Uint8Array.from(raw,c=>c.charCodeAt(0));
};
const validPin = (p:Pin) => id(p.deploymentId) && integer(p.revision) && p.revision > 0 && hash(p.policySha256);
const pinCopy = (p:Pin):Pin => Object.freeze({deploymentId:p.deploymentId,revision:p.revision,policySha256:p.policySha256});
const pinKey = (p:Pin) => JSON.stringify([p.deploymentId,p.revision,p.policySha256]);
const principalKey = (clientId:string, keyId:string) => JSON.stringify([clientId,keyId]);


function parseIngress(wire:Uint8Array,rootId:string,rootKeyId:string) {
  if(!(wire instanceof Uint8Array)||wire.byteLength===0||wire.byteLength>8192) throw Error("INGRESS_WIRE_INVALID");
  const raw=new TextDecoder("utf-8",{fatal:true}).decode(Uint8Array.from(wire));
  const parsed:unknown=JSON.parse(raw);
  if(!Array.isArray(parsed)||parsed.length!==2||!Array.isArray(parsed[0])||
    parsed[0].length!==12||JSON.stringify(parsed)!==raw) throw Error("INGRESS_WIRE_INVALID");
  const [domain,root,kid,clientId,clientKeyId,op,scope,revision,digest,nonce,issuedAt,expiresAt]=parsed[0] as unknown[];
  if(domain!==INGRESS_DOMAIN||root!==rootId||kid!==rootKeyId||op!=="observe"||
    !id(clientId)||!id(clientKeyId)||!id(scope)||!integer(revision)||revision===0||
    !hash(digest)||!hash(nonce)||!integer(issuedAt)||!integer(expiresAt)||
    expiresAt<=issuedAt||expiresAt-issuedAt>60_000) throw Error("INGRESS_WIRE_INVALID");
  return {fields:parsed[0],signature:parsed[1] as unknown,clientId,clientKeyId,scope,revision,digest,nonce,issuedAt,expiresAt};
}

export function signRootIngress(request:RootRequest, clientId:string, clientKeyId:string,
  issuedAt:number, expiresAt:number, sign:Signer):Uint8Array {
  const payload = [INGRESS_DOMAIN,request.rootId,request.keyId,clientId,clientKeyId,
    "observe",request.deploymentId,request.revision,request.policySha256,request.nonce,issuedAt,expiresAt];
  return encode([payload,sign(encode(payload))]);
}
export function createSignedRootIngressTransport(config:{
  clientId:string; clientKeyId:string; clock:()=>number; sign:Signer;
  send:(wire:Uint8Array,signal:AbortSignal)=>Promise<Uint8Array>
}):SignedRootConfig["transport"] {
  const {clientId,clientKeyId,clock,sign,send}=config;
  if(!id(clientId)||!id(clientKeyId)) throw Error("INGRESS_CONFIG_INVALID");
  return {async fetch(request,signal) {
    signal.throwIfAborted();
    const now=clock();
    if(!integer(now)||!integer(now+30_000)) throw Error("INGRESS_CLOCK_INVALID");
    const wire=signRootIngress(request,clientId,clientKeyId,now,now+30_000,sign);
    signal.throwIfAborted();
    return send(wire,signal);
  }};
}

/** Trusted fixture setup and admin methods must never be exposed to untrusted RPC.
 * Synchronous single-isolate critical section; a real implementation needs a durable
 * transaction over ACL, permit, nonce, watermark and audit. No expiry GC in this lab.
 */
export function createRootAdmissionLab(config:{
  rootId:string; rootKeyId:string; clock:()=>number; signReceipt:Signer;
  clients:readonly Client[]; seeds:readonly Pin[]; permits:readonly Pin[]
}) {
  const {rootId,rootKeyId,clock,signReceipt}=config;
  if(!id(rootId)||!id(rootKeyId)) throw Error("INGRESS_CONFIG_INVALID");
  const clients=new Map<string,{pem:string;scopes:Set<string>}>();
  for(const c of config.clients) {
    const k=principalKey(c.clientId,c.clientKeyId);
    if(!id(c.clientId)||!id(c.clientKeyId)||clients.has(k)||!c.scopes.every(id)||
      !c.publicKeyPem.startsWith("-----BEGIN PUBLIC KEY-----")||
      createPublicKey(c.publicKeyPem).asymmetricKeyType!=="ed25519") throw Error("INGRESS_CONFIG_INVALID");
    clients.set(k,{pem:c.publicKeyPem,scopes:new Set(c.scopes)});
  }
  const pins=new Map<string,Pin>();
  for(const seed of config.seeds) {
    if(!validPin(seed)||pins.has(seed.deploymentId)) throw Error("INGRESS_CONFIG_INVALID");
    pins.set(seed.deploymentId,pinCopy(seed));
  }
  const permits=new Set<string>();
  for(const p of config.permits) {
    if(!validPin(p)) throw Error("INGRESS_CONFIG_INVALID");
    permits.add(pinKey(p));
  }
  const nonces=new Set<string>();
  const audit:Array<Readonly<{clientId:string;clientKeyId:string;deploymentId:string;revision:number;policySha256:string;aclRevision:number;decision:RootDecision}>>=[];
  let aclRevision=0;
  return {
    revoke(clientId:string,clientKeyId:string) {
      clients.delete(principalKey(clientId,clientKeyId)); aclRevision++;
    },
    // Trusted fixture inspection only; do not expose this to untrusted RPC.
    auditRecords() { return Object.freeze(audit.slice()); },
    snapshot(deploymentId:string) {
      return {pin:pins.get(deploymentId),nonceCount:nonces.size,auditCount:audit.length,aclRevision};
    },
    handle(wire:Uint8Array,signal:AbortSignal):Uint8Array {
      signal.throwIfAborted();
      const {fields,signature,clientId,clientKeyId,scope,revision,digest,nonce,issuedAt,expiresAt}=parseIngress(wire,rootId,rootKeyId);
      const now=clock();
      if(!integer(now)||!integer(now+30_000)||now<issuedAt||now>=expiresAt) throw Error("INGRESS_EXPIRED");
      const client=clients.get(principalKey(clientId,clientKeyId));
      if(!client||!verify(null,encode(fields),client.pem,decodeSignature(signature)))
        throw Error("INGRESS_UNAUTHENTICATED");
      // No await, user callback or remote I/O between ACL lookup and commit.
      if(!client.scopes.has(scope)) throw Error("INGRESS_FORBIDDEN");
      const next=pinCopy({deploymentId:scope,revision,policySha256:digest});
      if(!permits.has(pinKey(next))) throw Error("INGRESS_EVIDENCE_DENIED");
      const nonceKey=JSON.stringify([clientId,nonce]);
      if(nonces.has(nonceKey)) throw Error("INGRESS_REPLAY");
      if(nonces.size>=10_000) throw Error("INGRESS_CAPACITY");
      signal.throwIfAborted();
      const current=pins.get(scope);
      const decision:RootDecision=!current?"MISSING":revision<current.revision?"ROLLBACK":
        revision===current.revision?(digest===current.policySha256?"MATCH":"CONFLICT"):"ADVANCED";
      nonces.add(nonceKey);
      if(decision==="ADVANCED") pins.set(scope,next);
      audit.push(Object.freeze({clientId,clientKeyId,deploymentId:scope,revision,
        policySha256:digest,aclRevision,decision}));
      // Receipt signing follows commit. If it fails, the caller sees an unknown
      // outcome; neither the watermark nor consumed nonce is rolled back.
      const request:RootRequest={...next,domain:ROOT_DOMAIN,rootId,keyId:rootKeyId,nonce};
      const payload=rootSigningFields(request,decision,now,now+30_000);
      return encode({payload,signatureBase64:signReceipt(encode(payload))});
    }
  };
}

/** Day 126: dedicated trusted connection; opt-in SQLite lab, not a deployed
 * service or protection against restoration of the entire root database. */
type DurableRootConfig={rootId:string;rootKeyId:string;clock:()=>number;signReceipt:Signer};
type RootSeed={rootId:string;rootKeyId:string;clients:readonly Client[];seeds:readonly Pin[];permits:readonly Pin[]};
export function rootTx<T>(db:DatabaseSync,fn:()=>T):T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const value=fn();
    db.exec("COMMIT");
    return value;
  } catch(error) {
    try { db.exec("ROLLBACK"); } catch { /* preserve original failure */ }
    throw error;
  }
}
const count=(db:DatabaseSync,sql:string)=>(db.prepare(sql).get() as {n:number}).n;
function readMeta(db:DatabaseSync,rootId:string,rootKeyId:string,version:1|2|3=1):number {
  const row=db.prepare("SELECT root_id,root_key_id,schema_version,acl_revision FROM root_meta WHERE singleton=1").get() as
    {root_id:string;root_key_id:string;schema_version:number;acl_revision:number}|undefined;
  if(!row||row.root_id!==rootId||row.root_key_id!==rootKeyId||row.schema_version!==version||!integer(row.acl_revision))
    throw Error("INGRESS_DB_IDENTITY");
  return row.acl_revision;
}
function readPin(db:DatabaseSync,scope:string):Pin|undefined {
  const row=db.prepare("SELECT deployment_id AS deploymentId,revision,digest AS policySha256 FROM root_watermarks WHERE deployment_id=?").get(scope) as Pin|undefined;
  if(row&&!validPin(row)) throw Error("INGRESS_DB_PIN_INVALID");
  return row?pinCopy(row):undefined;
}
/** Explicit trusted setup; never called by open/handle. Existing schema is not replaced. */
export function provisionSQLiteRootAdmission(db:DatabaseSync,seed:RootSeed,version:1|2|3=1):void {
  if(version!==1&&version!==2&&version!==3)throw Error("INGRESS_DB_IDENTITY");
  if(!id(seed.rootId)||!id(seed.rootKeyId)) throw Error("INGRESS_CONFIG_INVALID");
  db.exec("PRAGMA busy_timeout=100; PRAGMA synchronous=FULL");
  rootTx(db,()=>{
    db.exec(`
      CREATE TABLE root_meta(singleton INTEGER PRIMARY KEY CHECK(singleton=1),root_id TEXT NOT NULL,root_key_id TEXT NOT NULL,schema_version INTEGER NOT NULL,acl_revision INTEGER NOT NULL);
      CREATE TABLE root_client_keys(client_id TEXT NOT NULL,key_id TEXT NOT NULL,pem TEXT NOT NULL,PRIMARY KEY(client_id,key_id));
      CREATE TABLE root_client_scopes(client_id TEXT NOT NULL,key_id TEXT NOT NULL,scope TEXT NOT NULL,PRIMARY KEY(client_id,key_id,scope));
      CREATE TABLE root_permits(scope TEXT NOT NULL,revision INTEGER NOT NULL,digest TEXT NOT NULL,PRIMARY KEY(scope,revision,digest));
      CREATE TABLE root_watermarks(deployment_id TEXT PRIMARY KEY,revision INTEGER NOT NULL,digest TEXT NOT NULL);
      CREATE TABLE root_nonces(client_id TEXT NOT NULL,nonce TEXT NOT NULL,expires_at INTEGER NOT NULL,PRIMARY KEY(client_id,nonce));
      CREATE TABLE root_admission_audit(seq INTEGER PRIMARY KEY,client_id TEXT NOT NULL,key_id TEXT NOT NULL,scope TEXT NOT NULL,revision INTEGER NOT NULL,digest TEXT NOT NULL,acl_revision INTEGER NOT NULL,decision TEXT NOT NULL,nonce TEXT NOT NULL,UNIQUE(client_id,nonce));
    `);
    db.prepare("INSERT INTO root_meta VALUES(1,?,?,?,0)").run(seed.rootId,seed.rootKeyId,version);
    // v2 is explicitly provisioned on a new database, never auto-migrated.
    if(version>=2)db.exec(`
      ALTER TABLE root_meta ADD COLUMN time_floor INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE root_admission_audit ADD COLUMN expires_at INTEGER NOT NULL DEFAULT 0;
    `);
    if(version===3)installLifecycleSchema(db);
    for(const c of seed.clients) {
      if(!id(c.clientId)||!id(c.clientKeyId)||!c.scopes.every(id)||
        !c.publicKeyPem.startsWith("-----BEGIN PUBLIC KEY-----")||
        createPublicKey(c.publicKeyPem).asymmetricKeyType!=="ed25519")throw Error("INGRESS_CONFIG_INVALID");
      db.prepare("INSERT INTO root_client_keys VALUES(?,?,?)").run(c.clientId,c.clientKeyId,c.publicKeyPem);
      for(const scope of new Set(c.scopes))db.prepare("INSERT INTO root_client_scopes VALUES(?,?,?)").run(c.clientId,c.clientKeyId,scope);
    }
    for(const p of seed.seeds) {
      if(!validPin(p))throw Error("INGRESS_CONFIG_INVALID");
      db.prepare("INSERT INTO root_watermarks VALUES(?,?,?)").run(p.deploymentId,p.revision,p.policySha256);
    }
    for(const p of seed.permits) {
      if(!validPin(p))throw Error("INGRESS_CONFIG_INVALID");
      db.prepare("INSERT OR IGNORE INTO root_permits VALUES(?,?,?)").run(p.deploymentId,p.revision,p.policySha256);
    }
    if(version===3)seedLifecycle(db);
  });
}
/** Connection ownership/file identity are trusted caller responsibilities.
 * Clock must be synchronous and non-reentrant. No nonce GC. */
export const NONCE_RETENTION_GRACE_MS=5000;
function readTimeFloor(db:DatabaseSync):number {
  const row=db.prepare("SELECT time_floor FROM root_meta WHERE singleton=1").get() as {time_floor:number}|undefined;
  if(!row||!integer(row.time_floor))throw Error("INGRESS_CLOCK_INVALID");
  return row.time_floor;
}
function checkTimeFloor(db:DatabaseSync,now:number):void {
  if(!integer(now)||!integer(now+30_000))throw Error("INGRESS_CLOCK_INVALID");
  if(now<readTimeFloor(db))throw Error("INGRESS_CLOCK_ROLLBACK");
}
export function openSQLiteRootAdmission(db:DatabaseSync,config:DurableRootConfig,version:1|2|3=1) {
  if(version!==1&&version!==2&&version!==3)throw Error("INGRESS_DB_IDENTITY");
  const {rootId,rootKeyId,clock,signReceipt}=config;
  if(!id(rootId)||!id(rootKeyId))throw Error("INGRESS_CONFIG_INVALID");
  readMeta(db,rootId,rootKeyId,version);
  if(version>=2)readTimeFloor(db);
  db.exec("PRAGMA busy_timeout=100; PRAGMA synchronous=FULL");
  const lifecycle=version===3?lifecycleMethods(db,config,fn=>rootTx(db,fn)):undefined;
  return {
    lifecycle,
    revoke(clientId:string,clientKeyId:string) {
      if(version===3)throw Error("INGRESS_USE_LIFECYCLE");
      rootTx(db,()=>{
        const revision=readMeta(db,rootId,rootKeyId,version);
        if(!integer(revision+1))throw Error("INGRESS_ACL_OVERFLOW");
        db.prepare("DELETE FROM root_client_scopes WHERE client_id=? AND key_id=?").run(clientId,clientKeyId);
        db.prepare("DELETE FROM root_client_keys WHERE client_id=? AND key_id=?").run(clientId,clientKeyId);
        db.prepare("UPDATE root_meta SET acl_revision=? WHERE singleton=1").run(revision+1);
      });
    },
    snapshot(scope:string) {
      return rootTx(db,()=>({
        pin:readPin(db,scope),
        nonceCount:count(db,"SELECT COUNT(*) AS n FROM root_nonces"),
        auditCount:count(db,"SELECT COUNT(*) AS n FROM root_admission_audit"),
        aclRevision:readMeta(db,rootId,rootKeyId,version)
      }));
    },
    // Trusted maintenance only; never expose this method on the public transport.
    pruneExpiredNonces(batch=100) {
      if(version<2||!integer(batch)||batch<1||batch>1000)throw Error("INGRESS_RETENTION_CONFIG");
      return rootTx(db,()=>{
        readMeta(db,rootId,rootKeyId,version);
        const now=clock();
        checkTimeFloor(db,now);
        const cutoff=now-NONCE_RETENTION_GRACE_MS;
        db.prepare("UPDATE root_meta SET time_floor=? WHERE singleton=1").run(now);
        // Only delete hot rows backed by exact historical consumption evidence.
        const removed=db.prepare(`DELETE FROM root_nonces WHERE (client_id,nonce) IN (
          SELECT n.client_id,n.nonce FROM root_nonces n JOIN root_admission_audit a
          ON a.client_id=n.client_id AND a.nonce=n.nonce AND a.expires_at=n.expires_at
          WHERE n.expires_at<=? ORDER BY n.expires_at,n.client_id,n.nonce LIMIT ?
        )`).run(cutoff,batch).changes;
        return {removed:Number(removed),timeFloor:now};
      });
    },
    handle(wire:Uint8Array,signal:AbortSignal):Uint8Array {
      signal.throwIfAborted();
      const {fields,signature,clientId,clientKeyId,scope,revision,digest,nonce,issuedAt,expiresAt}=parseIngress(wire,rootId,rootKeyId);
      const next=pinCopy({deploymentId:scope,revision,policySha256:digest});
      const result=rootTx(db,()=>{
        const aclRevision=readMeta(db,rootId,rootKeyId,version);
        const now=clock();
        if(version>=2)checkTimeFloor(db,now);
        if(!integer(now)||!integer(now+30_000)||now<issuedAt||now>=expiresAt)throw Error("INGRESS_EXPIRED");
        const key=db.prepare("SELECT pem FROM root_client_keys WHERE client_id=? AND key_id=?").get(clientId,clientKeyId) as {pem:string}|undefined;
        if(!key||!verify(null,encode(fields),key.pem,decodeSignature(signature)))throw Error("INGRESS_UNAUTHENTICATED");
        if(!db.prepare("SELECT 1 FROM root_client_scopes WHERE client_id=? AND key_id=? AND scope=?").get(clientId,clientKeyId,scope))throw Error("INGRESS_FORBIDDEN");
        if(!db.prepare("SELECT 1 FROM root_permits WHERE scope=? AND revision=? AND digest=?").get(scope,revision,digest))throw Error("INGRESS_EVIDENCE_DENIED");
        if(db.prepare("SELECT 1 FROM root_nonces WHERE client_id=? AND nonce=?").get(clientId,nonce))throw Error("INGRESS_REPLAY");
        if(version>=2&&db.prepare("SELECT 1 FROM root_admission_audit WHERE client_id=? AND nonce=?").get(clientId,nonce))throw Error("INGRESS_REPLAY");
        if(count(db,"SELECT COUNT(*) AS n FROM root_nonces")>=10_000||
          (version>=2&&count(db,"SELECT COUNT(*) AS n FROM root_admission_audit")>=10_000))throw Error("INGRESS_CAPACITY");
        signal.throwIfAborted();
        const current=readPin(db,scope);
        const decision:RootDecision=!current?"MISSING":revision<current.revision?"ROLLBACK":
          revision===current.revision?(digest===current.policySha256?"MATCH":"CONFLICT"):"ADVANCED";
        db.prepare("INSERT INTO root_nonces VALUES(?,?,?)").run(clientId,nonce,expiresAt);
        if(decision==="ADVANCED")db.prepare("UPDATE root_watermarks SET revision=?,digest=? WHERE deployment_id=?").run(revision,digest,scope);
        if(version>=2){
          db.prepare("INSERT INTO root_admission_audit(client_id,key_id,scope,revision,digest,acl_revision,decision,nonce,expires_at) VALUES(?,?,?,?,?,?,?,?,?)")
            .run(clientId,clientKeyId,scope,revision,digest,aclRevision,decision,nonce,expiresAt);
          db.prepare("UPDATE root_meta SET time_floor=? WHERE singleton=1").run(now);
        }else db.prepare("INSERT INTO root_admission_audit(client_id,key_id,scope,revision,digest,acl_revision,decision,nonce) VALUES(?,?,?,?,?,?,?,?)")
          .run(clientId,clientKeyId,scope,revision,digest,aclRevision,decision,nonce);
        return {decision,now};
      });
      const request:RootRequest={...next,domain:ROOT_DOMAIN,rootId,keyId:rootKeyId,nonce};
      const payload=rootSigningFields(request,result.decision,result.now,result.now+30_000);
      return encode({payload,signatureBase64:signReceipt(encode(payload))});
    }
  };
}
