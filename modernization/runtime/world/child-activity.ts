/**
 * CHILD_MOVEMENT.ERB + 出産経過.ERB @GO_SCHOOL / @自立先選定.
 * The command palette can read the same projection as the scheduler without
 * advancing a clock, moving an NPC, or consuming the world's random stream.
 */
import { roomProps } from "../command/comable/room-props.js";
import { createRng } from "../command/rng.js";
import { familyMemberKey, type ChildAction, type ChildActivity } from "../state/child-activity.js";
import type { ChildRecord, CharaSlot, GameState } from "../state/game-state.js";
import { allowOriginalEffects } from "../state/original-effects.js";
import { CFLAG_ID, FLAG_ID, TALENT_ID } from "../state/settlement.js";
import { getTflag, TFLAG_ID } from "../state/tflag.js";
import { currentRegionWeather } from "../weather/region-override.js";
import { festivalNow } from "./calendar.js";
import { MAIN_MAP_ID, mapIdOfLocation, placeFlagsOf } from "./location-predicates.js";
import { PLACE_KITCHEN } from "./place-flags.js";
import { locationToRoomId } from "./room-id-location.js";
import { betweenTime } from "./work/visit.js";

export const CHILD_AGE = { weaning: 25, toy: 26, words: 45, school: 60, older: 90, independent: 120 } as const;

// DIM.ERH's old area constants are not current P numbers (e.g. 神社本堂=30,
// today P30 is a bathroom). Match the 32 named destinations to PLACE_ERH.ERH.
// Defunct districts use the nearest public equivalent on the same map.
export const INDEPENDENT_CHILD_ROOMS = [
  2, 4, 36, 102, 103, 124, 126, 202, 203, 211, 309, 314, 310, 433, 401, 450,
  502, 601, 602, 604, 621, 641, 703, 712, 806, 811, 812, 931, 901, 928, 1002, 1003,
] as const;

export interface FamilyVisit {
  child: ChildRecord;
  age: number;
  activity: ChildActivity;
  withParent: boolean;
}

function schoolDay(state: Readonly<GameState>, mother: CharaSlot, age: number): boolean {
  const day = state.time.dayIndex % 7;
  return age >= CHILD_AGE.school && day >= 1 && day <= 5 && !festivalNow(state.time)
    && !!mother.state.TALENT[TALENT_ID.育児中]
    && ![5, 9].includes(currentRegionWeather(state).weatherIndex);
}

function schoolAction(previous: ChildAction, minute: number): ChildAction {
  if (previous === "登校") return "授業";
  if (previous === "帰宅" && minute >= 840) return "";
  if (minute <= 420) return "吃飯";
  if (minute <= 450) return "支度";
  if (minute <= 480) return "登校";
  if (minute <= 840) return "授業";
  return previous === "授業" ? "帰宅" : previous;
}

function independentAction(state: Readonly<GameState>, mother: CharaSlot, minute: number): ChildAction {
  const c = mother.state.CFLAG;
  if (!betweenTime(c[CFLAG_ID.起床時間] ?? 0, c[CFLAG_ID.就寝時間] ?? 0, minute)) return "睡眠";
  const dayEvent = state.flagStore[FLAG_ID.每日变更事件] ?? 0;
  if (dayEvent < 800 && dayEvent % 10 !== mother.charaNum % 10) return "";
  const day = state.time.dayIndex % 7;
  if (day === 0 || day === 6 || festivalNow(state.time)) return "散歩";
  return betweenTime(c[CFLAG_ID.来訪時間] ?? 0, c[CFLAG_ID.帰宅時間] ?? 0, minute) ? "仕事" : "散歩";
}

function freeAction(previous: ChildAction, roll: number, older: boolean): ChildAction {
  if (previous === "起床" || previous === "入浴") return "";
  if (previous === "玩具") return roll % (older ? 3 : 8) === 0 ? "" : previous;
  if (["お絵かき", "勉強", "読書", "料理", "絵描き", "歌唱", "掃除"].includes(previous))
    return roll % 8 === 0 ? "" : previous;
  if (!older) return roll < 20 ? "玩具" : roll < 40 ? "お絵かき" : previous;
  if (roll < 6) return "玩耍";
  if (roll < 12) return "勉強";
  const activities: ChildAction[] = ["読書", "料理", "絵描き", "歌唱", "掃除", "玩具"];
  return activities[Math.floor((roll - 12) / 2)] ?? previous;
}

