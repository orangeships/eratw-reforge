/** 4.980 SOURCE_EXTRA:483–543, SOURCE_DOWNBASE:572–588.
 * Commands debit their declared costs before the body and kojo. Reconcile
 * only those costs and continuous contact. A BASE delta since the start of
 * the turn can also include recovery, movement, time and other actors. */
import type { CharaSlot, GameState } from "../state/game-state.js";
import { allowOriginalEffects } from "../state/original-effects.js";
import { ABL_ID, BASE_ID as B, CFLAG_ID as F, EXP_ID, FLAG_ID, PALAM_ID, TALENT_ID as T, TCVAR_ID as V }
  from "../state/settlement.js";

type Costs = Readonly<Record<number, number>>;
export function payBaseCosts(slot: CharaSlot, costs: Costs): Costs {
  for (const [key, amount] of Object.entries(costs)) {
    if (!amount) continue;
    const id = Number(key);
    slot.state.BASE[id] = (slot.state.BASE[id] ?? 0) - amount;
  }
  return costs;
}

export function combinedCosts(declared?: Costs, continuous?: Costs): Costs {
  if (!continuous) return declared ?? {};
  if (!declared) return continuous;
  return {
    [B.体力]: (declared[B.体力] ?? 0) + (continuous[B.体力] ?? 0),
    [B.気力]: (declared[B.気力] ?? 0) + (continuous[B.気力] ?? 0),
  };
}

export function alreadyExhausted(slot: CharaSlot, prepaid?: Costs): boolean {
  const will = slot.state.BASE[B.気力];
  // The ERB has not subtracted DOWNBASE yet when it checks 気力.
  return will !== undefined && will + (prepaid?.[B.気力] ?? 0) <= 0;
}

function reconcile(slot: CharaSlot, id: number, paid: number, actual: number): void {
  const base = slot.state.BASE;
  if (base[id] === undefined || (!actual && !paid)) return;
  const cap = slot.state.MAXBASE[id] ?? 0;
  const value = Math.max(0, base[id]! + paid - actual);
  base[id] = cap > 0 ? Math.min(cap, value) : value;
}

/** Run after CUP modifiers, before calculating fatigue and clearing CUP.
 * TARGET and MASTER are the only participants owned by this settlement. */
export function applyOriginalDownbase(
  state: GameState, slot: CharaSlot, own?: Costs, sharedCupOnly = false,
): Costs | undefined {
  if (!allowOriginalEffects(state)) return;
  const master = state.master;
  const isMaster = slot.charaNum === master.charaNum;
  const { CFLAG: flags, TCVAR: vars, TALENT: trait, ABL: skill, CUP: cup, BASE: base } = slot.state;
  const stopped = !!state.flagStore[FLAG_ID.時間停止];
  const active = flags[F.诶嘿嘿] ?? 0;
  const paidSta = own?.[B.体力] ?? 0;
  const paidWill = own?.[B.気力] ?? 0;
  let sta = paidSta;
  let will = paidWill;
  if (!sharedCupOnly && alreadyExhausted(slot, own) && (!stopped || flags[F.時間停止行動] === 1) && !flags[F.恶作剧]) {
    const target = state.turnContext?.frame?.target;
    sta = sta * 2 + (!isMaster && (target === undefined || target === slot.charaNum) ? 80 : 0);
  }
  let masterSta = 0;
  let masterWill = 0;
  if (!isMaster && active === 2) {
    // Integer thirds first. The remainder is deliberately discarded.
    sta = Math.trunc(sta / 3);
    will = Math.trunc(will / 3);
    masterSta += 2 * sta;
    masterWill += 2 * will;
  }
  if (!sharedCupOnly && ((vars[V.随便] ?? 0) & 1)) {
    const sadism = (skill[ABL_ID.施虐属性] ?? 0) * 5;
    masterSta += 10 + sadism;
    masterWill += 20 + sadism;
    const exp = slot.state.EXP;
    exp[EXP_ID.嗜虐快楽経験] = (exp[EXP_ID.嗜虐快楽経験] ?? 0) + 1;
  }
  const pain = Math.trunc((cup[PALAM_ID.苦痛] ?? 0) / 20);
  const percent = [100, 95, 90, 80, 65][skill[ABL_ID.受虐属性] ?? 0] ?? 50;
  const extra = Math.trunc(Math.trunc(pain * percent / 100) * (10 + (trait[T.痛覚] ?? 0) * 2) / 10);
  sta += extra;
  will += extra;
  if (!isMaster && trait[T.恋人] && active) {
    sta = Math.trunc(sta / 10) * 7;
    will = Math.trunc(will / 10) * 8;
  }
  if (isMaster) {
    sta += masterSta;
    will += masterWill;
  } else {
    reconcile(master, B.体力, 0, masterSta);
    reconcile(master, B.気力, 0, masterWill);
  }
  reconcile(slot, B.体力, paidSta, sta);
  reconcile(slot, B.気力, paidWill, will);
  if (vars[V.烂醉] && active && !stopped && base[B.酒気]) {
    const amount = Math.trunc(sta / 2) + Math.trunc(will / 4);
    const reduction = Math.trunc(amount * (5 + (trait[T.酒耐性] ?? 0)) / 5);
    base[B.酒気] = Math.max(0, base[B.酒気]! - reduction);
  }
  return { [B.体力]: sta, [B.気力]: will };
}
