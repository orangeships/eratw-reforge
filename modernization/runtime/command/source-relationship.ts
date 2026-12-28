/** Non-DLC TRACHECK modifiers. The SOURCE accumulator and the single final
 * write remain in source-check. None of the functions here reruns a command. */
import type { CharaSlot, GameState } from "../state/game-state.js";
import { isGardenValid, isIncenseValid } from "../state/incense.js";
import { hasCurrentOrgasm } from "./orgasm-settlement.js";
import { originalDifficulty } from "./source-extra.js";
import { incompatiblePreference, sharedPreferenceSkills } from "../state/original-bond.js";
import { ABL_ID, BASE_ID, CFLAG_ID, FLAG_ID, SOURCE_ID, TALENT_ID, TCVAR_ID } from "../state/settlement.js";
import { getTflag, TFLAG_ID } from "../state/tflag.js";
import { isMainMapResident } from "../world/encounter.js";
import { mapIdOfLocation } from "../world/location-predicates.js";
import { hasMobAt } from "../world/mobs.js";
import { currentRegionWeather } from "../weather/region-override.js";

function inherited(t: CharaSlot): number {
  const bits = t.state.CFLAG[CFLAG_ID.继承] ?? 0;
  return (bits & 2) ? 2 : (bits & 1) ? 1 : 0;
}

function ears(state: GameState, t: CharaSlot): number {
  const value = t.state.TALENT[TALENT_ID.動物耳];
  return value && value === getTflag(state, TFLAG_ID.耳補正) ? 3 : 0;
}

function resident(state: GameState, t: CharaSlot): boolean {
  // A missing map must not silently default to the shrine.
  return Boolean(t.state.CFLAG[CFLAG_ID.神社在住]) || Boolean(state.homeLocation &&
    mapIdOfLocation(state.homeLocation) !== null &&
    (t.homeLocation || t.state.CFLAG[CFLAG_ID.初期位置]) && isMainMapResident(state, t));
}

function withBonus(state: GameState, delta: number): number {
  const bonus = getTflag(state, TFLAG_ID.好感度BONUS);
  return delta > 0 && bonus ? Math.trunc(delta * (100 + bonus) / 100) : delta;
}

/** TRACHECK_好感度上昇処理.ERB:26-135, in order (several tests depend on the running sign). */
export function favorTraits(state: GameState, t: CharaSlot, value: number): number {
  const a = t.state.TALENT, p = state.master.state.TALENT;
  const skills = sharedPreferenceSkills(t, state.master);
  if (skills) {
    const skill = t.state.ABL[skills[0]] ?? 0;
    const dependence = t.state.ABL[skills[1]] ?? 0;
    value += skill === 0 ? -1 : skill < 5 ? 0 : skill < 9 ? 1 : 2;
    value += dependence > 9 ? 2 : dependence > 4 ? 1 : 0;
    if (a[TALENT_ID.性別嗜好] === -1) value++;
  }
  if ((a[TALENT_ID.態度] ?? 0) > 0) value -= 2;
  if ((a[TALENT_ID.自尊心] ?? 0) > 0) value--;
  if ((a[TALENT_ID.態度] ?? 0) < 0 && value > 0) value++;
  if (a[TALENT_ID.自制心]) value--;
  if (a[TALENT_ID.感情缺乏]) value--;
  if (a[TALENT_ID.抵抗]) value--;
  if (a[TALENT_ID.献身的] && value > 0) value++;
  if ((a[TALENT_ID["开朗／阴郁"]] ?? 0) * (p[TALENT_ID["开朗／阴郁"]] ?? 0) > 0) value++;
  value += Math.sign(a[TALENT_ID.快感応答] ?? 0) + (a[TALENT_ID.心情] ?? 0);
  if (incompatiblePreference(t, state.master)) value += inherited(t) - 3;
  const early = (t.state.CFLAG[CFLAG_ID.好感度] ?? 0) < 1000;
  if (isIncenseValid(state, t)) value += early ? 2 : 1;
  if (isGardenValid(state, t)) value++;
  value += ears(state, t) + inherited(t);
  if (a[TALENT_ID.恋慕]) value += 2;
  else if (t.state.TCVAR[TCVAR_ID.催情薬]) value += early ? 2 : 1;
  if (a[TALENT_ID.思慕]) value++;
  for (const id of [TALENT_ID.魅力, TALENT_ID.魅惑, TALENT_ID.謎之魅力, TALENT_ID.人気]) if (p[id]) value++;
  return value;
}

/** After compression, before the sleep gate and the per-action cap. */
/** TRACHECK_好感度上昇処理:157–191 and K17_CHECK_ANGER_COM:372–404.
 * The personal preview adds the fear term, whereas FAVOR_CALC subtracts it. */
