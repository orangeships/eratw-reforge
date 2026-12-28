/** The hunting branch of COM448; insect traps share the command entry. */
import type { CommandContext, CommandResult } from "../types.js";
import { cloneGameState, type CharaSlot, type GameState } from "../../state/game-state.js";
import { ABL_ID, BASE_ID, CFLAG_ID, EXP_ID, FLAG_ID, SOURCE_ID, TCVAR_ID, advanceTimeTicks, getMasterBase, setMasterBase } from "../../state/settlement.js";
import { setTflag, TFLAG_ID } from "../../state/tflag.js";
import { itemCount, addItem } from "../../state/items.js";
import { currentRegionWeather } from "../../weather/region-override.js";
import { WEATHER_ID } from "../../weather/constants.js";
import { huntingSpot, currentHuntingTrap, HUNTING_TRAP_TYPES, HUNTING_MEAT_NAMES, huntingCritter, huntingCompanion,
  huntingFieldSign, huntingSearch, isHuntingTrapItem, placeHuntingTrap, recoverHuntingTrap, huntingRewardQuantity,
  type HuntingCritter } from "../../state/hunting.js";
import { findOption, pickOne, type PromptSpec } from "../prompt.js";
import { coopSpecies, emptyCoopCage, raiseHuntedAnimal, readChickenCoop } from "../../state/chicken-coop.js";
import { applySourceCheck } from "../source-check.js";
import type { ObservationEvent } from "../../../schemas/types.js";

export function huntingEligibility(ctx: CommandContext): string | undefined {
  const state = ctx.state;
  const spot = huntingSpot(state.master.location);
  if (!spot) return "这里不能布设狩猎陷阱。";
  const timeStop = state.flagStore[FLAG_ID.時間停止] ?? 0;
  const hour = state.time.hourOfDay;
  if (!timeStop && (hour >= 18 || hour < 4)) return "天色已晚，不适合狩猎。";
  const weather = currentRegionWeather(state);
  if (weather.weatherIndex === WEATHER_ID.大雨 || weather.weatherIndex === WEATHER_ID.大雪 || [9, 10].includes(state.flagStore[FLAG_ID.異常気象] ?? 0) || weather.windIndex >= 1) return "这种天气下诱捕太危险了。";
  const protectedBy = spot === 1 ? [1] : spot === 2 ? [61, 53, 62, 72] : spot === 5 ? [29, 42, 140] : [];
  if (protectedBy.length && protectedBy.every(id => (state.charas[id]?.state.ABL[ABL_ID.親密] ?? 0) < 5)) return "在这里偷偷捕猎不太好，需要当地角色的亲密度达到 5。";
  return undefined;
}

// SPOIL_RELEASE: designated companions insist on releasing certain species.
function mustRelease(companion: CharaSlot | undefined, critter: HuntingCritter): boolean {
  if (!companion) return false;
  const id = companion.charaNum;
  if ([16, 50].includes(id)) return critter.id === 21;
  if ([24, 36, 87, 135].includes(id)) return critter.id === 12;
  if ([25, 139].includes(id)) return critter.id === 10;
  if ([27, 84, 118, 142].includes(id)) return critter.id === 23;
  if (id === 28) return critter.id >= 50 && critter.id <= 54;
  if (id === 39) return [1, 5, 14].includes(critter.id);
  if ([52, 53, 100, 107, 108].includes(id)) return critter.id === 13;
  if ([63, 65].includes(id)) return [11, 29].includes(critter.id);
  return (id === 69 && critter.id === 7) || (id === 128 && critter.id === 28) || (id === 133 && critter.id === 29) || (id === 130 && critter.id === 30);
}

