/**
 * Phase 7 (Wave 4b) — SM oral/anal-service/titfuck batch (140/143/145/150).
 *
 * Pins the normal-mode SOURCE bases, the master dual-SOURCE (快Ｃ/快Ａ), the
 * 不潔 STAIN-base constants (Y deferred → 0), 143's 4-ladder 苦痛/反感 stack,
 * and the EXP body writes.
 */
import { describe, it, expect } from "vitest";
import {
  ABL_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf140Def } from "../../../../runtime/command/comf/defs/comf140.js";
import { comf143Def } from "../../../../runtime/command/comf/defs/comf143.js";
import { comf145Def } from "../../../../runtime/command/comf/defs/comf145.js";
import { comf150Def } from "../../../../runtime/command/comf/defs/comf150.js";

describe("comf140 (イラマチオ) — deep-throat", () => {
  it("target SOURCE: 達成 500/苦痛 200/屈従 1500/逸脱 700/反感 700/不潔 100", () => {
    const c = makeComfCtx();
    const s = comf140Def.buildSources(c);
    expect(s[SOURCE_ID.達成]).toBe(500);
    expect(s[SOURCE_ID.苦痛]).toBe(200);
    expect(s[SOURCE_ID.屈従]).toBe(1500);
    expect(s[SOURCE_ID.不潔]).toBe(100);
    expect(s[SOURCE_ID.鬱屈]).toBeUndefined();
  });

  it("master 快Ｃ = 110 base; 舌4 → (110+100+100)×1.25=387", () => {
    const c0 = makeComfCtx();
    expect(comf140Def.buildMasterSources!(c0)[SOURCE_ID.快Ｃ]).toBe(110);
    const c1 = makeComfCtx({ masterAbl: { [ABL_ID.舌]: 4 } });
    // 110 + 100 + 4*25(=100) = 310, ×1.25 = 387 (trunc).
    expect(comf140Def.buildMasterSources!(c1)[SOURCE_ID.快Ｃ]).toBe(387);
  });

  it("body: 口淫経験 ++; 愛情経験 only if 恋慕 && 受虐属性≥5", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.恋慕]: 1 }, abl: { [ABL_ID.受虐属性]: 5 } });
    comf140Def.body!(c);
    expect(c.t.state.EXP[EXP_ID.口淫経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.愛情経験]).toBe(1);
  });
});

describe("comf143 (両穴フィスト) — 4-ladder pain stack", () => {
  it("clean target: 苦痛 1800×2.5×3×3×3=121500, 反感 2000×4×2×4×2=128000", () => {
    const c = makeComfCtx();
    const s = comf143Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｖ]).toBe(200);
    expect(s[SOURCE_ID.快Ａ]).toBe(200);
    expect(s[SOURCE_ID.苦痛]).toBe(121500);
    expect(s[SOURCE_ID.反感]).toBe(128000);
    expect(s[SOURCE_ID.屈従]).toBe(2000);
  });

  it("body: Ｖ経験+24, Ａ経験+24, 両拡張+5, 異常経験+1", () => {
    const c = makeComfCtx();
    comf143Def.body!(c);
    expect(c.t.state.EXP[EXP_ID.Ｖ経験]).toBe(24);
    expect(c.t.state.EXP[EXP_ID.Ａ経験]).toBe(24);
    expect(c.t.state.EXP[EXP_ID.Ｖ拡張経験]).toBe(5);
    expect(c.t.state.EXP[EXP_ID.Ａ拡張経験]).toBe(5);
    expect(c.t.state.EXP[EXP_ID.異常経験]).toBe(1);
  });
});

describe("comf145 (アナル奉仕) — master receives", () => {
  it("target SOURCE: 屈従 2500/逸脱 1200/反感 1200/不潔 50; master 快Ａ 100", () => {
    const c = makeComfCtx();
    const s = comf145Def.buildSources(c);
    expect(s[SOURCE_ID.屈従]).toBe(2500);
    expect(s[SOURCE_ID.不潔]).toBe(50);
    expect(comf145Def.buildMasterSources!(c)[SOURCE_ID.快Ａ]).toBe(100);
  });

  it("鬱屈 +1200 when 抵抗", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.抵抗]: 1 } });
    expect(comf145Def.buildSources(c)[SOURCE_ID.鬱屈]).toBe(1200);
  });
});

describe("comf150 (胸の谷間を犯す) — titfuck", () => {
  it("target SOURCE: 快Ｂ 150/屈従 1000/不潔 60; master 快Ｃ 110 base", () => {
    const c = makeComfCtx();
    const s = comf150Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｂ]).toBe(150);
    expect(s[SOURCE_ID.性行動]).toBe(400);
    expect(s[SOURCE_ID.屈従]).toBe(1000);
    expect(s[SOURCE_ID.不潔]).toBe(60);
    expect(comf150Def.buildMasterSources!(c)[SOURCE_ID.快Ｃ]).toBe(110);
  });

  it("master 快Ｃ scales with ABL:胸 (capped +100): 胸4 → 110+100=210", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.胸]: 4 } });
    expect(comf150Def.buildMasterSources!(c)[SOURCE_ID.快Ｃ]).toBe(210);
    const c2 = makeComfCtx({ masterAbl: { [ABL_ID.胸]: 2 } });
    expect(comf150Def.buildMasterSources!(c2)[SOURCE_ID.快Ｃ]).toBe(160); // 110+50
  });

  it("body: 乳交経験 ++; 愛情経験 only if 恋慕", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.恋慕]: 1 } });
    comf150Def.body!(c);
    expect(c.t.state.EXP[EXP_ID.乳交経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.愛情経験]).toBe(1);
  });
});
