/**
 * Phase 7 — `comf6 胸愛撫` tests.
 *
 * Pins the faithful core (ERB `COMF6 胸愛撫.ERB` normal ELSE branch):
 *   - SOURCE: 快Ｂ 100 (+ ABL:指 bonus), 情愛 50, 性行動 60, 露出 10, 不潔 20, 反感 20
 *   - ABL:PLAYER:指 >= 4 → 快Ｂ += 70; below → 快Ｂ += 指 * 15
 *   - 鬱屈 +20 if 自己愛<0 || 抵抗
 *   - body: 手淫経験 PLAYER++
 */

import { describe, it, expect } from "vitest";
import {
  ABL_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf6Def } from "../../../../runtime/command/comf/defs/comf6.js";

describe("comf6 (胸愛撫) — breast caress", () => {
  it("base SOURCE (指=0): 快Ｂ 100, 情愛 50, 性行動 60, 露出 10, 不潔 28 (mouth-arm ×1.40), 反感 20", () => {
    const c = makeComfCtx();
    const s = comf6Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｂ]).toBe(100);
    expect(s[SOURCE_ID.情愛]).toBe(50);
    expect(s[SOURCE_ID.性行動]).toBe(60);
    expect(s[SOURCE_ID.露出]).toBe(10);
    // Default: 胸 STAIN=0 (<2) → mouth-use arm fires → 不潔 20 × 1.40 = 28.
    expect(s[SOURCE_ID.不潔]).toBe(28);
    expect(s[SOURCE_ID.反感]).toBe(20);
  });

  it("ABL:PLAYER:指 >= 4 → 快Ｂ += 70", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.指]: 5 } });
    const s = comf6Def.buildSources(c);
    // 100 + 70 = 170
    expect(s[SOURCE_ID.快Ｂ]).toBe(170);
  });

  it("ABL:PLAYER:指 = 1 → 快Ｂ += 1*15 = 15", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.指]: 1 } });
    const s = comf6Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｂ]).toBe(115);
  });

  it("ABL:PLAYER:指 = 3 → 快Ｂ += 3*15 = 45", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.指]: 3 } });
    const s = comf6Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｂ]).toBe(145);
  });

  it("自己愛<0 → 鬱屈 +20", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf6Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(20);
  });

  it("抵抗 → 鬱屈 +20", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.抵抗] = 1;
    const s = comf6Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(20);
  });

  it("no 鬱屈 when 自己愛>=0 and no 抵抗", () => {
    const c = makeComfCtx();
    const s = comf6Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBeUndefined();
  });

  it("body: master 手淫経験 ++", () => {
    const c = makeComfCtx();
    comf6Def.body!(c);
    expect(c.master.state.EXP[EXP_ID.手淫経験]).toBe(1);
  });
});
