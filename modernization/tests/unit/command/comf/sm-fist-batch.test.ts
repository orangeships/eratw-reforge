/**
 * Phase 7 (Wave 4a) — SM fist/anal batch ComfDefs (141/142/146/147/148).
 *
 * Pins each command's normal-mode SOURCE base + the 苦痛/反感 EXP:経験 ×
 * PALAM:潤滑 multiplicative ladders (truncating), the DOWNBASE drains, and
 * the EXP body writes. The shared SOURCE→PALAM→好感 settlement is owned by
 * the integration tests (see _ctx.ts header).
 */
import { describe, it, expect } from "vitest";
import {
  BASE_ID,
  EXP_ID,
  PALAM_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf141Def } from "../../../../runtime/command/comf/defs/comf141.js";
import { comf142Def } from "../../../../runtime/command/comf/defs/comf142.js";
import { comf146Def } from "../../../../runtime/command/comf/defs/comf146.js";
import { comf147Def } from "../../../../runtime/command/comf/defs/comf147.js";
import { comf148Def } from "../../../../runtime/command/comf/defs/comf148.js";

describe("comf141 (フィストファック) — Ｖ fist", () => {
  it("clean target (経験0/潤滑0): 苦痛 1500×2.5×3=11250, 反感 1200×4×2=9600", () => {
    const c = makeComfCtx();
    const s = comf141Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｖ]).toBe(200);
    expect(s[SOURCE_ID.苦痛]).toBe(11250);
    expect(s[SOURCE_ID.反感]).toBe(9600);
    expect(s[SOURCE_ID.露出]).toBe(100);
    expect(s[SOURCE_ID.屈従]).toBe(1200);
    expect(s[SOURCE_ID.逸脱]).toBe(1200);
  });

  it("experienced + lubed (Ｖ経験 300, 潤滑 10000): 苦痛 1500×1.2×1=1800, 反感 1200×2×1=2400", () => {
    const c = makeComfCtx();
    c.t.state.EXP[EXP_ID.Ｖ経験] = 300; // ≥ EXPLV5(200) → ×1.2/×2
    c.t.state.PALAM[PALAM_ID.潤滑] = 10000; // ≥10000 → ×1/×1
    const s = comf141Def.buildSources(c);
    expect(s[SOURCE_ID.苦痛]).toBe(1800);
    expect(s[SOURCE_ID.反感]).toBe(2400);
  });

  it("body: target 体力 -300/気力 -150, Ｖ経験 +24, 異常経験 +1, Ｖ拡張経験 +5", () => {
    const c = makeComfCtx();
    c.t.state.BASE[BASE_ID.体力] = 2000;
    c.t.state.BASE[BASE_ID.気力] = 2000;
    comf141Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(1700);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(1850);
    expect(c.t.state.EXP[EXP_ID.Ｖ経験]).toBe(24);
    expect(c.t.state.EXP[EXP_ID.異常経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.Ｖ拡張経験]).toBe(5);
  });
});

describe("comf142 (アナルフィスト) — Ａ fist", () => {
  it("clean target (経験0/潤滑0): 苦痛 1500×3×3=13500, 反感 1200×4×2=9600", () => {
    const c = makeComfCtx();
    const s = comf142Def.buildSources(c);
    expect(s[SOURCE_ID.快Ａ]).toBe(200);
    expect(s[SOURCE_ID.苦痛]).toBe(13500);
    expect(s[SOURCE_ID.反感]).toBe(9600);
  });

  it("body: Ａ経験 +24, Ａ拡張経験 +5", () => {
    const c = makeComfCtx();
    comf142Def.body!(c);
    expect(c.t.state.EXP[EXP_ID.Ａ経験]).toBe(24);
    expect(c.t.state.EXP[EXP_ID.Ａ拡張経験]).toBe(5);
    expect(c.t.state.EXP[EXP_ID.異常経験]).toBe(1);
  });
});

