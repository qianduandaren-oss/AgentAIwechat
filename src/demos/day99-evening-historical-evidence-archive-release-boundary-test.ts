import { runDay108LabBoundary, type Day108LabFactory } from "../runtime/recovery-writer-deployment-boundary.js";
import { verifyDay107Evidence, type Day107Request, type Day107Anchor, type Day107Bundle } from "../runtime/recovery-writer-evidence-provenance.js";
import { buildDay106Manifest, prepareDay106Artifacts, verifyDay106Manifest, type Day106Input } from "../runtime/recovery-writer-evidence-manifest.js";
import { DAY105_BASELINE, DAY105_POLICY, projectDay105Acceptance } from "../runtime/recovery-writer-release-acceptance-matrix.js";
import { attachDay104AlertLifecycle } from "../runtime/recovery-writer-alert-lifecycle-release-boundary.js";
import { SQLiteDay104AlertLifecycleLab as Alert104 } from "../runtime/recovery-writer-alert-lifecycle.js";
import { attachDay103Observability } from "../runtime/recovery-writer-reconciliation-observability-release-boundary.js";
import { reviewDay102QueueReleaseBoundary as review102, Day102QueryTimeout } from "../runtime/recovery-writer-reconciliation-queue-release-boundary.js";
import { SQLiteDay102ReconciliationQueueLab as Queue102 } from "../runtime/recovery-writer-reconciliation-queue.js";
import { reviewDay101ProviderReleaseBoundary as review101 } from "../runtime/recovery-writer-provider-receipt-release-boundary.js";
import { DAY101_DOMAIN, day101EventDigest, encodeDay101Receipt, type Day101Input, type Day101Payload, type Day101Policy, type Day101Request } from "../runtime/recovery-writer-provider-receipt-contract.js";
import { observeDay100Journal } from "../runtime/recovery-writer-resource-journal-reconciliation.js";
import { reviewDay99HistoricalEvidenceArchiveReleaseBoundary as review99, type Day99ArchiveRecord, type Day99ArchiveSnapshot } from "../runtime/recovery-writer-historical-evidence-archive-release-boundary.js";
import { SQLiteDay99HistoricalEvidenceArchiveLab, type Day99ArchiveRequest, type Day99FrozenIntent } from "../runtime/recovery-writer-historical-evidence-archive-lab.js";
import { DatabaseSync } from "node:sqlite";
import type { Day98InflightRow, Day98InflightIntent, Day98InstallObservation } from "../runtime/recovery-writer-inflight-effect-reconciliation.js";
import { reviewDay97RemoteRevocationReleaseBoundary as review, type Day97BarrierObservation } from "../runtime/recovery-writer-remote-revocation-release-boundary.js";
import { SQLiteDay97ControllerLab, SQLiteDay97ResourceLab, type Day97BarrierPlan } from "../runtime/recovery-writer-remote-revocation-barrier-lab.js";
import { day96LabSha256 as hash } from "../runtime/recovery-writer-atomic-authorization-fence-lab.js";
import { strict as assert } from "node:assert";
import { createHash, createPublicKey, generateKeyPairSync, sign } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  DAY94_AUDIT_GATEWAY_DOMAIN,
  encodeDay94GatewayPayload,
  type Day94AuditGatewayRequest,
  type Day94AuditGatewayPayload,
  type Day94SignedGatewayReply
} from "../runtime/recovery-writer-audit-gateway-contract.js";
import {
  type Day94GatewayTrustPolicy,
  type Day94GatewayPinnedChannel
} from "../runtime/recovery-writer-audit-gateway-pinned-watermark.js";
import {
  reviewDay95LifecycleReleaseBoundary,
  type Day95LifecycleReleaseInput
} from "../runtime/recovery-writer-audit-gateway-lifecycle-release-boundary.js";
import type { Day95LifecyclePolicy } from "../runtime/recovery-writer-audit-gateway-key-lifecycle.js";
import { DAY93_AUDIT_ANCHOR_DOMAIN } from
  "../runtime/recovery-writer-inventory-audit-anchor.js";
import { SQLiteDay93AuditCheckpointStore } from
  "../runtime/recovery-writer-inventory-audit-checkpoint-store.js";
import { SQLiteDay92InventoryFreezeStore } from
  "../runtime/recovery-writer-inventory-freeze-store.js";
import { planDay92InventoryFreezeCandidate } from
  "../runtime/recovery-writer-inventory-freeze-candidate.js";
import { listRequiredCutoverEvidence } from
  "../runtime/recovery-writer-cutover-evidence-coverage.js";
import type { Day91InventorySnapshot } from
  "../runtime/recovery-writer-cutover-inventory-adapter.js";

const dir = mkdtempSync(join(tmpdir(), "day99-evening-composite-"));
const now = Date.UTC(2026, 10, 26, 10, 0, 0);
const scope = {
  deploymentId: "staging:day97-evening",
  releaseId: "release-97", attemptId: "attempt-96-evening",
  expectedHosts: [
    { hostId: "host-A", mountNamespaceId: "mnt:[1001]" },
    { hostId: "host-B", mountNamespaceId: "mnt:[1002]" }
  ]
};
const expectedAnchor = { snapshotId: "fixture-snapshot-95", revision: "r1" };
const snapshot: Day91InventorySnapshot = {
  ...scope, ...expectedAnchor, hosts: scope.expectedHosts,
  capturedAtEpochMs: now - 2000, expiresAtEpochMs: now + 60_000
};
const inventory = new SQLiteDay92InventoryFreezeStore(join(dir, "freeze.sqlite"));
const audit = new SQLiteDay93AuditCheckpointStore(join(dir, "audit.sqlite"));
const keys = generateKeyPairSync("ed25519", {
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" }
});
const wrong = generateKeyPairSync("ed25519", {
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" }
});
const publicKeyPem = keys.publicKey;
const spkiSha256 = createHash("sha256")
  .update(createPublicKey(keys.publicKey).export({ type: "spki", format: "der" })).digest("hex");

