/**
 * Phase 7 — `comf89 ゴム精飲` (道具系 tail) tests.
 *
 * Pins the faithful core (ERB `COMF89 ゴム精飲.ERB` normal ELSE):
 *   - target SOURCE: 情愛=150, 性行動=150, 達成=150, 屈従=600,
 *     不潔=600, 反感=300 (V=300 pin)
 *   - 鬱屈 +400 if 自己愛<0 || 抵抗
 *   - DOWNBASE: target 気力 100
 *   - EXP精液経験 deferred (no EXP_ID)
 */

import { describe, it, expect } from "vitest";
import {
  BASE_ID,
  CFLAG_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf89Def } from "../../../../runtime/command/comf/defs/comf89.js";
import { STAIN_PART, STAIN_BIT } from "../../../../runtime/state/stain.js";
import { setTflag, TFLAG_ID } from "../../../../runtime/state/tflag.js";

function condomCtx(volume = 300) {
  const c = makeComfCtx();
  setTflag(c.next, TFLAG_ID.套套内, volume);
  return c;
}

describe("comf89 (ゴム精飲) — 道具系 tail", () => {
  it("target SOURCE default: 情愛=150, 性行動=150, 達成=150, 屈従=600, 不潔=600, 反感=300 (V=300 pin)", () => {
    const c = condomCtx();
    const s = comf89Def.buildSources(c);
    expect(s[SOURCE_ID.情愛]).toBe(150);
    expect(s[SOURCE_ID.性行動]).toBe(150);
    expect(s[SOURCE_ID.達成]).toBe(150);
    expect(s[SOURCE_ID.屈従]).toBe(600);
    expect(s[SOURCE_ID.不潔]).toBe(600);
    expect(s[SOURCE_ID.反感]).toBe(300);
  });

  it("自己愛<0 → 鬱屈 +400 (ERB 49-50)", () => {
    const c = condomCtx();
    c.t.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf89Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(400);
  });

  it("body: target 気力 -100 (ERB 36)", () => {
    const c = condomCtx();
    c.t.state.BASE[BASE_ID.気力] = 1000;
    expect(comf89Def.targetDownbase?.(c)).toEqual({ [BASE_ID.気力]: 100 });
    comf89Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(1000);
  });

  it("body: STAIN:口 |= 4 — one-way 精液 bit on target mouth (ERB 22)", () => {
    const c = condomCtx();
    c.t.state.STAIN[STAIN_PART.口] = STAIN_BIT.愛液; // 1
    comf89Def.body!(c);
    // 1 | 4 = 5 (精液 added, prior soil preserved).
    expect(c.t.state.STAIN[STAIN_PART.口]).toBe(5);
  });

  it.each([[100, 3], [200, 5], [301, 8]])(
    "uses the live condom volume %i for semen EXP (%i)",
    (volume, exp) => {
      const c = condomCtx(volume);
      comf89Def.body!(c);
      expect(c.t.state.EXP[EXP_ID.精液経験]).toBe(exp);
      expect(c.t.state.CFLAG[CFLAG_ID.累計精飲]).toBe(volume);
      expect(c.t.state.CFLAG[CFLAG_ID.口内精液]).toBe(1);
      expect(c.next.tflagStore?.[TFLAG_ID.套套内]).toBe(0);
    },
  );
});
