/**
 * Phase 7 — `comf700 愛撫(慰)` (self/auto family exemplar) tests.
 *
 * Pins the faithful core (ERB `COMF700 愛撫(慰).ERB`):
 *   - master SOURCE: 快Ｃ/快Ｂ = 80 + ABL:PLAYER:指*5, ×1.5 if 器用な指
 *   - 情愛 = 50/4 (no 接吻 path) = 12
 *   - tail: 性行動 60, 露出 20, 不潔 0, 逸脱 20, 反感 20
 *   - 鬱屈 +20 if 自己愛<0 || 抵抗 (master scope)
 *   - body: 嗜虐快楽経験 PLAYER++ if 猫舌, 手淫経験 PLAYER++,
 *     自慰过了 PLAYER++ (CFLAG:347)
 *   - TIME += 5
 *   - requiresTarget: false
 */

import { describe, it, expect } from "vitest";
import {
  ABL_ID,
  BASE_ID,
  EXP_ID,
  PALAM_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import type { CommandContext } from "../../../../runtime/command/types.js";
import { buildSeededGameState } from "../../_helpers/build-game-state.js";
import { makeComfCtx } from "./_ctx.js";
import { comf700Def, comf700HandlerEntry } from "../../../../runtime/command/comf/defs/comf700.js";

describe("comf700 (愛撫(慰)) — self/auto family exemplar", () => {
  it("requiresTarget: false (self-pleasure, no target)", () => {
    expect(comf700Def.requiresTarget).toBe(false);
  });

  it("timeCost = 5 (ERB 79-80)", () => {
    expect(comf700Def.timeCost).toBe(5);
  });

  it("master SOURCE: 快Ｃ/快Ｂ = 80 + ABL:PLAYER:指*5 (no 器用な指)", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.指]: 4 } });
    const s = comf700Def.buildSources(c);
    // 80 + 4*5 = 100
    expect(s[SOURCE_ID.快Ｃ]).toBe(100);
    expect(s[SOURCE_ID.快Ｂ]).toBe(100);
  });

  it("器用な指 ×1.5 on 快Ｃ/快Ｂ (master)", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.指]: 4 } });
    c.master.state.TALENT[TALENT_ID.器用な指] = 1;
    const s = comf700Def.buildSources(c);
    // 100 × 1.5 = 150
    expect(s[SOURCE_ID.快Ｃ]).toBe(150);
    expect(s[SOURCE_ID.快Ｂ]).toBe(150);
  });

  it("no 接吻 path: 不潔 = 0, 情愛 = 50/4 = 12", () => {
    const c = makeComfCtx();
    const s = comf700Def.buildSources(c);
    expect(s[SOURCE_ID.不潔]).toBe(0);
    expect(s[SOURCE_ID.情愛]).toBe(12);
  });

  it("master 自己愛<0 → 鬱屈 +20", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf700Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(20);
  });

  it("downbase: master 体力 -5, 気力 -50", () => {
    expect(comf700Def.downbase).toEqual({
      [BASE_ID.体力]: 5,
      [BASE_ID.気力]: 50,
    });
  });

  it("body: 手淫経験 PLAYER++, 自慰过了 PLAYER++, 猫舌 → 嗜虐快楽 PLAYER++", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.猫舌] = 1;
    comf700Def.body!(c);
    expect(c.master.state.EXP[EXP_ID.手淫経験]).toBe(1);
    expect(c.master.state.CFLAG[347]).toBe(1); // 自慰过了
    expect(c.master.state.EXP[EXP_ID.嗜虐快楽経験]).toBe(1);
  });

  it("handler settles self SOURCE into MASTER when target is absent", () => {
    const state = buildSeededGameState();
    const ctx: CommandContext = {
      state,
      actor: 0,
      target: 0,
      commandNo: 700,
      rng: {
        next: () => 0,
        int: () => 0,
        pick: <T>(values: readonly T[]) => values[0]!,
      },
      now: () => 0,
    };

    const result = comf700HandlerEntry.handler(ctx);

    expect(result.outcome).toBe("ok");
    expect(result.state.master.state.PALAM[PALAM_ID.快Ｃ]).toBeGreaterThan(0);
    expect(result.state.time.tickValue).toBe(5);
    expect(result.state.charas[1]).toBeUndefined();
  });
});
