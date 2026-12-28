/**
 * Phase 8 (Slice 6) — availableCommands tests.
 *
 * Pins the runtime command-menu query (the modern `@COM_ABLE` enumeration):
 *   - enumerates the registered catalog (real commands only, no synthetic nav)
 *   - reports usable=true for commands whose execCheck passes / has no gate
 *   - reports usable=false + reason for blocked commands
 *   - a target-gated command flips on target presence
 *   - an execCheck that throws is reported blocked, not crashing the menu
 */

import { describe, it, expect } from "vitest";
import { CommandCatalog } from "../../../runtime/command/catalog.js";
import {
  availableCommands,
  usableCommandNos,
  SYNTHETIC_FLOOR,
} from "../../../runtime/command/available.js";
import { registerDailyHandlers } from "../../../runtime/command/handlers/index.js";
import type { HandlerEntry } from "../../../runtime/command/types.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { ABL_ID, BASE_ID, CFLAG_ID, TALENT_ID } from "../../../runtime/state/settlement.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { enterHMode, requiresHMode } from "../../../runtime/command/h-mode.js";
import { prepareHInteraction } from "../../../runtime/command/h-interaction.js";
import { prepareHInsertionBeforeSettlement } from "../../../runtime/command/training-session.js";
import { setTflag, TFLAG_ID } from "../../../runtime/state/tflag.js";
import { swapRoles24HandlerEntry } from "../../../runtime/command/handlers/h-toggles.js";
import { RINNOSUKE_HOME, RINNOSUKE_ROLE } from "../../../runtime/world/dynamic-characters.js";
import {
  COMMISSION_DEFS,
  COMMISSION_PROGRESS,
  acceptCommission,
  setNewCommission,
} from "../../../runtime/state/commission.js";

const zeroRng = { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]) => a[0]! };

const COMPLETE_GATE = { gateStatus: "complete" as const };

function withTarget(charaNum = 1) {
  const s = buildEmptyGameState();
  s.master.location = "神社";
  s.charas[charaNum] = {
    charaNum,
    location: "神社",
    state: emptyCharaSlotState(),
  };
  return s;
}

function provideHCommandResources(state: ReturnType<typeof buildEmptyGameState>) {
  state.master.state.BASE[BASE_ID.体力] = 10_000;
  state.master.state.BASE[BASE_ID.気力] = 10_000;
  for (const chara of Object.values(state.charas)) {
    if (!chara) continue;
    chara.state.BASE[BASE_ID.体力] = 10_000;
    chara.state.BASE[BASE_ID.気力] = 10_000;
  }
}

