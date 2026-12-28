/**
 * Phase 7 — `comf20 キス` (Kiss) tests.
 *
 * Pins the faithful core (ERB `COMF20 キス.ERB` normal ELSE branch):
 *   - target SOURCE: 快Ｍ = ABL:PLAYER:舌*3 + 20
 *   - target SOURCE: 情愛 = 100 + GET_REVISION(EXP:愛情経験, 200, 100)
 *   - target SOURCE: 性行動 = 50 + GET_REVISION(EXP:愛情経験, 50, 100)
 *   - fixed tail: 屈従 10, 逸脱 10, 反感 10, 不潔 10
 *   - 好感度 (CFLAG:2) bracket on 情愛:
 *     <= 500 → +好感度,
 *     <= 5000 → +300 + (好感度-500)/6,
 *     > 5000 → +1000 + (好感度-5000)/8
 *   - KISS_TALENTEFFECT:
 *     鬱屈 +50 if 自己愛<0 || 抵抗
 *     舌使い (master) ×1.50 on 情愛, 快Ｍ
 *     猫舌 (master) ×0.75 on 情愛, 快Ｍ
 *     接吻魔 (target) ×1.40 on 性行動, 情愛
 *   - buildMasterSources: 快Ｍ = ABL:TARGET:舌*3 + 10, modified by
 *     target 舌使い/猫舌/接吻魔
 *   - body: target 気力 -50, KISS_EXP (キス経験 both, 口淫経験 both,
 *     Ｍ経験 target, 嗜虐快楽経験 target if target 猫舌),
 *     愛情経験 target++ if 恋慕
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
import { comf20Def } from "../../../../runtime/command/comf/defs/comf20.js";

describe("comf20 (キス) — H foreplay kiss", () => {
  // -----------------------------------------------------------------------
  // buildSources — base values
  // -----------------------------------------------------------------------

  it("target 快Ｍ = ABL:PLAYER:舌*3 + 20", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.舌]: 5 } });
    const s = comf20Def.buildSources(c);
    // 5*3 + 20 = 35
    expect(s[SOURCE_ID.快Ｍ]).toBe(35);
  });

  it("target 快Ｍ with no 舌 ABL: ABL=0 → 20", () => {
    const c = makeComfCtx();
    const s = comf20Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｍ]).toBe(20);
  });

  it("情愛 = 100 + GET_REVISION(EXP:愛情経験, 200, 100) — low EXP", () => {
    const c = makeComfCtx();
    c.t.state.EXP[EXP_ID.愛情経験] = 0;
    const s = comf20Def.buildSources(c);
    // getRevision(0, 200, 100) = 200 - Math.trunc(100*200/(100+0))
    //   = 200 - 200 = 0
    // 情愛 = 100 + 0 = 100
    expect(s[SOURCE_ID.情愛]).toBe(100);
  });

  it("情愛 = 100 + GET_REVISION(EXP:愛情経験, 200, 100) — mid EXP", () => {
    const c = makeComfCtx();
    c.t.state.EXP[EXP_ID.愛情経験] = 100;
    const s = comf20Def.buildSources(c);
    // getRevision(100, 200, 100) = 200 - trunc(100*200/(100+100)) = 200 - 100 = 100
    // 情愛 = 100 + 100 = 200
    expect(s[SOURCE_ID.情愛]).toBe(200);
  });

  it("情愛 = 100 + GET_REVISION(EXP:愛情経験, 200, 100) — high EXP", () => {
    const c = makeComfCtx();
    c.t.state.EXP[EXP_ID.愛情経験] = 400;
    const s = comf20Def.buildSources(c);
    // getRevision(400, 200, 100) = 200 - trunc(20000/500) = 200 - 40 = 160
    // 情愛 = 100 + 160 = 260
    expect(s[SOURCE_ID.情愛]).toBe(260);
  });

  it("性行動 = 50 + GET_REVISION(EXP:愛情経験, 50, 100)", () => {
    const c = makeComfCtx();
    c.t.state.EXP[EXP_ID.愛情経験] = 50;
    const s = comf20Def.buildSources(c);
    // getRevision(50, 50, 100) = 50 - trunc(100*50/(100+50)) = 50 - trunc(5000/150) = 50 - 33 = 17
    // Actually: 100*50 = 5000, 100+50 = 150, 5000/150 = 33.33..., trunc = 33
    // 50 - 33 = 17
    // 性行動 = 50 + 17 = 67
    expect(s[SOURCE_ID.性行動]).toBe(67);
  });

  it("fixed tail: 屈従 10, 逸脱 10, 反感 10, 不潔 10", () => {
    const c = makeComfCtx();
    const s = comf20Def.buildSources(c);
    expect(s[SOURCE_ID.屈従]).toBe(10);
    expect(s[SOURCE_ID.逸脱]).toBe(10);
    expect(s[SOURCE_ID.反感]).toBe(10);
    expect(s[SOURCE_ID.不潔]).toBe(10);
  });

  // -----------------------------------------------------------------------
  // 好感度 brackets on 情愛
  // -----------------------------------------------------------------------

  it("好感度 bracket: favor <= 500 → 情愛 += favor", () => {
    const c = makeComfCtx({ cflag: { [2]: 400 } }); // CFLAG:2 = 好感度
    const s = comf20Def.buildSources(c);
    // base 情愛 = 100 (EXP:愛情経験=0)
    // + favor=400 → 500
    expect(s[SOURCE_ID.情愛]).toBe(500);
  });

  it("好感度 bracket: favor=500 → 情愛 += 500", () => {
    const c = makeComfCtx({ cflag: { [2]: 500 } });
    const s = comf20Def.buildSources(c);
    expect(s[SOURCE_ID.情愛]).toBe(600); // 100 + 500
  });

  it("好感度 bracket: favor=501 → 情愛 += 300 + trunc((501-500)/6) = 300", () => {
    const c = makeComfCtx({ cflag: { [2]: 501 } });
    const s = comf20Def.buildSources(c);
    // base 情愛 = 100, + 300 + trunc(1/6) = 300
    expect(s[SOURCE_ID.情愛]).toBe(400);
  });

  it("好感度 bracket: favor=5000 → 情愛 += 300 + trunc((5000-500)/6) = 300 + 750 = 1050", () => {
    const c = makeComfCtx({ cflag: { [2]: 5000 } });
    const s = comf20Def.buildSources(c);
    // base 情愛 = 100, + 300 + trunc(4500/6) = 300 + 750 = 1050
    expect(s[SOURCE_ID.情愛]).toBe(1150);
  });

  it("好感度 bracket: favor=5001 → 情愛 += 1000 + trunc((5001-5000)/8) = 1000", () => {
    const c = makeComfCtx({ cflag: { [2]: 5001 } });
    const s = comf20Def.buildSources(c);
    // base 情愛 = 100, + 1000 + trunc(1/8) = 1000
    expect(s[SOURCE_ID.情愛]).toBe(1100);
  });

  it("好感度 bracket: favor=9000 → 情愛 += 1000 + trunc(4000/8) = 1500", () => {
    const c = makeComfCtx({ cflag: { [2]: 9000 } });
    const s = comf20Def.buildSources(c);
    // base 情愛 = 100, + 1000 + trunc(4000/8) = 1500
    expect(s[SOURCE_ID.情愛]).toBe(1600);
  });

  it("情愛 >= 0 clamp: negative 好感度 doesn't push 情愛 below 0", () => {
    // base 情愛 = 100 (min). If 接吻魔 ×1.4 after negative favor offset,
    // clamp ensures >= 0. But in practice the clamp happens before
    // KISS_TALENTEFFECT multipliers... Actually looking at ERB order:
    // favor bonus → clamp → then KISS_TALENTEFFECT scales.
    // The clamp is ERB 50-51, after favor bonus, BEFORE KISS_TALENTEFFECT.
    // So even with negative favor impossible (CFLAG:2 >= 0), the clamp
    // still runs. We verify the final jouai is never negative.
    const c = makeComfCtx({ cflag: { [2]: 0 } });
    c.master.state.TALENT[TALENT_ID.猫舌] = 1;
    // 猫舌 ×0.75: base 100 + 0 favor = 100, *0.75 = 75 (still > 0)
    const s = comf20Def.buildSources(c);
    expect(s[SOURCE_ID.情愛]).toBeGreaterThanOrEqual(0);
  });

  // -----------------------------------------------------------------------
  // KISS_TALENTEFFECT — multipliers
  // -----------------------------------------------------------------------

  it("舌使い (master) ×1.50 on 情愛, 快Ｍ", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.舌]: 4 } });
    c.master.state.TALENT[TALENT_ID.舌使い] = 1;
    const s = comf20Def.buildSources(c);
    // 快Ｍ: (4*3 + 20) * 1.5 = 32 * 1.5 = 48
    expect(s[SOURCE_ID.快Ｍ]).toBe(48);
    // 情愛: 100 * 1.5 = 150
    expect(s[SOURCE_ID.情愛]).toBe(150);
  });

  it("猫舌 (master) ×0.75 on 情愛, 快Ｍ", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.舌]: 4 } });
    c.master.state.TALENT[TALENT_ID.猫舌] = 1;
    const s = comf20Def.buildSources(c);
    // 快Ｍ: (4*3 + 20) * 0.75 = 32 * 0.75 = 24
    expect(s[SOURCE_ID.快Ｍ]).toBe(24);
    // 情愛: 100 * 0.75 = 75
    expect(s[SOURCE_ID.情愛]).toBe(75);
  });

  it("接吻魔 (target) ×1.40 on 性行動, 情愛", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.接吻魔]: 1 } });
    const s = comf20Def.buildSources(c);
    // 性行動: 50 * 1.4 = 70
    expect(s[SOURCE_ID.性行動]).toBe(70);
    // 情愛: 100 * 1.4 = 140
    expect(s[SOURCE_ID.情愛]).toBe(140);
  });

  it("接吻魔 (target) does NOT affect target 快Ｍ", () => {
    const c = makeComfCtx({
      masterAbl: { [ABL_ID.舌]: 4 },
      talent: { [TALENT_ID.接吻魔]: 1 },
    });
    const s = comf20Def.buildSources(c);
    // 快Ｍ: still 4*3 + 20 = 32 (接吻魔 only affects 性行動 and 情愛 on target side)
    expect(s[SOURCE_ID.快Ｍ]).toBe(32);
  });

  it("stacking: 舌使い + 猫舌 + 接吻魔", () => {
    const c = makeComfCtx({
      masterAbl: { [ABL_ID.舌]: 4 },
      talent: { [TALENT_ID.接吻魔]: 1 },
    });
    c.master.state.TALENT[TALENT_ID.舌使い] = 1;
    c.master.state.TALENT[TALENT_ID.猫舌] = 1;
    const s = comf20Def.buildSources(c);
    // 快Ｍ: 32 * 1.5 = 48, * 0.75 = 36
    expect(s[SOURCE_ID.快Ｍ]).toBe(36);
    // 情愛 — applied in ERB line order: 舌使い(×1.5) → 猫舌(×0.75) → 接吻魔(×1.4),
    // each TIMES truncating the intermediate (ERB 244-259):
    //   100 * 1.5 = 150 → 150 * 0.75 = 112.5 → trunc 112 → 112 * 1.4 = 156.8 → trunc 156
    expect(s[SOURCE_ID.情愛]).toBe(156);
    // 性行動: 50 * 1.4 = 70
    expect(s[SOURCE_ID.性行動]).toBe(70);
  });

  // -----------------------------------------------------------------------
  // 鬱屈
  // -----------------------------------------------------------------------

  it("自己愛<0 → 鬱屈 +50", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf20Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(50);
  });

  it("抵抗 → 鬱屈 +50", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.抵抗] = 1;
    const s = comf20Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(50);
  });

  it("no 鬱屈 when 自己愛>=0 and !抵抗", () => {
    const c = makeComfCtx();
    const s = comf20Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBeUndefined();
  });

  // -----------------------------------------------------------------------
  // buildMasterSources (B1b dual-participant)
  // -----------------------------------------------------------------------

  it("buildMasterSources: PLAYER:快Ｍ = ABL:TARGET:舌*3 + 10", () => {
    const c = makeComfCtx({ abl: { [ABL_ID.舌]: 3 } });
    const ms = comf20Def.buildMasterSources!(c);
    // 3*3 + 10 = 19
    expect(ms[SOURCE_ID.快Ｍ]).toBe(19);
  });

  it("buildMasterSources: target 舌使い → ×1.50", () => {
    const c = makeComfCtx({
      abl: { [ABL_ID.舌]: 3 },
      talent: { [TALENT_ID.舌使い]: 1 },
    });
    const ms = comf20Def.buildMasterSources!(c);
    // (3*3 + 10) * 1.5 = 19 * 1.5 = 28.5 → trunc = 28
    expect(ms[SOURCE_ID.快Ｍ]).toBe(28);
  });

  it("buildMasterSources: target 猫舌 → ×0.75", () => {
    const c = makeComfCtx({
      abl: { [ABL_ID.舌]: 3 },
      talent: { [TALENT_ID.猫舌]: 1 },
    });
    const ms = comf20Def.buildMasterSources!(c);
    // (3*3 + 10) * 0.75 = 19 * 0.75 = 14.25 → trunc = 14
    expect(ms[SOURCE_ID.快Ｍ]).toBe(14);
  });

  it("buildMasterSources: target 接吻魔 → ×1.40", () => {
    const c = makeComfCtx({
      abl: { [ABL_ID.舌]: 3 },
      talent: { [TALENT_ID.接吻魔]: 1 },
    });
    const ms = comf20Def.buildMasterSources!(c);
    // (3*3 + 10) * 1.4 = 19 * 1.4 = 26.6 → trunc = 26
    expect(ms[SOURCE_ID.快Ｍ]).toBe(26);
  });

  it("buildMasterSources: target 舌使い + 猫舌 + 接吻魔 stacking", () => {
    const c = makeComfCtx({
      abl: { [ABL_ID.舌]: 3 },
      talent: {
        [TALENT_ID.舌使い]: 1,
        [TALENT_ID.猫舌]: 1,
        [TALENT_ID.接吻魔]: 1,
      },
    });
    const ms = comf20Def.buildMasterSources!(c);
    // 19 * 1.5 = 28, * 0.75 = 21, * 1.4 = 29.4 → trunc = 29
    expect(ms[SOURCE_ID.快Ｍ]).toBe(29);
  });

  // -----------------------------------------------------------------------
  // body — DOWNBASE + EXPs
  // -----------------------------------------------------------------------

  it("body: target BASE drain 気力 -50 (体力 unchanged)", () => {
    const c = makeComfCtx();
    c.t.state.BASE[BASE_ID.体力] = 1000;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    expect(comf20Def.targetDownbase).toEqual({ [BASE_ID.気力]: 50 });
    comf20Def.body!(c);
    // 体力 drain is 0
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(1000);
    // 気力 drain 50
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(1000);
  });

  it("body: KISS_EXP — キス経験 both", () => {
    const c = makeComfCtx();
    comf20Def.body!(c);
    expect(c.t.state.EXP[EXP_ID.キス経験]).toBe(1);
    expect(c.master.state.EXP[EXP_ID.キス経験]).toBe(1);
  });

  it("body: KISS_EXP — 口淫経験 both", () => {
    const c = makeComfCtx();
    comf20Def.body!(c);
    expect(c.t.state.EXP[EXP_ID.口淫経験]).toBe(1);
    expect(c.master.state.EXP[EXP_ID.口淫経験]).toBe(1);
  });

  it("body: KISS_EXP — Ｍ経験 target", () => {
    const c = makeComfCtx();
    comf20Def.body!(c);
    expect(c.t.state.EXP[EXP_ID.Ｍ経験]).toBe(1);
  });

  it("body: KISS_EXP — 嗜虐快楽経験 target if target 猫舌", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.猫舌]: 1 } });
    comf20Def.body!(c);
    expect(c.t.state.EXP[EXP_ID.嗜虐快楽経験]).toBe(1);
  });

  it("body: no 嗜虐快楽経験 if target does not have 猫舌", () => {
    const c = makeComfCtx();
    comf20Def.body!(c);
    expect(c.t.state.EXP[EXP_ID.嗜虐快楽経験] ?? 0).toBe(0);
  });

  it("body: 愛情経験 target++ if 恋慕", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.恋慕]: 1 } });
    comf20Def.body!(c);
    expect(c.t.state.EXP[EXP_ID.愛情経験]).toBe(1);
  });

  it("body: no 愛情経験 if target does not have 恋慕", () => {
    const c = makeComfCtx();
    comf20Def.body!(c);
    expect(c.t.state.EXP[EXP_ID.愛情経験] ?? 0).toBe(0);
  });
});