export function emotionSourceWeight(
  target: CharaSlot, sources: Readonly<Record<number, number>>, mode: "favor" | "alice-preview",
): number {
  const src = (id: number) => sources[id] ?? 0;
  const talent = (id: number) => target.state.TALENT[id] ?? 0;
  const abl = (id: number) => target.state.ABL[id] ?? 0;
  const kc =
    src(SOURCE_ID.快Ｃ) +
    src(SOURCE_ID.快Ｖ) +
    src(SOURCE_ID.快Ａ) +
    src(SOURCE_ID.快Ｂ);
  let local = 0;
  // 各種快感
  local += (100 - Math.trunc(30000 / (kc + 300))) * (1 + talent(TALENT_ID.快感応答));
  // 情愛 / 欲情 (also used in the separate 理性 calculation)
  local += 100 - Math.trunc(100000 / (src(SOURCE_ID.情愛) + 1000));
  local += 20 - Math.trunc(20000 / (src(SOURCE_ID.欲情) + 1000));
  local += 30 - Math.trunc(30000 / (src(SOURCE_ID.達成) + 1000));
  local += 20 - Math.trunc(20000 / (src(SOURCE_ID.恭順) + 1000));
  local += 20 - Math.trunc(20000 / (src(SOURCE_ID.屈従) + 1000));
  local += Math.trunc(
    ((30 - Math.trunc(30000 / (src(SOURCE_ID.露出) + 1000))) *
      (abl(ABL_ID.露出癖) - 3)) /
      3,
  );
  local += Math.trunc(
    ((50 - Math.trunc(20000 / (src(SOURCE_ID.苦痛) + 400))) *
      (abl(ABL_ID.受虐属性) - 3)) /
      3,
  );
  local += 50 - Math.trunc(10000 / (src(SOURCE_ID.歓楽) + 2000));
  local += 30 - Math.trunc(90000 / (src(SOURCE_ID.征服) + 3000));
  local += 30 - Math.trunc(90000 / (src(SOURCE_ID.受動) + 3000));
  local += (mode === "alice-preview" ? 1 : -1) * Math.trunc(
    ((50 - Math.trunc(20000 / (src(SOURCE_ID.恐怖) + 400))) *
      (abl(ABL_ID.従順) - 3)) /
      3,
  );
  local -= Math.trunc(
    ((50 - Math.trunc(25000 / (src(SOURCE_ID.不潔) + 500))) *
      (2 - talent(TALENT_ID.汚臭耐性))) /
      2,
  );
  local -= 50 - Math.trunc(15000 / (src(SOURCE_ID.鬱屈) + 300));
  local -= 50 - Math.trunc(25000 / (src(SOURCE_ID.逸脱) + 500));
  local -= 50 - Math.trunc(10000 / (src(SOURCE_ID.反感) + 200));
  return local;
}

export function withMob(state: Readonly<GameState>): boolean {
  const home = state.homeLocation && mapIdOfLocation(state.homeLocation);
  return typeof home === "number" && home === mapIdOfLocation(state.master.location)
    && hasMobAt(state.master.location, state.time.tickValue);
}

export function adjustEmotionRise(state: GameState, t: CharaSlot, value: number): number {
  if (getTflag(state, TFLAG_ID.情緒上昇抑制)) {
    value = Math.trunc(value / 5);
    if ((t.state.BASE[BASE_ID.情緒] ?? 0) > Math.trunc((t.state.MAXBASE[BASE_ID.情緒] ?? 0) / 2)) return 0;
  }
  if (withMob(state)) value = Math.trunc(value / 2);
  // Only extended weather tables supply these ids.
  if (state.weather) {
    const weather = currentRegionWeather(state).weatherIndex;
    if (weather === 17 || weather === 20) value = Math.trunc(value * (weather === 17 ? 12 : 8) / 10);
  }
  return value;
}

/** Parsee's reaction is on the witness, once per SOURCE pass, before the
 * target's anger check. The original uses the uncompressed LOCAL value. */
export function settleJealousWitness(state: GameState, t: CharaSlot, local: number): void {
  const witness = state.charas[60];
  if (!witness || witness === t || t.charaNum === 60 || !t.location || witness.location !== t.location) return;
  const { TALENT, CFLAG, BASE, ABL } = witness.state;
  const divisor = TALENT[TALENT_ID.恋慕] ? 3 : TALENT[TALENT_ID.思慕] ? 5 : (CFLAG[CFLAG_ID.好感度] ?? 0) > 500 ? 8 : 0;
  if (!divisor) return;
  const rise = Math.trunc(Math.min((ABL[ABL_ID.親密] ?? 0) + 1, 10) * local / divisor);
  BASE[BASE_ID.憤怒] = Math.max(0, (BASE[BASE_ID.憤怒] ?? 0) + rise);
}

