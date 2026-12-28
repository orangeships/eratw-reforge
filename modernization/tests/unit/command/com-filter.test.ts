/**
 * Parity QA P-1 — Act_COM 过滤器 (com-filter.ts) tests.
 *
 * Pins the faithful `@QUICKFILTER` subtract-to-hide semantics + the
 * per-target CFLAG / global FLAG state model (OPTION_COM_FILTER.ERB:17-99).
 */

import { describe, it, expect } from "vitest";
import {
  COM_FILTERS,
  filterOn,
  quickFilterHidden,
  toggleComFilter,
} from "../../../runtime/command/com-filter.js";
import { CFLAG_ID, FLAG_ID } from "../../../runtime/state/settlement.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import type { GameState } from "../../../runtime/state/index.js";

function stateWithTarget(): GameState {
  return {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 8 },
    master: { charaNum: 0, location: "神社", state: emptyCharaSlotState() },
    charas: { 1: { charaNum: 1, location: "神社", state: emptyCharaSlotState() } },
    flagStore: {},
    money: 0,
    eventLog: [],
    readOnlyMetadata: { mock: true } as GameState["readOnlyMetadata"],
  };
}

describe("com-filter — the faithful filter row", () => {
  it("has the 7 upstream filters in display order with the right toggle ids", () => {
    expect(COM_FILTERS.map((f) => f.cls)).toEqual([
      "vagina", "anal", "sm", "service", "sekuhara", "kaji", "kojo",
    ]);
    // Toggle ids match the upstream PRINTBUTTON_EX calls.
    expect(COM_FILTERS.map((f) => f.toggleId)).toEqual([
      831, 832, 836, 835, 837, 839, 840,
    ]);
    // V/A/SM/service are sex-only (filter row only shows them in うふふ).
    expect(COM_FILTERS.filter((f) => f.sexOnly).map((f) => f.cls)).toEqual([
      "vagina", "anal", "sm", "service",
    ]);
  });

  it("maps each filter to the right CFLAG/FLAG state id", () => {
    const byCls = Object.fromEntries(COM_FILTERS.map((f) => [f.cls, f]));
    expect(byCls.vagina!.stateId).toBe(CFLAG_ID.Ｖ過濾器); // 591
    expect(byCls.kojo!.stateId).toBe(CFLAG_ID.allowKojoCom); // 599
    expect(byCls.kaji!.stateId).toBe(FLAG_ID.家事過濾器); // 1055
    expect(byCls.kaji!.perTarget).toBe(false); // 家事 is GLOBAL
    expect(byCls.vagina!.perTarget).toBe(true); // the rest are per-target
  });
});

describe("com-filter — subtract-to-hide semantics", () => {
  it("filters are ON by default (CFLAG/FLAG 0 → shown)", () => {
    const s = stateWithTarget();
    for (const def of COM_FILTERS) expect(filterOn(def, 1, s)).toBe(true);
    // …so no class is hidden.
    for (const cls of ["vagina", "sekuhara", "kaji", "kojo"] as const) {
      expect(quickFilterHidden(cls, 1, s)).toBe(false);
    }
  });

  it("a null class (no filtered class) is never hidden", () => {
    const s = stateWithTarget();
    expect(quickFilterHidden(null, 1, s)).toBe(false);
  });

  it("toggling a per-target filter OFF hides that class for that target", () => {
    const s = stateWithTarget();
    toggleComFilter(837, 1, s); // 性骚扰 off
    expect(s.charas[1]!.state.CFLAG[CFLAG_ID.性騷擾過濾器]).toBe(1);
    expect(quickFilterHidden("sekuhara", 1, s)).toBe(true);
    // Other classes unaffected.
    expect(quickFilterHidden("kaji", 1, s)).toBe(false);
    // Toggling back ON shows it again.
    toggleComFilter(837, 1, s);
    expect(quickFilterHidden("sekuhara", 1, s)).toBe(false);
  });

  it("the 家事 filter is GLOBAL (flagStore), not per-target", () => {
    const s = stateWithTarget();
    toggleComFilter(839, 1, s); // 家务 off
    expect(s.flagStore[FLAG_ID.家事過濾器]).toBe(1);
    expect(s.charas[1]!.state.CFLAG[FLAG_ID.家事過濾器]).toBeUndefined();
    expect(quickFilterHidden("kaji", 1, s)).toBe(true);
  });

  it("per-target filters are independent across targets", () => {
    const s = stateWithTarget();
    s.charas[2] = { charaNum: 2, location: "神社", state: emptyCharaSlotState() };
    toggleComFilter(831, 1, s); // Ｖ off for target 1 only
    expect(quickFilterHidden("vagina", 1, s)).toBe(true);
    expect(quickFilterHidden("vagina", 2, s)).toBe(false); // target 2 still shows
  });

  it("toggleComFilter no-ops a per-target filter with no focused target", () => {
    const s = stateWithTarget();
    toggleComFilter(831, 0, s); // no target
    expect(quickFilterHidden("vagina", 0, s)).toBe(false); // still on
  });
});