describe("availableCommands — synthetic helpers (no real-tree dependency)", () => {
  it("allows conversation but blocks buying a gift for the authored Rinnosuke shopkeeper in Kourindou", () => {
    const cat = new CommandCatalog();
    for (const commandNo of [300, 626, 301]) {
      cat.register({
        commandNo,
        ...COMPLETE_GATE,
        handler: (ctx) => ({ state: ctx.state as ReturnType<typeof buildEmptyGameState>, events: [], outcome: "ok" }),
      });
    }
    const state = withTarget(83);
    state.master.location = RINNOSUKE_HOME;
    state.charas[83]!.location = RINNOSUKE_HOME;
    state.dynamicCharacters = {
      83: {
        origin: "authored",
        role: RINNOSUKE_ROLE,
      } as NonNullable<typeof state.dynamicCharacters>[number],
    };
    const availability = availableCommands(cat, state, 83);
    expect(availability.find((entry) => entry.commandNo === 300)?.usable).toBe(true);
    expect(availability.find((entry) => entry.commandNo === 626)).toMatchObject({
      usable: false,
      reason: { message: expect.any(String) },
    });
    expect(availability.find((entry) => entry.commandNo === 301)).toMatchObject({
      usable: false,
      reason: { message: "霖之助在香霖堂时只开放会话。" },
    });

    delete state.dynamicCharacters;
    expect(availableCommands(cat, state, 83).find((entry) => entry.commandNo === 301)?.usable).toBe(true);
  });

  it("usable=true for a command with no execCheck", () => {
    const cat = new CommandCatalog();
    cat.register({
      commandNo: 9001,
      ...COMPLETE_GATE,
      handler: () => ({ state: buildEmptyGameState(), events: [], outcome: "noop" }),
    } as HandlerEntry);
    const av = availableCommands(cat, buildEmptyGameState(), 1);
    expect(av).toEqual([{
      commandNo: 9001,
      gateStatus: "complete",
      gateDiagnostics: [],
      usable: true,
    }]);
  });

  it("respects execCheck pass/block + carries the reason", () => {
    const cat = new CommandCatalog();
    cat.register({
      commandNo: 8000,
      ...COMPLETE_GATE,
      execCheck: () => ({ ok: false, reason: { kind: "precondition", message: "需要条件" } }),
      handler: () => ({ state: buildEmptyGameState(), events: [], outcome: "blocked" }),
    } as HandlerEntry);
    cat.register({
      commandNo: 8001,
      ...COMPLETE_GATE,
      execCheck: () => ({ ok: true }),
      handler: () => ({ state: buildEmptyGameState(), events: [], outcome: "ok" }),
    } as HandlerEntry);
    const av = availableCommands(cat, buildEmptyGameState(), 1);
    const m = new Map(av.map((a) => [a.commandNo, a]));
    expect(m.get(8000)!.usable).toBe(false);
    expect(m.get(8000)!.reason?.message).toBe("需要条件");
    expect(m.get(8001)!.usable).toBe(true);
  });

  it("excludes synthetic nav ids (>= SYNTHETIC_FLOOR)", () => {
    const cat = new CommandCatalog();
    cat.register({
      commandNo: SYNTHETIC_FLOOR + 5,
      ...COMPLETE_GATE,
      handler: () => ({ state: buildEmptyGameState(), events: [], outcome: "noop" }),
    } as HandlerEntry);
    cat.register({
      commandNo: 300,
      ...COMPLETE_GATE,
      handler: () => ({ state: buildEmptyGameState(), events: [], outcome: "ok" }),
    } as HandlerEntry);
    const nos = availableCommands(cat, buildEmptyGameState(), 1).map((a) => a.commandNo);
    expect(nos).toContain(300);
    expect(nos).not.toContain(SYNTHETIC_FLOOR + 5);
  });

  it("an execCheck that throws is reported blocked, not crashing", () => {
    const cat = new CommandCatalog();
    cat.register({
      commandNo: 8002,
      ...COMPLETE_GATE,
      execCheck: () => { throw new Error("boom"); },
      handler: () => ({ state: buildEmptyGameState(), events: [], outcome: "blocked" }),
    } as HandlerEntry);
    const av = availableCommands(cat, buildEmptyGameState(), 1);
    expect(av[0]!.usable).toBe(false);
    expect(av[0]!.reason?.message).toBe("execCheck error");
  });

  it("uses runtime checks for incomplete gates and hides only ungated entries", () => {
    const cat = new CommandCatalog();
    cat.register({
      commandNo: 8003,
      gateStatus: "unsupported",
      gateDiagnostics: ["TEQUIP:0 & 4"],
      execCheck: () => ({ ok: true }),
      handler: () => ({ state: buildEmptyGameState(), events: [], outcome: "ok" }),
    } as HandlerEntry);
    cat.register({
      commandNo: 9002,
      handler: () => ({ state: buildEmptyGameState(), events: [], outcome: "ok" }),
    } as HandlerEntry);

    const byNo = new Map(
      availableCommands(cat, buildEmptyGameState(), 1).map((entry) => [
        entry.commandNo,
        entry,
      ]),
    );
    expect(byNo.get(8003)).toMatchObject({
      gateStatus: "unsupported",
      gateDiagnostics: ["TEQUIP:0 & 4"],
      usable: true,
    });
    expect(byNo.get(8003)?.hidden).toBeUndefined();
    expect(byNo.get(9002)).toMatchObject({
      gateStatus: "missing",
      usable: false,
      hidden: true,
    });
  });

  it("diagnostic mode probes incomplete gates and retains diagnostics", () => {
    const cat = new CommandCatalog();
    cat.register({
      commandNo: 8004,
      gateStatus: "unsupported",
      gateDiagnostics: ["ITEM:20 == 0"],
      execCheck: () => ({ ok: true }),
      handler: () => ({ state: buildEmptyGameState(), events: [], outcome: "ok" }),
    } as HandlerEntry);

    const [entry] = availableCommands(
      cat,
      buildEmptyGameState(),
      1,
      () => 0,
      "diagnostic",
    );
    expect(entry).toMatchObject({
      gateStatus: "unsupported",
      gateDiagnostics: ["ITEM:20 == 0"],
      usable: true,
    });
    expect(entry?.hidden).toBeUndefined();
  });
});

