import type { ChildRecord, GameState } from "./game-state.js";
import { FLAG_ID, TALENT_ID } from "./settlement.js";
import { getTflag, TFLAG_ID } from "./tflag.js";

/** CHILD_ACT is a closed set. In particular, an imported save cannot supply prose. */
export const CHILD_ACTIONS = [
  "", "睡眠", "起床", "入浴", "吃飯", "玩具", "お絵かき", "玩耍", "勉強", "読書",
  "料理", "絵描き", "歌唱", "掃除", "支度", "登校", "授業", "帰宅", "仕事", "散歩",
] as const;
export type ChildAction = typeof CHILD_ACTIONS[number];

export interface ChildActivity {
  action: ChildAction;
  hunger: number;
  tick: number;
  /** Sleep / wake transitions may be seen at the parent's location on the transition tick. */
  changed?: true;
  /** Index into the 32 places in 自立先選定, not a legacy map ID. */
  area?: number;
}

export function normalizeChildActivity(raw: unknown): ChildActivity | undefined {
  if (!raw || typeof raw !== "object") return;
  const { action, hunger, tick, changed, area } = raw as ChildActivity;
  if (!CHILD_ACTIONS.includes(action) || !Number.isSafeInteger(tick) || tick < 0 ||
      !Number.isSafeInteger(hunger) || hunger < 0 || hunger > 480) return;
  return { action, hunger, tick, ...(changed === true && { changed }),
    ...(area !== undefined && Number.isInteger(area) && area >= 0 && area < 32 && { area }) };
}

/** OPTION:1063 stays off in older saves until the player explicitly enables it. */
export function canConfigureFamily(state: Readonly<GameState>): boolean {
  return !!(state.flagStore[FLAG_ID.妊娠開关] || state.flagStore[FLAG_ID.兒童描写] ||
    Object.values(state.children ?? {}).some(children => children.length));
}

export function setFamilyDisplay(state: GameState, enabled: boolean): void {
  if (canConfigureFamily(state)) state.flagStore[FLAG_ID.兒童描写] = Number(enabled);
}

export function familyMemberKey({ mother, id }: Pick<ChildRecord, "id" | "mother">): number {
  return id * 1000 + mother;
}

/** Scope host reads to the actual family command, never a globally addressable
 * child table. The caller has already checked the selected authored variant. */
export function familyKojoRecord(state: Readonly<GameState>, mother: number, id: number): ChildRecord | undefined {
  const turn = state.turnContext;
  if (!state.flagStore[FLAG_ID.兒童描写] || turn?.selectCom !== 337 || !turn.familyVisit ||
      ![36, 77].includes(mother) || getTflag(state, TFLAG_ID.描写中の兒童) !== familyMemberKey({ mother, id }) ||
      getTflag(state, TFLAG_ID.SOURCEなどに影響しないSELECTCOMの分岐) !== id ||
      (mother === 36 && state.charas[36]?.state.TALENT[TALENT_ID.育児中] !== id)) return;
  return state.children?.[mother]?.find(c => c.id === id && c.mother === mother);
}
