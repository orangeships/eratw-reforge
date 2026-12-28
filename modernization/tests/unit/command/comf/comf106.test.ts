/**
 * Phase 7 — `comf106 ボールギャグ` (SM family) tests.
 *
 * Pins the faithful core (ERB `COMF106 ボールギャグ.ERB` ELSE branch):
 *   - target SOURCE: 恐怖 500, 露出 200, 屈従 150, 逸脱 100, 反感 300
 *   - target 気力 -50
 */

import { describe, it, expect } from "vitest";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TEQUIP_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import {
  comf106Def,
  comf106HandlerEntry,
} from "../../../../runtime/command/comf/defs/comf106.js";

describe("comf106 (ボールギャグ) — SM family sibling", () => {
  it("target SOURCE defaults: 恐怖 500, 露出 200, 屈従 150, 逸脱 100, 反感 300", () => {
    const c = makeComfCtx();
    const s = comf106Def.buildSources(c);
    expect(s[SOURCE_ID.恐怖]).toBe(500);
    expect(s[SOURCE_ID.露出]).toBe(200);
    expect(s[SOURCE_ID.屈従]).toBe(150);
    expect(s[SOURCE_ID.逸脱]).toBe(100);
    expect(s[SOURCE_ID.反感]).toBe(300);
  });

  it("target DOWNBASE: 緊縛経験 0 → 気力 -50; body adds 緊縛経験 (ERB 22-23, 49)", () => {
    const c = makeComfCtx();
    c.t.state.BASE[BASE_ID.気力] = 1000;
    expect(comf106Def.targetDownbase?.(c)).toEqual({ [BASE_ID.気力]: 50 });
    comf106Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(1000);
    expect(c.t.state.EXP[EXP_ID.緊縛経験]).toBe(2);
  });

  it("緊縛経験 ≥ 50 → target DOWNBASE ×0.70 (times(50,0.7)=35)", () => {
    const c = makeComfCtx();
    c.t.state.EXP[EXP_ID.緊縛経験] = 50;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    expect(comf106Def.targetDownbase?.(c)).toEqual({ [BASE_ID.気力]: 35 });
  });

  it("equip-toggle: toggleTequip = 口球 (20), requires 口球 (ITEM 17)", () => {
    expect(comf106Def.toggleTequip).toBe(TEQUIP_ID.口球);
    expect(comf106Def.requiresItem).toBe(17);
  });

  it("execCheck: no 口球 → blocked; with 口球 → allowed", () => {
    const noItem = buildEmptyGameState();
    noItem.charas[1] = { charaNum: 1, location: "", state: emptyCharaSlotState() };
    const rng = { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! };
    expect(comf106HandlerEntry.execCheck!({ state: noItem, actor: 0, target: 1, commandNo: 106, rng, now: () => 0 }).ok).toBe(false);
    const withItem = buildEmptyGameState();
    withItem.items = { 17: 1 };
    withItem.charas[1] = { charaNum: 1, location: "", state: emptyCharaSlotState() };
    withItem.charas[1]!.state.BASE[BASE_ID.気力] = 50;
    expect(comf106HandlerEntry.execCheck!({ state: withItem, actor: 0, target: 1, commandNo: 106, rng, now: () => 0 }).ok).toBe(true);

    withItem.charas[1]!.state.BASE[BASE_ID.気力] = 49;
    const insufficient = comf106HandlerEntry.execCheck!({ state: withItem, actor: 0, target: 1, commandNo: 106, rng, now: () => 0 });
    expect(insufficient.ok).toBe(false);
    if (!insufficient.ok) expect(insufficient.reason.message).toContain("目标气力不足");
  });

  it("direct handler blocks before writes when target 気力 cannot cover DOWNBASE", () => {
    const state = buildEmptyGameState();
    state.items = { 17: 1 };
    state.charas[1] = { charaNum: 1, location: "", state: emptyCharaSlotState() };
    state.charas[1]!.state.BASE[BASE_ID.気力] = 49;
    const rng = { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! };

    const result = comf106HandlerEntry.handler({ state, actor: 0, target: 1, commandNo: 106, rng, now: () => 0 });
    expect(result.outcome).toBe("blocked");
    expect(result.state).toBe(state);
    expect(result.state.charas[1]!.state.BASE[BASE_ID.気力]).toBe(49);
    expect(result.state.charas[1]!.state.EXP[EXP_ID.緊縛経験] ?? 0).toBe(0);
  });

  it("handler: sets TEQUIP 口球 on first use, clears on re-run (noop)", () => {
    const s = buildEmptyGameState();
    s.items = { 17: 1 };
    s.charas[1] = { charaNum: 1, location: "", state: emptyCharaSlotState() };
    s.charas[1]!.state.BASE[BASE_ID.気力] = 50;
    const rng = { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! };
    const first = comf106HandlerEntry.handler({ state: s, actor: 0, target: 1, commandNo: 106, rng, now: () => 0 });
    expect(first.outcome).toBe("ok");
    expect(first.state.charas[1]!.state.TEQUIP[TEQUIP_ID.口球]).toBe(1);
    first.state.items = {};
    const secondContext = { state: first.state, actor: 0, target: 1, commandNo: 106, rng, now: () => 0 };
    expect(comf106HandlerEntry.execCheck!(secondContext).ok).toBe(true);
    const second = comf106HandlerEntry.handler(secondContext);
    expect(second.outcome).toBe("noop");
    expect(second.state.charas[1]!.state.TEQUIP[TEQUIP_ID.口球]).toBe(0);
  });
});
