import {strict as assert} from "node:assert";
import {DAY105_POLICY,projectDay105Acceptance,type Day105Scope} from "../runtime/recovery-writer-release-acceptance-matrix.js";
import {buildDay106Manifest,prepareDay106Artifacts,verifyDay106Manifest,type Day106Input} from "../runtime/recovery-writer-evidence-manifest.js";
import {verifyDay107Evidence,type Day107Anchor,type Day107Request,type Day107Bundle} from "../runtime/recovery-writer-evidence-provenance.js";

const scope:Day105Scope={tenantId:"fixture-tenant",runId:"fixture-run",binding:"fixture-v1",policy:DAY105_POLICY,effectIds:["e2","e1"]};
const sourceCommit="a".repeat(40); // synthetic lab claim, not an actual execution
function makeBundle(s:Day105Scope,source:string|null){
 const input:Day106Input={scope:s,acceptance:projectDay105Acceptance("isolated_lab",s,{scope:s}),local:{sourceCommit:source,environment:{node:null,npm:null,os:null}}};
 const artifacts=prepareDay106Artifacts(input);
 const built=buildDay106Manifest("isolated_lab",input,artifacts);
 if(built.status!=="built")throw Error("expected manifest");
 return {bundle:{manifestBytes:built.manifestBytes,artifacts},digest:built.manifestSha256};
}
const original=makeBundle(scope,sourceCommit);
const request:Day107Request={scope,purpose:"portfolio_review",sourceCommit,currentRevision:8};
// Stand-in for an independently provisioned expected digest; never learn it from a submitted bundle.
const anchor:Day107Anchor={scope,purpose:"portfolio_review",sourceCommit,revision:8,notBefore:1000,expiresAt:2000,manifestSha256:original.digest};
const verify=(r=request,a=anchor,now=1500,b:Day107Bundle=original.bundle)=>verifyDay107Evidence("isolated_lab",r,a,now,b);
function rejected(result:ReturnType<typeof verify>,reason:string){
 if(result.status!=="rejected")throw Error("expected rejection");
 assert.equal(result.reason,reason);
 assert.equal(result.publishAuthorized,false);
}
const matched=verify();
assert.equal(matched.status,"trusted_lab_anchor_matched");
assert.equal(matched.provenanceVerified,false);
assert.equal(matched.observationTrusted,false);
assert.equal(matched.publishAuthorized,false);
assert.equal(matched.automaticResend,false);
assert.equal(verify().status,"trusted_lab_anchor_matched");
assert.equal(verify({...request,scope:{...scope,effectIds:["e1","e2"]}}).status,"trusted_lab_anchor_matched");
rejected(verify(request,{...anchor,revision:7}),"revision_conflict");
rejected(verify(request,{...anchor,revision:9}),"revision_conflict");
rejected(verify({...request,currentRevision:0}),"revision_conflict");
rejected(verify({...request,currentRevision:NaN}),"revision_conflict");
assert.equal(verify(request,anchor,1000).status,"trusted_lab_anchor_matched");
assert.equal(verify(request,anchor,1999).status,"trusted_lab_anchor_matched");
rejected(verify(request,anchor,999),"anchor_outside_validity");
rejected(verify(request,anchor,2000),"anchor_outside_validity");
rejected(verify(request,anchor,NaN),"invalid_validity");
rejected(verify(request,{...anchor,expiresAt:1000}),"invalid_validity");
rejected(verify(request,{...anchor,purpose:"publish" as Day107Anchor["purpose"]}),"purpose_conflict");
rejected(verify(request,{...anchor,sourceCommit:"b".repeat(40)}),"source_commit_conflict");
rejected(verify(request,{...anchor,manifestSha256:"wrong"}),"anchor_digest_invalid");
for(const bad of [
 {...scope,tenantId:"another-tenant"},{...scope,runId:"another-run"},{...scope,binding:"other-binding"},
 {...scope,policy:"other-policy"},{...scope,effectIds:["e1","e3"]},{...scope,effectIds:["e1"]},
 {...scope,effectIds:["e1","e2","e3"]},{...scope,effectIds:["e1","e1"]}
]){
 rejected(verify(request,{...anchor,scope:bad}),"scope_conflict");
}
const replacement=makeBundle({...scope,effectIds:["e1","e3"]},sourceCommit);
assert.equal(verifyDay106Manifest("isolated_lab",replacement.bundle.manifestBytes,replacement.digest,replacement.bundle.artifacts).status,"integrity_matched");
rejected(verify(request,anchor,1500,replacement.bundle),"manifest_digest_mismatch");
// Even a mis-scoped pinned digest cannot satisfy the independent scope request.
rejected(verify(request,{...anchor,manifestSha256:replacement.digest},1500,replacement.bundle),"scope_conflict");
const noCommit=makeBundle(scope,null);
rejected(verify(request,{...anchor,manifestSha256:noCommit.digest},1500,noCommit.bundle),"source_commit_conflict");
const otherCommit=makeBundle(scope,"b".repeat(40));
rejected(verify(request,{...anchor,manifestSha256:otherCommit.digest},1500,otherCommit.bundle),"source_commit_conflict");
const changed=original.bundle.manifestBytes.slice();changed[0]^=1;
rejected(verify(request,anchor,1500,{...original.bundle,manifestBytes:changed}),"manifest_digest_mismatch");
const changedArtifact=original.bundle.artifacts[0].bytes.slice();changedArtifact[0]^=1;
rejected(verify(request,anchor,1500,{...original.bundle,artifacts:[{...original.bundle.artifacts[0],bytes:changedArtifact},original.bundle.artifacts[1]]}),"bundle_invalid");
const bomb=<T extends object>(x:T)=>new Proxy(x,{get(){throw Error("unexpected input access");}});
rejected(verifyDay107Evidence("production_release",bomb(request),bomb(anchor),NaN,bomb(original.bundle)),"provenance_not_evaluated");
console.log("Day 107 noon: independent lab anchor, scope, freshness, replacement and production boundary");