try {
  const plan = await planDay92InventoryFreezeCandidate({
    intent: "isolated_review", scope, snapshot, expectedAnchor, nowEpochMs: now
  });
  assert.ok(plan.candidate);
  const digest = plan.candidate.manifestSha256;
  assert.equal(inventory.freezeOnce(snapshot, digest).status, "frozen");
  const first = audit.appendOnce({
    domain: DAY93_AUDIT_ANCHOR_DOMAIN,
    deploymentId: scope.deploymentId, releaseId: scope.releaseId,
    attemptId: scope.attemptId, ...expectedAnchor,
    manifestSha256: digest, state: "frozen", freezeVersion: 1,
    checkpointSequence: 1, recordedAtEpochMs: now - 1200,
    expiresAtEpochMs: now + 60_000
  }, { checkpointSequence: 0, eventSha256: null });
  assert.equal(first.status, "appended");
  assert.ok("head" in first);
  const headHash = first.head.eventSha256;
  const policy: Day94GatewayTrustPolicy = {
    deploymentId: scope.deploymentId, releaseId: scope.releaseId,
    attemptId: scope.attemptId,
    trustRevision: "fixture-policy-r1",
    expectedPeerId: "audit-gateway-01",
    pinnedPublicKeyPem: publicKeyPem, pinnedSpkiSha256: spkiSha256,
    minimum: {
      ...expectedAnchor, manifestSha256: digest,
      checkpointSequence: 1, eventSha256: headHash
    }
  };
  let remoteSequence = 1;
  let remoteHash = headHash;
  let remotePeerId = "audit-gateway-01";
  let remoteSigningKey = keys.privateKey;
  let claimedAuthenticated = true;
  let reads = 0;
  const channel: Day94GatewayPinnedChannel = {
    async inspectPeer() {
      return {peerId: remotePeerId, transportAuthenticated: true};
    },
    async fetchLatest(req: Day94AuditGatewayRequest): Promise<Day94SignedGatewayReply> {
      reads += 1;
      const reply: Day94AuditGatewayPayload = {
        domain: DAY94_AUDIT_GATEWAY_DOMAIN,
        deploymentId: scope.deploymentId, releaseId: scope.releaseId,
        attemptId: scope.attemptId, challengeHex: req.challengeHex,
        issuedAtEpochMs: now - 500, expiresAtEpochMs: now + 30_000,
        eventSha256: remoteHash,
        checkpoint: {
          domain: DAY93_AUDIT_ANCHOR_DOMAIN,
          deploymentId: scope.deploymentId, releaseId: scope.releaseId,
          attemptId: scope.attemptId, ...expectedAnchor,
          manifestSha256: digest,
          freezeVersion: remoteSequence,
          state: remoteSequence === 1 ? "frozen" : "invalidated",
          checkpointSequence: remoteSequence,
          recordedAtEpochMs: now - 1000,
          expiresAtEpochMs: now + 30_000
        }
      };
      return {
        payload: reply,
        signatureBase64: btoa(String.fromCharCode(...sign(null,
          encodeDay94GatewayPayload(reply), remoteSigningKey))),
        claimedPeerId: "audit-gateway-01", claimedAuthenticated
      };
    }
  };
  const active: Day95LifecyclePolicy = { ...policy, policyEpoch: 7, keyState: "active",
    notBeforeEpochMs: now - 2000, expiresAtEpochMs: now + 30_000, revokedSpkiSha256: [] };
  const revoked: Day95LifecyclePolicy = { ...active, policyEpoch: 8, keyState: "revoked",
    revokedSpkiSha256: [active.pinnedSpkiSha256] };
  const rotated: Day95LifecyclePolicy = { ...active, policyEpoch: 8, trustRevision: "fixture-policy-r2",
    pinnedPublicKeyPem: wrong.publicKey,
    pinnedSpkiSha256: createHash("sha256").update(createPublicKey(wrong.publicKey)
      .export({ type: "spki", format: "der" })).digest("hex"),
    revokedSpkiSha256: [active.pinnedSpkiSha256] };
  let policyReads = 0;
  const base: Day95LifecycleReleaseInput = {
    intent: "isolated_review", scope, expectedAnchor, nowEpochMs: now,
    store: inventory, expectedFreezeVersion: 1, expectedFreezeSha256: digest,
    inventoryAdapter: { async readSnapshot() { return snapshot; } },
    hostReceipts: [], consumerAck: null, auditReader: audit,
    baseline: active, clock: () => now, channel,
    lifecycleReader: { async readPolicy() { policyReads++; return active; } }
  };


  const controller = new SQLiteDay97ControllerLab(join(dir,"controller.sqlite"));
  const resource = new SQLiteDay97ResourceLab(join(dir,"resource.sqlite"));
  try {
    const d = scope.deploymentId, b = "barrier-1";
    const old = (resourceId: string) => ({deploymentId:d,resourceId,requestId:"old-1",
      principal:"old-worker",fence:41,command:"dummy"});
    const barrier: Day97BarrierPlan = {intent:"isolated_lab",deploymentId:d,
      releaseId:scope.releaseId,attemptId:scope.attemptId,barrierId:b,policyEpoch:8,
      policySha256:hash("policy-8"),targets:[{resourceId:"A",floor:42},{resourceId:"B",floor:42}]};
    resource.seed(old("A"),7); resource.seed(old("B"),7);
    assert.equal(controller.begin(barrier,null).status,"revocation_pending");
    const commands=controller.pending(d,b);
    assert.equal(commands.length,2);
    const observe = (): Day97BarrierObservation => {
      const pending=new Set(controller.pending(d,b).map(c=>c.resourceId));
      return {scope,barrierId:b,expectedResourceIds:commands.map(c=>c.resourceId),
        targets:commands.map(c=>({resourceId:c.resourceId,expectedFloor:c.floor,
          expectedCommandSha256:c.commandSha256,ackRecorded:!pending.has(c.resourceId),
          head:resource.head(d,c.resourceId),oldEffectCount:resource.effectCount(d,c.resourceId)}))};
    };
    const check = (r: Awaited<ReturnType<typeof review>>, reason: string) => {
      assert.equal(r.barrierReason,reason); assert.equal(r.barrierObservationTrusted,false);
      assert.equal(r.publishAuthorized,false); assert.equal(r.action,"hold");
      assert.equal(r.authenticatedEvidenceCount,0); assert.equal(r.authenticatedExternalAnchorCount,0);
      assert.ok(r.blockers.includes("remote_revocation_confirmation_unverified"));
      assert.ok(r.blockers.includes("remote_resource_fence_enforcement_unverified"));
    };
    check(await review(base),"barrier_observation_missing");
    const a=resource.install(commands[0],"isolated_lab");
    assert.equal(resource.write(old("A"),"isolated_lab").status,"stale_fence");
    assert.equal(resource.write(old("B"),"isolated_lab").status,"effect_committed_fixture");
    const lost=await review(base,observe());
    check(lost,"fixture_barrier_pending"); assert.equal(lost.ackedTargets,0);
    assert.equal(lost.matchingHeads,1); assert.equal(lost.oldEffectsObserved,true);
    assert.equal(controller.pending(d,b).length,2); // reviewer did not record ACK
    const retry=resource.install(commands[0],"isolated_lab");
    assert.deepEqual(retry.ack,a.ack);
    controller.recordAck(retry.ack!);
    check(await review(base,observe()),"fixture_barrier_pending");
    const bb=resource.install(commands[1],"isolated_lab");
    controller.recordAck(bb.ack!);
    const heads=[resource.head(d,"A")!,resource.head(d,"B")!];
    assert.equal(controller.confirm(d,b,heads).status,"fixture_revocation_confirmed");
    const all=observe();
    const target = all.targets.find(t => t.resourceId === "B")!;
    const intent: Day98InflightIntent = { ...scope, barrierId:b, resourceId:"B",
      providerId:"video", commandId:"cmd", effectId:"effect", idempotencyKey:"key",
      originalFence:41, targetFloor:target.expectedFloor,
      commandSha256:hash("dummy"), barrierCommandSha256:target.expectedCommandSha256 };
    // Ordinals are synthetic: Day 97 SQLite does not persist this resource journal.
    const install: Day98InstallObservation = { ...intent, floor:target.expectedFloor,
      commandSha256:target.expectedCommandSha256, journalId:"B-journal", installOrdinal:105 };
    const applied = {kind:"applied",binding:{...intent},receiptId:"receipt",
      journalId:"B-journal",commitOrdinal:104} as const;
    const row: Day98InflightRow = {intent,install,observations:[applied]};
    const path=join(dir,"archive.sqlite");
    const archive=new SQLiteDay99HistoricalEvidenceArchiveLab(path);
    const inspect=new DatabaseSync(path);
    try {
      const frozen:Day99FrozenIntent={tenantId:"t",runId:"run",originalActor:"worker-A",intent};
      archive.seedFrozen(frozen);
      assert.equal(archive.setGrant("t","run",intent.effectId,"reconciler-B",0,true),true);
      const q:Day99ArchiveRequest={mode:"isolated_lab",tenantId:"t",runId:"run",
        effectId:intent.effectId,expectedRevision:1,operation:"archive_historical_evidence",
        evidenceId:"e1",observation:applied};
      const snapshotArchive=():Day99ArchiveSnapshot=>({tenantId:"t",runId:"run",frozen:[frozen],
        records:inspect.prepare(`SELECT tenant AS tenantId,run AS runId,effect AS effectId,
          provider AS providerId,evidence_id AS evidenceId,archive_id AS archiveId,
          original_actor AS originalActor,archived_by AS archivedBy,revision,
          canonical_json AS canonicalJson,digest,source FROM day99_lab_evidence ORDER BY evidence_id`)
          .all() as unknown as Day99ArchiveRecord[]});
      const run=async(s?:Day99ArchiveSnapshot,rows:readonly Day98InflightRow[]=[row])=>{
        const v=await review99(base,all,rows,s);
        assert.equal(v.action,"hold");assert.equal(v.publishAuthorized,false);
        assert.equal(v.automaticResend,false);assert.equal(v.archiveObservationTrusted,false);
        assert.equal(v.authenticatedEvidenceCount,0);
        assert.ok(v.blockers.includes("remote_revocation_confirmation_unverified"));
        assert.ok(v.blockers.includes("inflight_provider_receipts_unverified"));
        assert.ok(v.blockers.includes("archive_candidate_provenance_unverified"));
        return v;
      };
      assert.equal((await run()).archiveReason,"archive_snapshot_missing");
      assert.equal((await run(snapshotArchive())).missingTerminalCandidates,1);
      assert.equal(archive.archive("reconciler-B",q).status,"candidate_archived");
      const saved=snapshotArchive();
      const matched=await run(saved);
      assert.equal(matched.archiveReason,"fixture_archive_matches_not_authority");
      assert.equal(matched.archiveRecordCount,1);
      assert.equal(matched.historicalApplied,1);
      assert.equal(matched.missingTerminalCandidates,0);
      assert.equal(matched.unexpectedArchiveCandidates,0);
      const rec=saved.records[0];
      assert.equal((await run({...saved,records:[{...rec,digest:hash("tampered")}]})).archiveReason,
        "archive_digest_or_encoding_conflict");
      assert.equal((await run({...saved,records:[{...rec,originalActor:"other"}]})).archiveReason,
        "archive_scope_or_inventory_conflict");
      assert.equal((await run({...saved,records:[{...rec,tenantId:"other"}]})).archiveReason,
        "archive_scope_or_inventory_conflict");
      assert.equal((await run({...saved,records:[rec,rec]})).archiveReason,"archive_duplicate_evidence_identity");
      assert.equal((await run(saved,[{...row,observations:[]}])).unexpectedArchiveCandidates,1);
      const negative={kind:"not_applied",binding:intent,final:true,noLateCommitGuarantee:true} as const;
      assert.equal(archive.archive("reconciler-B",{...q,evidenceId:"e2",observation:negative}).status,"candidate_archived");
      const conflict=await run(snapshotArchive(),[{...row,observations:[applied,negative]}]);
      assert.equal(conflict.archiveReason,"fixture_archive_distinct_terminal_candidates");
      assert.equal(conflict.conflictingEffects,1);
      assert.equal(conflict.invariantViolations,1);
      assert.equal(archive.setGrant("t","run",intent.effectId,"reconciler-B",1,false),true);
      assert.equal(archive.archive("reconciler-B",q).status,"permission_denied");
      // Internal candidate snapshot still exists; this is not a read entitlement for the revoked actor.
      assert.equal((await run(snapshotArchive())).archiveRecordCount,2);
      const noAudit=await review99({...base,auditReader:null},all,[row],saved);
      assert.equal(noAudit.auditReason,"audit_anchor_reader_unavailable");
      let raceReads=0;
      const raced=await review99({...base,lifecycleReader:{async readPolicy(){return raceReads++===0?active:revoked;}}},all,[row],saved);
      assert.equal(raced.lifecycleReason,"policy_changed_during_review");
      let inspected=0;
      const forbidden=new Proxy(saved,{get(){inspected++;throw Error("production read");}});
      const before=reads,beforePolicy=policyReads;
      const prod=await review99({...base,intent:"production_release"},all,[row],forbidden);
      assert.equal(prod.archiveReason,"archive_not_evaluated");
      assert.equal(prod.publishAuthorized,false);
      assert.equal(inspected,0);assert.equal(reads,before);assert.equal(policyReads,beforePolicy);
      assert.equal(snapshotArchive().records.length,2);
      assert.equal(resource.effectCount(d,"B"),1);
      const auditCount=inspect.prepare("SELECT COUNT(*) AS n FROM day99_lab_audit").get() as {n:number};
      assert.equal(auditCount.n,2);
      // Day 100: exercise the SAME composed release boundary using persisted ordinals.
      const mapped:Day99FrozenIntent={...frozen,originalActor:old("B").principal,
        intent:{...intent,commandId:old("B").requestId}};
      const observed=observeDay100Journal("isolated_lab",resource,mapped,old("B"),commands[1]);
      assert.ok(observed.row);
      const actualRow=observed.row;
      const actual=actualRow.observations[0];
      assert.ok(actual.kind==="applied");
      assert.equal(actual.commitOrdinal,1);
      assert.equal(actualRow.install!.installOrdinal,2);
      const journalPath=join(dir,"journal-archive.sqlite");
      const journalArchive=new SQLiteDay99HistoricalEvidenceArchiveLab(journalPath);
      const journalInspect=new DatabaseSync(journalPath);
      try {
        journalArchive.seedFrozen(mapped);
        assert.equal(journalArchive.setGrant("t","run",mapped.intent.effectId,"reconciler-B",0,true),true);
        assert.equal(journalArchive.archive("reconciler-B",{...q,observation:actual}).status,"candidate_archived");
        const journalSnapshot:Day99ArchiveSnapshot={tenantId:"t",runId:"run",frozen:[mapped],
          records:journalInspect.prepare(`SELECT tenant AS tenantId,run AS runId,effect AS effectId,
          provider AS providerId,evidence_id AS evidenceId,archive_id AS archiveId,
          original_actor AS originalActor,archived_by AS archivedBy,revision,
          canonical_json AS canonicalJson,digest,source FROM day99_lab_evidence`).all() as unknown as Day99ArchiveRecord[]};
        const reviewed=await run(journalSnapshot,[actualRow]);
        assert.equal(reviewed.historicalApplied,1);
        assert.equal(reviewed.archiveReason,"fixture_archive_matches_not_authority");
        assert.equal(reviewed.missingTerminalCandidates,0);
        assert.equal(reviewed.unexpectedArchiveCandidates,0);
        assert.equal(resource.effectCount(d,"B"),1);
        // Day 101: sign the exact local candidate identity in an isolated fixture.
        const providerHead={journalId:actual.journalId!,ordinal:2,digest:hash("synthetic-head")};
        const makePayload=(req:Day101Request):Day101Payload=>({domain:DAY101_DOMAIN,
          frozen:req.frozen,keyId:"provider-key",challenge:req.challenge,issuedAt:now,expiresAt:now+30000,
          receiptId:actual.receiptId,result:{kind:"applied",commitOrdinal:actual.commitOrdinal!},head:providerHead});
        const providerPolicy:Day101Policy={tenantId:"t",providerId:"video",deploymentId:d,resourceId:"B",
          keyId:"provider-key",revision:1,active:true,publicKeyPem,spkiSha256,minimum:providerHead,
          membership:{head:providerHead,eventDigest:day101EventDigest(makePayload({frozen:mapped,challenge:"unused",requestedAt:now}))}};
        const providerSign=(p:Day101Payload)=>({payload:p,signatureBase64:btoa(String.fromCharCode(...sign(null,
          encodeDay101Receipt(p),keys.privateKey)))});
        let providerReads=0;
        const provider:Day101Input={mode:"isolated_lab",frozen:mapped,now:()=>now,
          readPolicy:async()=>providerPolicy,query:async req=>{providerReads++;return providerSign(makePayload(req));}};
        const check101=async(ps:readonly Day101Input[]|undefined=[provider],s=journalSnapshot)=>{
          const v=await review101(base,all,[actualRow],s,ps);
          assert.equal(v.action,"hold");assert.equal(v.publishAuthorized,false);assert.equal(v.automaticResend,false);
          assert.equal(v.providerObservationTrusted,false);assert.equal(v.authenticatedEvidenceCount,0);
          assert.ok(v.blockers.includes("inflight_provider_receipts_unverified"));
          assert.ok(v.blockers.includes("archive_candidate_provenance_unverified"));
          return v;
        };
        const good=await check101();
        assert.equal(good.providerCandidateMatches,1);
        assert.equal(good.providerReason,"fixture_provider_candidates_match_not_authority");
        assert.equal(good.historicalApplied,1);
        assert.equal((await check101([])).providerReason,"provider_query_coverage_mismatch");
        assert.equal((await check101([{...provider,frozen:{...mapped,originalActor:"other"}}])).providerReason,"provider_query_binding_conflict");
        assert.equal((await check101([provider],{...journalSnapshot,records:[]})).providerReason,"provider_archive_comparison_unavailable");
        const low=await check101([{...provider,query:async req=>providerSign({...makePayload(req),head:{...providerHead,ordinal:1}})}]);
        assert.equal(low.providerChecks[0].signatureVerified,true);
        assert.equal(low.providerChecks[0].reason,"head_rollback_suspect");
        assert.ok(low.blockers.includes("provider:head_rollback_suspect"));
        const changed=(req:Day101Request):Day101Payload=>({...makePayload(req),receiptId:"different-receipt"});
        const otherPolicy={...providerPolicy,membership:{head:providerHead,eventDigest:day101EventDigest(changed({frozen:mapped,challenge:"unused",requestedAt:now}))}};
        const mismatch=await check101([{...provider,readPolicy:async()=>otherPolicy,query:async req=>providerSign(changed(req))}]);
        assert.equal(mismatch.providerChecks[0].signatureVerified,true);
        assert.equal(mismatch.providerChecks[0].reason,"provider_local_event_conflict");
        assert.equal(mismatch.providerCandidateMatches,0);
        // Day 102: exercise real leased queries using the same durable Journal/archive fixture.
        const actor102={principal:"reconciler-B",revision:1};
        const scope102={tenantId:mapped.tenantId,runId:mapped.runId,effectId:mapped.intent.effectId};
        let clock102=now;
        const queueCase=async(label:string,fn:(queue:Queue102)=>Promise<void>,grant=true)=>{
          const queue=new Queue102(join(dir,"queue-"+label+".sqlite"),()=>clock102,()=>0);
          try{
            assert.equal(queue.enqueue("isolated_lab",mapped).status,"enqueued");
            if(grant)assert.equal(queue.setGrant("isolated_lab",scope102,actor102.principal,0,true),true);
            await fn(queue);
          }finally{queue.close();}
        };
        const run102=(queue:Queue102,p:Day101Input=provider,s:Day99ArchiveSnapshot=journalSnapshot)=>
          review102(base,all,[actualRow],s,[mapped],[{provider:p,actor:actor102}],queue);
        await queueCase("match",async queue=>{
          const before=providerReads;
          const v=await run102(queue);
          assert.equal(providerReads,before+1); // not twice for worker and release boundary
          assert.equal(v.providerCandidateMatches,1);
          assert.equal(v.queueChecks[0].completion,"candidate_recorded");
          assert.equal(v.queueObservationTrusted,false);
          assert.equal(v.publishAuthorized,false);
          assert.equal(v.automaticResend,false);
          assert.ok(v.blockers.includes("archive_candidate_provenance_unverified"));
          const monitored=attachDay103Observability(v,"isolated_lab",queue,scope102,[mapped],0,clock102);
          assert.equal(monitored.monitoring.metrics!.activeBacklog,0);
          assert.equal(monitored.monitoring.metrics!.candidateRecorded,1);
          assert.equal(monitored.alerts.length,0);
          assert.equal(monitored.publishAuthorized,false);
          assert.ok(v.blockers.every(b=>monitored.blockers.includes(b)));
          const incomplete=attachDay103Observability(v,"isolated_lab",queue,scope102,[],0,clock102);
          assert.equal(incomplete.monitoring.metrics,null);
          assert.equal(incomplete.alerts.join(","),"metrics_unavailable");
          assert.equal(providerReads,before+1);
          // Day 105: project an existing composed report; no new Worker or incident sample.
          const incident105=new Alert104(join(dir,"day105-match.sqlite"));
          try{
            const meta={tenantId:scope102.tenantId,runId:scope102.runId,monitorId:"fixture-monitor-105",
              binding:"fixture-inventory-v1",policyRevision:1,seq:1,sampledAt:clock102};
            const report=attachDay104AlertLifecycle(monitored,"isolated_lab",incident105,meta);
            const scope105={tenantId:meta.tenantId,runId:meta.runId,binding:meta.binding,
              policy:DAY105_POLICY,effectIds:[mapped.intent.effectId]};
            const input105={scope:scope105,report,baseline:DAY105_BASELINE,
              journal:[{effectId:mapped.intent.effectId,reason:observed.reason}]};
            const queueBefore=JSON.stringify(queue.observe("isolated_lab",scope102,[mapped],0,clock102));
            const incidentsBefore=JSON.stringify(incident105.inspect("isolated_lab",meta));
            const matrix=projectDay105Acceptance("isolated_lab",scope105,input105);
            assert.equal(matrix.rows.length,6);
            assert.ok(matrix.rows.every(x=>x.observation==="matched"&&x.production==="unverified"));
            assert.ok(matrix.rows.every(x=>x.regression==="verified_pinned_baseline"));
            assert.equal(matrix.action,"hold");
            assert.equal(matrix.publishAuthorized,false);
            assert.equal(matrix.automaticResend,false);
            assert.ok(report.blockers.every(b=>matrix.blockers.includes(b)));
            assert.equal(projectDay105Acceptance("isolated_lab",scope105,{...input105,journal:undefined})
              .rows.find(x=>x.id==="R2")!.observation,"unknown");
            assert.equal(projectDay105Acceptance("isolated_lab",scope105,{...input105,scope:{...scope105,tenantId:"other"}})
              .reason,"scope_or_inventory_conflict");
            const unavailableReport={...report,monitoring:incomplete.monitoring,alerts:incomplete.alerts};
            const unavailableMatrix=projectDay105Acceptance("isolated_lab",scope105,{...input105,report:unavailableReport});
            assert.equal(unavailableMatrix.rows.find(x=>x.id==="R5")!.observation,"unknown");
            assert.equal(unavailableMatrix.rows.find(x=>x.id==="R6")!.observation,"unknown");
            // Day 106: export only already observed fixture data; no Worker or state transition.
            const input106:Day106Input={scope:scope105,acceptance:matrix,
              local:{sourceCommit:null,environment:{node:null,npm:null,os:null}}};
            const artifacts=prepareDay106Artifacts(input106);
            const built=buildDay106Manifest("isolated_lab",input106,artifacts);
            if(built.status!=="built")throw Error("expected Day 106 integration manifest: "+built.reason);
            const verified=verifyDay106Manifest("isolated_lab",built.manifestBytes,built.manifestSha256,artifacts);
            if(verified.status!=="integrity_matched")throw Error("expected integration integrity");
            assert.equal(verified.provenanceVerified,false);
            assert.equal(verified.publishAuthorized,false);
            assert.equal(verified.automaticResend,false);
            assert.ok(matrix.blockers.every(b=>built.manifest.acceptance.blockers.includes(b)));
            assert.ok(built.manifest.acceptance.rows.every(x=>x.observation==="matched"&&x.production==="unverified"));
            assert.equal(built.manifest.local.execution,"not_attested");
            const again106=buildDay106Manifest("isolated_lab",input106,[...artifacts].reverse());
            if(again106.status!=="built")throw Error("expected deterministic re-export");
            assert.equal(again106.manifestSha256,built.manifestSha256);
            const altered=artifacts[0].bytes.slice();
            altered[0]^=1;
            assert.equal(verifyDay106Manifest("isolated_lab",built.manifestBytes,built.manifestSha256,
              [{...artifacts[0],bytes:altered},artifacts[1]]).status,"rejected");
            const unknownInput={...input106,acceptance:unavailableMatrix};
            const unknownArtifacts=prepareDay106Artifacts(unknownInput);
            const unknownBundle=buildDay106Manifest("isolated_lab",unknownInput,unknownArtifacts);
            if(unknownBundle.status!=="built")throw Error("expected unavailable evidence bundle");
            assert.equal(unknownBundle.manifest.acceptance.rows.find(x=>x.id==="R5")!.observation,"unknown");
            assert.equal(unknownBundle.manifest.acceptance.rows.find(x=>x.id==="R6")!.observation,"unknown");
            assert.equal(verifyDay106Manifest("isolated_lab",unknownBundle.manifestBytes,unknownBundle.manifestSha256,
              unknownArtifacts).status,"integrity_matched");
            assert.equal(verifyDay106Manifest("isolated_lab",unknownBundle.manifestBytes,built.manifestSha256,
              unknownArtifacts).status,"rejected");
            // Even a self-consistent replacement is not a trusted execution claim.
            const replacement={...input106,local:{...input106.local,sourceCommit:"a".repeat(40)}};
            const replacementFiles=prepareDay106Artifacts(replacement);
            const replacementBundle=buildDay106Manifest("isolated_lab",replacement,replacementFiles);
            if(replacementBundle.status!=="built")throw Error("expected self-consistent replacement");
            const replacementResult=verifyDay106Manifest("isolated_lab",replacementBundle.manifestBytes,
              replacementBundle.manifestSha256,replacementFiles);
            if(replacementResult.status!=="integrity_matched")throw Error("expected replacement integrity");
            assert.equal(replacementResult.provenanceVerified,false);
            assert.equal(replacementResult.publishAuthorized,false);
            // Day 107: pin the expected digest before accepting a submitted candidate.
            // The independent lab control-plane inputs are synthetic, not authenticated production state.
            const source107="a".repeat(40);
            const req107:Day107Request={scope:scope105,purpose:"portfolio_review",sourceCommit:source107,currentRevision:8};
            const known107:Day107Bundle={manifestBytes:replacementBundle.manifestBytes,artifacts:replacementFiles};
            const anchor107:Day107Anchor={scope:scope105,purpose:"portfolio_review",sourceCommit:source107,
              revision:8,notBefore:1000,expiresAt:2000,manifestSha256:replacementBundle.manifestSha256};
            const check107=(r=req107,a=anchor107,now=1500,b=known107)=>verifyDay107Evidence("isolated_lab",r,a,now,b);
            const match107=check107();
            assert.equal(match107.status,"trusted_lab_anchor_matched");
            assert.equal(match107.provenanceVerified,false);
            assert.equal(match107.observationTrusted,false);
            assert.equal(match107.publishAuthorized,false);
            assert.equal(match107.automaticResend,false);
            assert.equal(check107().status,"trusted_lab_anchor_matched");
            assert.equal(check107(req107,anchor107,1000).status,"trusted_lab_anchor_matched");
            const reject107=(v:ReturnType<typeof check107>,reason:string)=>{
              if(v.status!=="rejected")throw Error("expected Day 107 rejection");
              assert.equal(v.reason,reason);
              assert.equal(v.publishAuthorized,false);
            };
            reject107(check107(req107,{...anchor107,revision:7}),"revision_conflict");
            reject107(check107(req107,anchor107,2000),"anchor_outside_validity");
            reject107(check107({...req107,scope:{...scope105,tenantId:"other"}}),"scope_conflict");
            const other107={...replacement,local:{...replacement.local,sourceCommit:"b".repeat(40)}};
            const otherFiles107=prepareDay106Artifacts(other107);
            const otherBuilt107=buildDay106Manifest("isolated_lab",other107,otherFiles107);
            if(otherBuilt107.status!=="built")throw Error("expected alternate bundle");
            assert.equal(verifyDay106Manifest("isolated_lab",otherBuilt107.manifestBytes,
              otherBuilt107.manifestSha256,otherFiles107).status,"integrity_matched");
            const otherBundle107={manifestBytes:otherBuilt107.manifestBytes,artifacts:otherFiles107};
            reject107(check107(req107,anchor107,1500,otherBundle107),"manifest_digest_mismatch");
            reject107(check107(req107,{...anchor107,manifestSha256:otherBuilt107.manifestSha256},1500,otherBundle107),"source_commit_conflict");
            // A correctly pinned unavailable observation stays unknown, not trusted or healthy.
            const unknown107={...replacement,acceptance:unavailableMatrix};
            const unknownFiles107=prepareDay106Artifacts(unknown107);
            const unknownBuilt107=buildDay106Manifest("isolated_lab",unknown107,unknownFiles107);
            if(unknownBuilt107.status!=="built")throw Error("expected unknown bundle");
            const nextReq107={...req107,currentRevision:9};
            const nextAnchor107={...anchor107,revision:9,manifestSha256:unknownBuilt107.manifestSha256};
            reject107(check107(nextReq107,anchor107),"revision_conflict");
            const unknownResult107=check107(nextReq107,nextAnchor107,1500,
              {manifestBytes:unknownBuilt107.manifestBytes,artifacts:unknownFiles107});
            assert.equal(unknownResult107.status,"trusted_lab_anchor_matched");
            assert.equal(unknownResult107.observationTrusted,false);
            assert.equal(unknownResult107.publishAuthorized,false);
            assert.equal(unknownBuilt107.manifest.acceptance.rows.find(x=>x.id==="R5")!.observation,"unknown");
            assert.equal(unknownBuilt107.manifest.acceptance.rows.find(x=>x.id==="R6")!.observation,"unknown");
            assert.ok(unavailableMatrix.blockers.every(b=>unknownBuilt107.manifest.acceptance.blockers.includes(b)));
            // Access counters distinguish early refusal from a caught exception in the verifier.
            let reads107=0;
            const guarded107=<T extends object>(x:T)=>new Proxy(x,{get(){reads107++;throw Error("production input read");}});
            reject107(verifyDay107Evidence("production_release",guarded107(req107),guarded107(anchor107),NaN,guarded107(known107)),"provenance_not_evaluated");
            assert.equal(reads107,0);
            // Day 108: reuse already collected evidence behind an explicit lab-only bootstrap.
            const env108={RECOVERY_DEPLOYMENT_MODE:"isolated_lab",NODE_ENV:"test",LLM_PROVIDER:"mock"};
            let factoryCalls108=0,envReads108=0;
            const guardedEnv108=new Proxy(env108,{get(){envReads108++;throw Error("production env read");}});
            const factory108:Day108LabFactory=config=>{
              factoryCalls108++;
              assert.equal(config.environment,"test");
              assert.equal(config.llm.provider,"mock");
              return {request:req107,anchor:anchor107,now:1500,bundle:known107};
            };
            const reject108=(v:ReturnType<typeof runDay108LabBoundary>,reason:string)=>{
              if(v.status!=="rejected")throw Error("expected Day 108 rejection");
              assert.equal(v.reason,reason);
              assert.equal(v.publishAuthorized,false);
              assert.equal(v.automaticResend,false);
              assert.equal(v.observationTrusted,false);
            };
            for(const mode of ["production_release",undefined,"unknown"])
              reject108(runDay108LabBoundary(mode,guardedEnv108,factory108),"deployment_mode_rejected");
            assert.equal(envReads108,0);
            reject108(runDay108LabBoundary("isolated_lab",{...env108,NODE_ENV:"production"},factory108),"lab_profile_conflict");
            reject108(runDay108LabBoundary("isolated_lab",{...env108,LLM_TIMEOUT_MS:"99"},factory108),"lab_readiness_rejected");
            assert.equal(factoryCalls108,0);
            const ok108=runDay108LabBoundary("isolated_lab",env108,factory108);
            if(ok108.status!=="lab_evaluated")throw Error("expected Day 108 lab evaluation");
            assert.equal(ok108.configReady,true);
            assert.equal(ok108.labInputsAvailable,true);
            assert.equal(ok108.evidenceStatus,"trusted_lab_anchor_matched");
            assert.equal(ok108.publishAuthorized,false);
            assert.equal(ok108.automaticResend,false);
            assert.equal(ok108.observationTrusted,false);
            assert.equal(ok108.provenanceVerified,false);
            assert.equal(factoryCalls108,1);
            const expired108=runDay108LabBoundary("isolated_lab",env108,c=>({...factory108(c),now:2000}));
            reject108(expired108,"lab_evidence_rejected");
            if(!("evidenceReason" in expired108))throw Error("expected Day 108 evidence reason");
            assert.equal(expired108.evidenceReason,"anchor_outside_validity");
            assert.equal(expired108.configReady,true);
            assert.equal(expired108.labInputsAvailable,true);
            const unknown108=runDay108LabBoundary("isolated_lab",env108,c=>{
              factory108(c);
              return {request:nextReq107,anchor:nextAnchor107,now:1500,
                bundle:{manifestBytes:unknownBuilt107.manifestBytes,artifacts:unknownFiles107}};
            });
            assert.equal(unknown108.status,"lab_evaluated");
            assert.equal(unknown108.observationTrusted,false);
            assert.equal(unknown108.publishAuthorized,false);
            assert.equal(unknownBuilt107.manifest.acceptance.rows.find(x=>x.id==="R5")!.observation,"unknown");
            assert.equal(unknownBuilt107.manifest.acceptance.rows.find(x=>x.id==="R6")!.observation,"unknown");
            assert.ok(unavailableMatrix.blockers.every(b=>unknownBuilt107.manifest.acceptance.blockers.includes(b)));
            const failed108=runDay108LabBoundary("isolated_lab",env108,()=>{
              throw Error("SYNTHETIC_DAY108_FACTORY_DETAIL");
            });
            reject108(failed108,"lab_factory_failed");
            assert.equal(failed108.configReady,true);
            assert.equal(failed108.labInputsAvailable,false);
            assert.equal(JSON.stringify(failed108).includes("SYNTHETIC_DAY108_FACTORY_DETAIL"),false);
            assert.equal(factoryCalls108,3);
            assert.equal(runDay108LabBoundary("isolated_lab",env108,factory108).status,"lab_evaluated");
            assert.equal(factoryCalls108,4);
            const noReadInput=new Proxy(input106,{get(){throw Error("production export input read");}});
            const noReadFiles=new Proxy(artifacts,{get(){throw Error("production export artifact read");}});
            const prodBuild106=buildDay106Manifest("production_release",noReadInput,noReadFiles);
            const prodVerify106=verifyDay106Manifest("production_release",
              new Proxy(built.manifestBytes,{get(){throw Error("production export bytes read");}}),"",noReadFiles);
            if(prodBuild106.status!=="rejected"||prodVerify106.status!=="rejected")throw Error("production export must reject");
            assert.equal(prodBuild106.reason,"manifest_not_evaluated");
            assert.equal(prodVerify106.reason,"manifest_not_evaluated");
            const prodMatrix=projectDay105Acceptance("production_release",
              new Proxy(scope105,{get(){throw Error("production scope read");}}),
              new Proxy(input105,{get(){throw Error("production input read");}}));
            assert.equal(prodMatrix.reason,"matrix_not_evaluated");
            assert.ok(prodMatrix.rows.every(x=>x.observation==="unknown"&&x.production==="unverified"));
            assert.equal(prodMatrix.publishAuthorized,false);
            assert.equal(providerReads,before+1);
            assert.equal(JSON.stringify(queue.observe("isolated_lab",scope102,[mapped],0,clock102)),queueBefore);
            assert.equal(JSON.stringify(incident105.inspect("isolated_lab",meta)),incidentsBefore);
            assert.equal(resource.effectCount(d,"B"),1);
          }finally{incident105.close();}
          const again=await run102(queue);
          assert.equal(again.queueChecks[0].claim,"not_eligible");
          assert.equal(providerReads,before+1);
        });
        await queueCase("day103-expired",async queue=>{
          const before=providerReads;
          const v=await run102(queue,{...provider,query:async req=>{
            clock102+=30000;return providerSign(makePayload(req));
          }});
          assert.equal(v.queueChecks[0].completion,"stale_lease");
          const m=attachDay103Observability(v,"isolated_lab",queue,scope102,[mapped],0,clock102);
          assert.equal(m.monitoring.metrics!.expiredLeases,1);
          assert.ok(m.alerts.includes("lease_expired"));
          assert.ok(!m.alerts.includes("backlog_age_high"));
          clock102+=270000;
          const older=attachDay103Observability(v,"isolated_lab",queue,scope102,[mapped],0,clock102);
          assert.equal(older.monitoring.metrics!.oldestBacklogAgeMs,300000);
          assert.ok(older.alerts.includes("backlog_age_high"));
          assert.equal(providerReads,before);
          assert.equal(older.automaticResend,false);
          // Day 104: real Day 103 report, no additional Provider or queue execution.
          const incidents=new Alert104(join(dir,"day104-incidents.sqlite"));
          try{
            const meta={tenantId:scope102.tenantId,runId:scope102.runId,monitorId:"fixture-monitor",
              binding:"fixture-inventory-v1",policyRevision:1,seq:1,sampledAt:clock102};
            const observed=attachDay104AlertLifecycle(older,"isolated_lab",incidents,meta);
            assert.equal(observed.lifecycle.opened,2);
            assert.equal(attachDay104AlertLifecycle(older,"isolated_lab",incidents,meta).lifecycle.status,"exact_replay");
            const current=incidents.inspect("isolated_lab",meta).find(x=>x.code==="backlog_age_high")!;
            assert.equal(current.state,"open");
            assert.equal(incidents.setAckGrant("isolated_lab",meta,"fixture-operator",0,true),true);
            const ack=incidents.acknowledge("isolated_lab","fixture-operator",
              {...meta,code:current.code,expectedEpisode:current.episode,expectedRevision:current.revision,grantRevision:1},clock102);
            assert.equal(ack.status,"acknowledged");
            const unavailable=attachDay103Observability(v,"isolated_lab",queue,scope102,[],0,clock102);
            assert.equal(attachDay104AlertLifecycle(unavailable,"isolated_lab",incidents,{...meta,seq:2}).lifecycle.opened,1);
            const after=incidents.inspect("isolated_lab",meta).find(x=>x.code==="backlog_age_high")!;
            assert.equal(after.observation,"unknown");
            assert.equal(after.acknowledged,1);
            assert.equal(after.state,"open");
            assert.equal(attachDay104AlertLifecycle(older,"production_release",
              new Proxy({} as Alert104,{get(){throw Error("production incident access");}}),
              new Proxy(meta,{get(){throw Error("production metadata access");}})).lifecycle.status,"alerts_not_evaluated");
            assert.ok(older.blockers.every(b=>observed.blockers.includes(b)));
            assert.equal(observed.publishAuthorized,false);
            assert.equal(observed.automaticResend,false);
            assert.equal(ack.publishAuthorized,false);
            const scope105={tenantId:meta.tenantId,runId:meta.runId,binding:meta.binding,
              policy:DAY105_POLICY,effectIds:[mapped.intent.effectId]};
            const matrix105=projectDay105Acceptance("isolated_lab",scope105,{scope:scope105,report:observed});
            assert.equal(matrix105.rows.find(x=>x.id==="R5")!.observation,"blocked");
            assert.equal(matrix105.rows.find(x=>x.id==="R6")!.observation,"blocked");
            assert.equal(matrix105.publishAuthorized,false);

            assert.equal(providerReads,before);
            assert.equal(queue.observe("isolated_lab",scope102,[mapped],0,clock102).metrics!.expiredLeases,1);
          }finally{incidents.close();}

        });
        await queueCase("coverage",async queue=>{
          const before=providerReads;
          const v=await review102(base,all,[actualRow],journalSnapshot,[mapped],[],queue);
          assert.equal(v.queueReason,"queue_inventory_coverage_or_binding_conflict");
          const bad=await review102(base,all,[actualRow],journalSnapshot,[mapped],
            [{provider:{...provider,frozen:{...mapped,originalActor:"wrong"}},actor:actor102}],queue);
          assert.equal(bad.queueReason,"queue_inventory_coverage_or_binding_conflict");
          assert.equal(providerReads,before);
          assert.equal((await run102(queue)).queueChecks[0].completion,"candidate_recorded");
        });
        await queueCase("signed-match-without-archive",async queue=>{
          const before=providerReads;
          const v=await run102(queue,provider,{...journalSnapshot,records:[]});
          assert.equal(providerReads,before+1);
          assert.equal(v.providerReason,"provider_archive_comparison_unavailable");
          assert.equal(v.providerCandidateMatches,0);
          assert.equal(v.queueChecks[0].diagnostic,"provider_cross_comparison_unavailable");
          assert.equal(v.queueChecks[0].completion,"manual_review");
          assert.equal(v.publishAuthorized,false);
        });
        await queueCase("unknown",async queue=>{
          let count=0;
          const unknown:Day101Input={...provider,query:async req=>{
            count++;return providerSign({...makePayload(req),result:{kind:"unknown"}});
          }};
          const absent={...journalSnapshot,records:[]};
          const v=await run102(queue,unknown,absent);
          assert.equal(v.providerReason,"provider_archive_comparison_unavailable");
          assert.equal(v.queueChecks[0].completion,"retry_wait");
          assert.equal(v.queueChecks[0].diagnostic,"signed_unknown");
          assert.equal((await run102(queue,unknown,absent)).queueChecks[0].claim,"not_eligible");
          assert.equal(count,1);
          clock102+=2000;
          assert.equal((await run102(queue,unknown,absent)).queueChecks[0].completion,"retry_wait");
          clock102+=4000;
          assert.equal((await run102(queue,unknown,absent)).queueChecks[0].completion,"manual_review");
          assert.equal(count,3);
          const m=attachDay103Observability(v,"isolated_lab",queue,scope102,[mapped],0,clock102);
          assert.equal(m.monitoring.metrics!.budgetExhausted,1);
          assert.ok(m.alerts.includes("manual_review_pending"));
          assert.ok(m.alerts.includes("retry_budget_exhausted"));
          assert.equal(count,3);
        });
        await queueCase("timeout",async queue=>{
          const v=await run102(queue,{...provider,query:async()=>{throw new Day102QueryTimeout();}});
          assert.equal(v.queueChecks[0].diagnostic,"query_timeout");
          assert.equal(v.queueChecks[0].completion,"retry_wait");
        });
        await queueCase("conflict",async queue=>{
          const v=await run102(queue,{...provider,readPolicy:async()=>otherPolicy,
            query:async req=>providerSign(changed(req))});
          assert.equal(v.queueChecks[0].diagnostic,"provider_local_event_conflict");
          assert.equal(v.queueChecks[0].completion,"manual_review");
        });
        await queueCase("denied",async queue=>{
          const before=providerReads;
          const v=await run102(queue);
          assert.equal(v.queueChecks[0].claim,"permission_denied");
          assert.equal(providerReads,before);
        },false);
        await queueCase("revoked-before-query",async queue=>{
          const before=providerReads;
          const v=await run102(queue,{...provider,readPolicy:async()=>{
            queue.setGrant("isolated_lab",scope102,actor102.principal,1,false);
            return providerPolicy;
          }});
          assert.equal(v.queueChecks[0].diagnostic,"queue_lease_lost_before_query");
          assert.equal(v.queueChecks[0].completion,"permission_denied");
          assert.equal(providerReads,before);
        });
        await queueCase("expired",async queue=>{
          const v=await run102(queue,{...provider,query:async req=>{
            clock102+=30000;return providerSign(makePayload(req));
          }});
          assert.equal(v.queueChecks[0].completion,"stale_lease");
          assert.equal(v.publishAuthorized,false);
        });
        const forbidden102=new Proxy({} as Queue102,{get(){throw Error("production queue read");}});
        const before102=providerReads;
        const prod102=await review102({...base,intent:"production_release"},all,[actualRow],journalSnapshot,
          new Proxy([mapped],{get(){throw Error("production inventory read");}}),
          new Proxy([{provider,actor:actor102}],{get(){throw Error("production work read");}}),forbidden102);
        assert.equal(prod102.queueReason,"queue_not_evaluated");
        assert.equal(prod102.publishAuthorized,false);
        const prod103=attachDay103Observability(prod102,"production_release",forbidden102,
          new Proxy(scope102,{get(){throw Error("production scope read");}}),
          new Proxy([mapped],{get(){throw Error("production inventory read");}}),0,0);
        assert.equal(prod103.monitoring.reason,"metrics_not_evaluated");
        assert.equal(prod103.alerts.length,0);
        assert.equal(prod103.publishAuthorized,false);
        assert.equal(providerReads,before102);
        const beforeProvider=providerReads;
        const forbiddenProviders=new Proxy([provider],{get(){throw Error("production provider read");}});
        const prod101=await review101({...base,intent:"production_release"},all,[actualRow],journalSnapshot,forbiddenProviders);
        assert.equal(prod101.providerReason,"provider_receipt_not_evaluated");
        assert.equal(prod101.publishAuthorized,false);
        assert.equal(providerReads,beforeProvider);
        assert.equal(resource.effectCount(d,"B"),1);
        assert.equal(journalSnapshot.records.length,1);
      } finally {journalInspect.close();journalArchive.close();}
      console.log("Day 99 evening: candidate archive diagnostics retain HOLD (NO_GO)");
    } finally {inspect.close();archive.close();}
  } finally {controller.close();resource.close();}
} finally {audit.close();inventory.close();rmSync(dir,{recursive:true,force:true});}
