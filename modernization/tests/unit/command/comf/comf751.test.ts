/**
 * Phase 7 — `comf751 自慰終了` (self/auto exit gate) tests.
 *
 * Pins the faithful core (ERB `COMF751 自慰終了.ERB`):
 *   - No SOURCE additions (cleanup command)
 *   - No downbase
 *   - TIME += 5
 *   - If CFLAG:自慰过了 > 0: EXP:自慰経験++, CFLAG:自慰过了 = 0
 *   - requiresTarget: false
 */

import { describe, it, expect } from "vitest";
import { EXP_ID } from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf751Def } from "../../../../runtime/command/comf/defs/comf751.js";

describe("comf751 (自慰終了) — self/auto exit gate", () => {
  it("requiresTarget: false", () => {
    expect(comf751Def.requiresTarget).toBe(false);
  });

  it("timeCost = 5", () => {
    expect(comf751Def.timeCost).toBe(5);
  });

  it("no downbase", () => {
    expect(comf751Def.downbase).toEqual({});
  });

  it("no SOURCE additions (cleanup only)", () => {
    const c = makeComfCtx();
    const s = comf751Def.buildSources(c);
    expect(Object.keys(s).length).toBe(0);
  });

  it("body: 自慰过了 > 0 → EXP:自慰経験++, CFLAG:自慰过了 = 0", () => {
    const c = makeComfCtx();
    c.master.state.CFLAG[347] = 3;
    comf751Def.body!(c);
    expect(c.master.state.EXP[EXP_ID.自慰経験]).toBe(1);
    expect(c.master.state.CFLAG[347]).toBe(0);
  });

  it("body: 自慰过了 = 0 → no EXP grant, stays 0", () => {
    const c = makeComfCtx();
    c.master.state.CFLAG[347] = 0;
    comf751Def.body!(c);
    expect(c.master.state.EXP[EXP_ID.自慰経験] ?? 0).toBe(0);
    expect(c.master.state.CFLAG[347]).toBe(0);
  });
});