export function huntingPrompt(ctx: CommandContext, choices: readonly (string | number)[]): PromptSpec | null {
  const state = ctx.state;
  if (huntingEligibility(ctx)) return null;
  const trap = currentHuntingTrap(state);
  if (trap) {
    if (trap.durability === 0) return null;
    const critter = trap.caughtId === undefined ? undefined : huntingCritter(trap.caughtId);
    if (critter) {
      if (mustRelease(huntingCompanion(state, ctx.target), critter)) return null;
      const animal = coopSpecies(critter.id);
      const mayRaise = Boolean(animal && !state.flagStore[FLAG_ID.時間停止]);
      if (choices.length === 1 && choices[0] === "raise" && mayRaise && emptyCoopCage(state) < 0) {
        return pickOne("饲育小屋已经住满。请选择要替换的动物。", [
          ...readChickenCoop(state).cages.map((cage, index) => ({ id: `replace:${index}`, label: `小屋 #${index + 1} · ${cage ? coopSpecies(cage.critterId)?.name : "空"}`, detail: "放生原动物并取走它的蛋，再安置新动物。" })),
          { id: "harvest", label: "还是收取猎物" }, { id: "release", label: "还是放生吧" },
        ]);
      }
      if (choices.length) return null;
      return pickOne(`猎物被抓住了！${critter.name}。${critter.intro}`, [
        { id: "harvest", label: "收取猎物", detail: `获得${HUNTING_MEAT_NAMES[critter.meat]} ×${huntingRewardQuantity(state, critter)}，回收陷阱。` },
        { id: "release", label: "放生", detail: "放生猎物并回收陷阱。" },
        ...(mayRaise ? [{ id: "raise", label: "饲养", detail: `安置在饲育小屋，产出${animal!.eggItemId === 711 ? "普通蛋" : "奇妙的蛋"}。` }] : []),
      ]);
    }
    if (choices.length) return null;
    return pickOne(`陷阱还没有捕获猎物。当前耐久 ${trap.durability}/${HUNTING_TRAP_TYPES[trap.type].durability}。`, [
      { id: "keep", label: "保持原样" }, { id: "retrieve", label: "回收陷阱" },
    ]);
  }
  if ((state.huntingTraps?.length ?? 0) >= 3 || ![132, 133, 134].some(id => itemCount(state, id) > 0) || choices.some(choice => choice !== "again") || choices.length >= 9) return null;
  const search = huntingSearch(state, ctx.target, choices.length + 1);
  return pickOne(`寻找野兽踪迹（第 ${choices.length + 1} 次）。${huntingFieldSign(search)}在这里设置陷阱吗？`, [
    ...([132, 133, 134] as const).map(type => ({ id: `place:${type}`, label: HUNTING_TRAP_TYPES[type].name,
      detail: `${HUNTING_TRAP_TYPES[type].description} · 耐久 ${HUNTING_TRAP_TYPES[type].durability} · 持有 ${itemCount(state, type)}`, disabled: itemCount(state, type) <= 0 })),
    { id: "again", label: "继续探索", detail: "越深入越容易找到新鲜足迹。" },
    { id: "stop", label: "停止诱捕" },
  ]);
}

function huntSource(assistant: CharaSlot, action: "broken" | "placed" | "explored" | "retrieve" | "harvest", critter: HuntingCritter | undefined, dating: boolean): Record<number, number> {
  const obedience = assistant.state.ABL[ABL_ID.従順] ?? 0;
  const intimacy = assistant.state.ABL[ABL_ID.親密] ?? 0;
  const tier = obedience <= 1 ? 0 : obedience <= 3 ? 1 : obedience <= 5 ? 2 : obedience <= 8 ? 3 : obedience <= 11 ? 4 : 5;
  let common = 1, conquest = 1, achievement = 0;
  if (critter && action === "harvest") {
    if (critter.id === 23) [common, conquest, achievement] = [.7, .7, 300];
    else if (critter.tags.includes("希少")) [common, conquest, achievement] = [2.25, 2, 350];
    else if (critter.id === 19) [common, conquest, achievement] = [2, 1.75, 300];
    else if (critter.tags.includes("謎")) achievement = 80;
    else if (critter.tags.includes("小型")) [common, conquest, achievement] = [1.1, 1.1, 115];
    else if (critter.tags.includes("中型")) [common, conquest, achievement] = [1.25, 1.15, 125];
    else if (critter.tags.includes("大型")) [common, conquest, achievement] = [1.5, 1.25, 150];
  } else if (action === "broken") [common, conquest] = [.5, .5];
  else if (action === "placed") achievement = 70;
  else if (action === "retrieve") [common, conquest, achievement] = [1.1, 1.05, 110];
  return {
    [SOURCE_ID.歓楽]: Math.trunc((400 + [0, 200, 500, 750, 1000, 1600][tier]! + [40, 40, 40, 60, 60, 30][tier]! * obedience) * common),
    [SOURCE_ID.情愛]: dating ? 0 : 100 + [0, 50, 200, 300, 600, 1000][tier]! + [20, 30, 30, 40, 40, 20][tier]! * intimacy,
    [SOURCE_ID.受動]: Math.trunc((200 + 100 * obedience) * common),
    [SOURCE_ID.征服]: Math.trunc((200 + 100 * (assistant.state.ABL[ABL_ID.施虐属性] ?? 0)) * conquest),
    [SOURCE_ID.達成]: achievement,
  };
}

