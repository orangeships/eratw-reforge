/**
 * Phase 7 — COMF130 正常位される. される系 family sibling test.
 *
 * Pins the dual-SOURCE shape from `COMF130 正常位される.ERB`: target SOURCE
 * (快Ｃ 400 + 性行動 500 + 屈従 1000 + 逸脱 500 + 反感 500), master SOURCE
 * (快Ｖ 300), DOWNBASE (master 40/60, target 80/120), EXP grants (master
 * Ｖ性交経験 +1, target 挿入経験 +1, no 愛情経験).
 */
import { describe, it, expect } from "vitest";
import {
  comf130Def,
  comf130HandlerEntry,
} from "../../../../runtime/command/comf/defs/comf130.js";
import { emptyCharaSlotState } from "../../../../runtime/state/index.js";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
  TEQUIP_ID,
} from "../../../../runtime/state/settlement.js";
import { buildEmptyGameState, seedHResources } from "../../_helpers/build-game-state.js";
import { makeComfCtx } from "./_ctx.js";

describe("COMF130 正常位される — ComfDef", () => {
  it("params: target-directed, no roll, no TIME, master DOWNBASE 体力40/気力60", () => {
    expect(comf130Def.commandNo).toBe(130);
    expect(comf130Def.timeCost).toBe(0);
    expect(comf130Def.greatThreshold).toBe(0);
    expect(comf130Def.failThreshold).toBe(101);
    expect(comf130Def.downbase).toEqual({
      [BASE_ID.体力]: 40,
      [BASE_ID.気力]: 60,
    });
  });

  it("buildSources (target / dominant): 快Ｃ400 / 性行動500 / 屈従1000 / 逸脱500 / 反感500", () => {
    expect(comf130Def.buildSources(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ｃ]: 400,
      [SOURCE_ID.性行動]: 500,
      [SOURCE_ID.屈従]: 1000,
      [SOURCE_ID.逸脱]: 500,
      [SOURCE_ID.反感]: 500,
    });
  });

  it("adds 鬱屈 700 when target has 自己愛 < 0", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.自己愛]: -1 } });
    expect(comf130Def.buildSources(c)[SOURCE_ID.鬱屈]).toBe(700);
  });

  it("body: target shares BASE drain 体力-80/気力-120", () => {
    const c = makeComfCtx({});
    comf130Def.body?.(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(-80);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(-120);
  });

  it("body EXP: master Ｖ性交経験+1; target 挿入経験+1; no 愛情経験", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.恋慕]: 5 } });
    comf130Def.body?.(c);
    expect(c.master.state.EXP[EXP_ID.Ｖ性交経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.挿入経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.愛情経験] ?? 0).toBe(0);
  });

  it("buildMasterSources: master 快Ｖ 300", () => {
    expect(comf130Def.buildMasterSources?.(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ｖ]: 300,
    });
  });

  it("bathMatRequired: 浴室PLAY without 塑料地墊 → execCheck blocked", () => {
    expect(comf130Def.bathMatRequired).toBe(true);
    const s = buildEmptyGameState();
    s.charas[1] = { charaNum: 1, location: "", state: emptyCharaSlotState() };
    // Pay the DOWNBASE so the bath-mat gate is the only thing under test —
    // otherwise execCheck refuses on resources and every arm "blocks".
    seedHResources(s, 1);
    s.charas[1]!.state.TEQUIP[TEQUIP_ID.浴室PLAY] = 1;
    const rng = { next: () => 0, int: () => 0, pick: <T>(items: readonly T[]) => items[0]! };
    expect(comf130HandlerEntry.execCheck!({ state: s, actor: 0, target: 1, commandNo: 130, rng, now: () => 0 }).ok).toBe(false);
  });

  it("浴室PLAY with 塑料地墊 → allowed", () => {
    const s = buildEmptyGameState();
    s.charas[1] = { charaNum: 1, location: "", state: emptyCharaSlotState() };
    // Pay the DOWNBASE so the bath-mat gate is the only thing under test —
    // otherwise execCheck refuses on resources and every arm "blocks".
    seedHResources(s, 1);
    s.charas[1]!.state.TEQUIP[TEQUIP_ID.浴室PLAY] = 1;
    s.items = { 20: 1 };
    const rng = { next: () => 0, int: () => 0, pick: <T>(items: readonly T[]) => items[0]! };
    expect(comf130HandlerEntry.execCheck!({ state: s, actor: 0, target: 1, commandNo: 130, rng, now: () => 0 }).ok).toBe(true);
  });

  it("非浴室PLAY → 不需地垫", () => {
    const s = buildEmptyGameState();
    s.charas[1] = { charaNum: 1, location: "", state: emptyCharaSlotState() };
    // Pay the DOWNBASE so the bath-mat gate is the only thing under test —
    // otherwise execCheck refuses on resources and every arm "blocks".
    seedHResources(s, 1);
    const rng = { next: () => 0, int: () => 0, pick: <T>(items: readonly T[]) => items[0]! };
    expect(comf130HandlerEntry.execCheck!({ state: s, actor: 0, target: 1, commandNo: 130, rng, now: () => 0 }).ok).toBe(true);
  });
});
