import type { GameState } from "./game-state.js";
import { itemCount } from "./items.js";
import { ABL_ID } from "./settlement.js";

/** Instrument item ids + display names (Item.csv 30-34). */
export const INSTRUMENTS: readonly { item: number; name: string }[] = [
  { item: 30, name: "電子琴" },
  { item: 31, name: "鋼琴" },
  { item: 32, name: "吉他" },
  { item: 33, name: "小號" },
  { item: 34, name: "小提琴" },
];

/**
 * Piano (31) location gate — ERB `MUSIC_ABLE` CASE 31 allows the piano only
 * at `GET_MAP_REPLACEMENT(9/222/309/335)` = 博麗神社居間 / 紅魔館広場 /
 * 地霊殿広場 / 寺子屋. Only 神社:居間 and 人間之里:寺子屋 are built in the modern
 * runtime; 紅魔館/地霊殿 deferred (unbuilt maps).
 */
const PIANO_LOCATIONS = new Set(["神社:居間", "人間之里:寺子屋"]);

/**
 * `@MUSIC_ABLE(itemId)` (ERB 372-392): the player must OWN the instrument,
 * plus per-instrument conditions — 31 鋼琴 needs a piano-room, 34 小提琴 needs
 * 音楽技能 ≥ 2; 30/32/33 only need ownership.
 */
export function musicAble(state: GameState, itemId: number): boolean {
  if (itemCount(state, itemId) < 1) return false;
  switch (itemId) {
    case 30:
    case 32:
    case 33:
      return true;
    case 31:
      return PIANO_LOCATIONS.has(state.master.location);
    case 34:
      return (state.master.state.ABL[ABL_ID.音楽技能] ?? 0) >= 2;
    default:
      return false;
  }
}

/** Item ids of every instrument the player can use right now (ascending). */
export function usableInstruments(state: GameState): number[] {
  return INSTRUMENTS.filter((i) => musicAble(state, i.item)).map((i) => i.item);
}
