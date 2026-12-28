import { describe, expect, it } from "vitest";
import {
  CommandCatalog,
  resolveCommand,
  type CommandContext,
  type HandlerEntry,
} from "../../../runtime/command/index.js";
import { enterHMode, hModeBlockReason, isHMode } from "../../../runtime/command/h-mode.js";
import { finishPlayerSleep, forceSleepFromExhaustion } from "../../../runtime/command/handlers/sleep.js";
import { createRng } from "../../../runtime/command/rng.js";
import { finalizeElapsedAction } from "../../../runtime/intent/finalize-elapsed-action.js";
import { TFLAG_ID, getTflag, setTflag } from "../../../runtime/state/tflag.js";
import { ITEM_ID } from "../../../runtime/state/items.js";
import {
  clearTrainingMode,
  finishTrainingSession,
  activeHInsertionSite,
  clearHInsertionState,
  isTrainingCommand,
  isTrainingTarget,
  syncHInsertionState,
} from "../../../runtime/command/training-session.js";
import {
  cloneGameState,
  emptyCharaSlotState,
  type GameState,
} from "../../../runtime/state/index.js";
import { BASE_ID, CFLAG_ID, EX_ID, TALENT_ID, TCVAR_ID, TEQUIP_ID } from "../../../runtime/state/settlement.js";
import { hasStainBit, STAIN_BIT, STAIN_PART } from "../../../runtime/state/stain.js";
import { showUpperUnderwear } from "../../../runtime/state/clothing.js";
import { stripTop } from "../../../runtime/state/clothing-write.js";
import { readCurrentTouchPose, readTouchPart, TOUCH_PART } from "../../../runtime/state/touch-state.js";
import { mockIssueCommandIntent } from "../../../schemas/mock.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";

function makeState(): GameState {
  const state = buildEmptyGameState();
  state.master.location = "test-room";
  state.charas[1] = {
    charaNum: 1,
    location: "test-room",
    state: emptyCharaSlotState(),
  };
  state.charas[2] = {
    charaNum: 2,
    location: "test-room",
    state: emptyCharaSlotState(),
  };
  return state;
}

function okEntry(
  commandNo: number,
  apply: (state: GameState, ctx: CommandContext) => void,
): HandlerEntry {
  return {
    commandNo,
    handler: (ctx) => {
      const state = cloneGameState(ctx.state as GameState);
      apply(state, ctx);
      return { state, events: [], outcome: "ok" };
    },
  };
}

function catalog(): CommandCatalog {
  const cat = new CommandCatalog();
  cat.register(
    okEntry(350, (state, ctx) => {
      enterHMode(state, ctx.target);
      state.time.tickValue += 1;
    }),
  );
  cat.register(
    okEntry(0, (state) => {
      state.time.tickValue += 5;
    }),
  );
  cat.register(
    okEntry(127, (state, ctx) => {
      clearTrainingMode(state, ctx.target);
    }),
  );
  cat.register({
    ...okEntry(850, (state) => {
      state.time.tickValue += 2;
    }),
    // P1-14: 850 is now requiresHMode (partner-led exit) — the stub needs a
    // menu gate so the resolver's H-block doesn't fail it closed.
    hModeMenuCheck: () => ({ ok: true as const }),
  });
  return cat;
}

