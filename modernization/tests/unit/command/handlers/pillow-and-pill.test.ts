/**
 * P1-14 — focused tests for the two bespoke H commands the audit surfaced
 * as "implemented but no menu gate":
 *   - COMF51 避妊薬 (`pill51HandlerEntry` in h-toggles.ts) — new hModeMenuCheck
 *     surfaces it only while a pill (ITEM 49) is owned.
 *   - COMF23 ピロートーク (`comf23HandlerEntry` in foreplay-extra.ts) — new
 *     gate requires a tired pair in a bedroom, no equipment, not mid-kiss.
 */
import { describe, it, expect, vi } from "vitest";
import type { CommandContext } from "../../../../runtime/command/index.js";
import { CommandCatalog } from "../../../../runtime/command/catalog.js";
import { availableCommands } from "../../../../runtime/command/available.js";
import { resolveCommand } from "../../../../runtime/command/resolver.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import { BASE_ID, CFLAG_ID, FLAG_ID, TCVAR_ID } from "../../../../runtime/state/settlement.js";
import { emptyCharaSlotState } from "../../../../runtime/state/index.js";
import { enterHMode } from "../../../../runtime/command/h-mode.js";
import { pill51HandlerEntry } from "../../../../runtime/command/handlers/h-toggles.js";
import { comf23HandlerEntry } from "../../../../runtime/command/handlers/foreplay-extra.js";
import { addItem } from "../../../../runtime/state/items.js";
import { mockIssueCommandIntent } from "../../../../schemas/mock.js";
import * as worldClock from "../../../../runtime/world/clock.js";
import * as dayEnd from "../../../../runtime/state/day-end.js";

const zeroRng = { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]) => a[0]! };

function ctx(
  state: ReturnType<typeof buildEmptyGameState>,
  commandNo: number,
): CommandContext {
  return { state, actor: 0, target: 1, commandNo, rng: zeroRng, now: () => 0 };
}

function withTarget(state: ReturnType<typeof buildEmptyGameState>) {
  const slotState = emptyCharaSlotState();
  slotState.BASE[BASE_ID.体力] = 400;
  slotState.MAXBASE[BASE_ID.体力] = 1000;
  state.charas[1] = { charaNum: 1, callName: "灵梦", name: "灵梦", location: "", state: slotState };
  state.master.location = "神社:自室"; // roomProps private (私室)
  state.master.state.BASE[BASE_ID.体力] = 300;
  state.master.state.MAXBASE[BASE_ID.体力] = 1000;
  state.master.state.BASE[BASE_ID.気力] = 500;
  return state;
}

function hPillowTalkState() {
  const state = withTarget(buildEmptyGameState());
  state.charas[1]!.location = state.master.location;
  state.charas[1]!.state.BASE[BASE_ID.気力] = 100;
  state.charas[1]!.state.TCVAR[TCVAR_ID.会話不能] = 1;
  state.master.state.BASE[BASE_ID.気力] = 100;
  enterHMode(state, 1);
  return state;
}

describe("COMF51 避妊薬 — P1-14 menu gate", () => {
  it("hModeMenuCheck blocks without the pill, passes with it", () => {
    const noPill = withTarget(buildEmptyGameState());
    expect(pill51HandlerEntry.hModeMenuCheck!(ctx(noPill, 51)).ok).toBe(false);
    addItem(noPill, 49, 1);
    expect(pill51HandlerEntry.hModeMenuCheck!(ctx(noPill, 51)).ok).toBe(true);
  });

  it("consumes the pill and sets the target's 口服避孕薬 marker", () => {
    const state = withTarget(buildEmptyGameState());
    addItem(state, 49, 2);
    const result = pill51HandlerEntry.handler!(ctx(state, 51));
    expect(result.state.charas[1]!.state.TCVAR[TCVAR_ID.口服避孕薬]).toBe(1);
    expect(result.state.items?.[49]).toBe(1);
  });

  it("refuses without consuming when already dosed", () => {
    const state = withTarget(buildEmptyGameState());
    addItem(state, 49, 2);
    state.charas[1]!.state.TCVAR[TCVAR_ID.口服避孕薬] = 1;
    const result = pill51HandlerEntry.handler!(ctx(state, 51));
    expect(result.outcome).toBe("noop");
    expect(result.state.items?.[49]).toBe(2);
  });
});

