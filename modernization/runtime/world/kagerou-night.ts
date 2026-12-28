/** K63's authored night follow-ups use their own fixed grants. They do not
 * start a command, replay SOURCE_CHECK or perform a second pregnancy roll. */
import type { ObservationEvent } from "../../schemas/types.js";
import type { Rng } from "../command/types.js";
import { buffBase } from "../state/buff.js";
import type { CharaSlot, GameState } from "../state/game-state.js";
import { juelUpSpecial } from "../state/juel.js";
import { KAGEROU as K, SEKIBANKI as B } from "../state/kagerou.js";
import { allowOriginalEffects } from "../state/original-effects.js";
import { ABL_ID, BASE_ID, CFLAG_ID, EXP_ID, PALAM_ID, SAVEDATA_KEY as KEY, TALENT_ID, TCVAR_ID } from "../state/settlement.js";
import { setSlotLocation } from "./room-id-location.js";
import { addScriptedVaginalDeposit } from "./semen-residue.js";

function grant(slot: CharaSlot, id: number, amount: number): void {
  if (amount > 0) slot.state.EXP[id] = (slot.state.EXP[id] ?? 0) + amount;
}

/** DAILY_EV28:737-805. RAND(3,5) excludes 5, and FOR LOCAL,1,ARG
 * makes one fewer draw than the number of rounds. Preserve both quirks. */
export function settleKagerouNight(state: GameState, rng: Rng, rounds: number, cost: number): void {
  const wolf = state.charas[K];
  if (!wolf || !allowOriginalEffects(state) || !Number.isSafeInteger(rounds) || rounds < 1 ||
      !Number.isSafeInteger(cost) || cost <= 0) return;
  const a = wolf.state.ABL;
  const c = rounds + rng.int(3);
  const v = rounds + rng.int(3) + rng.int(3);
  const m = 3 + (a[ABL_ID.Ｍ感覚] ?? 0) * 2;
  const b = rng.int(rounds * 2);
  const vClimax = rounds * (3 + rng.int(2));
  for (const who of [state.master, wolf]) {
    grant(who, EXP_ID.Ｍ経験, m);
    grant(who, EXP_ID.接吻経験, m);
    grant(who, EXP_ID.口淫経験, m);
  }
  grant(state.master, EXP_ID.挿入経験, rounds);
  grant(wolf, EXP_ID.Ｃ経験, c);
  grant(wolf, EXP_ID.Ｖ経験, v);
  grant(wolf, EXP_ID.Ｖ性交経験, rounds);
  grant(wolf, EXP_ID.Ｂ経験, b);
  grant(wolf, EXP_ID.Ｃ絶頂経験, Math.trunc(c / 2));
  grant(wolf, EXP_ID.Ｖ絶頂経験, vClimax);
  grant(wolf, EXP_ID.Ｂ絶頂経験, Math.trunc(b / 2));
  grant(wolf, EXP_ID.絶頂経験, Math.trunc(c / 2));
  const base = state.master.state.BASE;
  const energy = Math.max(0, base[BASE_ID.精力] ?? 0);
  const unit = ((a[ABL_ID.膣] ?? 0) + 1) * 20 + Math.trunc(energy / 20);
  let amount = 0;
  for (let i = 1; i < rounds; i++) amount += unit + rng.int(unit);
  const excess = Math.trunc(Math.max(0, amount - energy) / 2);
  amount -= excess;
  grant(wolf, EXP_ID.精液経験, Math.trunc(amount / 100));
  grant(wolf, EXP_ID.膣射経験, Math.trunc(amount / 100));
  addScriptedVaginalDeposit(state, K, amount);
  juelUpSpecial(wolf.state, false, PALAM_ID.欲情, ABL_ID.欲望, 20, state.flagStore);
  juelUpSpecial(wolf.state, false, PALAM_ID.快Ｖ, ABL_ID.Ｖ感覚, 15, state.flagStore);
  const female = (wolf.state.TALENT[TALENT_ID.性別] ?? 0) & 1;
  if (((state.master.state.TALENT[TALENT_ID.性別] ?? 0) & 1) === female) {
    const id = female ? EXP_ID.百合経験 : EXP_ID.断袖経験;
    grant(wolf, id, rounds * 5);
    grant(state.master, id, rounds * 5);
  }
  const flags = wolf.state.CFLAG;
  flags[CFLAG_ID.好感度] = (flags[CFLAG_ID.好感度] ?? 0) + rounds * (a[ABL_ID.親密] ?? 0) * 10;
  flags[CFLAG_ID.溜まってる度] = 0;
  for (const id of [BASE_ID.体力, BASE_ID.気力]) base[id] = Math.max(0, (base[id] ?? 0) - cost - 2 * excess);
  if (excess) buffBase(state.master, BASE_ID.精力, -excess);
}

