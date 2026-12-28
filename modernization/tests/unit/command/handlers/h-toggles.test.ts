/**
 * Phase 7 (Wave 4d) — `h-toggles` handlers (COMF50 ゴム装着 / 51 避妊薬 /
 * 24 攻守交替). Three bespoke H-mode toggle/utility commands with no SOURCE
 * settlement — they flip TEQUIP/TCVAR/CFLAG, consume items, and re-route the
 * H scene's initiative.
 *
 * Pins (ERB-verified):
 *   COMF50: condom toggle. Not worn + ITEM>0 → consume 1 + TEQUIP[35]=1
 *     (master, per-chara equipment namespace — see state/tequip.ts),
 *     RETURN 0 (noop). Worn → TEQUIP[35]=0, RETURN 0. No ITEM → noop.
 *   COMF51: pill. TCVAR[109]==0 + ITEM>0 → consume 1 + TCVAR[109]=1,
 *     RETURN 0. Already taken → noop. No ITEM → noop.
 *   COMF24: 攻守交替. Master 诶嘿嘿=2; every co-located chara already in
 *     诶嘿嘿 (skip those at 0) flips to 2; TIME+=5; RETURN 1 (ok).
 *
 * Uses the direct-entry pattern from oshitaoshi.test.ts.
 */

import { describe, it, expect } from "vitest";
import { type CommandContext } from "../../../../runtime/command/types.js";
import { availableCommands } from "../../../../runtime/command/available.js";
import {
  condom50HandlerEntry,
  pill51HandlerEntry,
  swapRoles24HandlerEntry,
  teasing826HandlerEntry,
} from "../../../../runtime/command/handlers/h-toggles.js";
import { CommandCatalog } from "../../../../runtime/command/catalog.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import {
  CFLAG_ID,
  EX_ID,
  FLAG_ID,
  TALENT_ID,
  TCVAR_ID,
  TEQUIP_ID,
} from "../../../../runtime/state/settlement.js";
import {
  addItem,
  itemCount,
} from "../../../../runtime/state/items.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import { enterHMode } from "../../../../runtime/command/h-mode.js";

const rng = { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! };

const EQUIP_CONDOM = 35;
const ITEM_CONDOM = 45;
const ITEM_PILL = 49;
const TCVAR_PILL = 109;

function ctx(state: ReturnType<typeof buildEmptyGameState>, commandNo: number, target = 1): CommandContext {
  return { state, actor: 0, target, commandNo, rng, now: () => 0 };
}

describe("command/handlers/h-toggles registration", () => {
  it("registerDailyHandlers registers 50 / 51 / 24", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(50)).toBe(true);
    expect(cat.has(51)).toBe(true);
    expect(cat.has(24)).toBe(true);
    expect(cat.has(826)).toBe(true);
  });
});

describe("COMF826 挑逗 toggle", () => {
  it("starts and ends teasing without advancing time", () => {
    const state = buildEmptyGameState();
    state.charas[1] = {
      charaNum: 1,
      location: "神社",
      state: emptyCharaSlotState(),
    };
    state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;

    expect(teasing826HandlerEntry.execCheck!(ctx(state, 826)).ok).toBe(true);
    const started = teasing826HandlerEntry.handler(ctx(state, 826));
    expect(started.outcome).toBe("noop");
    expect(started.state.charas[1]!.state.TEQUIP[TEQUIP_ID.挑逗モード]).toBe(1);
    expect(started.state.time.tickValue).toBe(0);
    expect(state.charas[1]!.state.TEQUIP[TEQUIP_ID.挑逗モード] ?? 0).toBe(0);

    const ended = teasing826HandlerEntry.handler(ctx(started.state, 826));
    expect(ended.state.charas[1]!.state.TEQUIP[TEQUIP_ID.挑逗モード]).toBe(0);
    expect(ended.state.time.tickValue).toBe(0);
  });

  it("does not start while the master is already armed or the target is edging", () => {
    const armed = buildEmptyGameState();
    armed.charas[1] = {
      charaNum: 1,
      location: "神社",
      state: emptyCharaSlotState(),
    };
    armed.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    armed.master.state.TCVAR[TCVAR_ID.要去了] = 1;
    const noRoom = teasing826HandlerEntry.handler(ctx(armed, 826));
    expect(noRoom.state.charas[1]!.state.TEQUIP[TEQUIP_ID.挑逗モード] ?? 0).toBe(0);

    const edging = buildEmptyGameState();
    edging.charas[1] = {
      charaNum: 1,
      location: "神社",
      state: { ...emptyCharaSlotState(), EX: { [EX_ID.Ｃ寸止め]: 1 } },
    };
    edging.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    const during = teasing826HandlerEntry.handler(ctx(edging, 826));
    expect(during.state.charas[1]!.state.TEQUIP[TEQUIP_ID.挑逗モード] ?? 0).toBe(0);
  });

  it("fails closed outside training unless time-stop is active", () => {
    const state = buildEmptyGameState();
    state.charas[1] = {
      charaNum: 1,
      location: "神社",
      state: emptyCharaSlotState(),
    };
    expect(teasing826HandlerEntry.execCheck!(ctx(state, 826)).ok).toBe(false);
    state.flagStore[FLAG_ID.時間停止] = 1;
    expect(teasing826HandlerEntry.execCheck!(ctx(state, 826)).ok).toBe(true);
  });
});