describe("COMF23 ピロートーク — P1-14 menu gate", () => {
  it("settles the normal talk (SOURCE + TCVAR:301 + recovery)", () => {
    const state = withTarget(buildEmptyGameState());
    state.charas[1]!.state.ABL[10] = 3; // 従順
    state.charas[1]!.state.ABL[16] = 2; // 施虐属性
    state.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 800;
    const before = state.charas[1]!.state.BASE[BASE_ID.体力] ?? 0;
    const result = comf23HandlerEntry.handler!(ctx(state, 23));
    expect(result.outcome).toBe("ok");
    expect(result.state.charas[1]!.state.TCVAR[TCVAR_ID.会話累計] ?? 0).toBeGreaterThan(0);
    expect((result.state.charas[1]!.state.BASE[BASE_ID.体力] ?? 0)).toBe(before + 50);
  });

  it("takes the awkward branch when 会話不能 is set", () => {
    const state = withTarget(buildEmptyGameState());
    state.charas[1]!.state.TCVAR[TCVAR_ID.会話不能] = 1;
    const result = comf23HandlerEntry.handler!(ctx(state, 23));
    expect(result.outcome).toBe("ok");
    expect(result.state.time.tickValue).toBe(state.time.tickValue + 10);
    expect(result.state.master.state.BASE[BASE_ID.気力]!).toBeLessThan(state.master.state.BASE[BASE_ID.気力]!);
  });

  it("hModeMenuCheck blocks when both are fully rested", () => {
    const state = withTarget(buildEmptyGameState());
    state.master.state.BASE[BASE_ID.体力] = 900;
    state.charas[1]!.state.BASE[BASE_ID.体力] = 900;
    expect(comf23HandlerEntry.hModeMenuCheck!(ctx(state, 23)).ok).toBe(false);
  });

  it("hModeMenuCheck blocks outside a private room", () => {
    const state = withTarget(buildEmptyGameState());
    state.master.location = "神社:境内"; // not private
    expect(comf23HandlerEntry.hModeMenuCheck!(ctx(state, 23)).ok).toBe(false);
  });

  it.each([
    { owner: "master" as const },
    { owner: "target" as const },
  ])("hides and rejects the refusal branch when $owner 気力 is below 100", ({ owner }) => {
    const state = hPillowTalkState();
    const slot = owner === "master" ? state.master : state.charas[1]!;
    slot.state.BASE[BASE_ID.気力] = 99;
    const beforeMaster = { ...state.master.state.BASE };
    const beforeTarget = { ...state.charas[1]!.state.BASE };
    const catalog = new CommandCatalog();
    catalog.register(comf23HandlerEntry);

    expect(availableCommands(catalog, state, 1).find((entry) => entry.commandNo === 23)?.usable)
      .toBe(false);
    const result = resolveCommand(
      mockIssueCommandIntent(0, 23, undefined, 1),
      state,
      { catalog, now: () => 0 },
    );
    expect(result.outcome).toBe("blocked");
    expect(result.state.master.state.BASE).toEqual(beforeMaster);
    expect(result.state.charas[1]!.state.BASE).toEqual(beforeTarget);
    expect(result.state.time.tickValue).toBe(state.time.tickValue);
  });

  it("allows the refusal branch at exact 気力 cost and charges once", () => {
    const state = hPillowTalkState();
    const catalog = new CommandCatalog();
    catalog.register(comf23HandlerEntry);
    expect(availableCommands(catalog, state, 1).find((entry) => entry.commandNo === 23)?.usable)
      .toBe(true);

    const result = resolveCommand(
      mockIssueCommandIntent(0, 23, undefined, 1),
      state,
      { catalog, now: () => 0 },
    );
    expect(result.outcome).toBe("ok");
    expect(result.state.master.state.BASE[BASE_ID.気力]).toBe(0);
    expect(result.state.charas[1]!.state.BASE[BASE_ID.気力]).toBe(0);
    expect(result.state.time.tickValue).toBe(state.time.tickValue + 10);
  });

  it("gates an unacted time-stop target and leaves resources and time unchanged", () => {
    const state = hPillowTalkState();
    state.flagStore[FLAG_ID.時間停止] = 1;
    state.charas[1]!.state.CFLAG[CFLAG_ID.時間停止行動] = 0;
    const beforeMaster = { ...state.master.state.BASE };
    const beforeTarget = { ...state.charas[1]!.state.BASE };
    const catalog = new CommandCatalog();
    catalog.register(comf23HandlerEntry);

    expect(comf23HandlerEntry.hModeMenuCheck!(ctx(state, 23)).ok).toBe(false);
    const result = resolveCommand(
      mockIssueCommandIntent(0, 23, undefined, 1),
      state,
      { catalog, now: () => 0 },
    );

    expect(result.outcome).toBe("blocked");
    expect(result.state.time.tickValue).toBe(state.time.tickValue);
    expect(result.state.master.state.BASE).toEqual(beforeMaster);
    expect(result.state.charas[1]!.state.BASE).toEqual(beforeTarget);
  });

  it("commits COMF23's explicit duration and SOURCE time in one cross-day clock advance", () => {
    const state = hPillowTalkState();
    state.charas[1]!.state.TCVAR = {};
    state.time.tickValue = 1410;
    state.time.dayIndex = 0;
    state.time.hourOfDay = 23;
    const catalog = new CommandCatalog();
    catalog.register(comf23HandlerEntry);
    const advanceSpy = vi.spyOn(worldClock, "advanceClock");
    const dayEndSpy = vi.spyOn(dayEnd, "runDayEnd");

    let result;
    try {
      result = resolveCommand(
        mockIssueCommandIntent(0, 23, undefined, 1),
        state,
        { catalog, now: () => 0 },
      );
      expect(advanceSpy).toHaveBeenCalledTimes(1);
      expect(dayEndSpy).toHaveBeenCalledTimes(1);
    } finally {
      advanceSpy.mockRestore();
      dayEndSpy.mockRestore();
    }

    expect(result!.outcome).toBe("ok");
    expect(result!.state.time).toMatchObject({ tickValue: 1445, dayIndex: 1 });
  });

  it("allows a time-stop target who acted and keeps that branch at zero world time", () => {
    const state = hPillowTalkState();
    state.flagStore[FLAG_ID.時間停止] = 1;
    state.charas[1]!.state.CFLAG[CFLAG_ID.時間停止行動] = 1;
    const catalog = new CommandCatalog();
    catalog.register(comf23HandlerEntry);

    expect(comf23HandlerEntry.hModeMenuCheck!(ctx(state, 23)).ok).toBe(true);
    const result = resolveCommand(
      mockIssueCommandIntent(0, 23, undefined, 1),
      state,
      { catalog, now: () => 0 },
    );

    expect(result.outcome).toBe("ok");
    expect(result.state.time.tickValue).toBe(state.time.tickValue);
  });
});
