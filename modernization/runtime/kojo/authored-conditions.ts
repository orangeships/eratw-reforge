/** Read-only helper functions in personal kojo. Brackets here affect
 * text selection only and never replace the relationship authority. */
import type { CharaSlot, GameState } from "../state/game-state.js";
import { withMob } from "../command/source-relationship.js";
import type { Rng } from "../command/rng.js";
import { computeConsentJudgement, isOtokoGirai } from "../state/attitude.js";
import { isHeat, isIncenseValid } from "../state/incense.js";
import { getSuccessRate } from "../state/sekuhara.js";
import { shirahu } from "../world/assemble-for-meal.js";
import { zoneOf } from "../world/odekake.js";
import { ABL_ID, BASE_ID, CFLAG_ID, EX_ID, FLAG_ID, MARK_ID, TALENT_ID, TCVAR_ID } from "../state/settlement.js";
import { MAXPANTS, getPantsTemp } from "../state/panty-collection.js";
import { TFLAG_ID, getTflag } from "../state/tflag.js";
import { betweenTime } from "../world/work/visit.js";
import { bathCheck, inHome, MAIN_MAP_ID, mapIdOfLocation } from "../world/location-predicates.js";
import { locationToRoomId } from "../world/room-id-location.js";

export function authoredVisit(state: Readonly<GameState>, slot: CharaSlot): boolean {
  // COMMON:868. The non-GMF condition includes the morning/sleep exception.
  const flags = slot.state.CFLAG;
  const now = state.time.tickValue % 1440;
  const visit = flags[CFLAG_ID.来訪時間] ?? 0;
  const myRoom = state.master.state.CFLAG[CFLAG_ID.初期位置] ?? locationToRoomId(state.master.homeLocation ?? "");
  if (myRoom && flags[CFLAG_ID.拠点来訪] && myRoom === locationToRoomId(slot.location) &&
    (flags[CFLAG_ID.睡眠] || betweenTime(flags[CFLAG_ID.起床時間] ?? 0, visit, now))) return true;
  return betweenTime(visit, flags[CFLAG_ID.帰宅時間] ?? 0, now);
}

/** The four personal checks share the same transit ledger. */
export function transitCount(state: Readonly<GameState>, owner: number): number {
  if (!state.flagStore[FLAG_ID.胖次輸送]) return 0;
  let total = 0;
  for (let i = 0; i < MAXPANTS; i++) total += getPantsTemp(state, owner, i);
  return total;
}

export function k15Bedroom(state: Readonly<GameState>): number | null {
  const slot = state.charas[15];
  const room = slot && locationToRoomId(slot.location);
  if (!slot || !room) return null;
  const home = state.master.state.CFLAG[CFLAG_ID.初期位置] ?? locationToRoomId(state.master.homeLocation ?? "");
  return room === home ? (room === slot.state.CFLAG[CFLAG_ID.初期位置] ? 3 : 2) : room === 320 ? 1 : 0;
}

export function k15CohabitState(state: Readonly<GameState>): number | null {
  const slot = state.charas[15];
  if (!slot) return null;
  const room = locationToRoomId(state.master.location);
  const home = state.master.state.CFLAG[CFLAG_ID.初期位置] ?? locationToRoomId(state.master.homeLocation ?? "");
  const other = slot.state.CFLAG[CFLAG_ID.初期位置] ?? locationToRoomId(slot.homeLocation ?? "");
  if (!room || !home || !other) return null;
  if (home === other) return room === home ? 1 : 0;
  return room === home ? 2 : room === other ? 3 : 0;
}

export function k15InPrivatePlace(state: Readonly<GameState>): boolean | null {
  const slot = state.charas[15];
  if (!slot) return null;
  const { ABL, CFLAG, TCVAR } = slot.state;
  if ((ABL[ABL_ID.露出癖] ?? 0) >= 10 || (CFLAG[CFLAG_ID.溜まってる度] ?? 0) >=
    750 + (TCVAR[TCVAR_ID.媚薬] ?? 0) + (TCVAR[TCVAR_ID.発情] ?? 0)) return true;
  const room = locationToRoomId(slot.location);
  if (!room) return null;
  const bedroom = k15Bedroom(state);
  if (bedroom === null) return null;
  const bath = inHome(state.master.location) && bathCheck(state, state.master.location);
  // K15_functions:29. The authored sum is compared with the hotel ID as a whole.
  return bedroom + Number(bath) + room === 935;
}

const normal = [[7500, 3500, 20, 4], [4500, 1500, 10, 3], [1500, 500, 5, 2]] as const;
const special = [[51400, 5140, 35, 105], [14500, 3598, 20, 104], [5140, 1528, 10, 103], [2570, 514, 5, 102]] as const;

