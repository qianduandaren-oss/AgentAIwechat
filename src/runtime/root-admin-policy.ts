/** Day 132: fixed policy snapshot for the opt-in pinned root lab. */
import {createHash,createPublicKey} from "node:crypto";
import type {AdminPolicy} from "./root-admin-command.js";
const id=(v:unknown):v is string=>typeof v==="string"&&/^[A-Za-z0-9._:-]{1,128}$/.test(v);
const kinds=["STAGE","CUTOVER","REVOKE_KEY","REVOKE_PERMIT"];
const fail=():never=>{throw Error("ADMIN_POLICY_INVALID");};
function exact(v:object,keys:string[]){
  if(!v||Object.keys(v).sort().join(",")!==keys.sort().join(","))fail();
}
function set(v:readonly string[]):readonly string[]{
  if(!Array.isArray(v)||v.length>100||!v.every(id)||new Set(v).size!==v.length)fail();
  return Object.freeze([...v].sort());
}
export function snapshotAdminPolicy(input:AdminPolicy){
  exact(input,["version","issuers"]);
  if(!id(input.version)||!Array.isArray(input.issuers)||!input.issuers.length||input.issuers.length>100)fail();
  const seen=new Set<string>();
  const rows=input.issuers.map((i:AdminPolicy["issuers"][number])=>{
    exact(i,["keyId","actor","publicKeyPem","kinds","clients","permitScopes"]);
    if(!id(i.keyId)||!id(i.actor)||seen.has(i.keyId)||typeof i.publicKeyPem!=="string"||i.publicKeyPem.length>4096||
      !/^-----BEGIN PUBLIC KEY-----\r?\n[A-Za-z0-9+/=\r\n]+-----END PUBLIC KEY-----\r?\n?$/.test(i.publicKeyPem))fail();
    seen.add(i.keyId);
    const key=createPublicKey(i.publicKeyPem);
    if(key.asymmetricKeyType!=="ed25519")fail();
    const der=key.export({type:"spki",format:"der"});
    const body=btoa(Array.from(der,b=>String.fromCharCode(b)).join(""));
    const publicKeyPem="-----BEGIN PUBLIC KEY-----\n"+(body.match(/.{1,64}/g)??[]).join("\n")+"\n-----END PUBLIC KEY-----\n";
    const ks=set(i.kinds);
    if(!ks.length||!ks.every(k=>kinds.includes(k)))fail();
    const issuer=Object.freeze({keyId:i.keyId,actor:i.actor,publicKeyPem,kinds:ks as AdminPolicy["issuers"][number]["kinds"],clients:set(i.clients),permitScopes:set(i.permitScopes)});
    return {issuer,spkiSha256:createHash("sha256").update(der).digest("hex")};
  }).sort((a,b)=>a.issuer.keyId<b.issuer.keyId?-1:a.issuer.keyId>b.issuer.keyId?1:0);
  const policy:AdminPolicy=Object.freeze({version:input.version,issuers:Object.freeze(rows.map(r=>r.issuer))});
  const tuple=["agent.root.admin-policy.v1",policy.version,rows.map(({issuer:i,spkiSha256})=>[i.keyId,i.actor,spkiSha256,i.kinds,i.clients,i.permitScopes])];
  const digest=createHash("sha256").update(new TextEncoder().encode(JSON.stringify(tuple))).digest("hex");
  return Object.freeze({policy,digest});
}