function project(state: Readonly<GameState>, mother: CharaSlot, child: ChildRecord, age: number): ChildActivity {
  const tick = state.time.tickValue;
  const minute = tick % 1440;
  const old = child.activity && child.activity.tick <= tick ? child.activity : undefined;
  const key = familyMemberKey(child);
  if (child.independent) {
    const area = old?.area ?? createRng(child.birthdayDay * 997 + key * 137).int(INDEPENDENT_CHILD_ROOMS.length);
    return { tick, hunger: 0, area, action: independentAction(state, mother, minute) };
  }
  if (old && old.tick === tick && old.area === undefined) return old;
  const elapsed = old && Math.floor(old.tick / 1440) === Math.floor(tick / 1440) ? tick - old.tick : 0;
  const roll = elapsed >= 10 || !allowOriginalEffects(state)
    ? createRng(Math.floor(tick / 10) * 107 + key * 137).int(100) : 0;
  let hunger = old?.hunger ?? 0;
  let action = old?.action ?? "";
  const school = schoolDay(state, mother, age);
  if (!school && ["授業", "支度", "登校"].includes(action)) action = "";
  const c = mother.state.CFLAG;
  const bath = roomProps(mother.location).bath;
  if (age < CHILD_AGE.words) {
    if (action === "睡眠") {
      if (hunger >= 180 && roll % 6 === 0) action = "起床";
    } else if (bath) action = "入浴";
    else if (action === "吃飯") {
      if (hunger <= 90) action = "";
      hunger -= elapsed * 9;
    } else if (hunger >= 180 || (age >= CHILD_AGE.weaning && getTflag(state, TFLAG_ID.授乳コマンド))) action = "吃飯";
    else if (action === "玩具") {
      if (roll % 7 === 0) action = "";
    } else if (age >= CHILD_AGE.toy && roll % 6 === 0) action = "玩具";
    else if (roll < 5) action = "睡眠";
    else if (action === "入浴") action = "";
  } else if (school && minute >= 360 && minute <= 900) {
    action = schoolAction(action, minute);
  } else {
    const older = age >= CHILD_AGE.older;
    const bedtime = ((c[CFLAG_ID.就寝時間] ?? 0) + 1320) % 1440;
    const asleep = !!mother.state.TALENT[TALENT_ID.育児中] &&
      !betweenTime(c[CFLAG_ID.起床時間] ?? 0, bedtime, minute);
    if (asleep && age !== CHILD_AGE.independent) action = "睡眠";
    else if (!asleep && action === "睡眠") action = "起床";
    else if (!older && bath) action = "入浴";
    else if (action === "吃飯") {
      if (hunger <= (older ? 0 : 120)) action = "";
      hunger -= elapsed * 12;
    } else if (hunger >= 360 || (mother.location === state.master.location &&
      [414, 415, 610, 615, 617].includes(state.turnContext?.selectCom ?? -1))) action = "吃飯";
    else action = freeAction(action, roll, older);
  }
  if (action !== "吃飯") hunger += elapsed;
  hunger = Math.max(0, Math.min(age < CHILD_AGE.words ? 180 : 480, hunger));
  return { tick, action, hunger, ...(action !== old?.action && { changed: true as const }) };
}

function present(state: Readonly<GameState>, mother: CharaSlot, visit: FamilyVisit): boolean {
  const { child, age, activity: { action, area, changed }, withParent } = visit;
  if (!action) return false;
  const here = state.master.location;
  const room = locationToRoomId(here);
  if (child.independent) return action !== "睡眠" && area !== undefined &&
    room === INDEPENDENT_CHILD_ROOMS[area] && mapIdOfLocation(here) !== MAIN_MAP_ID;
  if (age < CHILD_AGE.words || action === "入浴") return withParent;
  const c = mother.state.CFLAG;
  const home = c[c[CFLAG_ID.神社在住] ? CFLAG_ID.初期位置 : CFLAG_ID.自宅位置];
  const atHome = room !== null && room === home;
  if (action === "授業") return room === 222;
  if (action === "登校" || action === "帰宅") return room === 222 || withParent || atHome;
  if (action === "睡眠" || action === "起床") return atHome || (withParent && !!changed);
  if (age < CHILD_AGE.older) return withParent || atHome;
  if (["玩具", "絵描き", "掃除", "勉強"].includes(action)) return atHome;
  if (action === "玩耍" || action === "歌唱") return roomProps(here).training;
  const sameArea = home !== undefined && mapIdOfLocation(here) === Math.floor(home / 100);
  if (action === "読書") return atHome || (sameArea && /図書館|圖書館|鈴奈庵|資料室/.test(here));
  if (action === "料理") return sameArea && !!(placeFlagsOf(here) & PLACE_KITCHEN);
  return withParent || atHome;
}

function* visits(state: Readonly<GameState>): Generator<[CharaSlot, FamilyVisit]> {
  if (!state.flagStore[FLAG_ID.兒童描写] || !state.children) return;
  for (const [owner, children] of Object.entries(state.children)) {
    const mother = Number(owner) === 0 ? state.master : state.charas[Number(owner)];
    if (!mother || mother.charaNum >= 1000) continue;
    for (const child of children) {
      const age = state.time.dayIndex - child.birthdayDay + 1;
      if (!child.name || age < 1 || child.mother !== mother.charaNum || !Number.isSafeInteger(familyMemberKey(child))) continue;
      const activity = project(state, mother, child, age);
      yield [mother, { child, age, activity, withParent: mother.location === state.master.location }];
    }
  }
}

export function interactableChildren(state: Readonly<GameState>): FamilyVisit[] {
  const result: FamilyVisit[] = [];
  if (state.training || state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] || state.flagStore[FLAG_ID.時間停止]) return result;
  for (const [mother, visit] of visits(state)) {
    if (present(state, mother, visit)) result.push(visit);
    if (result.length === 100) break;
  }
  return result;
}

/** CHILD_DESCRIPTION restores TALENT:育児中 and the mother's hunger mirror.
 * Store the activity on each child; siblings never overwrite each other. */
export function advanceChildActivities(state: GameState): void {
  if (!allowOriginalEffects(state) || state.flagStore[FLAG_ID.時間停止]) return;
  for (const [, { child, activity }] of visits(state)) child.activity = activity;
}