/** M_KOJO_K38_514_关系判定.ERB. 3100 is local to author 38. */
export function k38Bracket(owner: CharaSlot, subject: CharaSlot): number {
  const { ABL, CFLAG, TALENT, MARK } = subject.state;
  if ((MARK[MARK_ID.反発刻印] ?? 0) >= 2) return 0;
  const advanced = owner.state.CFLAG[CFLAG_ID.K38_关系分支];
  if (TALENT[TALENT_ID.恋人]) {
    const desire = (ABL[ABL_ID.欲望] ?? 0) >= (advanced ? 30 : 20);
    return (advanced ? 106 : 5) + (CFLAG[CFLAG_ID.清い交際] ? 1 : 0) + (desire ? 10 : 0);
  }
  for (const [favor, trust, intimacy, tier] of advanced ? special : normal) {
    if ((CFLAG[CFLAG_ID.好感度] ?? 0) >= favor && (CFLAG[CFLAG_ID.信頼度] ?? 0) >= trust &&
        (ABL[ABL_ID.親密] ?? 0) >= intimacy) return tier;
  }
  return advanced ? 101 : 1;
}

/** COUNTER_MESSAGE.ERB:3291–3424. Unlike OTOKOGIRAI this check does
 * not waive a mismatch for a romantic relationship. Ties return group 5. */
export function counterPersonality(slot: CharaSlot, player: CharaSlot): number {
  const T = TALENT_ID;
  const t = (id: number) => slot.state.TALENT[id] ?? 0;
  const preference = t(T.性別嗜好);
  const playerSex = player.state.TALENT[T.性別] ?? 0;
  if (preference === 3 || (preference === 1 && playerSex === 2) || (preference === 2 && playerSex === 1)) return 5;
  const bright = T["开朗／阴郁"];
  const count = (value: number, ...fields: number[]) => fields.filter(id => t(id) === value).length;
  const softened = t(T.恋慕) || t(T.淫乱) || t(T.服従);
  const shy = 5 * count(-1, T.胆量) + count(-1, T.応答, T.自尊心, bright, T.自己愛)
    + count(1, T.羞恥心) + (t(T.受虐狂) ? 2 : 0);
  const assertive = count(1, T.胆量, T.態度, T.応答, T.自尊心)
    + (t(T.傲嬌) && !softened ? 1 : 0) + (t(T.施虐狂) ? 2 : 0);
  const candid = 2 * count(-1, T.態度) + (t(T.傲嬌) && softened ? 1 : 0)
    + count(1, T.性的兴趣, bright, T.自己愛, T.快感応答) + count(-1, T.貞操, T.羞恥心);
  const earnest = (t(T.自制心) ? 1 : 0) + count(-1, T.性的兴趣, T.快感応答)
    + count(1, T.貞操) + (t(T.献身的) ? 2 : 0);
  const groups = [shy, assertive, candid, earnest];
  const best = Math.max(...groups);
  return groups.indexOf(best) === groups.lastIndexOf(best) ? groups.indexOf(best) + 1 : 5;
}

export function kojoWitnesses(state: GameState, speaker: CharaSlot): boolean {
  if (Object.values(state.charas).some(slot => slot.charaNum !== speaker.charaNum &&
      slot.location === speaker.location)) return true;
  const home = state.homeLocation ?? state.master.homeLocation;
  const outing = zoneOf(state.master.location);
  return withMob(state) || !!(outing && home && mapIdOfLocation(home) !== outing.mapId &&
    outing.point.flags.includes("路人"));
}

export function eikiOutfit(state: Readonly<GameState>, eiki: CharaSlot): boolean {
  return state.time.dayIndex % 7 === 5 || state.flagStore[FLAG_ID.ファッション] === 62 ||
    eiki.state.CFLAG[CFLAG_ID.衣装一時変更] === 62;
}

/** K30_TRY_HARASS only predicts a dialogue branch. No consent or action
 * is written back. Reuse the command's non-DLC success calculation. */
export function eikiReaction(state: GameState, eiki: CharaSlot, com: number, rng: Rng): boolean {
  const { CFLAG, TALENT, MARK } = eiki.state;
  if (!shirahu(state, eiki) || getTflag(state, TFLAG_ID.COMABLE管理) > 1 ||
      CFLAG[CFLAG_ID.诶嘿嘿] || CFLAG[CFLAG_ID.お招き] || eikiOutfit(state, eiki) ||
      (TALENT[TALENT_ID.接吻魔] && com === 312)) return true;
  const roll = rng.int(110);
  const base = Math.min(109, 25 + Math.trunc(getSuccessRate(eiki, state.master, state) / 8));
  return roll < base + (kojoWitnesses(state, eiki) ? -33 : 20) - (MARK[MARK_ID.反発刻印] ?? 0) * 20;
}

