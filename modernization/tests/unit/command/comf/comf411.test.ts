/**
 * Phase 7 — COMF411 戦闘訓練. Chore-help family SIBLING test.
 *
 * Deliberately lean: the family skeleton (master-centric optional-target
 * factory path, the universal 好感度 bonus) is already pinned by
 * comf412.test. This file only pins what is BESPOKE to 411 — its 親密
 * bracket, base 400, target-side BASE drain, and 戦闘経験 grants — which
 * is the whole point of the exemplar approach: a sibling's test surface
 * is small.
 */
import { describe, it, expect } from "vitest";
import { comf411Def } from "../../../../runtime/command/comf/defs/comf411.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  EXP_ID,
  SOURCE_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";

const COMBAT_EXP = EXP_ID.戦闘経験;

describe("COMF411 戦闘訓練 — ComfDef (sibling)", () => {
  it("params: master-centric, TIME 60, CASE-0 master DOWNBASE 200/200", () => {
    expect(comf411Def.commandNo).toBe(411);
    expect(comf411Def.requiresTarget).toBe(false);
    expect(comf411Def.timeCost).toBe(60);
    expect(comf411Def.downbase).toEqual({
      [BASE_ID.体力]: 200,
      [BASE_ID.気力]: 200,
    });
  });

  it("buildSources: clean helper → 歓楽 900 (base 400 + 親密≤5 arm's 500)", () => {
    // The 親密 bracket's first arm (≤5) adds 500 + 親密*60 even at 親密0,
    // so a fresh helper is 400 + 500 = 900 (NOT just the base 400).
    expect(comf411Def.buildSources(makeComfCtx({}))).toEqual({
      [SOURCE_ID.歓楽]: 900,
    });
  });

  it("buildSources: 親密3 (≤5 arm: 500+3*60) + 好感度1000 (universal: 666)", () => {
    // 400 + (500 + 180) + (500 + trunc(500/3)=666) = 400 + 680 + 666 = 1746.
    const c = makeComfCtx({
      abl: { [ABL_ID.親密]: 3 },
      cflag: { [CFLAG_ID.好感度]: 1000 },
    });
    expect(comf411Def.buildSources(c)).toEqual({ [SOURCE_ID.歓楽]: 1746 });
  });

  it("buildSources: 親密10 (≤11 arm: 1000+10*75)", () => {
    // 400 + (1000 + 750) = 2150.
    const c = makeComfCtx({ abl: { [ABL_ID.親密]: 10 } });
    expect(comf411Def.buildSources(c)).toEqual({ [SOURCE_ID.歓楽]: 2150 });
  });

  it("buildSources empty when no helper / asleep", () => {
    expect(comf411Def.buildSources(makeComfCtx({ hasTarget: false }))).toEqual({});
    expect(
      comf411Def.buildSources(makeComfCtx({ cflag: { [CFLAG_ID.睡眠]: 1 } })),
    ).toEqual({});
  });

  it("body: target shares the CASE-0 BASE drain (体力/気力 -200)", () => {
    const c = makeComfCtx({});
    comf411Def.body?.(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(-200);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(-200);
  });

  it("body EXP: equal 戦闘能力 → master +2, target +3 (cm≥ct grants target +2)", () => {
    // master: line184 +1, line79 +1 = 2. target: line50 (cm≥ct) +2, line80 +1 = 3.
    const c = makeComfCtx({});
    comf411Def.body?.(c);
    expect(c.master.state.EXP[COMBAT_EXP]).toBe(2);
    expect(c.t.state.EXP[COMBAT_EXP]).toBe(3);
  });

  it("body EXP: helper far stronger (cm 0 < ct 5 - 2) → master +1 bonus", () => {
    // cm<ct so no line50 target+2; cm<ct-2 → master+1 (line56).
    // master: line184 +1, line56 +1, line79 +1 = 3. target: line80 +1 = 1.
    const c = makeComfCtx({
      masterAbl: { [ABL_ID.战斗能力]: 0 },
      abl: { [ABL_ID.战斗能力]: 5 },
    });
    comf411Def.body?.(c);
    expect(c.master.state.EXP[COMBAT_EXP]).toBe(3);
    expect(c.t.state.EXP[COMBAT_EXP]).toBe(1);
  });

  it("body alone: master 戦闘経験 +1 only, no target drain", () => {
    const c = makeComfCtx({ hasTarget: false });
    comf411Def.body?.(c);
    expect(c.master.state.EXP[COMBAT_EXP]).toBe(1);
  });

  it("applies a borrowed guide and consumes exactly one sports drink", () => {
    const c = makeComfCtx({ hasTarget: false });
    c.ctx.state.items = { 101: 1, 251: 2 };
    c.next.items = { ...c.ctx.state.items };
    comf411Def.body?.(c);
    expect(c.master.state.EXP[COMBAT_EXP]).toBe(2);
    expect(c.master.state.BASE[BASE_ID.体力]).toBe(50);
    expect(c.master.state.BASE[BASE_ID.気力]).toBe(50);
    expect(c.next.items).toEqual({ 101: 1, 251: 1 });
    expect(c.ctx.state.items).toEqual({ 101: 1, 251: 2 });
  });

  it("uses Chinese fallback prose if the original common/character text is unavailable", () => {
    expect(comf411Def.narration(makeComfCtx({}), 0)).toContain("进行了战斗训练");
    expect(comf411Def.narration(makeComfCtx({}), 0)).not.toMatch(/trained/i);
  });
});
