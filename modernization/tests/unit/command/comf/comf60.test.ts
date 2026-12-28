/**
 * Phase 7 — COMF60 正常位. Positions family (体位系 60-71) exemplar test.
 *
 * Pins the target-side normal-mode core read from `COMF60 正常位.ERB`: the
 * target SOURCE set, master+target DOWNBASE split, and the EXP grants
 * (incl. 愛情経験 scaling with 恋慕). Master-side pleasure (快Ｃ) and the
 * STAIN/PAIN/処女 subsystems are deferred (documented in comf60.ts).
 */
import { describe, it, expect } from "vitest";
import { comf60Def, comf60HandlerEntry } from "../../../../runtime/command/comf/defs/comf60.js";
import { comf40HandlerEntry } from "../../../../runtime/command/comf/defs/comf40.js";
import {
  ABL_ID,
  BASE_ID,
  EXP_ID,
  PALAM_ID,
  SOURCE_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import type { CommandContext } from "../../../../runtime/command/index.js";

const zeroRng = { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! };

describe("COMF60 正常位 — ComfDef (positions exemplar)", () => {
  it("params: target-directed, no roll, no TIME, master DOWNBASE 体力40/気力40", () => {
    expect(comf60Def.commandNo).toBe(60);
    expect(comf60Def.timeCost).toBe(0);
    expect(comf60Def.greatThreshold).toBe(0);
    expect(comf60Def.failThreshold).toBe(101);
    expect(comf60Def.downbase).toEqual({
      [BASE_ID.体力]: 40,
      [BASE_ID.気力]: 40,
    });
  });

  it("buildSources (target-side): 快Ｖ300 / 情愛150 / 苦痛500 / 露出50 / 反感300", () => {
    expect(comf60Def.buildSources(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ｖ]: 300,
      [SOURCE_ID.情愛]: 150,
      [SOURCE_ID.苦痛]: 500,
      [SOURCE_ID.露出]: 50,
      [SOURCE_ID.反感]: 300,
    });
  });

  it("body: target shares BASE drain 体力-50/気力-60", () => {
    const c = makeComfCtx({});
    expect(comf60Def.targetDownbase).toEqual({ [BASE_ID.体力]: 50, [BASE_ID.気力]: 60 });
    comf60Def.body?.(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBeUndefined();
    expect(c.t.state.BASE[BASE_ID.気力]).toBeUndefined();
  });

  it("body EXP: master 挿入経験+1; target Ｖ経験+1, Ｖ性交経験+1", () => {
    const c = makeComfCtx({});
    comf60Def.body?.(c);
    expect(c.master.state.EXP[EXP_ID.挿入経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.Ｖ経験]).toBe(1);
    expect(c.t.state.EXP[EXP_ID.Ｖ性交経験]).toBe(1);
  });

  it("body: 愛情経験 scales with target 恋慕 (×2); 0 when no 恋慕", () => {
    const c0 = makeComfCtx({});
    comf60Def.body?.(c0);
    expect(c0.t.state.EXP[EXP_ID.愛情経験]).toBe(0); // 恋慕 0 → +0

    const c2 = makeComfCtx({ talent: { [TALENT_ID.恋慕]: 2 } });
    comf60Def.body?.(c2);
    expect(c2.t.state.EXP[EXP_ID.愛情経験]).toBe(4); // 2 * 2
  });

  it("buildMasterSources: master 快Ｃ 400 (B1b dual-participant)", () => {
    expect(comf60Def.buildMasterSources?.(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ｃ]: 400,
    });
  });
});

describe("COMF60 正常位 — handler (B1b dual-participant settlement)", () => {
  it("master's 快Ｃ now persists to master PALAM (was dropped before B1b)", () => {
    const state = buildEmptyGameState();
    state.charas[1] = {
      charaNum: 1,
      location: "0",
      state: { ...emptyCharaSlotState() },
    };
    state.master.state.BASE[BASE_ID.体力] = 40;
    state.master.state.BASE[BASE_ID.気力] = 40;
    state.charas[1]!.state.BASE[BASE_ID.体力] = 50;
    state.charas[1]!.state.BASE[BASE_ID.気力] = 60;
    const ctx: CommandContext = {
      state, actor: 0, target: 1, commandNo: 60, rng: zeroRng, now: () => 0,
    };
    const before = state.master.state.PALAM[PALAM_ID.快Ｃ] ?? 0;
    const result = comf60HandlerEntry.handler(ctx);

    expect(result.outcome).toBe("ok");
    // Master pleasure persisted (the B1b win). Exact value traces the
    // pre-scalers (favor/technique/reason for a clean master) applied to
    // 快Ｃ 400, then the 快Ｃ converter's 欲情0 bracket ×0.8.
    expect(result.state.master.state.PALAM[PALAM_ID.快Ｃ]).toBeGreaterThan(before);
  });

  it("single-participant (no buildMasterSources) commands don't touch master PALAM", () => {
    // COMF40 ローター has no buildMasterSources — its handler leaves master
    // pleasure untouched (regression guard for the factory branch).
    const state = buildEmptyGameState();
    state.charas[1] = { charaNum: 1, location: "0", state: { ...emptyCharaSlotState() } };
    const ctx: CommandContext = {
      state, actor: 0, target: 1, commandNo: 40, rng: zeroRng, now: () => 0,
    };
    const before = state.master.state.PALAM[PALAM_ID.快Ｃ] ?? 0;
    const result = comf40HandlerEntry.handler(ctx);
    expect(result.state.master.state.PALAM[PALAM_ID.快Ｃ] ?? 0).toBe(before);
  });
});
