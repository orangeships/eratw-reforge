/**
 * Phase 7 — `comf187 お風呂場プレイ` (特殊 family) tests.
 *
 * Pins the faithful initial-toggle core (ERB `COMF187 お風呂場プレイ.ERB`):
 *   - SOURCE: 恐怖 100, 露出 200, 逸脱 50, 反感 100
 *   - 鬱屈 50 if 自己愛<0 or 抵抗
 *   - target 気力 -30
 */

import { describe, it, expect } from "vitest";
import { CommandCatalog } from "../../../../runtime/command/catalog.js";
import { availableCommands } from "../../../../runtime/command/available.js";
import { resolveCommand } from "../../../../runtime/command/resolver.js";
import { enterHMode } from "../../../../runtime/command/h-mode.js";
import { mockIssueCommandIntent } from "../../../../schemas/mock.js";
import {
  ABL_ID,
  BASE_ID,
  FLAG_ID,
  SOURCE_ID,
  TALENT_ID,
  TEQUIP_ID,
} from "../../../../runtime/state/settlement.js";
import { emptyCharaSlotState } from "../../../../runtime/state/index.js";
import { makeComfCtx } from "./_ctx.js";
import {
  comf187Def,
  comf187HandlerEntry,
} from "../../../../runtime/command/comf/defs/comf187.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import { STAIN_PART, STAIN_BIT } from "../../../../runtime/state/stain.js";
import { OMANEKI_PLACE } from "../../../../runtime/world/omaneki.js";

function hMenuContext(location = OMANEKI_PLACE) {
  const state = buildEmptyGameState();
  state.master.location = location;
  state.charas[1] = { charaNum: 1, location, state: emptyCharaSlotState() };
  state.charas[1]!.state.BASE[BASE_ID.気力] = 30;
  state.charas[1]!.state.ABL[ABL_ID.従順] = 2;
  state.items = { 38: 1 };
  return {
    state,
    actor: 0,
    target: 1,
    commandNo: 187,
    rng: { next: () => 0, int: () => 0, pick: <T>(items: readonly T[]) => items[0]! },
    now: () => 0,
  };
}