describe("comf146 (浣腸器＋プラグ) — anal enema", () => {
  it("base SOURCE (no ladder): 快Ａ300/苦痛500/不潔500/反感500", () => {
    const c = makeComfCtx();
    const s = comf146Def.buildSources(c);
    expect(s[SOURCE_ID.快Ａ]).toBe(300);
    expect(s[SOURCE_ID.苦痛]).toBe(500);
    expect(s[SOURCE_ID.不潔]).toBe(500);
    expect(s[SOURCE_ID.反感]).toBe(500);
    expect(s[SOURCE_ID.鬱屈]).toBeUndefined(); // clean talent → no 鬱屈
  });

  it("鬱屈 +500 when 自己愛<0", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.自己愛]: -1 } });
    const s = comf146Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(500);
  });

  it("body: 体力 -60/気力 -150, Ａ経験 +4", () => {
    const c = makeComfCtx();
    c.t.state.BASE[BASE_ID.体力] = 500;
    c.t.state.BASE[BASE_ID.気力] = 500;
    comf146Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(440);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(350);
    expect(c.t.state.EXP[EXP_ID.Ａ経験]).toBe(4);
  });
});

describe("comf147 (拡張バルーン) — inverted EXP ladder", () => {
  it("clean target (経験0/潤滑0): 苦痛 800×3×1.2=2880, 反感 700×3×2=4200", () => {
    const c = makeComfCtx();
    const s = comf147Def.buildSources(c);
    expect(s[SOURCE_ID.快Ａ]).toBe(200);
    expect(s[SOURCE_ID.苦痛]).toBe(2880);
    expect(s[SOURCE_ID.反感]).toBe(4200);
  });

  it("experienced (Ａ経験 300): 苦痛 shrinks ×0.2; lubed 潤滑 10000 ×0.2", () => {
    const c = makeComfCtx();
    c.t.state.EXP[EXP_ID.Ａ経験] = 300; // ≥200 → ×0.2/×1
    c.t.state.PALAM[PALAM_ID.潤滑] = 10000; // ≥10000 → ×0.2/×1
    const s = comf147Def.buildSources(c);
    // 800 × 0.2 = 160 → trunc 160; × 0.2 = 32.
    expect(s[SOURCE_ID.苦痛]).toBe(32);
    // 反感 700 × 1 × 1 = 700.
    expect(s[SOURCE_ID.反感]).toBe(700);
  });

  it("body: Ａ経験 +4, Ａ拡張経験 +1", () => {
    const c = makeComfCtx();
    comf147Def.body!(c);
    expect(c.t.state.EXP[EXP_ID.Ａ経験]).toBe(4);
    expect(c.t.state.EXP[EXP_ID.Ａ拡張経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.異常経験]).toBe(1);
  });
});

describe("comf148 (アナル電極) — high-magnitude", () => {
  it("clean target (経験0/潤滑0): 苦痛 1500×3×3=13500, 反感 1200×4×2=9600", () => {
    const c = makeComfCtx();
    const s = comf148Def.buildSources(c);
    expect(s[SOURCE_ID.快Ａ]).toBe(500);
    expect(s[SOURCE_ID.苦痛]).toBe(13500);
    expect(s[SOURCE_ID.反感]).toBe(9600);
    expect(s[SOURCE_ID.屈従]).toBe(800);
  });

  it("鬱屈 +1200 when 抵抗", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.抵抗]: 1 } });
    const s = comf148Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(1200);
  });

  it("body: 体力 -300/気力 -450, Ａ経験 +4", () => {
    const c = makeComfCtx();
    c.t.state.BASE[BASE_ID.体力] = 2000;
    c.t.state.BASE[BASE_ID.気力] = 2000;
    comf148Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(1700);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(1550);
    expect(c.t.state.EXP[EXP_ID.Ａ経験]).toBe(4);
  });
});
