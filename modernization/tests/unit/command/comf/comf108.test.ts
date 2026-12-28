/**
 * Phase 7 — `comf108 乳スパンキング` (SM family sibling) tests.
 *
 * Pins the faithful core (ERB `COMF108 乳スパンキング.ERB` normal ELSE):
 *   - target SOURCE: 苦痛 450, 恐怖 400, 逸脱 50, 反感 300 (反感 = HALF of 100)
 *   - 幼稚: 苦痛+350, 恐怖+200, 逸脱+50
 *   - 苦痛 *= (10 + 5 * MAX(GETPALAMLV(PALAM:苦痛,5)-1, 0)) / 10
 *   - SOURCE:快Ｂ += 30 * ABL:受虐属性 (受虐 → 快感 converter)
 *   - DOWNBASE: target 体力 60 / 気力 20
 *   - EXP 嗜虐快楽経験 PLAYER++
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
import { makeComfCtx } from "./_ctx.js";
import { comf108Def } from "../../../../runtime/command/comf/defs/comf108.js";

describe("comf108 (乳スパンキング) — SM family sibling", () => {
  it("target SOURCE defaults: 苦痛 450, 恐怖 400, 逸脱 50, 反感 300", () => {
    const c = makeComfCtx();
    const s = comf108Def.buildSources(c);
    expect(s[SOURCE_ID.苦痛]).toBe(450);
    expect(s[SOURCE_ID.恐怖]).toBe(400);
    expect(s[SOURCE_ID.逸脱]).toBe(50);
    expect(s[SOURCE_ID.反感]).toBe(300);
    // No 受虐属性 → no 快Ｂ.
    expect(s[SOURCE_ID.快Ｂ]).toBeUndefined();
  });

  it("幼稚 → 苦痛+350, 恐怖+200, 逸脱+50 (ERB 29-33)", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.幼稚]: 1 } });
    const s = comf108Def.buildSources(c);
    expect(s[SOURCE_ID.苦痛]).toBe(800); // 450 + 350
    expect(s[SOURCE_ID.恐怖]).toBe(600); // 400 + 200
    expect(s[SOURCE_ID.逸脱]).toBe(100); // 50 + 50
    expect(s[SOURCE_ID.反感]).toBe(300);
  });

  it("PALAM:苦痛 level scaling (ERB 39): level 2 → ×1.5", () => {
      const c1 = makeComfCtx();
      c1.t.state.PALAM[PALAM_ID.苦痛] = 500; // level 2 → ×1.5
      const s1 = comf108Def.buildSources(c1);
      expect(s1[SOURCE_ID.苦痛]).toBe(Math.trunc(450 * 1.5)); // 675
    });

    it("PALAM:苦痛 cap=5 (ERB 39): PALAM≥30000 caps at level 5 → ×3.0", () => {
      // ERB uses GETPALAMLV(PALAM:苦痛, 5) — cap arg 5 means the level
      // index is capped at 5 (PALAMLV[5]=30000), so any PALAM ≥ 30000
      // yields level 5 → (10 + 5 * max(5-1, 0)) / 10 = 30/10 = 3.0.
      // Pre-fix bug (audit 2026-06-18): cap=4 truncated level 5 to level 4
      // → ×2.5 instead of ×3.0.
      const c1 = makeComfCtx();
      c1.t.state.PALAM[PALAM_ID.苦痛] = 30000;
      const s1 = comf108Def.buildSources(c1);
      expect(s1[SOURCE_ID.苦痛]).toBe(Math.trunc(450 * 3.0)); // 1350
      // Sanity: mid-range PALAM still yields level 3 (PALAMLV[3]=3000).
      const c2 = makeComfCtx();
      c2.t.state.PALAM[PALAM_ID.苦痛] = 3000;
      const s2 = comf108Def.buildSources(c2);
      expect(s2[SOURCE_ID.苦痛]).toBe(Math.trunc(450 * 2.0)); // level 3 → ×2.0
    });

  it("ABL:受虐属性 → 快B converter (ERB 41): 30 * level", () => {
    const c = makeComfCtx({ abl: { [ABL_ID.受虐属性]: 3 } });
    const s = comf108Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｂ]).toBe(90); // 30 * 3
  });

  it("ABL:受虐属性 = 0 → no 快Ｂ quantum (B1a conversion pattern)", () => {
    const c = makeComfCtx({ abl: { [ABL_ID.受虐属性]: 0 } });
    const s = comf108Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｂ]).toBeUndefined();
  });

  it("body: target 体力 -60, 気力 -20, 嗜虐快楽経験 PLAYER++", () => {
    const c = makeComfCtx();
    c.t.state.BASE[BASE_ID.体力] = 1000;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    comf108Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(940);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(980);
    expect(c.master.state.EXP[EXP_ID.嗜虐快楽経験]).toBe(1);
  });
});