describe("comf187 (お風呂場プレイ) — 特殊 family sibling", () => {
  it("base SOURCE: 恐怖 100, 露出 200, 逸脱 50, 反感 100", () => {
    const c = makeComfCtx();
    const s = comf187Def.buildSources(c);
    expect(s[SOURCE_ID.恐怖]).toBe(100);
    expect(s[SOURCE_ID.露出]).toBe(200);
    expect(s[SOURCE_ID.逸脱]).toBe(50);
    expect(s[SOURCE_ID.反感]).toBe(100);
  });

  it("鬱屈 50 if 自己愛<0 (ERB 37-38)", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.自己愛]: -1 } });
    const s = comf187Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(50);
  });

  it("no 鬱屈 if neither 自己愛<0 nor 抵抗", () => {
    const c = makeComfCtx();
    const s = comf187Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBeUndefined();
  });

  it("declares target 気力 -30 through the shared resource preflight and settlement", () => {
    expect(comf187Def.targetDownbase).toEqual({ [BASE_ID.気力]: 30 });
  });

  it("hides and rejects starting bath play with less than 30 target 気力", () => {
    const context = hMenuContext();
    context.state.charas[1]!.state.BASE[BASE_ID.気力] = 29;
    enterHMode(context.state, 1);
    const catalog = new CommandCatalog();
    catalog.register(comf187HandlerEntry);
    const before = availableCommands(catalog, context.state, 1)
      .find((entry) => entry.commandNo === 187);
    expect(before?.usable).toBe(false);

    const result = resolveCommand(
      mockIssueCommandIntent(0, 187, undefined, 1),
      context.state,
      { catalog, now: () => 0 },
    );
    expect(result.outcome).toBe("blocked");
    expect(result.state.charas[1]!.state.BASE[BASE_ID.気力]).toBe(29);
    expect(result.state.charas[1]!.state.TEQUIP[TEQUIP_ID.浴室PLAY] ?? 0).toBe(0);
    expect(result.state.time.tickValue).toBe(context.state.time.tickValue);
  });

  it("allows bath play at exact target 気力 cost and settles the debit once", () => {
    const context = hMenuContext();
    enterHMode(context.state, 1);
    const catalog = new CommandCatalog();
    catalog.register(comf187HandlerEntry);
    expect(availableCommands(catalog, context.state, 1)
      .find((entry) => entry.commandNo === 187)?.usable).toBe(true);

    const result = resolveCommand(
      mockIssueCommandIntent(0, 187, undefined, 1),
      context.state,
      { catalog, now: () => 0 },
    );
    expect(result.outcome).toBe("ok");
    expect(result.state.charas[1]!.state.BASE[BASE_ID.気力]).toBe(0);
    expect(result.state.charas[1]!.state.TEQUIP[TEQUIP_ID.浴室PLAY]).toBe(1);
  });

  it("body: STAIN reset to bathed baseline (ERB 43-48), overwriting prior soil", () => {
    const c = makeComfCtx();
    // Pre-existing dirty state on every part.
    c.t.state.STAIN[STAIN_PART.口] = STAIN_BIT.精液;
    c.t.state.STAIN[STAIN_PART.手] = STAIN_BIT.愛液;
    c.t.state.STAIN[STAIN_PART.Ｐ] = STAIN_BIT.精液 | STAIN_BIT.肛門;
    c.t.state.STAIN[STAIN_PART.Ｖ] = STAIN_BIT.精液;
    c.t.state.STAIN[STAIN_PART.Ａ] = STAIN_BIT.精液;
    c.t.state.STAIN[STAIN_PART.Ｂ] = STAIN_BIT.母乳;
    comf187Def.body!(c);
    // Direct assignment to baseline: 口/手/Ｂ=0, Ｐ=2, Ｖ=1, Ａ=8.
    expect(c.t.state.STAIN[STAIN_PART.口]).toBe(0);
    expect(c.t.state.STAIN[STAIN_PART.手]).toBe(0);
    expect(c.t.state.STAIN[STAIN_PART.Ｐ]).toBe(2);
    expect(c.t.state.STAIN[STAIN_PART.Ｖ]).toBe(1);
    expect(c.t.state.STAIN[STAIN_PART.Ａ]).toBe(8);
    expect(c.t.state.STAIN[STAIN_PART.Ｂ]).toBe(0);
  });

  it("H menu gate requires a warm-pool flag or the OMANEKI guest room", () => {
    const context = hMenuContext("神社:居間");
    expect(comf187HandlerEntry.hModeMenuCheck!(context)).toMatchObject({
      ok: false,
      reason: { message: "需要温水泳池或待客室。" },
    });
    context.state.flagStore[FLAG_ID.泳池] = 1 << 1;
    expect(comf187HandlerEntry.hModeMenuCheck!(context)).toEqual({ ok: true });
  });

  it("H menu gate requires obedience 3 when the target has animal ears", () => {
    const context = hMenuContext();
    context.state.charas[1]!.state.TALENT[TALENT_ID.動物耳] = 1;
    expect(comf187HandlerEntry.hModeMenuCheck!(context)).toMatchObject({
      ok: false,
      reason: { message: "对象有动物耳时需要顺从达到 3。" },
    });
    context.state.charas[1]!.state.ABL[ABL_ID.従順] = 3;
    expect(comf187HandlerEntry.hModeMenuCheck!(context)).toEqual({ ok: true });
  });

  it("toggleTequip 浴室PLAY: handler sets TEQUIP on first use, clears on re-run", () => {
    expect(comf187Def.toggleTequip).toBe(TEQUIP_ID.浴室PLAY);
    const s = buildEmptyGameState();
    s.charas[1] = { charaNum: 1, location: "", state: emptyCharaSlotState() };
    s.charas[1]!.state.BASE[BASE_ID.気力] = 30;
    const rng = { next: () => 0, int: () => 0, pick: <T>(items: readonly T[]) => items[0]! };
    const first = comf187HandlerEntry.handler({ state: s, actor: 0, target: 1, commandNo: 187, rng, now: () => 0 });
    expect(first.outcome).toBe("ok");
    expect(first.state.charas[1]!.state.TEQUIP[TEQUIP_ID.浴室PLAY]).toBe(1);
    const second = comf187HandlerEntry.handler({ state: first.state, actor: 0, target: 1, commandNo: 187, rng, now: () => 0 });
    expect(second.outcome).toBe("noop");
    expect(second.state.charas[1]!.state.TEQUIP[TEQUIP_ID.浴室PLAY]).toBe(0);
  });
});
