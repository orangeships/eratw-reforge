/**
 * Phase 7 — `comf85 足コキ` (oral/hand family) tests.
 *
 * Pins the faithful core (ERB `COMF85 足コキ.ERB` normal ELSE):
 *   - master SOURCE: 快Ｃ = 250
 *   - target SOURCE: 性行動 700, 達成 500, 屈従 500, 逸脱 400, 反感 400,
 *     征服 500
 *   - 鬱屈 +600 if 自己愛<0 || 抵抗
 *   - DOWNBASE: target 体力 10 / 気力 150
 *   - No body EXP with available IDs
 */

import { describe, it, expect } from "vitest";
import {
  BASE_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf85Def } from "../../../../runtime/command/comf/defs/comf85.js";

describe("comf85 (足コキ) — oral/hand family", () => {
  it("master SOURCE: 快Ｃ = 250", () => {
    const c = makeComfCtx();
    const m = comf85Def.buildMasterSources!(c);
    expect(m[SOURCE_ID.快Ｃ]).toBe(250);
  });

  it("target SOURCE default: 性行動 700, 達成 500, 屈従 500, 逸脱 400, 反感 400, 征服 500", () => {
    const c = makeComfCtx();
    const s = comf85Def.buildSources(c);
    expect(s[SOURCE_ID.性行動]).toBe(700);
    expect(s[SOURCE_ID.達成]).toBe(500);
    expect(s[SOURCE_ID.屈従]).toBe(500);
    expect(s[SOURCE_ID.逸脱]).toBe(400);
    expect(s[SOURCE_ID.反感]).toBe(400);
    expect(s[SOURCE_ID.征服]).toBe(500);
  });

  it("自己愛<0 → 鬱屈 +600", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf85Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(600);
  });

  it("body: target 体力 -10, 気力 -150", () => {
    const c = makeComfCtx();
    c.t.state.BASE[BASE_ID.体力] = 1000;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    comf85Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(990);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(850);
  });
});
