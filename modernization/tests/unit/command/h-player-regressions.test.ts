import { describe, expect, it, vi } from "vitest";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { BASE_ID, PALAM_ID, TALENT_ID, TCVAR_ID } from "../../../runtime/state/settlement.js";
import { readTouchPart, TOUCH_PART } from "../../../runtime/state/touch-state.js";
import { enterHMode } from "../../../runtime/command/h-mode.js";
import { prepareHInteraction } from "../../../runtime/command/h-interaction.js";
import { activeHInsertionSite, syncHInsertionState } from "../../../runtime/command/training-session.js";
import { CommandCatalog } from "../../../runtime/command/catalog.js";
import { availableCommands } from "../../../runtime/command/available.js";
import { resolveCommand } from "../../../runtime/command/resolver.js";
import { makeComfHandler } from "../../../runtime/command/comf/make-comf-handler.js";
import { comf81Def } from "../../../runtime/command/comf/defs/comf81.js";
import { comf706Def } from "../../../runtime/command/comf/defs/comf706.js";
import { insertionGSpot72HandlerEntry } from "../../../runtime/command/handlers/insertion-derived.js";
import { mockIssueCommandIntent } from "../../../schemas/mock.js";

function insertedState() {
  const state = buildEmptyGameState();
  state.charas[1] = { charaNum: 1, location: state.master.location, state: emptyCharaSlotState() };
  for (const slot of [state.master, state.charas[1]]) {
    slot.state.BASE[BASE_ID.体力] = 10000;
    slot.state.BASE[BASE_ID.気力] = 10000;
    slot.state.MAXBASE[BASE_ID.体力] = 10000;
    slot.state.MAXBASE[BASE_ID.気力] = 10000;
  }
  state.master.state.TALENT[TALENT_ID.性別] = 2;
  state.charas[1].state.TALENT[TALENT_ID.性別] = 1;
  enterHMode(state, 1);
  state.training = {
    target: 1, mode: "h", startedAtTick: state.time.tickValue, startedDay: state.time.dayIndex,
    lastTick: state.time.tickValue, lastCommandNo: 60, commandCount: 1,
    participants: [0, 1], recentCommands: [], vInserted: true, aInserted: false,
    currentPositionCommandNo: 60,
  };
  syncHInsertionState(state, 1, "v");
  prepareHInteraction(state, 0, 1, 60);
  return state;
}

describe("H player regressions", () => {
  it.each([95, 700, 702, 703])("hides and rejects disabled COM%i without calling its handler", (commandNo) => {
    const state = insertedState();
    const handler = vi.fn(() => ({ state, events: [], outcome: "ok" as const }));
    const catalog = new CommandCatalog();
    catalog.register({ commandNo, gateStatus: "complete", handler });
    expect(availableCommands(catalog, state, 1)).toEqual([]);
    const result = resolveCommand(mockIssueCommandIntent(0, commandNo, undefined, 1), state, { catalog });
    expect(result.outcome).toBe("blocked");
    expect(result.state).toBe(state);
    expect(result.events).toContainEqual(expect.objectContaining({ presentation: "command-feedback" }));
    expect(handler).not.toHaveBeenCalled();
  });

  it("clears insertion and stale position before service, then blocks derived actions", () => {
    const state = insertedState();
    const catalog = new CommandCatalog();
    catalog.register({ ...makeComfHandler(comf81Def), gateStatus: "complete" });
    catalog.register(insertionGSpot72HandlerEntry);
    const result = resolveCommand(mockIssueCommandIntent(0, 81, undefined, 1), state, { catalog, now: () => 1 });
    expect(result.outcome).toBe("ok");
    expect(result.state.training?.vInserted).toBe(false);
    expect(result.state.training?.aInserted).toBe(false);
    expect(result.state.training?.currentPositionCommandNo).toBeUndefined();
    expect(activeHInsertionSite(result.state, 1)).toBeNull();
    expect(readTouchPart(result.state.charas[1]!, TOUCH_PART.Ｖ)).toBe(0);
    expect(readTouchPart(result.state.charas[1]!, TOUCH_PART.口)).toBe(TOUCH_PART.Ｐ);
    expect(result.state.charas[1]!.state.TCVAR[TCVAR_ID.V挿入管理]).toBe(-1);
    expect(availableCommands(catalog, result.state, 1).find((entry) => entry.commandNo === 72)?.usable).toBe(false);
    expect(state.training?.vInserted).toBe(true);
    expect(result.events.some((event) => event.kind === "NARRATION" && /[\u3040-\u30ff]/u.test(event.text))).toBe(false);
  });

  it("settles self SOURCE on the master even with an incidental NPC focus", () => {
    const state = insertedState();
    const collect = vi.fn(() => []);
    const result = makeComfHandler(comf706Def).handler({
      state, actor: 0, target: 1, commandNo: 706,
      rng: { next: () => 0, int: () => 0, pick: <T,>(items: readonly T[]) => items[0]! },
      now: () => 1,
      dialogueRouter: { collect, resolveEventKojo: () => [], resolveSpEventKojo: () => [] },
    });
    expect(result.outcome).toBe("ok");
    expect(result.state.master.state.PALAM[PALAM_ID.快Ｂ]).toBeGreaterThan(0);
    expect(result.state.charas[1]!.state.PALAM).toEqual(state.charas[1]!.state.PALAM);
    expect(collect).not.toHaveBeenCalled();
  });

  it("keeps insertion intact when service is rejected for insufficient resources", () => {
    const state = insertedState();
    state.charas[1]!.state.BASE[BASE_ID.体力] = 0;
    const catalog = new CommandCatalog();
    catalog.register({ ...makeComfHandler(comf81Def), gateStatus: "complete" });
    const result = resolveCommand(mockIssueCommandIntent(0, 81, undefined, 1), state, { catalog });
    expect(result.outcome).toBe("blocked");
    expect(result.state.training?.vInserted).toBe(true);
    expect(activeHInsertionSite(result.state, 1)).toBe("v");
    expect(result.events).toContainEqual(expect.objectContaining({ presentation: "command-feedback" }));
  });
});
