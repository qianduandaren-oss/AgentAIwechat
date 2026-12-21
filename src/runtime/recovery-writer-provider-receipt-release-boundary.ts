/** Day 101 evening: compare authenticated-in-fixture event identity, never grant authority. */
import { reviewDay99HistoricalEvidenceArchiveReleaseBoundary, type Day99ArchiveSnapshot } from "./recovery-writer-historical-evidence-archive-release-boundary.js";
import { day99CanonicalIntent, type Day99FrozenIntent } from "./recovery-writer-historical-evidence-archive-lab.js";
import { day101EventDigest, reviewDay101ProviderReceipt, type Day101Input, type Day101Review } from "./recovery-writer-provider-receipt-contract.js";
import type { Day98InflightRow } from "./recovery-writer-inflight-effect-reconciliation.js";
import type { Day95LifecycleReleaseInput } from "./recovery-writer-audit-gateway-lifecycle-release-boundary.js";
import type { Day97BarrierObservation } from "./recovery-writer-remote-revocation-release-boundary.js";
import type { Day96LabObservation } from "./recovery-writer-atomic-authorization-release-boundary.js";

const frozenKey=(f:Day99FrozenIntent)=>JSON.stringify([f.tenantId,f.runId,f.originalActor,day99CanonicalIntent(f.intent)]);
interface Check {effectId:string; reason:string; signatureVerified:boolean; matches:boolean}
const report=(providerReason:string,providerChecks:Check[]=[])=>
  ({providerReason,providerChecks,providerCandidateMatches:providerChecks.filter(c=>c.matches).length});
type Prior=Awaited<ReturnType<typeof reviewDay99HistoricalEvidenceArchiveReleaseBoundary>>;

async function compare(prior:Prior,rows?:readonly Day98InflightRow[],archive?:Day99ArchiveSnapshot,
  providers?:readonly Day101Input[],
  readReview:(p:Day101Input)=>Promise<Day101Review>=reviewDay101ProviderReceipt){
  if(prior.inflightReason!=="fixture_inventory_classified_not_authority"||!rows?.length)
    return report("provider_inventory_unavailable");
  if(prior.archiveReason!=="fixture_archive_matches_not_authority"||!archive)
    return report("provider_archive_comparison_unavailable");
  if(!Array.isArray(providers)||providers.length!==rows.length)
    return report("provider_query_coverage_mismatch");
  const frozen=new Map(archive.frozen.map(f=>[f.intent.effectId,f]));
  const inputs=new Map<string,Day101Input>();
  for(const p of providers as readonly Day101Input[]){
    const id=p.frozen.intent.effectId, f=frozen.get(id);
    if(p.mode!=="isolated_lab"||!f||inputs.has(id)||frozenKey(p.frozen)!==frozenKey(f))
      return report("provider_query_binding_conflict");
    inputs.set(id,{mode:"isolated_lab",frozen:f,now:p.now,readPolicy:p.readPolicy,query:p.query});
  }
  const checks:Check[]=[];
  for(const row of rows){
    const id=row.intent.effectId, f=frozen.get(id), p=inputs.get(id);
    if(!f||!p)return report("provider_query_coverage_mismatch",checks);
    const v=await readReview(p);
    let reason=v.reason, matches=false;
    if(v.matchedEventDigest&&v.matchedHead){
      const o=row.observations[0];
      if(row.observations.length!==1||!o||o.kind!=="applied"||!o.journalId||o.commitOrdinal===undefined||
        day99CanonicalIntent(o.binding)!==day99CanonicalIntent(f.intent)||o.journalId!==v.matchedHead.journalId||
        day101EventDigest({frozen:f,receiptId:o.receiptId,head:v.matchedHead,
          result:{kind:"applied",commitOrdinal:o.commitOrdinal}})!==v.matchedEventDigest)
        reason="provider_local_event_conflict";
      else if(!row.install||row.install.journalId!==v.matchedHead.journalId||
        row.install.installOrdinal>v.matchedHead.ordinal)
        reason="provider_install_coverage_unproven";
      else {reason="fixture_provider_local_event_match_not_authority";matches=true;}
    }
    checks.push({effectId:id,reason,signatureVerified:v.signatureVerified,matches});
  }
  return report(checks.every(c=>c.matches)?"fixture_provider_candidates_match_not_authority":
    "provider_candidate_checks_blocked",checks);
}

export async function reviewDay101ProviderReleaseBoundary(
  input:Day95LifecycleReleaseInput,barrier?:Day97BarrierObservation,rows?:readonly Day98InflightRow[],
  archive?:Day99ArchiveSnapshot,providers?:readonly Day101Input[],atomic?:Day96LabObservation,
  labReviews?:ReadonlyMap<string,Day101Review>){
  // Optional labReviews contains only in-process fixture diagnostics; no live Provider fallback.
  // Freeze the candidate data before awaits; not a cross-system atomic snapshot.
  let frozenRows:readonly Day98InflightRow[]|undefined, frozenArchive:Day99ArchiveSnapshot|undefined;
  let snapshotFailed=false;
  if(input?.intent==="isolated_review"){
    try {
      frozenRows=rows?JSON.parse(JSON.stringify(rows)):undefined;
      frozenArchive=archive?JSON.parse(JSON.stringify(archive)):undefined;
    } catch {snapshotFailed=true; frozenRows=undefined; frozenArchive=undefined;}
  }
  const prior=await reviewDay99HistoricalEvidenceArchiveReleaseBoundary(input,barrier,frozenRows,frozenArchive,atomic);
  let p=report("provider_receipt_not_evaluated");
  if(input?.intent==="isolated_review"){
    try {p=snapshotFailed?report("provider_snapshot_failed"):await compare(prior,frozenRows,frozenArchive,providers,labReviews===undefined?reviewDay101ProviderReceipt:
      async p=>labReviews.get(frozenKey(p.frozen))??{reason:"queued_review_unavailable",signatureVerified:false,
        observationTrusted:false,automaticResend:false,publishAuthorized:false});}
    catch {p=report("provider_comparison_failed");}
  }
  return {...prior,...p,providerObservationTrusted:false as const,automaticResend:false as const,
    publishAuthorized:false as const,action:"hold" as const,
    blockers:[...new Set([...prior.blockers,"provider:"+p.providerReason,
      ...p.providerChecks.filter(c=>!c.matches).map(c=>"provider:"+c.reason),
      "provider_inclusion_and_continuity_authority_unverified","provider_policy_atomicity_unverified",
      "production_release_not_authorized"])]};
}
