import type { CommissionSlot, GameState } from "../../../modernization/runtime/state/game-state.js";
import {
  COMMISSION_PROGRESS as Progress, banquetAlcoholChoices, canBringCommissionClient, canExecuteCommissionSlot,
  commissionActName, commissionItemName, commissionObjective, commissionStatus,
  defFromIraiId, describeCommission, isBanquetDelivery, searchActiveCommissionSlot,
} from "../../../modernization/runtime/state/commission.js";
import { alcoholName, drinkableAlcoholIds } from "../../../modernization/runtime/state/alcohol.js";
import { itemCount } from "../../../modernization/runtime/state/items.js";
import { liveAvailableCommands } from "../../../modernization/runtime/intent/apply-intent.js";
import { pendingShrineBanquet } from "../../../modernization/runtime/world/banquet.js";
import { mapCanMove, mapCanApproachRoom } from "../../../modernization/runtime/world/map-can-move.js";
import { needsPrivateDoor } from "../../../modernization/runtime/world/private-door-state.js";
import { walkMinutes } from "../../../modernization/runtime/world/skip-move.js";
import { resolveWhereabouts } from "../../../modernization/runtime/world/whereabouts.js";
import { findPathForPlayer } from "./pathfind.js";
import { currentMapIdForLocation } from "./regions.js";

type State = Readonly<GameState>;
export type MemoAction =
  | { kind: "walk"; rooms: string[]; label: string }
  | { kind: "world"; label: string }
  | { kind: "command"; target: number; command: 351 | 366 | 367 | 443; label: string };
type Step = { note: string; action?: MemoAction };

export function memoRoute(state: State, destination: string): Step {
  const from = state.master.location;
  if (from === destination) return { note: "已到达" };
  const region = currentMapIdForLocation(destination);
  if (region === null) return { note: destination };
  if (region !== currentMapIdForLocation(from)) {
    return { note: destination, action: { kind: "world", label: "查看外出地图" } };
  }
  const path = findPathForPlayer(state, destination);
  if (!path?.length || path.some(step => currentMapIdForLocation(step.toLocation) !== region)) {
    return { note: `${destination} · 暂无路线` };
  }
  const door = needsPrivateDoor(state, destination);
  const gate = door ? mapCanApproachRoom(state, destination) : mapCanMove(state, destination, state.master);
  const name = destination.split(":").at(-1);
  if (!gate.can) return { note: `${name} · ${gate.message || "暂时不能进入"}` };
  const steps = path.length - (door ? 1 : 0);
  return { note: door ? `到门前 · 约 ${walkMinutes(steps, state)} 分钟` : `${steps} 步 · 约 ${walkMinutes(steps, state)} 分钟`,
    action: { kind: "walk", rooms: path.map(step => step.toLocation), label: door ? `前往${name}门前` : `前往${name}` } };
}

function commandStep(state: State, target: number, command: 351 | 366 | 367 | 443, label: string, note: string): Step {
  const entry = liveAvailableCommands(state, target).find(c => c.commandNo === command);
  if (entry?.usable && !entry.hidden) return { note, action: { kind: "command", target, command, label } };
  return { note: entry?.reason?.kind === "precondition" ? entry.reason.message : "当前条件不满足" };
}

function needsReport(status: ReturnType<typeof commissionStatus>) {
  return status === Progress.Completed || status === Progress.Failed ||
    status === Progress.Expired || status === Progress.MissedReport;
}

// 固有依頼001/103 is saved as work. Its delivery window belongs to one
// invitation, and the player must bring ten bottles of a single variety.
function banquetDeliveryInfo(state: State, slot: CommissionSlot) {
  if (!isBanquetDelivery(slot)) return;
  const event = pendingShrineBanquet(state);
  if (!event || event.scheduledStartTick !== slot.sub) return { due: "已停收", note: "这场宴会已不再收酒。" };
  if (banquetAlcoholChoices(state).length) return { due: "开宴前" };
  const best = drinkableAlcoholIds(state).sort((a, b) => itemCount(state, b) - itemCount(state, a))[0];
  const stock = best === undefined ? "0" : `${alcoholName(best)} ${itemCount(state, best)}`;
  return { due: "开宴前", note: `备齐同一种酒 · ${stock} / 10 瓶` };
}

