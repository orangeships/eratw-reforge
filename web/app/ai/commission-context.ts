import type { GameState } from "../../../modernization/runtime/state/game-state.js";
import type { ObservationEvent } from "../../../modernization/schemas/types.js";
import {
  COMMISSION_PROGRESS as P, commissionContent, commissionStatus, describeCommission,
  findSlotByClient, searchActiveCommissionSlot, validCommissionSlot,
} from "../../../modernization/runtime/state/commission.js";

/** Use the same disclosure rules as the player's detail panel. In particular,
 * a search slot can point to a person or place the player hasn't discovered. */
export function commissionContext(before: Readonly<GameState>, after: Readonly<GameState>,
  commandNo: number, target: number, events: readonly ObservationEvent[]) {
  if (commandNo !== 366 && commandNo !== 367) return;
  const slot = commandNo === 367 ? searchActiveCommissionSlot(before, target) : findSlotByClient(before, target);
  if (slot && !validCommissionSlot(before, slot)) return;
  const client = slot?.clientId ?? target;
  const from = commissionStatus(before, client);
  const to = commissionStatus(after, client);
  if (!before.charas[client] || !commissionContent(before, client)) return;
  if (to && commissionContent(after, client) !== commissionContent(before, client)) return;
  const phase = (() => {
    if (commandNo === 367) {
      if (!slot || from !== P.Active) return;
      if (target === client && (to === P.EndedSuccess || to === P.EndedFailed)) return "执行并报告";
      if (to === P.Active || to === P.Completed || to === P.Failed) return "执行委托";
      return;
    }
    if (from === P.Offered) return to === P.Active ? "接受委托" : to === 0 ? "拒绝委托" : undefined;
    if (!slot) return;
    if (from === P.Active) return to === P.Active ? "确认委托" : to === P.EndedFailed ? "放弃委托" : undefined;
    if ((from === P.Completed && to === P.EndedSuccess) || (from === P.Expired && to === P.EndedExpired)
      || (from === P.MissedReport && to === P.EndedMissedReport) || (from === P.Failed && to === P.EndedFailed)) return "委托报告";
  })();
  if (!phase) return;
  const result = to === P.EndedSuccess || to === P.Completed ? "成功"
    : to === P.EndedExpired ? "委托逾期" : to === P.EndedMissedReport ? "错过报告期限"
    : phase === "放弃委托" ? "已放弃" : to === P.EndedFailed || to === P.Failed ? "失败" : undefined;
  // A delivery recipient does not inherit the client's private terms.
  if (target !== client) return { phase, result };
  const report = phase === "委托报告" || phase === "执行并报告";
  return {
    phase, result, client: before.charas[client]?.callName,
    details: describeCommission(phase === "接受委托" ? after : before, client),
    ...(report ? { actual_rewards: events.flatMap(e =>
      e.kind === "NARRATION" && e.origin === "commission-reward" ? [e.text] : []) } : {}),
  };
}