describe("availableCommands — live catalog (the real menu)", () => {
  it("keeps excluded DLC command 498 out of the playable catalog", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(498)).toBe(false);
    expect(availableCommands(cat, withTarget(), 1).some((entry) => entry.commandNo === 498)).toBe(false);
  });

  it("keeps reverse/service 88 and 90-95 out of Act_COM until training starts", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const state = withTarget();
    const intimate = [88, 90, 91, 92, 93, 94];

    const everyday = new Map(
      availableCommands(cat, state, 1).map((entry) => [entry.commandNo, entry]),
    );
    expect(everyday.has(95)).toBe(false);
    for (const commandNo of intimate) {
      expect(everyday.get(commandNo)).toMatchObject({
        usable: false,
        reason: { message: "该指令只能在调教状态中使用。" },
      });
    }

    enterHMode(state, 1);
    const training = new Map(
      availableCommands(cat, state, 1).map((entry) => [entry.commandNo, entry]),
    );
    expect(training.get(90)?.reason?.message).not.toBe("该指令只能在调教状态中使用。");
  });

  it("uses complete extracted gates and fails unmodelled H state gates closed", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const state = withTarget();
    provideHCommandResources(state);
    state.master.state.BASE[BASE_ID.気力] = 2000;
    enterHMode(state, 1);

    const usable = availableCommands(cat, state, 1)
      .filter((entry) => entry.usable)
      .map((entry) => entry.commandNo)
      .filter((commandNo) => requiresHMode(commandNo) || commandNo === 490 || commandNo === 999)
      .sort((a, b) => a - b);
    // P1-14: 10 吸吮乳头 / 188 淋浴 now carry modeled hModeMenuCheck that pass
    // in the empty state (no equipment/gender/item constraints), so they
    // surface in the H menu alongside the baseline + complete-gate commands.
    // 24 攻守交替 (逆推 entry) and 850 抜け出す (H-only exit) are usable too.
    expect(usable).toEqual([0, 1, 6, 7, 9, 10, 11, 12, 15, 20, 21, 22, 24, 90, 127, 490, 826, 850, 999]);
    expect(availableCommands(cat, state, 1).find((entry) => entry.commandNo === 999))
      .toMatchObject({ usable: true, labelOverride: "结束幽会" });

    // P1-14: 60 正常位 now has a modeled gate — in this state the target's
    // 性別 is 0 (not female), so it is blocked by the faithful gender
    // requirement instead of the generic fail-closed reason.
    expect(availableCommands(cat, state, 1).find((entry) => entry.commandNo === 60)).toMatchObject({
      usable: false,
      reason: { message: "对方的身体条件不符。" },
    });
  });

  it("P1-14: a position becomes usable when the master is a phallic male with 勃起", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const state = withTarget();
    provideHCommandResources(state);
    state.master.state.BASE[BASE_ID.気力] = 2000;
    state.master.state.BASE[BASE_ID.勃起] = 1500;
    state.master.state.TALENT[TALENT_ID.性別] = 2; // 男
    state.charas[1]!.state.TALENT[TALENT_ID.性別] = 1; // 女
    enterHMode(state, 1);

    const av = new Map(
      availableCommands(cat, state, 1).map((entry) => [entry.commandNo, entry]),
    );
    expect(av.get(60)).toMatchObject({ usable: true });
    expect(av.get(61)).toMatchObject({ usable: true });
  });

  it("shows 72/73 only after a V position has established insertion state", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const state = withTarget();
    provideHCommandResources(state);
    state.master.state.BASE[BASE_ID.勃起] = 1500;
    state.master.state.TALENT[TALENT_ID.性別] = 2;
    state.charas[1]!.state.TALENT[TALENT_ID.性別] = 1;
    enterHMode(state, 1);

    const before = new Map(availableCommands(cat, state, 1).map((entry) => [entry.commandNo, entry]));
    expect(before.get(72)).toMatchObject({ usable: false });
    expect(before.get(73)).toMatchObject({ usable: false });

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
      vInserted: true,
      aInserted: false,
      currentPositionCommandNo: 60,
    };
    prepareHInsertionBeforeSettlement(state, 1, 0, 60);
    const inserted = new Map(availableCommands(cat, state, 1).map((entry) => [entry.commandNo, entry]));
    expect(inserted.get(72)).toMatchObject({ usable: true });
    expect(inserted.get(73)).toMatchObject({ usable: true });
  });

  it("P1-14: a toy is usable when its item is held, hidden otherwise", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const state = withTarget();
    provideHCommandResources(state);
    state.master.state.BASE[BASE_ID.気力] = 2000;
    enterHMode(state, 1);

    const without = new Map(
      availableCommands(cat, state, 1).map((entry) => [entry.commandNo, entry]),
    );
    expect(without.get(40)).toMatchObject({ usable: false });

    state.items = { 0: 1 }; // 跳蛋 (ITEM 0)
    const withItem = new Map(
      availableCommands(cat, state, 1).map((entry) => [entry.commandNo, entry]),
    );
    expect(withItem.get(40)).toMatchObject({ usable: true });
  });

  it("P1-14 逆推: 317/318 require their matching existing insertion", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const state = withTarget();
    state.master.state.BASE[BASE_ID.気力] = 2000;
    state.master.state.BASE[BASE_ID.体力] = 2000;
    enterHMode(state, 1); // 350/356 → 诶嘿嘿=1 both.

    // In normal H (诶嘿嘿=1), the 逆推 ENTRY is available (24 攻守交替)…
    const inH = new Map(
      availableCommands(cat, state, 1).map((entry) => [entry.commandNo, entry]),
    );
    expect(inH.get(24)).toMatchObject({ usable: true });
    // …but the partner-led acts are gated on 诶嘿嘿==2.
    expect(inH.get(317)).toMatchObject({ usable: false });

    // Player uses 24 攻守交替 → 诶嘿嘿=2 on master + the co-located target.
    const swapped = swapRoles24HandlerEntry.handler!({
      state,
      actor: 0,
      target: 1,
      commandNo: 24,
      rng: zeroRng,
      now: () => 0,
    });
    expect(swapped.state.master.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(2);
    expect(swapped.state.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(2);

    // 逆推 enables the mode-specific acts, but thrust needs its channel link.
    const inReverse = new Map(
      availableCommands(cat, swapped.state, 1).map((entry) => [entry.commandNo, entry]),
    );
    expect(inReverse.get(317)).toMatchObject({ usable: false });
    expect(inReverse.get(318)).toMatchObject({ usable: false });
    for (const n of [360, 361, 850]) {
      expect(inReverse.get(n)).toMatchObject({ usable: true });
    }

    prepareHInteraction(swapped.state, 0, 1, 60);
    const vInsertion = new Map(
      availableCommands(cat, swapped.state, 1).map((entry) => [entry.commandNo, entry]),
    );
    expect(vInsertion.get(317)).toMatchObject({ usable: true });
    expect(vInsertion.get(318)).toMatchObject({ usable: false });

    prepareHInteraction(swapped.state, 0, 1, 62);
    const aInsertion = new Map(
      availableCommands(cat, swapped.state, 1).map((entry) => [entry.commandNo, entry]),
    );
    expect(aInsertion.get(317)).toMatchObject({ usable: false });
    expect(aInsertion.get(318)).toMatchObject({ usable: true });
  });

  it("makes 89/96/126 reachable when their upstream state gates pass", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const state = withTarget();
    provideHCommandResources(state);
    state.master.state.TALENT[TALENT_ID.性別] = 1;
    state.charas[1]!.state.TALENT[TALENT_ID.性別] = 3;
    state.charas[1]!.state.ABL[ABL_ID.精液中毒] = 3;
    state.charas[1]!.state.ABL[ABL_ID.百合属性] = 3;
    setTflag(state, TFLAG_ID.套套内, 240);
    enterHMode(state, 1);

    const training = new Map(
      availableCommands(cat, state, 1).map((entry) => [entry.commandNo, entry]),
    );
    for (const commandNo of [89, 96, 126]) {
      expect(training.get(commandNo)).toMatchObject({ usable: true });
    }
  });

  it("enumerates real registered commands, none synthetic", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const av = availableCommands(cat, withTarget(), 1);
    expect(av.length).toBeGreaterThan(150); // ~185 real commands registered.
    expect(av.every((a) => a.commandNo < SYNTHETIC_FLOOR)).toBe(true);
  });

  it("a target-gated H command (144 放尿) is blocked with no target / conditions", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    // No target present + おもらし有効 off → COMF144 blocks faithfully.
    const noTarget = buildEmptyGameState();
    const av = availableCommands(cat, noTarget, 1);
    const c144 = av.find((a) => a.commandNo === 144);
    expect(c144).toBeDefined();
    expect(c144!.usable).toBe(false);
  });

  it("usableCommandNos returns a subset of all registered", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const all = availableCommands(cat, withTarget(), 1);
    const usable = usableCommandNos(cat, withTarget(), 1);
    expect(usable.length).toBeLessThanOrEqual(all.length);
    expect(usable.length).toBeGreaterThan(0);
  });

  it("never exposes an incomplete gate without a runtime check in normal mode", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const availability = availableCommands(cat, withTarget(), 1);
    expect(
      availability
        .filter((entry) => entry.usable && entry.gateStatus !== "complete")
        .every((entry) => Boolean(cat.get(entry.commandNo)?.execCheck)),
    ).toBe(true);
    expect(
      availability
        .filter(
          (entry) =>
            entry.gateStatus !== "complete" &&
            !cat.get(entry.commandNo)?.execCheck,
        )
        .every((entry) => entry.hidden === true && entry.usable === false),
    ).toBe(true);
  });

  it("restores implemented daily commands whose audit is incomplete", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);

    const livingRoom = buildEmptyGameState();
    livingRoom.master.location = "神社:居間";
    expect(
      availableCommands(cat, livingRoom, 0).find(
        (entry) => entry.commandNo === 495,
      ),
    ).toMatchObject({
      gateStatus: "unsupported",
      usable: true,
    });

    const yard = withTarget();
    yard.master.location = "神社:境内";
    yard.charas[1]!.location = "神社:境内";
    expect(
      availableCommands(cat, yard, 1).find(
        (entry) => entry.commandNo === 411,
      ),
    ).toMatchObject({
      gateStatus: "unsupported",
      usable: true,
    });
  });

  it("diagnostic mode exposes generated unsupported-gate details", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const state = withTarget();
    state.master.state.BASE[BASE_ID.気力] = 100;
    const c300 = availableCommands(
      cat,
      state,
      1,
      () => 0,
      "diagnostic",
    ).find((entry) => entry.commandNo === 300);
    expect(c300).toMatchObject({
      gateStatus: "complete",
      usable: true,
    });
    expect(c300?.gateDiagnostics).toEqual([]);
  });

  it("blocks 会話/300 for a sleeping target so sleep commands do not appear beside ordinary talk", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const s = withTarget();
    s.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    const av = availableCommands(cat, s, 1);
    const c300 = av.find((a) => a.commandNo === 300);
    expect(c300).toBeDefined();
    expect(c300!.usable).toBe(false);
    expect(c300).toMatchObject({
      gateStatus: "complete",
    });
    expect(c300?.hidden).toBeUndefined();
  });

  it("exposes 367 with its authored action label when a person-delivery target is focused", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const state = withTarget(2);
    state.charas[1] = {
      charaNum: 1,
      location: state.master.location,
      state: emptyCharaSlotState(),
    };
    state.charas[1]!.state.CFLAG[CFLAG_ID.信頼度] = 30;
    const def = COMMISSION_DEFS.find((entry) => entry.kind === "common" && entry.localId === 8)!;
    setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered);
    expect(acceptCommission(state, 1)).not.toBeNull();

    const action = availableCommands(cat, state, 2).find((entry) => entry.commandNo === 367);
    expect(action).toMatchObject({ usable: true, labelOverride: "送出信件" });
  });

  it("keeps 490 available when a focused NPC can receive a held consumable", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const state = withTarget(1);
    state.items = { 501: 1 };

    const action = availableCommands(cat, state, 1).find((entry) => entry.commandNo === 490);
    expect(action).toMatchObject({ usable: true });
  });
});