function nextStep(state: State, slot: CommissionSlot, present: readonly number[], visible: Map<number, string>,
  deliveryHint?: string): Step {
  const client = slot.clientId;
  const status = commissionStatus(state, client);
  const goal = commissionObjective(state, slot);
  if (!goal) return { note: "委托记录无法确认" };
  const name = (id: number) => state.charas[id]?.callName || state.charas[id]?.name || "委托人";
  function visit(id: number): Step {
    const place = visible.get(id);
    if (!place || place === state.master.location) return { note: `等待与${name(id)}见面` };
    const route = memoRoute(state, place);
    return { ...route, note: `找${name(id)} · ${route.note}` };
  }

  if (needsReport(status)) {
    return present.includes(client)
      ? commandStep(state, client, 366, "报告", `向${name(client)}报告`) : visit(client);
  }
  if (status !== Progress.Active) return { note: "等待更新" };
  if (deliveryHint) return { note: deliveryHint };
  if (goal.search && !goal.person && !goal.location) {
    const hint = goal.region ? `已知区域 · ${goal.region}` : "可请纳兹琳帮忙";
    if (present.includes(39)) return commandStep(state, 39, 443, "灵摆查找", hint);
    const route = visible.has(39) ? visit(39) : undefined;
    return { note: hint, action: route?.action };
  }
  // A delivery is addressed to the recipient, not necessarily the client.
  // Place-only requests are valid even when nobody is in the room.
  const target = slot.task === "deliver_place" || (!goal.search && goal.libraries) ? 0 : goal.person ?? client;
  const here = target === 0 || present.includes(target);
  const actor = here ? target : 0;
  if (canExecuteCommissionSlot(state, slot, actor)) {
    // COM367 chooses a slot by target and priority, never by a UI-supplied id.
    if (searchActiveCommissionSlot(state, actor) !== slot) return { note: "请先处理同一目标的另一条委托" };
    return commandStep(state, actor, 367, commissionActName(state, actor), actor ? `对象 · ${name(actor)}` : "已到达目的地");
  }
  if (goal.search && goal.person && !here) {
    if (goal.location && goal.location !== state.master.location) {
      const route = memoRoute(state, goal.location);
      return { ...route, note: `失主上次在${goal.location.split(":").at(-1)}` };
    }
    const hint = `寻找${name(goal.person)}`;
    return present.includes(39) ? commandStep(state, 39, 443, "灵摆查找", hint)
      : { note: `${hint} · 可请纳兹琳查找` };
  }
  if (!goal.search && goal.libraries?.length) {
    const local = goal.libraries.find(place => currentMapIdForLocation(place) === currentMapIdForLocation(state.master.location));
    return local ? memoRoute(state, local)
      : { note: goal.libraries.join(" 或 "), action: { kind: "world", label: "查看外出地图" } };
  }
  if (slot.task === "deliver_place" && goal.location) {
    return goal.location === state.master.location ? { note: "已到达，请核对委托条件" } : memoRoute(state, goal.location);
  }
  if (slot.task === "procure" && slot.itemId != null && slot.itemQty) {
    const count = itemCount(state, slot.itemId);
    if (count < slot.itemQty) return { note: `准备${commissionItemName(slot.itemId)}　${count} / ${slot.itemQty}` };
  }
  if (target && !here) return visit(target);
  if (canBringCommissionClient(state, client) && present.includes(client)) {
    const entry = liveAvailableCommands(state, client).find(c => c.commandNo === 351);
    const hint = !goal.search && goal.destination ? `与${name(client)}去${goal.destination}` : `与${name(client)}同行`;
    if (entry?.labelOverride === "带出去") return commandStep(state, client, 351, "带出去", hint);
    if (entry?.labelOverride === "解除同行") return { note: `已同行 · ${hint}` };
  }
  return { note: "请核对委托条件" };
}

export function memoCommissions(state: State, present: readonly number[]) {
  const slots = state.commissions?.slots ?? [];
  if (!slots.length) return [];
  const visible = new Map(resolveWhereabouts(state).rows.map(row => [row.charaNum, row.location]));
  return slots.map(slot => {
    const id = slot.clientId;
    const status = commissionStatus(state, id);
    const def = defFromIraiId(slot.iraiId);
    const delivery = banquetDeliveryInfo(state, slot);
    const daysLeft = (slot.deadlineDay || slot.acceptedDay) - state.time.dayIndex;
    const deadline = delivery ? null : daysLeft;
    const due = delivery?.due ?? (daysLeft === 0 ? "今日截止"
      : daysLeft < 0 ? "已过期" : daysLeft === 1 ? "明日截止" : `还剩 ${daysLeft} 天`);
    const client = state.charas[id];
    return {
      key: slot.iraiId, id, name: client?.callName || client?.name || "委托人",
      title: def?.name ?? "委托", reward: def?.rewardText, status, deadline, due,
      report: needsReport(status),
      details: describeCommission(state, id), step: nextStep(state, slot, present, visible, delivery?.note),
      here: !!client && present.includes(id),
    };
  }).sort((a, b) => (a.deadline ?? 0) - (b.deadline ?? 0) || Number(b.report) - Number(a.report));
}
