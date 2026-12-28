import type { GameState, CharaSlot } from "./game-state.js";
import { CFLAG_ID, FLAG_ID, MARK_ID, TALENT_ID, TCVAR_ID } from "./settlement-ids.js";
import { computeConsentJudgement } from "./attitude.js";
import { presentNpcs } from "../scene/presence.js";
import { Qol_Dates, recordPersonalHistory } from "./personal-history-record.js";

/** A committed spouse status also blocks the original one-ring retail offer. */
export function hasMarriageCommitment(state: Readonly<GameState>): boolean {
  return (state.master.state.TALENT[TALENT_ID.妻] ?? 0) > 0 ||
    Object.values(state.charas).some(slot => (slot.state.TALENT[TALENT_ID.妻] ?? 0) > 0);
}

function availablePartner(state: GameState, slot: CharaSlot): boolean {
  const talents = slot.state.TALENT;
  const flags = slot.state.CFLAG;
  if (state.flagStore[FLAG_ID.時間停止] || state.flagStore[FLAG_ID.催眠強度] || state.master.state.CFLAG[CFLAG_ID.睡眠] ||
      flags[CFLAG_ID.睡眠] || flags[CFLAG_ID.陪睡中] || flags[CFLAG_ID.出禁] || flags[CFLAG_ID.衰弱] ||
      flags[CFLAG_ID.弱み握り] || flags[CFLAG_ID.心情不快] || flags[CFLAG_ID.恶作剧] || slot.state.TCVAR[TCVAR_ID.泥酔] || talents[TALENT_ID.路人] ||
      !talents[TALENT_ID.恋人] || (talents[TALENT_ID.恋慕] ?? 0) < 2 || slot.state.MARK?.[MARK_ID.反発刻印]) return false;
  const present = presentNpcs(state, state.master.location);
  return present.length === 1 && present[0]?.charaNum === slot.charaNum &&
    computeConsentJudgement(slot, state.master) > 350 + (talents[TALENT_ID.一線越えない] ?? 0) * 100;
}

export function eligibleEngagementPartners(state: GameState): CharaSlot[] {
  if (hasMarriageCommitment(state)) return [];
  return Object.values(state.charas).filter(slot => availablePartner(state, slot));
}

/** The upstream proposal/wedding command files are absent in this checkout.
 * The bounded modern proposal uses original spouse stages and the existing
 * deterministic relationship-consent calculation. */
export function acceptEngagement(state: GameState, target: number): boolean {
  const partner = eligibleEngagementPartners(state).find(slot => slot.charaNum === target);
  if (!partner) return false;
  state.master.state.TALENT[TALENT_ID.妻] = 1;
  partner.state.TALENT[TALENT_ID.妻] = 1;
  recordPersonalHistory(state, 0, Qol_Dates.Engagement, state.time.dayIndex);
  recordPersonalHistory(state, target, Qol_Dates.Engagement, state.time.dayIndex);
  return true;
}

export function engagedWith(state: Readonly<GameState>, target: number): boolean {
  return state.master.state.TALENT[TALENT_ID.妻] === 1 && state.charas[target]?.state.TALENT[TALENT_ID.妻] === 1;
}

export function canFormalizeMarriage(state: GameState, target: number): boolean {
  const slot = state.charas[target];
  return Boolean(slot && engagedWith(state, target) && availablePartner(state, slot));
}

export function formalizeMarriage(state: GameState, target: number): boolean {
  if (!canFormalizeMarriage(state, target)) return false;
  state.master.state.TALENT[TALENT_ID.妻] = 2;
  state.charas[target]!.state.TALENT[TALENT_ID.妻] = 2;
  recordPersonalHistory(state, 0, Qol_Dates.Marriage, state.time.dayIndex);
  recordPersonalHistory(state, target, Qol_Dates.Marriage, state.time.dayIndex);
  return true;
}
