/**
 * Phase 7B — COMF316 指挿れ. Coefficient-exact ComfDef test.
 *
 * Pins the per-command extraction (SOURCE base map, branching on
 * TALENT:処女, 鬱屈 conditional, outcomeMul, params, body EXP write)
 * read from `COMF316 指挿れ.ERB`. The shared SOURCE→PALAM→好感
 * settlement is covered by talk/headpat, not here.
 *
 * All expected numbers are hand-computed from the ERB's 通常 arm
 * (ELSE block, TFLAG:192 == 0):
 *
 *   **処女 (TALENT:処女 > 0):**
 *     SOURCE:快Ｖ  = 60
 *     SOURCE:情愛  = 150
 *     SOURCE:苦痛  = 250
 *     SOURCE:欲情  = 200
 *     SOURCE:露出  = 350
 *     SOURCE:逸脱  = 300
 *     SOURCE:反感  = 1000
 *
 *   **非処女 (TALENT:処女 == 0 || == -1):**
 *     SOURCE:快Ｖ  = 120
 *     SOURCE:情愛  = 150
 *     SOURCE:苦痛  = 250
 *     SOURCE:欲情  = 200
 *     SOURCE:露出  = 250
 *     SOURCE:逸脱  = 150
 *     SOURCE:反感  = 800
 *
 *   **鬱屈 (conditional):**
 *     IF TALENT:自己愛<0 || TALENT:抵抗≠0 → += 20
 *     SIF TALENT:処女 nested → += 10
 *     処女+抵抗: 30, 非処女+抵抗: 20, neither: 0
 */

import { describe, it, expect } from "vitest";
import { comf316Def } from "../../../../runtime/command/comf/defs/comf316.js";
import { comf313HandlerEntry } from "../../../../runtime/command/comf/defs/comf313.js";
import { comf316HandlerEntry } from "../../../../runtime/command/comf/defs/comf316.js";
import { MUL_NONE } from "../../../../runtime/command/comf/comf-def.js";
import type { CommandContext } from "../../../../runtime/command/types.js";
import { BASE_ID, CFLAG_ID, SOURCE_ID } from "../../../../runtime/state/settlement.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import { makeComfCtx } from "./_ctx.js";

/** TALENT id for 処女 (virginity). */
const TALENT_SHOJO = 0;
/** TALENT id for 自己愛 (self-love/narcissism). */
const TALENT_JIKOAI = 31;
/** TALENT id for 抵抗 (resistance). */
const TALENT_TEIKOU = 32;
/** EXP id for 手淫経験 (manual experience). */
const EXP_SHUNIN = 24;

