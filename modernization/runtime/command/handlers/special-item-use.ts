/** COM490 items that require a separate choice before their one-time cost. */
import type { CommandContext } from "../types.js";
import type { GameState } from "../../state/game-state.js";
import { BASE_ID, CFLAG_ID, FLAG_ID, TALENT_ID, TCVAR_ID, getMasterBase, recoverPermil, setMasterBase } from "../../state/settlement.js";
import { buffBase } from "../../state/buff.js";
import { allowOriginalEffects } from "../../state/original-effects.js";
import { inHome, inRoom } from "../../world/location-predicates.js";
import { zoneOf } from "../../world/odekake.js";
import { locationToRoomId } from "../../world/room-id-location.js";
import { getTflag, setTflag, TFLAG_ID } from "../../state/tflag.js";
import { ITEM_ID, itemCount } from "../../state/items.js";
import { canAcceptCommission } from "../../state/commission.js";
import { ensureWeatherState } from "../../state/weather-state.js";
import { WEATHER_NAMES, weatherName } from "../../state/weather.js";
import { qolForceSetRegionWeatherSystem, qolForceSetRegionWindVeSystem } from "../../weather/region-override.js";
import { findOption, pickOne, type PromptSpec } from "../prompt.js";
import { acceptEngagement, eligibleEngagementPartners } from "../../state/engagement.js";

export const SPECIAL_ITEM_USES: Readonly<Record<number, { name: string; detail: string }>> = {
  [ITEM_ID.毒气花园]: { name: "毒气花园", detail: "在室外种下魔法的种子，花朵会在当天结束时凋谢。" },
  [ITEM_ID.易書]: { name: "易書", detail: "选择占卜、委托线索、恢复、供奉或解除奇迹之石效果。" },
  [ITEM_ID.奇跡之石]: { name: "奇跡之石", detail: "选择一名角色使用，效果可通过易书与赌场筹码解除。" },
  [ITEM_ID.ウェザー・リポート]: { name: "天气预报", detail: "选择正常天气之一，改变当前区域天气并停止风力。" },
  [ITEM_ID.結婚指輪]: { name: "结婚戒指", detail: "两人独处且已有恋人、爱恋关系时，向对方求婚。订婚成功消耗一枚。" },
};

function shrineGuardianPresent(state: Readonly<GameState>): boolean {
  return Boolean(state.charas[1] && state.charas[1].location === state.master.location);
}

function miracleTargets(state: Readonly<GameState>, removing: boolean) {
  return Object.values(state.charas).filter(slot => slot.charaNum > 0 && (removing
    ? Boolean(slot.state.CFLAG[CFLAG_ID.体目当て])
    : !slot.state.CFLAG[CFLAG_ID.出禁] && !slot.state.CFLAG[CFLAG_ID.体目当て]));
}

function fortuneChoices(state: Readonly<GameState>, praised: boolean): PromptSpec {
  return pickOne(praised ? "易者回以一个赞。还想占卜什么？" : "易者出现了。「通过占卜看一下前进的道路吧。」", [
    { id: "luck", label: "今日的运势", disabled: Boolean((state.flagStore[FLAG_ID.おみくじ] ?? 0) & 2) },
    { id: "help", label: "寻找有困扰的人", detail: "寻找一名当前可以接取委托的角色。" },
    { id: "nails", label: "剪指甲", detail: "花费 TSP 20，恢复 4% 气力。", disabled: getMasterBase(state, BASE_ID.TSP) < 20 },
    { id: "remove", label: "解除奇迹之石", detail: "花费 100 筹码，解除一名角色的持续效果。", disabled: (state.casinoChips ?? 0) < 100 || !miracleTargets(state, true).length },
    { id: "praise", label: "点一个赞" },
    { id: "offering", label: "进行供奉", detail: "暂时提高最大 TSP 100。" },
  ]);
}

/** A pure staged picker. Praise repeats the book's menu without consuming
 * the item. Backtracking or cancelling is handled by the common prompt UI. */
