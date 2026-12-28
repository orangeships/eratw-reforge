/**
 * Phase 7 — `comf127 Ａパールを入れられる` (oral/hand family) tests.
 *
 * Pins the faithful core (ERB `COMF127 Ａパールを入れられる.ERB` normal):
 *   - master SOURCE: 快Ａ = 200
 *   - target SOURCE: 性行動 300, 達成 200, 征服 800, 不潔 200, 反感 100
 *   - 鬱屈 +400 if 自己愛<0 || 抵抗
 *   - DOWNBASE: target 体力 100 / 気力 150
 *   - No EXP with existing IDs
 */

import { describe, it, expect } from "vitest";
import {
  BASE_ID,
  CFLAG_ID,
  EX_ID,
  SOURCE_ID,
  TCVAR_ID,
  TALENT_ID,
  TEQUIP_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf127Def } from "../../../../runtime/command/comf/defs/comf127.js";
import { STAIN_PART, STAIN_BIT } from "../../../../runtime/state/stain.js";

describe("comf127 (Ａパールを入れられる) — oral/hand family", () => {
  it("master SOURCE: 快Ａ = 200", () => {
    const c = makeComfCtx();
    const m = comf127Def.buildMasterSources!(c);
    expect(m[SOURCE_ID.快Ａ]).toBe(200);
  });

  it("target SOURCE default: 性行動 300, 達成 200, 征服 800, 不潔 200, 反感 100", () => {
    const c = makeComfCtx();
    const s = comf127Def.buildSources(c);
    expect(s[SOURCE_ID.性行動]).toBe(300);
    expect(s[SOURCE_ID.達成]).toBe(200);
    expect(s[SOURCE_ID.征服]).toBe(800);
    expect(s[SOURCE_ID.不潔]).toBe(200);
    expect(s[SOURCE_ID.反感]).toBe(100);
  });

  it("自己愛<0 → 鬱屈 +400", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf127Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(400);
  });

  it("body: target 体力 -100, 気力 -150", () => {
    const c = makeComfCtx();
    c.t.state.BASE[BASE_ID.体力] = 1000;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    expect(comf127Def.targetDownbase).toEqual({ [BASE_ID.体力]: 100, [BASE_ID.気力]: 150 });
    comf127Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(1000);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(1000);
  });

  it("closes H mode after SOURCE settlement and reports cleared edging", () => {
    const c = makeComfCtx();
    c.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    c.t.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    c.t.state.EX[EX_ID.Ｃ寸止め] = 2;
    c.t.state.TEQUIP[TEQUIP_ID.挑逗モード] = 1;
    c.t.state.TCVAR[TCVAR_ID.挑逗回数] = 1;

    comf127Def.body!(c);
    expect(c.master.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(1);
    expect(c.t.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(1);

    expect(comf127Def.afterSettlement!(c)).toBe("训练结束，未吸收的寸止积累已清除。");
    expect(c.master.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(0);
    expect(c.t.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(0);
    expect(c.t.state.EX[EX_ID.Ｃ寸止め]).toBe(0);
    expect(c.t.state.TEQUIP[TEQUIP_ID.挑逗モード]).toBe(0);
    expect(c.t.state.TCVAR[TCVAR_ID.挑逗回数]).toBe(0);
  });

  it("body: STAIN swap — target 手 ⇔ master Ａ (ERB 44-45)", () => {
    const c = makeComfCtx();
    c.t.state.STAIN[STAIN_PART.手] = STAIN_BIT.愛液; // 1
    c.master.state.STAIN[STAIN_PART.Ａ] = STAIN_BIT.肛門; // 8
    comf127Def.body!(c);
    // Mutual OR: 1|8 = 9 both sides.
    expect(c.t.state.STAIN[STAIN_PART.手]).toBe(9);
    expect(c.master.state.STAIN[STAIN_PART.Ａ]).toBe(9);
  });
});
