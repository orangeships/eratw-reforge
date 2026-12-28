/**
 * Phase 7 — `comf182 利尿剤` (特殊 family) tests.
 *
 * Pins the faithful normal-mode core (ERB `COMF182 利尿剤.ERB`):
 *   - master DOWNBASE: 体力 200 / 気力 200
 *   - SOURCE: 逸脱 800, 反感 150
 */

import { describe, it, expect } from "vitest";
import {
  BASE_ID,
  SOURCE_ID,
  TCVAR_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf182Def } from "../../../../runtime/command/comf/defs/comf182.js";

describe("comf182 (利尿剤) — 特殊 family sibling", () => {
  it("SOURCE:逸脱 800, 反感 150 (ERB 27-29)", () => {
    const c = makeComfCtx();
    const s = comf182Def.buildSources(c);
    expect(s[SOURCE_ID.逸脱]).toBe(800);
    expect(s[SOURCE_ID.反感]).toBe(150);
  });

  it("master DOWNBASE: 体力 200 / 気力 200 (ERB 19-25, no-調合知識 default)", () => {
    const db = comf182Def.downbase as Record<number, number>;
    expect(db[BASE_ID.体力]).toBe(200);
    expect(db[BASE_ID.気力]).toBe(200);
  });

  it("consumes 利尿剤 (ITEM 42) + body TCVAR 利尿剤=60 — Slice B", () => {
    expect(comf182Def.consumeItem).toEqual({ id: 42 });
    const c = makeComfCtx();
    comf182Def.body!(c);
    expect(c.t.state.TCVAR[TCVAR_ID.利尿剤]).toBe(60);
  });
});
