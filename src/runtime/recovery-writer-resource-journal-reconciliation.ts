/** Day 100 evening: bridge only an explicitly frozen LAB mapping to candidate observations. */
import { day96LabSha256 as hash } from "./recovery-writer-atomic-authorization-fence-lab.js";
import { type SQLiteDay97ResourceLab, type Day97OldWrite, type Day97FenceCommand } from "./recovery-writer-remote-revocation-barrier-lab.js";
import { classifyDay98InflightEffect, type Day98InflightRow, type Day98InstallObservation } from "./recovery-writer-inflight-effect-reconciliation.js";
import type { Day99FrozenIntent } from "./recovery-writer-historical-evidence-archive-lab.js";

/** Fixture convention: original commandId = local requestId; originalActor = principal.
 * Provider/effect/idempotency metadata comes from the frozen LAB intent, not the journal.
 * Never expose this as a Provider receipt or public evidence read API. */
export function observeDay100Journal(
  mode:"isolated_lab"|"production_release", resource:SQLiteDay97ResourceLab,
  frozen:Day99FrozenIntent, q:Day97OldWrite, c:Day97FenceCommand
): {reason:string; row?:Day98InflightRow; observationTrusted:false; automaticResend:false; publishAuthorized:false} {
  const result=(reason:string,row?:Day98InflightRow)=>({reason,...(row?{row}:{}),
    observationTrusted:false as const,automaticResend:false as const,publishAuthorized:false as const});
  if(mode!=="isolated_lab")return result("journal_not_evaluated");
  try {
    const i=frozen.intent;
    if(classifyDay98InflightEffect(i,undefined,[]).reason!=="observation_unavailable"||
      !frozen.tenantId||!frozen.runId||frozen.originalActor!==q.principal||
      i.deploymentId!==q.deploymentId||i.resourceId!==q.resourceId||
      i.commandId!==q.requestId||i.originalFence!==q.fence||i.commandSha256!==hash(q.command)||
      i.deploymentId!==c.deploymentId||i.resourceId!==c.resourceId||
      i.releaseId!==c.releaseId||i.attemptId!==c.attemptId||i.barrierId!==c.barrierId||
      i.targetFloor!==c.floor||i.barrierCommandSha256!==c.commandSha256)
      return result("journal_mapping_conflict");
    const {effect,install}=resource.journalEvents(q,c);
    const installed:Day98InstallObservation|undefined=install?{
      deploymentId:c.deploymentId,resourceId:c.resourceId,releaseId:c.releaseId,
      attemptId:c.attemptId,barrierId:c.barrierId,floor:c.floor,commandSha256:c.commandSha256,
      journalId:install.journalId,installOrdinal:install.ordinal}:undefined;
    const row:Day98InflightRow={intent:{...i},...(installed?{install:installed}:{}),
      observations:effect?[{kind:"applied",binding:{...i},
        receiptId:hash(JSON.stringify(["day100-local-event",effect.journalId,effect.eventId,effect.ordinal])),
        journalId:effect.journalId,commitOrdinal:effect.ordinal}]:[{kind:"unknown"}]};
    return result(effect&&install?"fixture_journal_pair_observed":effect?"fixture_install_missing":"fixture_effect_missing",row);
  } catch {return result("journal_observation_failed");}
}