function spendHuntingTime(state: GameState, attempts: number, action: "broken" | "placed" | "explored" | "retrieve" | "harvest", critter: HuntingCritter | undefined, assistant: CharaSlot | undefined) {
  let minutes: number, stamina: number, will: number;
  if (critter && action === "harvest") {
    minutes = critter.effort;
    stamina = Math.max(critter.effort * 3 - (state.master.state.ABL[ABL_ID.战斗能力] ?? 0) * 10, 40);
    will = critter.effort * 2;
  } else if (!attempts) { minutes = 45; stamina = 100; will = 50; }
  else { minutes = attempts * 6 + (action === "placed" ? 30 : 0); stamina = attempts * 5 + (action === "placed" ? 120 : 0); will = attempts * 3 + (action === "placed" ? 60 : 0); }
  if (state.flagStore[FLAG_ID.時間停止]) {
    const cost = action === "harvest" && critter ? critter.effort * 3 : !attempts ? 150 : attempts * 6 + (action === "placed" ? 180 : 0);
    setMasterBase(state, BASE_ID.TSP, Math.max(0, getMasterBase(state, BASE_ID.TSP) - cost));
    return [];
  }
  setMasterBase(state, BASE_ID.体力, Math.max(0, getMasterBase(state, BASE_ID.体力) - stamina));
  setMasterBase(state, BASE_ID.気力, Math.max(0, getMasterBase(state, BASE_ID.気力) - will));
  const hunger = action === "harvest" ? 25 : !attempts ? 10 : 0;
  for (const slot of [state.master, assistant]) {
    if (slot && hunger) slot.state.TCVAR[TCVAR_ID.空腹時刻] = (slot.state.TCVAR[TCVAR_ID.空腹時刻] ?? 0) - hunger;
  }
  if (assistant && hunger && !assistant.state.CFLAG[CFLAG_ID.睡眠]) assistant.state.TCVAR[TCVAR_ID.疲労度] = (assistant.state.TCVAR[TCVAR_ID.疲労度] ?? 0) + (critter && action === "harvest" ? critter.effort : 50);
  return advanceTimeTicks(state, minutes);
}

