/**
 * Phase 7 — `comf10 乳首吸い` (Nipple Sucking) tests.
 *
 * Pins the faithful core (ERB `COMF10 乳首吸い.ERB` normal ELSE branch):
 *   - target SOURCE: 快Ｂ 20, 情愛 30, 露出 20, 不潔 30, 反感 30
 *   - ABL:PLAYER:舌*5 → +快Ｂ / +情愛
 *   - ABL:親密 >= 10 → 情愛 += 親密*20
 *   - 舌使い (master) ×1.50 on 快Ｂ
 *   - 猫舌 (master) ×0.75 on 快Ｂ
 *   - 鬱屈 +100 if 自己愛<0 || 抵抗
 *   - body: target 体力 -5 / 気力 -50 drain, 口淫経験 PLAYER++,
 *     嗜虐快楽経験 PLAYER++ if master 猫舌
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
import { comf10Def } from "../../../../runtime/command/comf/defs/comf10.js";

describe("comf10 (乳首吸い) — H foreplay nipple suck", () => {
  it("target SOURCE base: 快Ｂ 20 + ABL:PLAYER:舌*5, 情愛 30 + ABL:PLAYER:舌*5", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.舌]: 4 } });
    const s = comf10Def.buildSources(c);
    // 快Ｂ: 20 + 4*5 = 40
    expect(s[SOURCE_ID.快Ｂ]).toBe(40);
    // 情愛: 30 + 4*5 = 50
    expect(s[SOURCE_ID.情愛]).toBe(50);
  });

  it("fixed tail: 露出 20, 不潔 30, 反感 30", () => {
    const c = makeComfCtx();
    const s = comf10Def.buildSources(c);
    expect(s[SOURCE_ID.露出]).toBe(20);
    expect(s[SOURCE_ID.不潔]).toBe(30);
    expect(s[SOURCE_ID.反感]).toBe(30);
  });

  it("ABL:親密 >= 10 → 情愛 += 親密*20", () => {
    // 親密 = target's ABL
    const c = makeComfCtx({ abl: { [ABL_ID.親密]: 12 } });
    const s = comf10Def.buildSources(c);
    // 情愛 base 30 + 0 (no 舌 bonus) + 12*20 = 30 + 240 = 270
    expect(s[SOURCE_ID.情愛]).toBe(270);
  });

  it("ABL:親密 < 10 → no extra 情愛", () => {
    const c = makeComfCtx({ abl: { [ABL_ID.親密]: 9 } });
    const s = comf10Def.buildSources(c);
    // 情愛 base 30, no ABL:舌 bonus, no 親密 bonus
    expect(s[SOURCE_ID.情愛]).toBe(30);
  });

  it("舌使い (master) ×1.50 on 快Ｂ", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.舌]: 2 } });
    c.master.state.TALENT[TALENT_ID.舌使い] = 1;
    const s = comf10Def.buildSources(c);
    // 快Ｂ: (20 + 2*5) * 1.5 = 30 * 1.5 = 45
    expect(s[SOURCE_ID.快Ｂ]).toBe(45);
  });

  it("猫舌 (master) ×0.75 on 快Ｂ", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.舌]: 4 } });
    c.master.state.TALENT[TALENT_ID.猫舌] = 1;
    const s = comf10Def.buildSources(c);
    // 快Ｂ: (20 + 4*5) * 0.75 = 40 * 0.75 = 30
    expect(s[SOURCE_ID.快Ｂ]).toBe(30);
  });

  it("both 舌使い and 猫舌: ×1.5 then ×0.75 on 快Ｂ", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.舌]: 4 } });
    c.master.state.TALENT[TALENT_ID.舌使い] = 1;
    c.master.state.TALENT[TALENT_ID.猫舌] = 1;
    const s = comf10Def.buildSources(c);
    // 快Ｂ: 40 * 1.5 = 60, * 0.75 = 45
    expect(s[SOURCE_ID.快Ｂ]).toBe(45);
  });

  it("自己愛<0 → 鬱屈 +100 (ERB 51-52)", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf10Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(100);
  });

  it("抵抗 → 鬱屈 +100", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.抵抗] = 1;
    const s = comf10Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(100);
  });

  it("no 鬱屈 when 自己愛>=0 and !抵抗", () => {
    const c = makeComfCtx();
    const s = comf10Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBeUndefined();
  });

  it("body: target BASE drain 体力 -5 / 気力 -50", () => {
    const c = makeComfCtx();
    c.t.state.BASE[BASE_ID.体力] = 1000;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    comf10Def.body!(c);
    expect(comf10Def.targetDownbase).toEqual({ [BASE_ID.体力]: 5, [BASE_ID.気力]: 50 });
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(1000);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(1000);
  });

  it("body: 口淫経験 PLAYER++", () => {
    const c = makeComfCtx();
    comf10Def.body!(c);
    expect(c.master.state.EXP[EXP_ID.口淫経験]).toBe(1);
  });

  it("body: 嗜虐快楽経験 PLAYER++ if master 猫舌", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.猫舌] = 1;
    comf10Def.body!(c);
    expect(c.master.state.EXP[EXP_ID.嗜虐快楽経験]).toBe(1);
  });

  it("body: no 嗜虐快楽経験 if master does not have 猫舌", () => {
    const c = makeComfCtx();
    comf10Def.body!(c);
    expect(c.master.state.EXP[EXP_ID.嗜虐快楽経験] ?? 0).toBe(0);
  });
});