/** K30_PUSH_DOWN (関数・お説教ライブラリ:374–473). Keep the authored
 * integer bands, including the fallthrough at 情緒 == 200. */
export function eikiDialogueScore(state: GameState, eiki: CharaSlot, com: number): number {
  const { BASE, CFLAG, TALENT, MARK, EX } = eiki.state;
  const f = (id: number) => CFLAG[id] ?? 0;
  const t = (id: number) => TALENT[id] ?? 0;
  const T = TALENT_ID;
  const F = CFLAG_ID;
  let n = computeConsentJudgement(eiki, state.master, state);
  const scale = (a: number, b: number) => { n = Math.trunc(n * a / b); };
  for (const index of [EX_ID.Ｃ寸止め, EX_ID.Ｖ寸止め, EX_ID.Ａ寸止め, EX_ID.Ｂ寸止め, EX_ID.Ｍ寸止め]) n += (EX[index] ?? 0) * 20;
  if (com === 311) n += 30;
  n += t(T.性的兴趣) * 20;
  if (t(T.処女)) n -= 50;
  if (t(T.恋慕)) n += 50;
  if (t(T.自尊心) > 0) n -= 20;
  if (f(F.允许无套) === 2) n += 50;
  if (f(F.强行内射)) n -= 100;
  if (t(T.胆量) < 0 || t(T.応答) < 0 || t(T.冷漠)) n -= 30;
  if (t(T.羞恥心) > 0) n -= 30;
  if (t(T.羞恥心) < 0) n += 20;
  if (t(T.自制心)) n -= 20;
  if (t(T.貞操) < 0 || t(T.小悪魔)) n += 20;
  if (t(T.貞操) > 0 || t(T.一線越えない)) n -= 20;
  if (!(f(F.既成事實) & 2) && t(T.貞操) > 0) {
    n -= 30;
    if (!t(T.恋慕) && !t(T.炮友)) n -= 50;
  }
  if (isOtokoGirai(eiki, state.master) && !isHeat(state, eiki) && !isIncenseValid(state, eiki)) scale(1, 2);
  if (t(T.一線越えない) && t(T.恋慕)) scale(12, 5);
  if (MARK[MARK_ID.反発刻印] === 3 || f(F.勃然大怒)) return 0;
  const level = f(F.溜まってる度);
  if (level >= 1000) n *= 3;
  else if (level >= 800) scale(3, 2);
  else if (level >= 600) scale(5, 4);
  else if (level < 100) return 0;
  else if (level < 500) scale(1, level >= 300 ? 2 : level >= 200 ? 4 : 10);
  const stamina = BASE[BASE_ID.体力] ?? 0;
  if (stamina < 750) return 0;
  if (stamina < 1000) scale(1, 2);
  else if (stamina < 1500) scale(3, 4);
  const focus = BASE[BASE_ID.気力] ?? 0;
  if (!focus) return 0;
  if (focus < 500) scale(1, 2);
  const reason = BASE[BASE_ID.理性] ?? 0;
  if (reason > 600) scale(1, reason > 800 ? 5 : 2);
  const emotion = BASE[BASE_ID.情緒] ?? 0;
  if (emotion < 200) return 0;
  if (emotion === 200 || emotion > 800) scale(6, 5);
  else if (emotion <= 600) scale(1, emotion > 400 ? 2 : 4);
  return state.flagStore[FLAG_ID.甲斐性無] ? n * 2 : n;
}

export function k111Earth(state: Readonly<GameState>, room: number): boolean {
  const home = state.homeLocation ?? state.master.homeLocation;
  const map = home ? mapIdOfLocation(home) : MAIN_MAP_ID;
  if (room < 600) return true;
  if (room <= 700) return map === 6 ? (room >= 601 && room <= 603) || (room >= 630 && room <= 639)
    : room === 610 || room === 630;
  if (room <= 800) return true;
  if (room <= 900) return map === 8 ? room <= 825 : room >= 810 && room <= 850;
  return false;
}

/** @GETMAP_BUILDING_8(P_ID, Q_ID, 1), only the three explicit submaps. */
export function inMountainBuilding(state: Readonly<GameState>, building: number, room: number): boolean | null {
  if (Math.floor(room / 100) !== Math.floor(building / 100)) return false;
  const map = getTflag(state, TFLAG_ID.地圖切換);
  switch (building) {
    case 830: return map !== 3 && room >= 830 && room <= 842;
    case 811: return map !== 3 && room >= 811 && room <= 826;
    case 854: return map !== 3 && (room === 854 || (room >= 860 && room <= 874));
    case 831: return map !== 1 && (room === 831 || (room >= 834 && room <= 842));
    default: return null;
  }
}
