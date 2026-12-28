import { createRng } from "../command/rng.js";

export type CheckGrade = "failure" | "partial" | "success" | "excellent";

export interface D20Score {
  roll: number;
  ability: number;
  situation: number;
  total: number;
}

export interface AbilityCheckReceipt extends D20Score {
  version: 1;
  difficulty: number;
  grade: CheckGrade;
}

export interface OpposedCheckReceipt {
  version: 1;
  active: D20Score;
  defending: D20Score;
  margin: number;
  winner: "active" | "defending" | "tie";
}

export function checkAbilityModifier(level: number | undefined): number {
  return Math.max(0, Math.min(6, Math.trunc(Number.isFinite(level) ? level! : 0)));
}

/** Separate random streams for a specific, already committed fact and method.
 * Reading or rendering an available action does not consume RNG. */
export function deriveCheckSeed(root: number, ...parts: readonly (string | number)[]): number {
  let seed = (root ^ 2166136261) >>> 0;
  for (const part of parts) for (const ch of `${part}\u0000`) seed = Math.imul(seed ^ ch.charCodeAt(0), 16777619) >>> 0;
  return seed;
}

function scoreD20(seed: number, ability: number, situation: number): D20Score {
  const roll = createRng(seed).int(20) + 1;
  const mod = checkAbilityModifier(ability);
  const situ = Math.max(-4, Math.min(4, Math.trunc(Number.isFinite(situation) ? situation : 0)));
  return { roll, ability: mod, situation: situ, total: roll + mod + situ };
}

export function resolveAbilityCheck(seed: number, ability: number, situation: number, difficulty: number,
  binary = false): AbilityCheckReceipt {
  const score = scoreD20(seed, ability, situation);
  const margin = score.total - difficulty;
  const grade = margin >= 5 ? "excellent" : margin >= 0 ? "success" : !binary && margin >= -4 ? "partial" : "failure";
  return { version: 1, ...score, difficulty, grade };
}

/** Both sides receive independent committed rolls. A tie preserves the
 * existing situation; no natural die value overrules a hard permission. */
export function resolveOpposedCheck(seed: number, active: { ability: number; situation: number }, defending: { ability: number; situation: number }): OpposedCheckReceipt {
  const a = scoreD20(deriveCheckSeed(seed, "active"), active.ability, active.situation);
  const b = scoreD20(deriveCheckSeed(seed, "defending"), defending.ability, defending.situation);
  const margin = a.total - b.total;
  return { version: 1, active: a, defending: b, margin, winner: margin > 0 ? "active" : margin < 0 ? "defending" : "tie" };
}

export function checkSucceeded(receipt: AbilityCheckReceipt): boolean {
  return receipt.grade === "success" || receipt.grade === "excellent";
}
