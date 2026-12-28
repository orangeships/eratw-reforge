/**
 * Phase 7 — `comf15 クリ愛撫` (Clitoral Caress) tests.
 *
 * Pins the faithful core (ERB `COMF15 クリ愛撫.ERB` normal ELSE branch):
 *   - target SOURCE: 歓楽 100, 情愛 150, 欲情 150, 露出 100, 反感 370,
 *     快Ｃ 80
 *   - 受動 = 145 + 270 * ABL:従順 (reads TARGET's ABL)
 *   - 性技補正 on 快Ｃ: ABL:PLAYER:指 >= 4 → +50, else +ABL*10
 *   - 器用な指 (master) ×1.50 on 快Ｃ
 *   - 鬱屈 +20 if 自己愛<0 || 抵抗
 *   - body: target 体力 -5 / 気力 -50 drain, 手淫経験 PLAYER++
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
import { comf15Def } from "../../../../runtime/command/comf/defs/comf15.js";

describe("comf15 (クリ愛撫) — H foreplay clitoral caress", () => {
  it("target SOURCE base values", () => {
    const c = makeComfCtx();
    const s = comf15Def.buildSources(c);
    expect(s[SOURCE_ID.歓楽]).toBe(100);
    expect(s[SOURCE_ID.情愛]).toBe(150);
    expect(s[SOURCE_ID.欲情]).toBe(150);
    expect(s[SOURCE_ID.露出]).toBe(100);
    expect(s[SOURCE_ID.反感]).toBe(370);
    // 快Ｃ base 80 (no 指 ABL)
    expect(s[SOURCE_ID.快Ｃ]).toBe(80);
  });

  it("受動 = 145 + 270 * ABL:従順 (reads TARGET's ABL)", () => {
    const c = makeComfCtx({ abl: { [ABL_ID.従順]: 2 } });
    const s = comf15Def.buildSources(c);
    // 145 + 270*2 = 145 + 540 = 685
    expect(s[SOURCE_ID.受動]).toBe(685);
  });

  it("受動 base with default 従順=0 → 145", () => {
    const c = makeComfCtx();
    const s = comf15Def.buildSources(c);
    expect(s[SOURCE_ID.受動]).toBe(145);
  });

  it("快Ｃ: ABL:PLAYER:指 >= 4 → +50", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.指]: 4 } });
    const s = comf15Def.buildSources(c);
    // 80 + 50 = 130
    expect(s[SOURCE_ID.快Ｃ]).toBe(130);
  });

  it("快Ｃ: ABL:PLAYER:指 = 5 → +50 (still the >=4 branch)", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.指]: 5 } });
    const s = comf15Def.buildSources(c);
    // 80 + 50 = 130
    expect(s[SOURCE_ID.快Ｃ]).toBe(130);
  });

  it("快Ｃ: ABL:PLAYER:指 < 4 → +ABL*10", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.指]: 3 } });
    const s = comf15Def.buildSources(c);
    // 80 + 3*10 = 110
    expect(s[SOURCE_ID.快Ｃ]).toBe(110);
  });

  it("快Ｃ: ABL:PLAYER:指 = 0 → still base 80", () => {
    const c = makeComfCtx();
    const s = comf15Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｃ]).toBe(80);
  });

  it("器用な指 (master) ×1.50 on 快Ｃ", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.指]: 4 } });
    c.master.state.TALENT[TALENT_ID.器用な指] = 1;
    const s = comf15Def.buildSources(c);
    // (80 + 50) * 1.5 = 130 * 1.5 = 195
    expect(s[SOURCE_ID.快Ｃ]).toBe(195);
  });

  it("自己愛<0 → 鬱屈 +20", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf15Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(20);
  });

  it("抵抗 → 鬱屈 +20", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.抵抗] = 1;
    const s = comf15Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(20);
  });

  it("no 鬱屈 when 自己愛>=0 and !抵抗", () => {
    const c = makeComfCtx();
    const s = comf15Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBeUndefined();
  });

  it("body: target BASE drain 体力 -5 / 気力 -50", () => {
    const c = makeComfCtx();
    c.t.state.BASE[BASE_ID.体力] = 1000;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    expect(comf15Def.targetDownbase).toEqual({ [BASE_ID.体力]: 5, [BASE_ID.気力]: 50 });
    comf15Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(1000);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(1000);
  });

  it("body: 手淫経験 PLAYER++", () => {
    const c = makeComfCtx();
    comf15Def.body!(c);
    expect(c.master.state.EXP[EXP_ID.手淫経験]).toBe(1);
  });
});
