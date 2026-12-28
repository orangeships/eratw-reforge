/**
 * Phase 7 — `comf123 足コキする` (oral/hand family) tests.
 *
 * Pins the faithful core (ERB `COMF123 足コキする.ERB` normal):
 *   - target SOURCE: 快Ｃ 250, 達成 200, 露出 300, 屈従 300, 逸脱 350, 反感 350
 *   - 鬱屈 +400 if 自己愛<0 || 抵抗
 *   - DOWNBASE: target 体力 30 / 気力 150
 *   - No master SOURCE, no EXP with existing IDs
 */

import { describe, it, expect } from "vitest";
import {
  BASE_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf123Def } from "../../../../runtime/command/comf/defs/comf123.js";

describe("comf123 (足コキする) — oral/hand family", () => {
  it("target SOURCE default: 快Ｃ 250, 達成 200, 露出 300, 屈従 300, 逸脱 350, 反感 350", () => {
    const c = makeComfCtx();
    const s = comf123Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｃ]).toBe(250);
    expect(s[SOURCE_ID.達成]).toBe(200);
    expect(s[SOURCE_ID.露出]).toBe(300);
    expect(s[SOURCE_ID.屈従]).toBe(300);
    expect(s[SOURCE_ID.逸脱]).toBe(350);
    expect(s[SOURCE_ID.反感]).toBe(350);
  });

  it("自己愛<0 → 鬱屈 +400", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf123Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(400);
  });

  it("body: target 体力 -30, 気力 -150", () => {
    const c = makeComfCtx();
    c.t.state.BASE[BASE_ID.体力] = 1000;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    comf123Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(970);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(850);
  });

  it("no master SOURCE (no buildMasterSources)", () => {
    expect(comf123Def.buildMasterSources).toBeUndefined();
  });
});
