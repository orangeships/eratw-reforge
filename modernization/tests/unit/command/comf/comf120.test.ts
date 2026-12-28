/**
 * Phase 7 — `comf120 クンニ強制` (oral/hand family) tests.
 *
 * Pins the faithful core (ERB `COMF120 クンニ強制.ERB` normal):
 *   - master SOURCE: 快Ｃ = 80 + (tAbl(舌)>=4 ? 100 : tAbl(舌)*20)
 *   - target SOURCE: 快Ｍ 50, 性行動 300, 達成 150, 屈従 500, 逸脱 200, 反感 200
 *   - 鬱屈 +400 if 自己愛<0 || 抵抗
 *   - DOWNBASE: target 体力 10 / 気力 100
 *   - EXP: 嗜虐快楽経験 master++ if target 猫舌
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
import { comf120Def } from "../../../../runtime/command/comf/defs/comf120.js";

describe("comf120 (クンニ強制) — oral/hand family", () => {
  it("master SOURCE: 快Ｃ = 80 + ABL:舌*20 when ABL:舌 < 4", () => {
    const c = makeComfCtx({ abl: { [ABL_ID.舌]: 3 } });
    const m = comf120Def.buildMasterSources!(c);
    expect(m[SOURCE_ID.快Ｃ]).toBe(140); // 80 + 60
  });

  it("master SOURCE: 快Ｃ = 80 + 100 when ABL:舌 >= 4", () => {
    const c = makeComfCtx({ abl: { [ABL_ID.舌]: 4 } });
    const m = comf120Def.buildMasterSources!(c);
    expect(m[SOURCE_ID.快Ｃ]).toBe(180); // 80 + 100
  });

  it("target SOURCE default: 快Ｍ 50, 性行動 300, 達成 150, 屈従 500, 逸脱 200, 反感 200", () => {
    const c = makeComfCtx();
    const s = comf120Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｍ]).toBe(50);
    expect(s[SOURCE_ID.性行動]).toBe(300);
    expect(s[SOURCE_ID.達成]).toBe(150);
    expect(s[SOURCE_ID.屈従]).toBe(500);
    expect(s[SOURCE_ID.逸脱]).toBe(200);
    expect(s[SOURCE_ID.反感]).toBe(200);
  });

  it("自己愛<0 → 鬱屈 +400", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf120Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(400);
  });

  it("body: target 体力 -10, 気力 -100", () => {
    const c = makeComfCtx();
    c.t.state.BASE[BASE_ID.体力] = 1000;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    comf120Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(990);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(900);
  });

  it("body: EXP嗜虐快楽経験 master++ if target 猫舌", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.猫舌] = 1;
    comf120Def.body!(c);
    expect(c.master.state.EXP[EXP_ID.嗜虐快楽経験]).toBe(1);
  });

  it("body: no EXP嗜虐快楽経験 if no 猫舌", () => {
    const c = makeComfCtx();
    comf120Def.body!(c);
    expect(c.master.state.EXP[EXP_ID.嗜虐快楽経験]).toBeUndefined();
  });
});
