/**
 * Phase 7 — `comf181 媚薬` (特殊 family) tests.
 *
 * Pins the faithful normal-mode core (ERB `COMF181 媚薬.ERB`):
 *   - master DOWNBASE: 体力 300 / 気力 300
 *   - SOURCE: 欲情 2500, 逸脱 1000
 */

import { describe, it, expect } from "vitest";
import {
  BASE_ID,
  SOURCE_ID,
  TCVAR_ID,
} from "../../../../runtime/state/settlement.js";
import { emptyCharaSlotState } from "../../../../runtime/state/index.js";
import { makeComfCtx } from "./_ctx.js";
import { buildEmptyGameState, seedHResources } from "../../_helpers/build-game-state.js";
import { comf181Def, comf181HandlerEntry } from "../../../../runtime/command/comf/defs/comf181.js";

describe("comf181 (媚薬) — 特殊 family sibling", () => {
  it("SOURCE:欲情 2500, 逸脱 1000 (ERB 32-33)", () => {
    const c = makeComfCtx();
    const s = comf181Def.buildSources(c);
    expect(s[SOURCE_ID.欲情]).toBe(2500);
    expect(s[SOURCE_ID.逸脱]).toBe(1000);
  });

  it("master DOWNBASE: 体力 300 / 気力 300 (ERB 22-29, no-調合知識 default)", () => {
    const db = comf181Def.downbase as Record<number, number>;
    expect(db[BASE_ID.体力]).toBe(300);
    expect(db[BASE_ID.気力]).toBe(300);
  });

  it("consumes 媚薬 (ITEM 41) + body TCVAR 媚薬=180 — Slice B", () => {
    expect(comf181Def.consumeItem).toEqual({ id: 41 });
    const c = makeComfCtx();
    comf181Def.body!(c);
    expect(c.t.state.TCVAR[TCVAR_ID.媚薬]).toBe(180);
  });

  it("handler integration: consumes 41 + writes TCVAR (makeComfHandler consumeItem)", () => {
    const s = buildEmptyGameState();
    s.charas[1] = { charaNum: 1, location: "", state: emptyCharaSlotState() };
    seedHResources(s, 1);
    s.items = { 41: 1 };
    const rng = { next: () => 0, int: () => 0, pick: <T>(items: readonly T[]) => items[0]! };
    const result = comf181HandlerEntry.handler({
      state: s, actor: 0, target: 1, commandNo: 181, rng, now: () => 0,
    });
    expect(result.outcome).toBe("ok");
    expect(result.state.items?.[41]).toBeUndefined();
    expect(result.state.charas[1]!.state.TCVAR[TCVAR_ID.媚薬]).toBe(180);
  });

  it("execCheck blocks without the item (Slice B gate)", () => {
    const s = buildEmptyGameState();
    s.charas[1] = { charaNum: 1, location: "", state: emptyCharaSlotState() };
    seedHResources(s, 1);
    const rng = { next: () => 0, int: () => 0, pick: <T>(items: readonly T[]) => items[0]! };
    expect(comf181HandlerEntry.execCheck!({ state: s, actor: 0, target: 1, commandNo: 181, rng, now: () => 0 }).ok).toBe(false);
  });
});
