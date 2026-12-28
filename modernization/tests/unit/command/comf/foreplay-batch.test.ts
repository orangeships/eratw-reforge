/**
 * Phase 7 (Wave 4c) — foreplay/positions ComfDef batch (9/22/79).
 *
 * Pins 9 自慰 (humiliation SOURCE + EXP), 22 誘い受ける (master 受虐属性
 * SELECTCASE ladder), and 79 小人オナホ (処女 + 拡張/受虐 conditional arms,
 * master dual-SOURCE).
 */
import { describe, it, expect } from "vitest";
import {
  ABL_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf9Def } from "../../../../runtime/command/comf/defs/comf9.js";
import { comf22Def } from "../../../../runtime/command/comf/defs/comf22.js";
import { comf79Def } from "../../../../runtime/command/comf/defs/comf79.js";

describe("comf9 (自慰) — commanded masturbation", () => {
  it("base SOURCE: 快Ｃ80/快Ｂ80/恐怖200/露出400/屈従500/逸脱300/反感250", () => {
    const c = makeComfCtx();
    const s = comf9Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｃ]).toBe(80);
    expect(s[SOURCE_ID.快Ｂ]).toBe(80);
    expect(s[SOURCE_ID.恐怖]).toBe(200);
    expect(s[SOURCE_ID.露出]).toBe(400);
    expect(s[SOURCE_ID.屈従]).toBe(500);
    expect(s[SOURCE_ID.反感]).toBe(250);
    expect(s[SOURCE_ID.鬱屈]).toBeUndefined();
  });

  it("鬱屈 +400 when 抵抗", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.抵抗]: 1 } });
    expect(comf9Def.buildSources(c)[SOURCE_ID.鬱屈]).toBe(400);
  });

  it("body: 自慰経験 +1, 調教自慰経験 +1 (base path)", () => {
    const c = makeComfCtx();
    comf9Def.body!(c);
    expect(c.t.state.EXP[EXP_ID.自慰経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.調教自慰経験]).toBe(1);
  });
});

describe("comf22 (誘い受ける) — master 受虐属性 ladder", () => {
  it("clean master (受虐属性 0): 露出 200×0.8=160, 液体 0, 欲情 0", () => {
    const c = makeComfCtx();
    const m = comf22Def.buildMasterSources!(c);
    expect(m[SOURCE_ID.露出]).toBe(160);
    expect(m[SOURCE_ID.液体]).toBe(0);
    expect(m[SOURCE_ID.欲情]).toBe(0);
  });

  it("受虐属性 5: 露出 200×1.7=340, 液体 150, 欲情 250", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.受虐属性]: 5 } });
    const m = comf22Def.buildMasterSources!(c);
    expect(m[SOURCE_ID.露出]).toBe(340);
    expect(m[SOURCE_ID.液体]).toBe(150);
    expect(m[SOURCE_ID.欲情]).toBe(250);
  });

  it("受虐属性 ≥10 (else): 露出 200×3=600, 液体 500, 欲情 500", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.受虐属性]: 12 } });
    const m = comf22Def.buildMasterSources!(c);
    expect(m[SOURCE_ID.露出]).toBe(600);
    expect(m[SOURCE_ID.液体]).toBe(500);
  });

  it("受虐狂 TALENT: 露出 ×2.5 (160→400), 液体/欲情 ×1.2", () => {
    const c = makeComfCtx({
      masterAbl: { [ABL_ID.受虐属性]: 5 },
    });
    c.master.state.TALENT[TALENT_ID.受虐狂] = 1;
    const m = comf22Def.buildMasterSources!(c);
    // 340 × 2.5 = 850; 液体 150 × 1.2 = 180; 欲情 250 × 1.2 = 300.
    expect(m[SOURCE_ID.露出]).toBe(850);
    expect(m[SOURCE_ID.液体]).toBe(180);
    expect(m[SOURCE_ID.欲情]).toBe(300);
  });

  it("target gets 露出 100", () => {
    const c = makeComfCtx();
    expect(comf22Def.buildSources(c)[SOURCE_ID.露出]).toBe(100);
  });
});

describe("comf79 (小人オナホ) — dwarf sleeve", () => {
  it("clean non-virgin: 快Ｖ50/苦痛1200/恐怖1600/屈従1800/露出50; master 快Ｃ 50", () => {
    const c = makeComfCtx();
    const s = comf79Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｖ]).toBe(50);
    expect(s[SOURCE_ID.苦痛]).toBe(1200);
    expect(s[SOURCE_ID.恐怖]).toBe(1600);
    expect(s[SOURCE_ID.屈従]).toBe(1800);
    expect(s[SOURCE_ID.露出]).toBe(50);
    expect(comf79Def.buildMasterSources!(c)[SOURCE_ID.快Ｃ]).toBe(50);
  });

  it("処女==1: 苦痛 +2000 (→3200), 反感 +3000 (→3900)", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.処女]: 1 } });
    const s = comf79Def.buildSources(c);
    expect(s[SOURCE_ID.苦痛]).toBe(3200);
    expect(s[SOURCE_ID.反感]).toBe(3900); // 900 + 3000
  });

  it("拡張経験>50 && 受虐>3: 快Ｖ +600, master 快Ｃ +500", () => {
    const c = makeComfCtx({ abl: { [ABL_ID.受虐属性]: 4 } });
    c.t.state.EXP[EXP_ID.Ｖ拡張経験] = 60;
    expect(comf79Def.buildSources(c)[SOURCE_ID.快Ｖ]).toBe(650);
    expect(comf79Def.buildMasterSources!(c)[SOURCE_ID.快Ｃ]).toBe(550);
  });

  it("body: PLAYER 挿入経験++, target Ｖ性交経験++ / Ｖ拡張経験++", () => {
    const c = makeComfCtx();
    comf79Def.body!(c);
    expect(c.master.state.EXP[EXP_ID.挿入経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.Ｖ性交経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.Ｖ拡張経験]).toBe(1);
  });
});
