import type { GameState, BanquetEventInstance, CharaSlot } from "../state/game-state.js";
import { BASE_ID, CFLAG_ID, FLAG_ID, TALENT_ID, TCVAR_ID } from "../state/settlement.js";
import { alcoholName } from "../state/alcohol.js";
import { banquetOutfit } from "./banquet-outfit.js";
import { JOB_ID } from "./work/work-manifest.js";
import { abstainsAtBanquet, BANQUET_TEMPLATES, weatherSensitive } from "./banquet.js";

export interface BanquetSeat {
  host: boolean;
  name: string;
  status: string;
  detail: string;
  resting: boolean;
  work: boolean;
  percent?: number;
  outfit?: string;
}

/** 仕事・宴会描写.ERB. Read the worker in the room, never the invitation alone.
 * No random personality mutations or private explanations for abstinence. */
function seat(slot: CharaSlot, host: boolean): BanquetSeat | undefined {
  const { CFLAG: flags, BASE: base, MAXBASE: max, TALENT: talents, TCVAR: transient } = slot.state;
  if (flags[CFLAG_ID.睡眠] || flags[CFLAG_ID.同行] || flags[CFLAG_ID.行动] !== 5) return;
  const job = flags[CFLAG_ID.职种];
  const name = slot.callName || `角色${slot.charaNum}`;
  const watching = talents[TALENT_ID.恋慕] ? "，还不时朝你望来" : "";
  const remaining = base[BASE_ID.仕事量] ?? 0;
  const capacity = max[BASE_ID.仕事量] ?? 0;
  const common = { name, host, resting: false, work: false };
  if (job === JOB_ID.宴会準備 || job === JOB_ID.宴会片づけ) {
    const activity = job === JOB_ID.宴会準備 ? "布置酒席" : "收拾杯盘";
    const percent = capacity ? Math.min(100, Math.max(0, Math.floor(100 * (1 - remaining / capacity)))) : 100;
    return { ...common, work: true, percent, status: remaining ? activity : "已忙完",
      detail: remaining ? `${name}正忙着${activity}${watching}。` : `${name}忙完了手里的活，歇了口气。` };
  }
  if (job !== JOB_ID.宴会参加 && job !== JOB_ID.酔いつぶれる) return;
  const unit = Math.trunc((max[BASE_ID.酒気] ?? 0) / 10);
  const sake = base[BASE_ID.酒気] ?? 0;
  if (job === JOB_ID.酔いつぶれる || transient[TCVAR_ID.泥酔]) {
    const status = sake > unit * 8 ? "醉倒" : sake > unit * 6 ? "醒酒中" : "将醒";
    return { ...common, resting: true, status, detail: status === "醉倒"
      ? `${name}喝得趴在了桌上${watching}。` : `${name}在席边歇着，${status === "将醒" ? "看样子快醒了" : "酒劲还没过去"}。` };
  }
  if (!remaining) return { ...common, resting: true, status: "歇息", detail: `${name}已尽兴，正坐在席边休息。` };
  if (abstainsAtBanquet(slot)) return { ...common, status: "不饮酒", detail: remaining * 3 >= capacity * 2
    ? `${name}没碰酒，正和旁人谈笑风生${watching}。` : `${name}滴酒未沾，倒也玩得尽兴${watching}。` };
  const status = sake > unit * 6 ? "醉意浓" : sake > unit * 4 ? "微醺" : "在席";
  const action = status === "醉意浓" ? "已有些坐不稳了" : status === "微醺" ? "酒过三巡，谈兴正浓" : "正兴致勃勃地举杯";
  return { ...common, status, detail: `${name}${action}${watching}。` };
}

export function banquetView(state: Readonly<GameState>) {
  const event = state.worldEvents?.find((e): e is BanquetEventInstance =>
    e.kind === "banquet" && e.phase !== "resolved" && e.phase !== "cancelled");
  if (!event) return;
  const onsite = event.venue === state.master.location && event.phase !== "scheduled";
  const seats = new Map<number, BanquetSeat>();
  if (onsite) for (const id of event.participants) {
    const slot = state.charas[id];
    if (slot?.location !== event.venue) continue;
    const guest = seat(slot, event.hosts.includes(id));
    if (guest) {
      const outfit = banquetOutfit(slot);
      if (outfit) guest.outfit = outfit.name;
      seats.set(id, guest);
    }
  }
  if (event.phase === "resolved" || event.phase === "cancelled") return;
  const phase = { scheduled: "预告", preparing: "筹备", active: "开席", cleanup: "收拾", closing: "散席" }[event.phase];
  const beats = event.program?.beats ?? [];
  const current = (event.program?.cursor ?? 0) - 1;
  const wine = event.templateId === 1 && state.flagStore[FLAG_ID.宴会差し入れ];
  const start = event.scheduledStartTick;
  const day = Math.floor(start / 1440) - Math.floor(state.time.tickValue / 1440);
  return {
    id: event.id, templateId: event.templateId, title: BANQUET_TEMPLATES.find(t => t.id === event.templateId)?.name ?? "宴会",
    venue: event.venue, phase, onsite, seats, start, day, weatherSensitive: weatherSensitive(event),
    current, beats, stage: event.phase, active: event.phase === "active",
    closing: start + (event.program?.activeDurationMinutes ?? Math.ceil(event.initialScale / 10)),
    supplied: wine ? alcoholName(wine) : undefined,
    scale: event.initialScale,
    hosts: event.hosts.map(id => state.charas[id]?.callName).filter(Boolean).join("、"),
  };
}
export type BanquetView = NonNullable<ReturnType<typeof banquetView>>;