export function settleHunting(ctx: CommandContext, choices: readonly (string | number)[]): CommandResult {
  const next = cloneGameState(ctx.state);
  const fail = (message: string): CommandResult => ({ state: next, events: [{ kind: "NARRATION", text: message, timestamp: ctx.now() }], outcome: "blocked", failReason: { kind: "precondition", message } });
  const eligibility = huntingEligibility(ctx);
  if (eligibility) return fail(eligibility);
  const assistant = huntingCompanion(next, ctx.target);
  const trap = currentHuntingTrap(next);
  let action: "broken" | "placed" | "explored" | "retrieve" | "harvest";
  let attempts = 0;
  let critter: HuntingCritter | undefined;
  let text: string;
  if (trap) {
    const choice = choices[0];
    if (trap.durability === 0) {
      if (choices.length) return fail("陷阱已经损坏，请重新查看。");
      action = "broken";
      const lost = trap.caughtDay !== undefined;
      recoverHuntingTrap(next, trap, false);
      text = lost ? "陷阱已经损坏，猎物逃走了。" : "陷阱已经损坏，无法回收。";
    } else if (trap.caughtId !== undefined && (critter = huntingCritter(trap.caughtId))) {
      const releaseRequired = mustRelease(assistant, critter);
      const valid = releaseRequired ? choices.length === 0 : choices.length >= 1 && choices.length <= 2 && choices.every((value, index) => {
        const spec = huntingPrompt(ctx, choices.slice(0, index));
        return Boolean(spec && findOption(spec, value));
      }) && huntingPrompt(ctx, choices) === null;
      if (!valid) return fail("请选择当前猎物的处理方式。");
      const final = choices.at(-1);
      let raised: string | undefined;
      if (choice === "raise" && final !== "harvest" && final !== "release") {
        const replace = typeof final === "string" && final.startsWith("replace:") ? Number(final.slice(8)) : undefined;
        raised = raiseHuntedAnimal(next, critter.id, replace);
        if (!raised) return fail("当前没有可使用的饲育小屋。");
      }
      (next.huntingCaptures ??= {})[critter.id] = (next.huntingCaptures[critter.id] ?? 0) + 1;
      recoverHuntingTrap(next, trap, true);
      if (raised) {
        action = "retrieve";
        text = `${raised}回收了陷阱。`;
      } else if (final === "harvest" && !releaseRequired) {
        action = "harvest";
        const before = itemCount(next, critter.meat);
        addItem(next, critter.meat, huntingRewardQuantity(next, critter));
        text = `捕获${critter.name}，获得${HUNTING_MEAT_NAMES[critter.meat]} ×${itemCount(next, critter.meat) - before}，回收了陷阱。`;
      } else {
        action = "retrieve";
        text = `${releaseRequired ? (assistant?.callName ?? "同行者") + "希望放生猎物。" : ""}放走了${critter.name}，回收了陷阱。`;
      }
    } else {
      if (choices.length > 1) return fail("陷阱操作无效。");
      if (choice === "keep") return { state: next, events: [{ kind: "NARRATION", timestamp: ctx.now(), text: "陷阱还没有捕获猎物，保持原样。" }], outcome: "noop" };
      if (choice !== "retrieve") return fail("请选择当前陷阱的操作。");
      action = "retrieve";
      recoverHuntingTrap(next, trap, true);
      text = "回收了狩猎陷阱。";
    }
  } else {
    if ((next.huntingTraps?.length ?? 0) >= 3) return fail("最多只能在三个地方设置狩猎陷阱。");
    if (![132, 133, 134].some(id => itemCount(next, id) > 0)) return fail("需要准备好狩猎陷阱用品。");
    const final = choices.at(-1);
    if (!final || choices.length > 9 || choices.slice(0, -1).some(choice => choice !== "again")) return fail("搜索记录无效。");
    attempts = choices.length;
    if (final === "stop" || (final === "again" && attempts === 9)) {
      action = "explored";
      if (final === "again") attempts++;
      text = "结束了这次野兽痕迹探索。";
    } else {
      const type = typeof final === "string" && final.startsWith("place:") ? Number(final.slice(6)) : -1;
      if (!isHuntingTrapItem(type) || final !== `place:${type}` || itemCount(next, type) <= 0) return fail("当前没有选择可布设的狩猎陷阱。");
      const density = Math.floor(huntingSearch(next, ctx.target, attempts) / 10);
      if (!placeHuntingTrap(next, type, density)) return fail("未能设置狩猎陷阱。");
      action = "placed";
      text = `设置了${HUNTING_TRAP_TYPES[type].name}。过几天再回来看看。`;
    }
  }
  setTflag(next, TFLAG_ID.情緒上昇抑制, 1);
  setTflag(next, TFLAG_ID.SELECTCOM的分岐, action === "broken" ? -1 : action === "harvest" ? 1 : 0);
  setTflag(next, TFLAG_ID.SOURCEなどに影響しないSELECTCOMの分岐, action === "harvest" ? critter?.id ?? 0 : 0);
  const dating = Boolean(assistant && next.flagStore[FLAG_ID.デート相手] === assistant.charaNum);
  const events: ObservationEvent[] = [{ kind: "NARRATION", timestamp: ctx.now(), text }];
  events.push(...spendHuntingTime(next, attempts, action, critter, assistant).map(event => ({ ...event, timestamp: ctx.now() })));
  if (assistant) {
    if (dating) for (const slot of [next.master, assistant]) slot.state.EXP[EXP_ID.約會経験] = (slot.state.EXP[EXP_ID.約會経験] ?? 0) + 1;
    events.push(...applySourceCheck(next, assistant.charaNum, huntSource(assistant, action, critter, dating)).events);
  }
  return { state: next, events, outcome: "ok" };
}
