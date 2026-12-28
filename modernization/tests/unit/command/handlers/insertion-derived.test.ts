import { describe, expect, it } from "vitest";
import { CommandCatalog } from "../../../../runtime/command/catalog.js";
import { resolveCommand } from "../../../../runtime/command/resolver.js";
import { availableCommands } from "../../../../runtime/command/available.js";
import {
  insertionCervix73HandlerEntry,
  insertionGSpot72HandlerEntry,
} from "../../../../runtime/command/handlers/insertion-derived.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { syncHInsertionState, clearHInsertionState } from "../../../../runtime/command/training-session.js";
import { BASE_ID, CFLAG_ID, EXP_ID, FLAG_ID } from "../../../../runtime/state/settlement.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import { mockIssueCommandIntent } from "../../../../schemas/mock.js";

function stateWithInsertion(inserted: boolean) {
  const state = buildEmptyGameState();
  state.master.location = "神社:自室";
  state.master.state.BASE[BASE_ID.体力] = 1000;
  state.master.state.BASE[BASE_ID.気力] = 1000;
  state.charas[1] = {
    charaNum: 1,
    location: state.master.location,
    state: emptyCharaSlotState(),
  };
  state.charas[1]!.state.BASE[BASE_ID.体力] = 1000;
  state.charas[1]!.state.BASE[BASE_ID.気力] = 1000;
  state.training = {
    target: 1,
    startedAtTick: 0,
    startedDay: 0,
    lastTick: 0,
    lastCommandNo: 60,
    commandCount: 1,
    mode: "h",
    participants: [0, 1],
    recentCommands: [],
    vInserted: inserted,
    aInserted: false,
    currentPositionCommandNo: 60,
  };
  if (inserted) syncHInsertionState(state, 1, "v", 0, { transferStain: false });
  return state;
}

function catalog() {
  const catalog = new CommandCatalog();
  catalog.register(insertionGSpot72HandlerEntry);
  catalog.register(insertionCervix73HandlerEntry);
  return catalog;
}

