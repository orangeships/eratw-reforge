import { describe, expect, it } from "vitest";
import {
  CommandCatalog,
  resolveCommand,
} from "../../../../runtime/command/index.js";
import { availableCommands } from "../../../../runtime/command/available.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { selfPleasure433HandlerEntry } from "../../../../runtime/command/handlers/self-pleasure-433.js";
import { CFLAG_ID, FLAG_ID, BASE_ID, EXP_ID } from "../../../../runtime/state/settlement.js";
import { mockIssueCommandIntent } from "../../../../schemas/mock.js";
import { buildEmptyGameState, seedHResources } from "../../_helpers/build-game-state.js";

function stateWithSpectator() {
  const state = buildEmptyGameState();
  state.master.location = "test-room";
  state.charas[1] = {
    charaNum: 1,
    location: "test-room",
    state: {
      ...state.master.state,
      CFLAG: {},
      TALENT: {},
      ABL: {},
      BASE: {},
      MAXBASE: {},
      EXP: {},
      PALAM: {},
      TCVAR: {},
      TEQUIP: {},
      EQUIP: {},
    },
  };
  // The 700-751 self-pleasure acts carry a DOWNBASE, and the H resource gate
  // refuses before settlement when the master cannot pay it.
  seedHResources(state, 1);
  state.master.state.BASE[BASE_ID.気力] = 100;
  return state;
}

function catalog(): CommandCatalog {
  const cat = new CommandCatalog();
  registerDailyHandlers(cat);
  return cat;
}

describe("COM433 -> 700-751 self-pleasure session", () => {
  it.each([0, 1])("excludes 433 from player commands even with target %i", target => {
    const state = stateWithSpectator();
    const cat = catalog();
    for (const stopped of [0, 1]) {
      state.flagStore[FLAG_ID.時間停止] = stopped;
      expect(availableCommands(cat, state, target).some(entry => entry.commandNo === 433)).toBe(false);
      const result = resolveCommand(mockIssueCommandIntent(0, 433, undefined, target), state,
        { catalog: cat, now: () => 1000 });
      expect(result.outcome).toBe("blocked");
      expect(result.state).toBe(state);
    }
  });

  it("keeps the exit available for a legacy session", () => {
    const cat = catalog();
    let state = stateWithSpectator();
    state.master.state.CFLAG[CFLAG_ID.现在忙得抽不出手] = 1;

    expect(selfPleasure433HandlerEntry.execCheck!({
      state,
      actor: 0,
      target: 1,
      commandNo: 433,
      rng: { next: () => 0, int: () => 0, pick: (xs) => xs[0]! },
      now: () => 1000,
    })).toMatchObject({ ok: false });

    const selfAction = resolveCommand(
      mockIssueCommandIntent(0, 706, undefined, 0),
      state,
      { catalog: cat, now: () => 1000 },
    );
    expect(selfAction.outcome).toBe("ok");
    state = selfAction.state;

    const before = state.master.state.EXP[EXP_ID.自慰経験] ?? 0;
    const ended = resolveCommand(
      mockIssueCommandIntent(0, 751, undefined, 0),
      state,
      { catalog: cat, now: () => 1000 },
    );
    expect(ended.outcome).toBe("ok");
    expect(ended.state.master.state.CFLAG[CFLAG_ID.现在忙得抽不出手]).toBe(0);
    expect(ended.state.master.state.CFLAG[CFLAG_ID.自慰过了] ?? 0).toBe(0);
    expect(ended.state.master.state.EXP[EXP_ID.自慰経験] ?? 0).toBe(before + 1);
  });
});