describe("COMF50 ゴム装着 (condom toggle)", () => {
  function seedGateTarget(state: ReturnType<typeof buildEmptyGameState>): void {
    state.master.state.TALENT[TALENT_ID.性別] = 2;
    state.charas[1] = {
      charaNum: 1,
      location: state.master.location,
      state: emptyCharaSlotState(),
    };
  }

  it("matches @COM_ABLE50 for the ordinary put-on path", () => {
    const state = buildEmptyGameState();
    seedGateTarget(state);

    expect(condom50HandlerEntry.execCheck!(ctx(state, 50)).ok).toBe(false);
    addItem(state, ITEM_CONDOM, 1);
    expect(condom50HandlerEntry.execCheck!(ctx(state, 50)).ok).toBe(true);

    state.master.state.TALENT[TALENT_ID.性別] = 1;
    expect(condom50HandlerEntry.hModeMenuCheck!(ctx(state, 50)).ok).toBe(false);
  });

  it("fails closed while the selected target has both forward V/A links", () => {
    const state = buildEmptyGameState();
    seedGateTarget(state);
    addItem(state, ITEM_CONDOM, 1);
    state.charas[1]!.state.TEQUIP[TEQUIP_ID.Ｖ性交] = 0;
    state.charas[1]!.state.TEQUIP[TEQUIP_ID.Ａ性交] = 0;

    expect(condom50HandlerEntry.execCheck!(ctx(state, 50))).toMatchObject({ ok: false });
  });

  it("always allows removal, even without stock or a penis", () => {
    const state = buildEmptyGameState();
    seedGateTarget(state);
    state.master.state.TALENT[TALENT_ID.性別] = 1;
    state.master.state.TEQUIP[TEQUIP_ID.避孕套] = 1;

    expect(condom50HandlerEntry.execCheck!(ctx(state, 50))).toEqual({ ok: true });
    expect(condom50HandlerEntry.hModeMenuCheck!(ctx(state, 50))).toEqual({ ok: true });
  });

  it("uses the same gate when the real H command menu is built", () => {
    const state = buildEmptyGameState();
    seedGateTarget(state);
    enterHMode(state, 1);
    addItem(state, ITEM_CONDOM, 1);
    const catalogue = new CommandCatalog();
    registerDailyHandlers(catalogue);

    const available = new Map(
      availableCommands(catalogue, state, 1).map((entry) => [entry.commandNo, entry]),
    );
    expect(available.get(50)).toMatchObject({ usable: true });

    state.items = {};
    const unavailable = new Map(
      availableCommands(catalogue, state, 1).map((entry) => [entry.commandNo, entry]),
    );
    expect(unavailable.get(50)).toMatchObject({
      usable: false,
      reason: { message: "没有避孕套了。" },
    });
  });

  it("puts condom on: consumes 1 ITEM + sets TEQUIP[35]=1, RETURN 0 noop", () => {
    const state = buildEmptyGameState();
    addItem(state, ITEM_CONDOM, 3);
    const result = condom50HandlerEntry.handler(ctx(state, 50));
    expect(result.outcome).toBe("noop"); // RETURN 0
    expect(result.state.master.state.TEQUIP[EQUIP_CONDOM]).toBe(1);
    expect(itemCount(result.state, ITEM_CONDOM)).toBe(2);
    // input not mutated
    expect(itemCount(state, ITEM_CONDOM)).toBe(3);
    expect(state.master.state.TEQUIP[EQUIP_CONDOM] ?? 0).toBe(0);
  });

  it("takes condom off: clears TEQUIP[35], RETURN 0 noop", () => {
    const state = buildEmptyGameState();
    state.master.state.TEQUIP[EQUIP_CONDOM] = 1;
    addItem(state, ITEM_CONDOM, 3);
    const result = condom50HandlerEntry.handler(ctx(state, 50));
    expect(result.outcome).toBe("noop");
    expect(result.state.master.state.TEQUIP[EQUIP_CONDOM]).toBe(0);
    // no consumption on take-off
    expect(itemCount(result.state, ITEM_CONDOM)).toBe(3);
  });

  it("no condom in stock → noop, flag unchanged", () => {
    const state = buildEmptyGameState();
    const result = condom50HandlerEntry.handler(ctx(state, 50));
    expect(result.outcome).toBe("noop");
    expect(result.state.master.state.TEQUIP[EQUIP_CONDOM] ?? 0).toBe(0);
  });
});

