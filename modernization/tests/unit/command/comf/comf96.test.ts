/**
 * Phase 7 — `comf96 パイズリする` (oral/hand family) tests.
 *
 * Pins the faithful core (ERB `COMF96 パイズリする.ERB` normal ELSE):
 *   - master SOURCE: 快Ｂ = 50
 *   - target SOURCE: 快Ｃ = 110 + MIN(mAbl(胸)*25, 100), 露出 20, 逸脱 20, 反感 20
 *   - 鬱屈 +30 if 自己愛<0 || 抵抗
 *   - DOWNBASE: target 体力 30 / 気力 80
 *   - EXP: 愛情経験 target++ if 恋慕>0
 */

import { describe, it, expect } from "vitest";
import {
  ABL_ID,
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf96Def } from "../../../../runtime/command/comf/defs/comf96.js";

describe("comf96 (パイズリする) — oral/hand family", () => {
  it("master SOURCE: 快Ｂ = 50", () => {
    const c = makeComfCtx();
    const m = comf96Def.buildMasterSources!(c);
    expect(m[SOURCE_ID.快Ｂ]).toBe(50);
  });

  it("target SOURCE default: 露出 20, 逸脱 20, 反感 20", () => {
    const c = makeComfCtx();
    const s = comf96Def.buildSources(c);
    expect(s[SOURCE_ID.露出]).toBe(20);
    expect(s[SOURCE_ID.逸脱]).toBe(20);
    expect(s[SOURCE_ID.反感]).toBe(20);
  });

  it("快Ｃ = 110 + MIN(mAbl(胸)*25, 100) — low ABL", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.胸]: 3 } });
    const s = comf96Def.buildSources(c);
    // 110 + MIN(3*25, 100) = 110 + 75 = 185
    expect(s[SOURCE_ID.快Ｃ]).toBe(185);
  });

  it("快Ｃ clamped at 110+100 = 210 when ABL:胸 >= 4", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.胸]: 5 } });
    const s = comf96Def.buildSources(c);
    // 110 + MIN(5*25, 100) = 110 + 100 = 210
    expect(s[SOURCE_ID.快Ｃ]).toBe(210);
  });

  it("自己愛<0 → 鬱屈 +30", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf96Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(30);
  });

  it("body: target 体力 -30, 気力 -80", () => {
    const c = makeComfCtx();
    c.t.state.BASE[BASE_ID.体力] = 1000;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    expect(comf96Def.targetDownbase?.(c)).toEqual({ [BASE_ID.体力]: 30, [BASE_ID.気力]: 80 });
    comf96Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(1000);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(1000);
  });

  it("body: EXP愛情経験 target++ if 恋慕>0", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.恋慕] = 1;
    comf96Def.body!(c);
    expect(c.t.state.EXP[EXP_ID.愛情経験]).toBe(1);
  });
});
