import type { GameState } from "./game-state.js";

/** Original QoL_DetailedInfo.ERH category numbers; persisted in charasInfo. */
export const HISTORY_CATEGORY_COUNT = 34;

export const Qol_Dates = {
  Meet: 0,
  Yearn: 1,
  Love: 2,
  GF: 3,
  SFriend: 4,
  Lust: 5,
  Orgasm: 6,
  Ejac: 7,
  Semen: 8,
  Creampie: 9,
  ACreampie: 10,
  Bj: 11,
  Lactation: 12,
  DeflowerOrgasm: 13,
  LewdLips: 14,
  Masturb: 15,
  LewdCervix: 16,
  Musicality: 17,
  Sound: 18,
  Mixing: 19,
  Finger: 20,
  Tongue: 21,
  LewdChest: 22,
  LewdVagina: 23,
  LewdAnus: 24,
  Quad: 25,
  Quint: 26,
  FirstPeriod: 27,
  LoveSemen: 28,
  SexKnow: 29,
  Mirada: 30,
  DeepLove: 31,
  Engagement: 32,
  Marriage: 33,
  Concubine: 34, // Original declaration exceeds the original 34-element array.
} as const;

export type QolDatesKey = keyof typeof Qol_Dates;
export type QolDatesId = (typeof Qol_Dates)[QolDatesKey];

/** -1 is the unset sentinel; day zero is a valid first occurrence. */
export function emptyHistoryArray(): number[] {
  return Array.from({ length: HISTORY_CATEGORY_COUNT }, () => -1);
}

/** First occurrence wins. Used by runtime settlement and the UI snapshot reconciliation. */
export function recordPersonalHistory(state: GameState, charaNum: number, category: number, dayIndex: number): void {
  if (category < 0 || category >= HISTORY_CATEGORY_COUNT) return;
  const histories = state.charasInfo ??= {};
  const arr = histories[charaNum] ?? emptyHistoryArray();
  if (arr[category] < 0) arr[category] = dayIndex;
  histories[charaNum] = arr;
}