describe("COMF316 指挿れ — ComfDef", () => {
  it("matches COMF313 chest caress at intimacy levels 1 and 2", () => {
    const state = buildEmptyGameState();
    state.master.state.BASE[BASE_ID.気力] = 100;
    state.charas[1] = {
      charaNum: 1,
      location: "神社",
      state: emptyCharaSlotState(),
    };
    state.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 20_000;
    state.charas[1]!.state.CFLAG[CFLAG_ID.信頼度] = 400;

    const context = (commandNo: number): CommandContext => ({
      state,
      actor: 0,
      target: 1,
      commandNo,
      rng: { next: () => 0, int: () => 0, pick: <T>(items: readonly T[]) => items[0]! },
      now: () => 0,
    });

    expect(comf313HandlerEntry.execCheck!(context(313))).toMatchObject({ ok: false });
    expect(comf316HandlerEntry.execCheck!(context(316))).toMatchObject({ ok: false });

    state.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 60_000;
    expect(comf313HandlerEntry.execCheck!(context(313))).toMatchObject({ ok: true });
    expect(comf316HandlerEntry.execCheck!(context(316))).toMatchObject({ ok: true });
  });

  it("params: command 316, timeCost 5, failThreshold 100 (no RAND in ERB)", () => {
    expect(comf316Def.commandNo).toBe(316);
    expect(comf316Def.timeCost).toBe(5);
    expect(comf316Def.maxRoll).toBe(100);
    expect(comf316Def.greatThreshold).toBe(5);
    expect(comf316Def.failThreshold).toBe(100);
  });

  it("buildSources clean virgin target (all TALENT 0 → 処女=0 not>0 → non-virgin)", () => {
    // TALENT:処女=0 → `!TALENT:処女` is true → non-virgin branch
    // 快Ｖ: 120, 情愛: 150, 苦痛: 250, 欲情: 200, 露出: 250, 逸脱: 150, 反感: 800
    // 鬱屈: 自己愛=0 not<0, 抵抗=0 → false → 0
    const c = makeComfCtx({});
    expect(comf316Def.buildSources(c)).toEqual({
      [SOURCE_ID.快Ｖ]: 120,
      [SOURCE_ID.情愛]: 150,
      [SOURCE_ID.苦痛]: 250,
      [SOURCE_ID.欲情]: 200,
      [SOURCE_ID.露出]: 250,
      [SOURCE_ID.逸脱]: 150,
      [SOURCE_ID.反感]: 800,
      [SOURCE_ID.鬱屈]: 0,
    });
  });

  it("buildSources virgin target (TALENT:処女=1, TALENT:自己愛=-1)", () => {
    // TALENT:処女=1 > 0 → virgin branch
    // 快Ｖ: 60, 情愛: 150, 苦痛: 250, 欲情: 200, 露出: 350, 逸脱: 300, 反感: 1000
    // 鬱屈: 自己愛=-1 < 0 → 20 + (isVirgin → +10) = 30
    const c = makeComfCtx({
      talent: { [TALENT_SHOJO]: 1, [TALENT_JIKOAI]: -1 },
    });
    expect(comf316Def.buildSources(c)).toEqual({
      [SOURCE_ID.快Ｖ]: 60,
      [SOURCE_ID.情愛]: 150,
      [SOURCE_ID.苦痛]: 250,
      [SOURCE_ID.欲情]: 200,
      [SOURCE_ID.露出]: 350,
      [SOURCE_ID.逸脱]: 300,
      [SOURCE_ID.反感]: 1000,
      [SOURCE_ID.鬱屈]: 30,
    });
  });

  it("buildSources non-virgin (TALENT:処女=-1) with TALENT:抵抗=1", () => {
    // TALENT:処女=-1 → `TALENT:処女 -1` is true → non-virgin branch
    // 快Ｖ: 120, 情愛: 150, 苦痛: 250, 欲情: 200, 露出: 250, 逸脱: 150, 反感: 800
    // 鬱屈: 抵抗=1 ≠ 0 → 20 (no virgin bonus)
    const c = makeComfCtx({
      talent: { [TALENT_SHOJO]: -1, [TALENT_TEIKOU]: 1 },
    });
    expect(comf316Def.buildSources(c)).toEqual({
      [SOURCE_ID.快Ｖ]: 120,
      [SOURCE_ID.情愛]: 150,
      [SOURCE_ID.苦痛]: 250,
      [SOURCE_ID.欲情]: 200,
      [SOURCE_ID.露出]: 250,
      [SOURCE_ID.逸脱]: 150,
      [SOURCE_ID.反感]: 800,
      [SOURCE_ID.鬱屈]: 20,
    });
  });

  it("buildSources virgin (TALENT:処女=1) with no resistance → 鬱屈=0", () => {
    // 処女=1 > 0 → virgin branch
    // 鬱屈: 自己愛=0 not<0, 抵抗=0 → 0
    const c = makeComfCtx({
      talent: { [TALENT_SHOJO]: 1 },
    });
    expect(comf316Def.buildSources(c)).toEqual({
      [SOURCE_ID.快Ｖ]: 60,
      [SOURCE_ID.情愛]: 150,
      [SOURCE_ID.苦痛]: 250,
      [SOURCE_ID.欲情]: 200,
      [SOURCE_ID.露出]: 350,
      [SOURCE_ID.逸脱]: 300,
      [SOURCE_ID.反感]: 1000,
      [SOURCE_ID.鬱屈]: 0,
    });
  });

  it("buildSources non-virgin (TALENT:処女=0) with TALENT:自己愛=-1", () => {
    // 処女=0 → non-virgin branch
    // 鬱屈: 自己愛=-1 < 0 → 20 (no virgin bonus since isVirgin=false)
    const c = makeComfCtx({
      talent: { [TALENT_SHOJO]: 0, [TALENT_JIKOAI]: -1 },
    });
    expect(comf316Def.buildSources(c)).toEqual({
      [SOURCE_ID.快Ｖ]: 120,
      [SOURCE_ID.情愛]: 150,
      [SOURCE_ID.苦痛]: 250,
      [SOURCE_ID.欲情]: 200,
      [SOURCE_ID.露出]: 250,
      [SOURCE_ID.逸脱]: 150,
      [SOURCE_ID.反感]: 800,
      [SOURCE_ID.鬱屈]: 20,
    });
  });

  it("outcomeMul: all sources are MUL_NONE (no outcome-based TIMES in ERB)", () => {
    const om = comf316Def.outcomeMul!;
    expect(om[SOURCE_ID.快Ｖ]).toBe(MUL_NONE);
    expect(om[SOURCE_ID.情愛]).toBe(MUL_NONE);
    expect(om[SOURCE_ID.苦痛]).toBe(MUL_NONE);
    expect(om[SOURCE_ID.欲情]).toBe(MUL_NONE);
    expect(om[SOURCE_ID.露出]).toBe(MUL_NONE);
    expect(om[SOURCE_ID.逸脱]).toBe(MUL_NONE);
    expect(om[SOURCE_ID.反感]).toBe(MUL_NONE);
    expect(om[SOURCE_ID.鬱屈]).toBe(MUL_NONE);
  });

  it("favorBias is undefined (no TFLAG:97 pre-seed brackets in ERB)", () => {
    expect(comf316Def.favorBias).toBeUndefined();
  });

  it("body writes EXP:PLAYER:手淫経験 += 1 (EXP id 24)", () => {
    const c = makeComfCtx({});
    // Master EXP starts empty {} → after body: EXP[24] = 1
    comf316Def.body?.(c);
    expect(c.master.state.EXP[EXP_SHUNIN]).toBe(1);
  });
});