describe("training-session lifecycle", () => {
  it("ends training at exhaustion even if the partner has left, and allows movement after waking", () => {
    const now = () => 0;
    const state = makeState();
    state.time.tickValue = 600;
    const started = resolveCommand(mockIssueCommandIntent(0, 350, undefined, 1), state, { catalog: catalog(), now }).state;
    started.master.state.MAXBASE[BASE_ID.体力] = 2000;
    started.master.state.BASE[BASE_ID.体力] = 0;
    setTflag(started, TFLAG_ID.抱住模式, 1);
    syncHInsertionState(started, 1, "v", 0);
    started.charas[1]!.location = "elsewhere";
    const { state: collapsed } = finalizeElapsedAction(started, {
      now, commandNo: 350, oldTick: 600, rng: createRng(123),
    });
    expect(collapsed.sleepSession?.forced).toBe(true);
    expect(collapsed.training).toBeNull();
    expect(collapsed.lastTrainingSummary).toMatchObject({ target: 1, reason: "exhaustion", endedAtTick: 601 });
    expect(activeHInsertionSite(collapsed, 1)).toBeNull();
    expect(getTflag(collapsed, TFLAG_ID.抱住模式)).toBe(0);
    expect(collapsed.master.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(0);
    expect(collapsed.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(0);
    finishPlayerSleep(collapsed, now);
    expect(collapsed.time.dayIndex).toBe(1);
    expect(collapsed.master.state.BASE[BASE_ID.体力]).toBe(2000);
    expect(hModeBlockReason(collapsed, 1, 400)).toBeUndefined();
    expect(hModeBlockReason(collapsed, 1, 402)).toBeUndefined();
  });

  it("keeps the active session on feather rescue but closes flag-only H on collapse", () => {
    const state = makeState();
    enterHMode(state, 1);
    state.master.state.MAXBASE[BASE_ID.体力] = 2000;
    state.master.state.BASE[BASE_ID.体力] = 500;
    state.items = { [ITEM_ID.リバースフェザー]: 1 };
    forceSleepFromExhaustion(state, () => 0);
    expect(isHMode(state, 1)).toBe(true);
    expect(state.sleepSession).toBeFalsy();
    state.master.state.BASE[BASE_ID.体力] = 500;
    forceSleepFromExhaustion(state, () => 0);
    expect(isHMode(state, 1)).toBe(false);
    expect(state.sleepSession?.forced).toBe(true);
  });

  it("tracks H-mode entry, H command records, and exit cleanup", () => {
    const cat = catalog();
    const started = resolveCommand(
      mockIssueCommandIntent(0, 350, undefined, 1),
      makeState(),
      { catalog: cat, now: () => 0 },
    );

    expect(started.outcome).toBe("ok");
    expect(started.state.training).toMatchObject({
      target: 1,
      commandCount: 1,
      lastCommandNo: 350,
      mode: "h",
    });
    expect(isTrainingTarget(started.state, 1)).toBe(true);

    const acted = resolveCommand(
      mockIssueCommandIntent(0, 0, undefined, 1),
      started.state,
      { catalog: cat, now: () => 0 },
    );
    expect(acted.state.training?.commandCount).toBe(2);
    expect(acted.state.training?.recentCommands.map((r) => r.commandNo)).toEqual([350, 0]);

    const edgingTarget = acted.state.charas[1]!;
    edgingTarget.state.EX[EX_ID.Ｃ寸止め] = 2;
    edgingTarget.state.EX[EX_ID.Ｖ寸止め] = 1;
    edgingTarget.state.TEQUIP[TEQUIP_ID.挑逗モード] = 1;
    edgingTarget.state.TCVAR[TCVAR_ID.挑逗回数] = 3;

    const exited = resolveCommand(
      mockIssueCommandIntent(0, 850, undefined, 1),
      acted.state,
      { catalog: cat, now: () => 0 },
    );
    expect(exited.state.training).toBeNull();
    expect(exited.state.lastTrainingSummary).toMatchObject({
      target: 1,
      commandCount: 3,
      lastCommandNo: 850,
      reason: "exit-command",
    });
    expect(isHMode(exited.state, 1)).toBe(false);
    expect(isTrainingTarget(exited.state, 1)).toBe(false);
    expect(exited.state.charas[1]!.state.EX[EX_ID.Ｃ寸止め]).toBe(0);
    expect(exited.state.charas[1]!.state.EX[EX_ID.Ｖ寸止め]).toBe(0);
    expect(exited.state.charas[1]!.state.TEQUIP[TEQUIP_ID.挑逗モード]).toBe(0);
    expect(exited.state.charas[1]!.state.TCVAR[TCVAR_ID.挑逗回数]).toBe(0);
    expect(exited.events.map((event) => event.kind === "NARRATION" ? event.text : ""))
      .toContain("退出训练，未吸收的寸止积累已清除。");
  });

  it("adopts old saves that are already in H-mode but have no session", () => {
    const state = makeState();
    enterHMode(state, 1);
    expect(state.training).toBeUndefined();
    expect(isTrainingTarget(state, 1)).toBe(true);

    const result = resolveCommand(
      mockIssueCommandIntent(0, 0, undefined, 1),
      state,
      { catalog: catalog(), now: () => 0 },
    );

    expect(result.state.training).toMatchObject({
      target: 1,
      commandCount: 1,
      lastCommandNo: 0,
      mode: "h",
    });
  });

  it("keeps 127 inside the active training session", () => {
    const cat = catalog();
    const started = resolveCommand(
      mockIssueCommandIntent(0, 350, undefined, 1),
      makeState(),
      { catalog: cat, now: () => 0 },
    );
    const exited = resolveCommand(
      mockIssueCommandIntent(0, 127, undefined, 1),
      started.state,
      { catalog: cat, now: () => 0 },
    );
    expect(exited.state.training).toMatchObject({ target: 1, commandCount: 2, lastCommandNo: 127 });
    expect(exited.state.lastTrainingSummary).toBeUndefined();
    expect(isHMode(exited.state, 1)).toBe(true);
  });

  it("finishes the old target when a new target starts training", () => {
    const cat = catalog();
    const first = resolveCommand(
      mockIssueCommandIntent(0, 350, undefined, 1),
      makeState(),
      { catalog: cat, now: () => 0 },
    );
    const oldTarget = first.state.charas[1]!;
    oldTarget.state.EX[EX_ID.Ｃ寸止め] = 3;
    oldTarget.state.TEQUIP[TEQUIP_ID.挑逗モード] = 1;
    oldTarget.state.TCVAR[TCVAR_ID.挑逗回数] = 3;
    const second = resolveCommand(
      mockIssueCommandIntent(0, 350, undefined, 2),
      first.state,
      { catalog: cat, now: () => 0 },
    );

    expect(second.state.lastTrainingSummary).toMatchObject({
      target: 1,
      commandCount: 1,
      reason: "target-changed",
    });
    expect(second.state.training).toMatchObject({
      target: 2,
      commandCount: 1,
      lastCommandNo: 350,
    });
    expect(second.state.charas[1]?.state.EX[EX_ID.Ｃ寸止め]).toBe(0);
    expect(second.state.charas[1]?.state.TEQUIP[TEQUIP_ID.挑逗モード]).toBe(0);
    expect(second.state.charas[1]?.state.TCVAR[TCVAR_ID.挑逗回数]).toBe(0);
    expect(second.events.some((event) => event.kind === "NARRATION" && event.text.includes("旧对象未吸收的寸止积累已清除"))).toBe(true);
    expect(second.state.charas[1]?.state.CFLAG[317] ?? 0).toBe(0);
    expect(isTrainingTarget(second.state, 1)).toBe(false);
    expect(isTrainingTarget(second.state, 2)).toBe(true);
  });

  it("classifies entry, H-only, and exit commands as training commands", () => {
    expect(isTrainingCommand(350)).toBe(true);
    expect(isTrainingCommand(0)).toBe(true);
    expect(isTrainingCommand(850)).toBe(true);
    expect(isTrainingCommand(300)).toBe(false);
  });

  it("records V insertion state so 72/73 can become available", () => {
    const cat = catalog();
    cat.register({
      commandNo: 60,
      gateStatus: "complete",
      hModeMenuCheck: () => ({ ok: true }),
      handler: (ctx) => ({ state: ctx.state as ReturnType<typeof makeState>, events: [], outcome: "ok" }),
    });
    const state = makeState();
    enterHMode(state, 1);
    const result = resolveCommand(
      mockIssueCommandIntent(0, 60, undefined, 1),
      state,
      { catalog: cat, now: () => 0 },
    );
    expect(result.state.training).toMatchObject({
      target: 1,
      vInserted: true,
      aInserted: false,
      currentPositionCommandNo: 60,
    });
    expect(result.state.charas[1]?.state.TEQUIP[TEQUIP_ID.Ｖ性交]).toBe(0);
    expect(result.state.master.state.TEQUIP[TEQUIP_ID.Ｖ性交]).toBe(1);
    expect(result.state.charas[1]?.state.TCVAR[TCVAR_ID.V挿入管理]).toBe(0);
    expect(readTouchPart(result.state.charas[1]!, TOUCH_PART.Ｖ)).toBe(TOUCH_PART.Ｐ);
    expect(readCurrentTouchPose(result.state.charas[1]!)).toBe(1);
    expect(activeHInsertionSite(result.state, 1)).toBe("v");
  });

  it("settles V history and removes insertion/clothing links on exit", () => {
    let state = makeState();
    enterHMode(state, 1);
    state = stripTop(state, 1, 0);
    state.charas[1]!.state.TALENT[TALENT_ID.処女] = 1;
    syncHInsertionState(state, 1, "v");

    expect(showUpperUnderwear(state.charas[1]!)).toBe("");
    expect(hasStainBit(state.charas[1]!, STAIN_PART.膣内, STAIN_BIT.破瓜之血)).toBe(true);
    finishTrainingSession(state, "exit-command");

    expect(state.training).toBeNull();
    expect(state.charas[1]!.state.TEQUIP[TEQUIP_ID.Ｖ性交]).toBeUndefined();
    expect(state.master.state.TEQUIP[TEQUIP_ID.Ｖ性交]).toBeUndefined();
    expect(state.charas[1]!.state.TCVAR[TCVAR_ID.V挿入管理]).toBe(-1);
    expect(state.charas[1]!.state.TCVAR[TCVAR_ID.破瓜]).toBe(0);
    expect(state.charas[1]!.state.TALENT[TALENT_ID.処女]).toBe(0);
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.処女喪失記念日]).toBe(1);
    expect(state.charas[1]!.state.TEQUIP[TEQUIP_ID.上半身裸露状態]).toBe(0);
    expect(state.charas[1]!.state.TEQUIP[TEQUIP_ID.上衣脱衣完毕]).toBe(1);
    expect(showUpperUnderwear(state.charas[1]!)).toBe("");
  });

  it("can clear only insertion links while an H session continues", () => {
    const state = makeState();
    enterHMode(state, 1);
    syncHInsertionState(state, 1, "a");
    state.charas[1]!.state.TEQUIP[TEQUIP_ID.上半身裸露状態] = 1;

    clearHInsertionState(state, 1);

    expect(activeHInsertionSite(state, 1)).toBeNull();
    expect(state.charas[1]!.state.TEQUIP[TEQUIP_ID.上半身裸露状態]).toBe(1);
    expect(isHMode(state, 1)).toBe(true);
  });
});