export function beforeMobFavor(state: GameState, t: CharaSlot, value: number): number {
  const { TALENT, CFLAG, TCVAR, ABL } = t.state;
  if (TALENT[TALENT_ID.冷漠] && !TALENT[TALENT_ID.恋慕]) {
    if (value > 1) value = Math.trunc(value / 2);
    if ((ABL[ABL_ID.施虐属性] ?? 0) >= 4) value++;
  }
  if (TALENT[TALENT_ID.風騷]) {
    value += 2;
    if ((ABL[ABL_ID.親密] ?? 0) >= 5) value = Math.trunc(value / 2);
  }
  if (TCVAR[TCVAR_ID.强行]) value = Math.min(0, -3 * value);
  if (CFLAG[CFLAG_ID.睡眠] || CFLAG[CFLAG_ID.陪睡中] || TCVAR[TCVAR_ID.烂醉] || CFLAG[CFLAG_ID.衰弱]) return 0;
  // TRACHECK_好感度上昇処理:379. Use only this command's NOWEX for
  // MASTER and ARG. Keep both integer divisions distinct.
  if (t.charaNum !== state.master.charaNum && hasCurrentOrgasm(state, t.charaNum) &&
      hasCurrentOrgasm(state, state.master.charaNum)) value = Math.trunc(value * 3 / 2);
  return CFLAG[CFLAG_ID.诶嘿嘿] === 2 ? Math.trunc(value * 6 / 5) : value;
}

export function finishFavor(state: GameState, t: CharaSlot, value: number, trustSeed: number): number {
  const penalty = getTflag(state, TFLAG_ID.好感度减少);
  if (penalty && value > 0) value *= -penalty;
  value = withBonus(state, value);
  if (value < 3 && resident(state, t)) value++;
  if (trustSeed < 0 || getTflag(state, TFLAG_ID.好感度入らない)) value = Math.min(0, value);
  if (state.turnContext?.frame?.commandNo === 300 && getTflag(state, TFLAG_ID.SELECTCOM的分岐) < 0) value = 0;
  if (t.state.TCVAR[TCVAR_ID.烂酔奸バレ]) value -= Math.max(30 - (t.state.ABL[ABL_ID.親密] ?? 0), 0) * 3;
  const rate = state.flagStore[FLAG_ID.好感度上昇率] ?? 0;
  if (rate > 0) value *= rate + (t.state.TALENT[TALENT_ID.謎之魅力] ?? 0) * 2;
  return value;
}

export function trustTraits(state: GameState, t: CharaSlot): number {
  return ears(state, t) + (state.master.state.TALENT[TALENT_ID.謎之魅力] ? 1 : 0)
    - (t.state.TALENT[TALENT_ID.感情缺乏] ? 1 : 0) - (incompatiblePreference(t, state.master) ? 1 : 0);
}

export function adjustTrust(state: GameState, t: CharaSlot, value: number, brand: number): number {
  const { TALENT, ABL, CFLAG } = t.state;
  const threshold = TALENT[TALENT_ID.性的兴趣] === -1 || (TALENT[TALENT_ID.自尊心] ?? 0) > 0 ? 0 : 2;
  if (value > 0 && [ABL_ID.教養, ABL_ID.戦闘能力].some((id) =>
    (ABL[id] ?? 0) > (state.master.state.ABL[id] ?? 0) + threshold)) value--;
  value += inherited(t) - (originalDifficulty(state) + 1) * brand;
  if (sharedPreferenceSkills(t, state.master) && !incompatiblePreference(t, state.master)) value++;
  if ((TALENT[TALENT_ID.冷漠] || TALENT[TALENT_ID.一線越えない]) && !TALENT[TALENT_ID.恋慕] && value > 1) {
    value = Math.trunc(value / 2);
  }
  if (CFLAG[CFLAG_ID.体目当て] && value > 0) value = Math.trunc(value / 2);
  return value;
}

export function beforeTrustFloor(state: GameState, t: CharaSlot, value: number): number {
  value = withBonus(state, value);
  if (value < 3 && resident(state, t)) value++;
  const command = state.turnContext?.frame?.commandNo;
  if (command !== undefined && (command === 21 || (command >= 313 && command <= 330))) value = Math.min(0, value);
  return t.state.TCVAR[TCVAR_ID.烂醉] ? 0 : value;
}
