import { describe, expect, it } from "vitest";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/game-state.js";
import { GAME_STATE_SCHEMA_VERSION, migrateGameState } from "../../../runtime/state/game-state-migration.js";
import { ITEM_ID } from "../../../runtime/state/items.js";
import { ABL_ID, BASE_ID, CFLAG_ID, TCVAR_ID } from "../../../runtime/state/settlement.js";
import { stubRng } from "../../../runtime/world/day-cycle.js";
import { workEntriesForDay } from "../../../runtime/world/work/work-manifest.js";
import {
  beginOrRefreshWork,
  ensureWorkRuntime,
  finishWork,
  workRuntimeEntryAt,
} from "../../../runtime/world/work/work-system.js";

function makeState(charaNum: number, dayIndex = 0, minute = 0): GameState {
  return {
    schemaVersion: GAME_STATE_SCHEMA_VERSION,
    time: { tickValue: dayIndex * 1440 + minute, dayIndex, hourOfDay: Math.floor(minute / 60), date: dayIndex + 1, season: 1 },
    master: { charaNum: 0, location: "神社:厨房", state: emptyCharaSlotState() },
    charas: {
      [charaNum]: { charaNum, callName: `#${charaNum}`, location: "神社:厨房", state: emptyCharaSlotState() },
    },
    flagStore: {},
    money: 99999,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

describe("daily work lifecycle", () => {
  it("initializes MAXBASE/BASE and policy fields once without refilling progress", () => {
    const state = makeState(2, 0, 1080);
    ensureWorkRuntime(state, stubRng());
    const entry = workRuntimeEntryAt(state, 2, 1080)!;
    const slot = state.charas[2]!;

    beginOrRefreshWork(state, slot, entry, 1080);
    expect(slot.state.BASE[BASE_ID.仕事量]).toBe(1800);
    expect(slot.state.MAXBASE[BASE_ID.仕事量]).toBe(1800);
    expect(slot.state.TCVAR[TCVAR_ID.工资]).toBe(2);
    expect(slot.state.TCVAR[TCVAR_ID.没法帮忙]).toBe(0);

    slot.state.BASE[BASE_ID.仕事量] = 700;
    beginOrRefreshWork(state, slot, entry, 1140);
    ensureWorkRuntime(state, stubRng());
    expect(slot.state.BASE[BASE_ID.仕事量]).toBe(700);
  });

  it("finishes once, adds fatigue, awards an earned gift, and never recreates the shift", () => {
    const state = makeState(4, 0, 960);
    ensureWorkRuntime(state, { ...stubRng(), int: (max) => max > 1 ? 1 : 0 });
    const entry = workRuntimeEntryAt(state, 4, 960)!;
    const slot = state.charas[4]!;
    beginOrRefreshWork(state, slot, entry, 960);
    slot.state.TCVAR[TCVAR_ID.帮忙工作量_TARGET] = 601;

    const result = finishWork(state, slot, () => 1);
    expect(result.giftId).toBe(ITEM_ID.糖);
    expect(state.items?.[ITEM_ID.糖]).toBe(1);
    expect(slot.state.TCVAR[TCVAR_ID.疲労度]).toBe(900);
    expect(slot.state.BASE[BASE_ID.仕事量]).toBe(0);
    expect(slot.state.CFLAG[CFLAG_ID.行动]).toBe(0);
    expect(workRuntimeEntryAt(state, 4, 1000)).toBeNull();
  });

  it("applies authored dynamic help rules for Aya", () => {
    const state = makeState(29, 4, 780);
    state.time.date = 5;
    state.master.state.ABL[ABL_ID.教養] = 3;
    const slot = state.charas[29]!;
    slot.state.CFLAG[CFLAG_ID.信頼度] = 499;
    ensureWorkRuntime(state, stubRng());
    const entry = workRuntimeEntryAt(state, 29, 780)!;
    beginOrRefreshWork(state, slot, entry, 780);
    expect(slot.state.TCVAR[TCVAR_ID.没法帮忙]).toBe(1);

    slot.state.CFLAG[CFLAG_ID.信頼度] = 500;
    beginOrRefreshWork(state, slot, entry, 800);
    expect(slot.state.TCVAR[TCVAR_ID.没法帮忙]).toBe(0);
  });

  it("removes ordinary shifts during maternity leave", () => {
    const state = makeState(2, 0, 1080);
    state.charas[2]!.state.CFLAG[CFLAG_ID.産休中] = 1;
    expect(workEntriesForDay(state, 2)).toEqual([]);
    ensureWorkRuntime(state, stubRng());
    expect(state.workRuntime?.entries).toEqual([]);
  });

  it("preserves a valid current-day runtime in v9 saves and discards a stale one", () => {
    const state = makeState(2, 0, 1080);
    ensureWorkRuntime(state, stubRng());
    const entry = workRuntimeEntryAt(state, 2, 1080)!;
    beginOrRefreshWork(state, state.charas[2]!, entry, 1080);
    state.charas[2]!.state.BASE[BASE_ID.仕事量] = 777;

    const restored = migrateGameState(JSON.parse(JSON.stringify(state)), makeState(2, 0, 1080)).state;
    expect(restored.workRuntime?.entries[0]?.status).toBe("active");
    expect(restored.charas[2]!.state.BASE[BASE_ID.仕事量]).toBe(777);

    const stale = JSON.parse(JSON.stringify(state));
    stale.workRuntime.dayIndex = -1;
    expect(migrateGameState(stale, makeState(2, 0, 1080)).state.workRuntime).toBeUndefined();
  });
});