export function specialItemPrompt(state: Readonly<GameState>, itemId: number, values: readonly (number | string)[]): PromptSpec | null {
  if (itemId === ITEM_ID.結婚指輪) {
    const partners = eligibleEngagementPartners(state);
    if (values.length === 0) return pickOne("要向谁求婚？", partners.map(slot => ({ id: `recipient:${slot.charaNum}`, label: slot.callName ?? slot.name ?? `角色${slot.charaNum}` })));
    if (values.length === 1 && partners.some(slot => values[0] === `recipient:${slot.charaNum}`)) return pickOne("确认赠送戒指并求婚？", [{ id: "confirm", label: "确认求婚" }]);
    return null;
  }
  if (itemId === ITEM_ID.ウェザー・リポート) {
    return values.length || !specialItemAvailable(state, itemId) ? null : pickOne("想让当前地区迎来怎样的天气？", WEATHER_NAMES.map((label, id) => ({ id, label })));
  }
  if (itemId === ITEM_ID.奇跡之石) {
    return values.length ? null : pickOne("选择奇迹之石的使用对象。", miracleTargets(state, false).map(slot => ({
      id: `recipient:${slot.charaNum}`, label: slot.callName ?? slot.name ?? `角色${slot.charaNum}`,
    })));
  }
  if (itemId !== ITEM_ID.易書 || shrineGuardianPresent(state) || state.flagStore[FLAG_ID.時間停止]) return null;
  const finalIndex = values.findIndex(value => value !== "praise");
  if (finalIndex < 0) return fortuneChoices(state, values.length > 0);
  if (values[finalIndex] === "remove" && values.length === finalIndex + 1) return pickOne("要解除谁的效果？", miracleTargets(state, true).map(slot => ({
    id: `recipient:${slot.charaNum}`, label: slot.callName ?? slot.name ?? `角色${slot.charaNum}`,
  })));
  return null;
}

/** COMF490:463–482. Enforce the same visibility check when replaying
 * a selection, since a character may have entered during the prompt. */
export function gardenUseReason(state: Readonly<GameState>): string | null {
  if (!allowOriginalEffects(state)) return "AI 已开启，花园的数值效果暂停，种子不会消耗。";
  const location = state.master.location;
  const room = locationToRoomId(location);
  if (!room || room < 0) return "这里无法种植。";
  const planted = getTflag(state, TFLAG_ID.GG設置位置);
  if (planted === room) return "今天的毒气花园正在这里盛开。";
  if (planted) return "今天已经在别处种下了花园。";
  const flags: readonly string[] = inHome(location) ? [] : zoneOf(location)?.point.flags ?? [];
  if (inRoom(state, location) || flags.includes("屋内") || flags.includes("洋室")) return "请在室外种植。";
  const witnesses = Object.values(state.charas).filter(slot => slot.location === location && slot.charaNum !== state.master.charaNum);
  const seen = state.flagStore[FLAG_ID.時間停止]
    ? witnesses.some(slot => slot.state.CFLAG[CFLAG_ID.時間停止行動] === 1)
    : witnesses.length > 0 || flags.includes("路人");
  return seen ? "这里有人会看到，请找个没人的地方。" : null;
}

export function specialItemAvailable(state: Readonly<GameState>, itemId: number): boolean {
  if (!SPECIAL_ITEM_USES[itemId] || itemCount(state, itemId) <= 0) return false;
  if (itemId === ITEM_ID.毒气花园) return gardenUseReason(state) === null;
  if (itemId === ITEM_ID.結婚指輪) return eligibleEngagementPartners(state).length > 0;
  if (itemId === ITEM_ID.ウェザー・リポート) return !(state.flagStore[FLAG_ID.異常気象] ?? 0) && !(state.weather?.forbiddenChangeWeather ?? 0);
  if (itemId === ITEM_ID.易書) return !state.flagStore[FLAG_ID.時間停止];
  return miracleTargets(state, false).length > 0;
}

function guardianSettlement(state: GameState): void {
  for (const slot of Object.values(state.charas)) {
    if (slot.location !== state.master.location) continue;
    slot.state.BASE[BASE_ID.理性] = slot.state.MAXBASE[BASE_ID.理性] ?? 0;
    slot.state.BASE[BASE_ID.情緒] = 0;
  }
}

interface SpecialUseResult { ok: boolean; text: string; extraMinutes?: number }