describe("COMF51 避妊薬 (oral pill)", () => {
  it("gives pill: consumes 1 ITEM + sets target TCVAR[109]=1, RETURN 0 noop", () => {
    const state = buildEmptyGameState();
    state.charas[1] = {
      charaNum: 1,
      location: "神社",
      state: emptyCharaSlotState(),
    };
    addItem(state, ITEM_PILL, 2);
    const result = pill51HandlerEntry.handler(ctx(state, 51));
    expect(result.outcome).toBe("noop");
    expect(result.state.charas[1]!.state.TCVAR[TCVAR_PILL]).toBe(1);
    expect(itemCount(result.state, ITEM_PILL)).toBe(1);
    // input not mutated
    expect(state.charas[1]!.state.TCVAR[TCVAR_PILL] ?? 0).toBe(0);
  });

  it("already taken (TCVAR[109]!=0) → noop, no consumption", () => {
    const state = buildEmptyGameState();
    state.charas[1] = {
      charaNum: 1,
      location: "神社",
      state: { ...emptyCharaSlotState(), TCVAR: { [TCVAR_PILL]: 1 } },
    };
    addItem(state, ITEM_PILL, 2);
    const result = pill51HandlerEntry.handler(ctx(state, 51));
    expect(result.outcome).toBe("noop");
    expect(itemCount(result.state, ITEM_PILL)).toBe(2); // not consumed
  });

  it("no pill in stock → noop, TCVAR unchanged", () => {
    const state = buildEmptyGameState();
    state.charas[1] = {
      charaNum: 1,
      location: "神社",
      state: emptyCharaSlotState(),
    };
    const result = pill51HandlerEntry.handler(ctx(state, 51));
    expect(result.outcome).toBe("noop");
    expect(result.state.charas[1]!.state.TCVAR[TCVAR_PILL] ?? 0).toBe(0);
  });
});

describe("COMF24 攻守交替 (hand over initiative)", () => {
  it("master 诶嘿嘿=2 + co-located 诶嘿嘿 chars flip to 2, skip those at 0, TIME+=5, RETURN 1 ok", () => {
    const state = buildEmptyGameState();
    state.master.location = "神社";
    state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    // chara 1: already in 诶嘿嘿 → should flip to 2.
    state.charas[1] = {
      charaNum: 1,
      location: "神社",
      state: { ...emptyCharaSlotState(), CFLAG: { [CFLAG_ID.诶嘿嘿]: 1 } },
    };
    // chara 2: bystander at 0 → should be skipped (not pulled in).
    state.charas[2] = {
      charaNum: 2,
      location: "神社",
      state: { ...emptyCharaSlotState(), CFLAG: { [CFLAG_ID.诶嘿嘿]: 0 } },
    };
    state.time.tickValue = 100;

    const result = swapRoles24HandlerEntry.handler(ctx(state, 24));
    expect(result.outcome).toBe("ok"); // RETURN 1
    expect(result.state.master.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(2);
    expect(result.state.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(2);
    // bystander at 0 unchanged
    expect(result.state.charas[2]!.state.CFLAG[CFLAG_ID.诶嘿嘿] ?? 0).toBe(0);
    // TIME += 5
    expect(result.state.time.tickValue).toBe(105);
    // input not mutated
    expect(state.master.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(1);
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(1);
  });

  it("no co-located partner in 诶嘿嘿 → master still flips to 2, TIME+=5", () => {
    const state = buildEmptyGameState();
    state.master.location = "神社";
    state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    state.time.tickValue = 0;
    const result = swapRoles24HandlerEntry.handler(ctx(state, 24));
    expect(result.outcome).toBe("ok");
    expect(result.state.master.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(2);
    expect(result.state.time.tickValue).toBe(5);
  });
});
