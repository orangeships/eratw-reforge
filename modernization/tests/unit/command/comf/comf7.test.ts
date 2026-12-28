/**
 * Phase 7 — `comf7 乳首責め` tests.
 *
 * Pins the faithful core (ERB `COMF7 乳首責め.ERB` normal ELSE branch):
 *   - SOURCE: 快Ｂ 80, 情愛 30, 苦痛 10, 露出 10, 不潔 10, 反感 10
 *   - 器用な指 (master) → 快Ｂ += 15
 *   - ABL:受虐属性 > 2 (TARGET's ABL) → 快Ｂ += 受虐属性*5, 情愛 += 受虐属性*5
 *   - 快Ｂ += ABL:PLAYER:指 * 12
 *   - 鬱屈 +10 if 自己愛<0 || 抵抗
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
import { comf7Def } from "../../../../runtime/command/comf/defs/comf7.js";

describe("comf7 (乳首責め) — nipple play", () => {
  it("base SOURCE (指=0): 快Ｂ 80, 情愛 30, 苦痛 10, 露出 10, 不潔 10, 反感 10", () => {
    const c = makeComfCtx();
    const s = comf7Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｂ]).toBe(80);
    expect(s[SOURCE_ID.情愛]).toBe(30);
    expect(s[SOURCE_ID.苦痛]).toBe(10);
    expect(s[SOURCE_ID.露出]).toBe(10);
    expect(s[SOURCE_ID.不潔]).toBe(10);
    expect(s[SOURCE_ID.反感]).toBe(10);
  });

  it("器用な指 (master) → 快Ｂ += 15", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.器用な指] = 1;
    const s = comf7Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｂ]).toBe(95);
  });

  it("ABL:PLAYER:指 = 4 → 快Ｂ += 4*12 = 48", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.指]: 4 } });
    const s = comf7Def.buildSources(c);
    // 80 + 48 = 128
    expect(s[SOURCE_ID.快Ｂ]).toBe(128);
  });

  it("TARGET ABL:受虐属性 = 3 → 快Ｂ += 15, 情愛 += 15", () => {
    const c = makeComfCtx({ abl: { [ABL_ID.受虐属性]: 3 } });
    const s = comf7Def.buildSources(c);
    // 快Ｂ: 80 + 3*5 = 95
    // 情愛: 30 + 3*5 = 45
    expect(s[SOURCE_ID.快Ｂ]).toBe(95);
    expect(s[SOURCE_ID.情愛]).toBe(45);
  });

  it("TARGET ABL:受虐属性 = 2 → no bonus (threshold > 2)", () => {
    const c = makeComfCtx({ abl: { [ABL_ID.受虐属性]: 2 } });
    const s = comf7Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｂ]).toBe(80);
    expect(s[SOURCE_ID.情愛]).toBe(30);
  });

  it("器用な指 + ABL:指 + 受虐属性 all combined", () => {
    const c = makeComfCtx({
      masterAbl: { [ABL_ID.指]: 5 },
      abl: { [ABL_ID.受虐属性]: 5 },
    });
    c.master.state.TALENT[TALENT_ID.器用な指] = 1;
    const s = comf7Def.buildSources(c);
    // 快Ｂ: 80 + 15 (器用な指) + 5*5 (受虐属性) + 5*12 (指) = 80 + 15 + 25 + 60 = 180
    expect(s[SOURCE_ID.快Ｂ]).toBe(180);
    // 情愛: 30 + 5*5 = 55
    expect(s[SOURCE_ID.情愛]).toBe(55);
  });

  it("自己愛<0 → 鬱屈 +10", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf7Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(10);
  });

  it("抵抗 → 鬱屈 +10", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.抵抗] = 1;
    const s = comf7Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(10);
  });

  it("no 鬱屈 when 自己愛>=0 and no 抵抗", () => {
    const c = makeComfCtx();
    const s = comf7Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBeUndefined();
  });

  it("body: master 手淫経験 ++", () => {
    const c = makeComfCtx();
    comf7Def.body!(c);
    expect(c.master.state.EXP[EXP_ID.手淫経験]).toBe(1);
  });
});