/** DAILY_EV28:360-399. The resident of the adjacent room reacts only
 * when the master lives in the village row house. */
export function settleKagerouNeighbor(state: GameState, rounds: number): void {
  const neighbor = state.charas[B];
  if (!neighbor || state.master.state.CFLAG[CFLAG_ID.初期位置] !== 230 || !allowOriginalEffects(state)) return;
  const saved = state.dlcSavedata ??= {};
  const count = saved[KEY.DAILY_EV28_壁ドン] ?? 0;
  const flags = neighbor.state.CFLAG;
  let desire = 5;
  if (count >= 5) {
    const amount = Math.trunc(rounds / 3) + 1;
    grant(neighbor, EXP_ID.自慰経験, amount);
    juelUpSpecial(neighbor.state, false, PALAM_ID.恥情, ABL_ID.自慰中毒, amount, state.flagStore);
    desire += amount;
    flags[CFLAG_ID.溜まってる度] = 0;
  } else {
    flags[CFLAG_ID.溜まってる度] = (flags[CFLAG_ID.溜まってる度] ?? 0) + 500;
    neighbor.state.TALENT[TALENT_ID.心情] = -1;
  }
  juelUpSpecial(neighbor.state, false, PALAM_ID.欲情, ABL_ID.欲望, desire, state.flagStore);
  saved[KEY.DAILY_EV28_壁ドン] = count + 1;
}

/** M_KOJO_K63_イベント.ERB:266-285,333. Registered at the visit phase,
 * with its own one-shot greeting. A prior commitment never forces a move
 * in a later AI-only session or overwrites a different night's guest. */
export function greetKagerouOvernight(state: GameState, now: () => number): ObservationEvent[] {
  const wolf = state.charas[K];
  if (!wolf?.state.CFLAG[CFLAG_ID.影狼留宿]) return [];
  wolf.state.CFLAG[CFLAG_ID.影狼留宿] = 0;
  if (wolf.state.CFLAG[CFLAG_ID.影狼起床事件停止]) return [];
  if (allowOriginalEffects(state)) {
    grant(wolf, EXP_ID.接吻経験, 1);
    grant(state.master, EXP_ID.接吻経験, 1);
    setSlotLocation(wolf, state.homeLocation ?? state.master.homeLocation ?? state.master.location);
    wolf.state.CFLAG[CFLAG_ID.同行] = 600;
    wolf.state.TCVAR[TCVAR_ID.K63_晨起] = 1;
    wolf.state.TCVAR[TCVAR_ID.K63_留宿问候] = 1;
  }
  return [
    { kind: "NARRATION", timestamp: now(), text: "睁开眼睛，影狼正凑过来盯着你。" },
    { kind: "DIALOGUE_LINE", charaNum: K, timestamp: now(), form: "PRINTFORML", text: "「早上好！」" },
    { kind: "DIALOGUE_LINE", charaNum: K, timestamp: now(), form: "PRINTFORMW", text: "「呐，可以亲亲吗？」" },
    { kind: "DIALOGUE_LINE", charaNum: K, timestamp: now(), form: "PRINTFORMW", text: "「嗼～昨天明明做了那么多，却一点精神都没有吗……好了，起床吧」" },
  ];
}