describe("insertion-derived 72/73", () => {
  it("blocks a stale session marker after canonical withdrawal", () => {
    const state = stateWithInsertion(true);
    clearHInsertionState(state, 1);
    state.training!.vInserted = true;
    const result = resolveCommand(mockIssueCommandIntent(0, 72, undefined, 1), state,
      { catalog: catalog(), now: () => 0 });
    expect(result.outcome).toBe("blocked");
  });
  it("blocks without active V insertion", () => {
    const result = resolveCommand(
      mockIssueCommandIntent(0, 72, undefined, 1),
      stateWithInsertion(false),
      { catalog: catalog(), now: () => 0 },
    );
    expect(result.outcome).toBe("blocked");
  });

  it("settles G-spot and cervix follow-ups after V insertion", () => {
    const gSpot = resolveCommand(
      mockIssueCommandIntent(0, 72, undefined, 1),
      stateWithInsertion(true),
      { catalog: catalog(), now: () => 0 },
    );
    expect(gSpot.outcome).toBe("ok");
    expect(gSpot.state.master.state.EXP[EXP_ID.挿入経験]).toBe(1);
    expect(gSpot.state.charas[1]!.state.EXP[EXP_ID.Ｖ性交経験]).toBe(1);

    const cervix = resolveCommand(
      mockIssueCommandIntent(0, 73, undefined, 1),
      stateWithInsertion(true),
      { catalog: catalog(), now: () => 0 },
    );
    expect(cervix.outcome).toBe("ok");
    expect(cervix.state.charas[1]!.state.EXP[EXP_ID.子宮口開発経験]).toBe(1);
  });

  it.each([
    { commandNo: 72, owner: "master", baseId: BASE_ID.体力, cost: 50 },
    { commandNo: 72, owner: "master", baseId: BASE_ID.気力, cost: 100 },
    { commandNo: 72, owner: "target", baseId: BASE_ID.体力, cost: 40 },
    { commandNo: 72, owner: "target", baseId: BASE_ID.気力, cost: 50 },
    { commandNo: 73, owner: "target", baseId: BASE_ID.体力, cost: 60 },
    { commandNo: 73, owner: "target", baseId: BASE_ID.気力, cost: 120 },
  ] as const)("blocks COM$commandNo when $owner BASE $baseId is below its cost", ({ commandNo, owner, baseId, cost }) => {
    const state = stateWithInsertion(true);
    const slot = owner === "master" ? state.master : state.charas[1]!;
    slot.state.BASE[baseId] = cost - 1;
    const beforeMasterBase = { ...state.master.state.BASE };
    const beforeTargetBase = { ...state.charas[1]!.state.BASE };

    const menuEntry = availableCommands(catalog(), state, 1)
      .find((entry) => entry.commandNo === commandNo);
    expect(menuEntry).toMatchObject({ usable: false, reason: { message: expect.any(String) } });

    const result = resolveCommand(
      mockIssueCommandIntent(0, commandNo, undefined, 1),
      state,
      { catalog: catalog(), now: () => 0 },
    );
    expect(result.outcome).toBe("blocked");
    expect(result.state.master.state.BASE).toEqual(beforeMasterBase);
    expect(result.state.charas[1]!.state.BASE).toEqual(beforeTargetBase);
    expect(result.state.time.tickValue).toBe(state.time.tickValue);
  });

  it.each([
    {
      commandNo: 72,
      masterStamina: 50,
      masterWill: 100,
      targetStamina: 40,
      targetWill: 50,
    },
    {
      commandNo: 73,
      masterStamina: 0,
      masterWill: 0,
      targetStamina: 60,
      targetWill: 120,
    },
  ])("allows COM$commandNo at exact resource cost", ({
    commandNo,
    masterStamina,
    masterWill,
    targetStamina,
    targetWill,
  }) => {
    const state = stateWithInsertion(true);
    state.master.state.BASE[BASE_ID.体力] = masterStamina;
    state.master.state.BASE[BASE_ID.気力] = masterWill;
    state.charas[1]!.state.BASE[BASE_ID.体力] = targetStamina;
    state.charas[1]!.state.BASE[BASE_ID.気力] = targetWill;

    const menuEntry = availableCommands(catalog(), state, 1)
      .find((entry) => entry.commandNo === commandNo);
    expect(menuEntry?.usable).toBe(true);
    const result = resolveCommand(
      mockIssueCommandIntent(0, commandNo, undefined, 1),
      state,
      { catalog: catalog(), now: () => 0 },
    );
    expect(result.outcome).toBe("ok");
    expect(result.state.master.state.BASE[BASE_ID.体力]).toBe(0);
    expect(result.state.master.state.BASE[BASE_ID.気力]).toBe(0);
    expect(result.state.charas[1]!.state.BASE[BASE_ID.体力]).toBe(0);
    expect(result.state.charas[1]!.state.BASE[BASE_ID.気力]).toBe(0);
  });

  it.each([
    {
      commandNo: 72,
      masterStamina: 50,
      masterWill: 100,
      targetStamina: 0,
      targetWill: 0,
    },
    {
      commandNo: 73,
      masterStamina: 0,
      masterWill: 0,
      targetStamina: 0,
      targetWill: 0,
    },
  ])("uses the upstream TSP branch for COM$commandNo during time stop", ({
    commandNo,
    masterStamina,
    masterWill,
    targetStamina,
    targetWill,
  }) => {
    const state = stateWithInsertion(true);
    state.flagStore[FLAG_ID.時間停止] = 1;
    state.master.state.BASE[BASE_ID.体力] = masterStamina;
    state.master.state.BASE[BASE_ID.気力] = masterWill;
    state.master.state.BASE[BASE_ID.TSP] = 60;
    state.charas[1]!.state.CFLAG[CFLAG_ID.時間停止行動] = 0;
    state.charas[1]!.state.BASE[BASE_ID.体力] = targetStamina;
    state.charas[1]!.state.BASE[BASE_ID.気力] = targetWill;
    const initialTick = state.time.tickValue;

    const menuEntry = availableCommands(catalog(), state, 1)
      .find((entry) => entry.commandNo === commandNo);
    expect(menuEntry?.usable).toBe(true);
    const result = resolveCommand(
      mockIssueCommandIntent(0, commandNo, undefined, 1),
      state,
      { catalog: catalog(), now: () => 0 },
    );
    expect(result.outcome).toBe("ok");
    expect(result.state.master.state.BASE[BASE_ID.体力]).toBe(0);
    expect(result.state.master.state.BASE[BASE_ID.気力]).toBe(0);
    expect(result.state.master.state.BASE[BASE_ID.TSP]).toBe(0);
    expect(result.state.charas[1]!.state.BASE[BASE_ID.体力]).toBe(targetStamina);
    expect(result.state.charas[1]!.state.BASE[BASE_ID.気力]).toBe(targetWill);
    expect(result.state.time.tickValue).toBe(initialTick);
  });

  it.each([72, 73])("blocks COM%s when the time-stop TSP cost is short", (commandNo) => {
    const state = stateWithInsertion(true);
    state.flagStore[FLAG_ID.時間停止] = 1;
    state.master.state.BASE[BASE_ID.TSP] = 59;
    state.charas[1]!.state.CFLAG[CFLAG_ID.時間停止行動] = 0;
    const beforeMasterBase = { ...state.master.state.BASE };
    const beforeTargetBase = { ...state.charas[1]!.state.BASE };

    const menuEntry = availableCommands(catalog(), state, 1)
      .find((entry) => entry.commandNo === commandNo);
    expect(menuEntry?.usable).toBe(false);
    const result = resolveCommand(
      mockIssueCommandIntent(0, commandNo, undefined, 1),
      state,
      { catalog: catalog(), now: () => 0 },
    );
    expect(result.outcome).toBe("blocked");
    expect(result.state.master.state.BASE).toEqual(beforeMasterBase);
    expect(result.state.charas[1]!.state.BASE).toEqual(beforeTargetBase);
    expect(result.state.time.tickValue).toBe(state.time.tickValue);
  });
});