export function settleSpecialItem(state: GameState, ctx: CommandContext, itemId: number, values: readonly (number | string)[]): SpecialUseResult {
  if (!specialItemAvailable(state, itemId)) return { ok: false, text: "这个道具现在无法使用。" };
  const valid = values.every((value, index) => {
    const spec = specialItemPrompt(state, itemId, values.slice(0, index));
    return Boolean(spec && findOption(spec, value));
  }) && specialItemPrompt(state, itemId, values) === null;
  if (!valid) return { ok: false, text: "请先完成此道具的使用选择。" };

  if (itemId === ITEM_ID.毒气花园) {
    setTflag(state, TFLAG_ID.GG設置位置, locationToRoomId(state.master.location)!);
    return { ok: true, text: "撒下魔法的种子，花朵转眼间便绽放了。周围弥漫着一阵芳香。" };
  }

  if (itemId === ITEM_ID.結婚指輪) {
    const recipient = eligibleEngagementPartners(state).find(slot => values[0] === `recipient:${slot.charaNum}`);
    if (values[1] !== "confirm" || !recipient || !acceptEngagement(state, recipient.charaNum)) return { ok: false, text: "目前还不能订婚。" };
    return { ok: true, text: `${recipient.callName ?? recipient.name ?? "对方"}接受了求婚，两人正式订婚。` };
  }

  if (itemId === ITEM_ID.ウェザー・リポート) {
    const choice = values[0];
    if (typeof choice !== "number") return { ok: false, text: "没有选择有效的天气。" };
    qolForceSetRegionWeatherSystem(state, choice);
    qolForceSetRegionWindVeSystem(state, 0);
    ensureWeatherState(state).forbiddenChangeWeather = 1;
    return { ok: true, text: `天气预报生效，当前地区天气变成了${weatherName(choice)}，风力归零。` };
  }

  if (itemId === ITEM_ID.奇跡之石) {
    const target = miracleTargets(state, false).find(slot => `recipient:${slot.charaNum}` === values[0]);
    if (!target) return { ok: false, text: "该角色已经无法使用奇迹之石。" };
    if (target.state.TALENT[TALENT_ID.炮友] || target.state.TALENT[TALENT_ID.恋慕]) target.state.TCVAR[TCVAR_ID.発情] = 1;
    else target.state.CFLAG[CFLAG_ID.体目当て] = 1;
    return { ok: true, text: `奇迹之石对${target.callName ?? target.name ?? "选定角色"}生效了。` };
  }

  if (shrineGuardianPresent(state)) {
    guardianSettlement(state);
    return { ok: true, text: "易者刚出现便被灵梦驱散，同场角色恢复了理性，情绪归于平静。" };
  }
  const action = values.find(value => value !== "praise");
  let text: string;
  let extraMinutes = 0;
  switch (action) {
    case "luck": {
      const roll = ctx.rng.int(10);
      const luck = roll === 0 ? 3 : roll <= 3 ? 1 : roll <= 5 ? 0 : roll <= 8 ? -1 : -3;
      setTflag(state, TFLAG_ID.幸運補正, luck);
      text = `易者占卜了今日的运势：${luck > 0 ? "吉" : luck < 0 ? "凶" : "平"}（幸运补正 ${luck > 0 ? `+${luck}` : luck}）。`;
      break;
    }
    case "help": {
      const candidates = Object.values(state.charas).filter(slot => !slot.location.includes("隙間") && !slot.location.includes("隙间") && canAcceptCommission(state, slot.charaNum));
      const candidate = candidates.length ? candidates[ctx.rng.int(candidates.length)] : undefined;
      text = candidate ? `易者告诉你，${candidate.callName ?? candidate.name ?? `角色${candidate.charaNum}`}正在寻求帮助。` : "易者暂时没有找到可以帮助的人。";
      break;
    }
    case "nails":
      recoverPermil(state.master, BASE_ID.気力, 40);
      setMasterBase(state, BASE_ID.TSP, getMasterBase(state, BASE_ID.TSP) - 20);
      text = "帮易者修剪了指甲，恢复了 4% 气力，消耗了 20 TSP。";
      break;
    case "remove": {
      const target = miracleTargets(state, true).find(slot => `recipient:${slot.charaNum}` === values.at(-1));
      if (!target || (state.casinoChips ?? 0) < 100) return { ok: false, text: "无法解除当前角色的效果。" };
      target.state.CFLAG[CFLAG_ID.体目当て] = 0;
      state.casinoChips = (state.casinoChips ?? 0) - 100;
      extraMinutes = 25;
      text = `易者解除了${target.callName ?? target.name ?? "选定角色"}身上的奇迹之石效果，消耗 100 筹码。`;
      break;
    }
    case "offering":
      buffBase(state.master, BASE_ID.TSP, 100);
      text = "进行供奉后，时间停止力暂时提高了 100。";
      break;
    default:
      return { ok: false, text: "还没有选择要占卜的事情。" };
  }
  guardianSettlement(state);
  return { ok: true, text: `${text}灵梦随后驱散了易者，同场角色恢复了理性与平静。`, extraMinutes };
}
