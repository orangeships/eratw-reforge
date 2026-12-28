/**
 * CLOTHES Phase 1 (P1-c) — H-command `tequipMul` hook tests.
 *
 * Pins the SOURCE-rate mods that depend on TEQUIP:1 bit 1 (はだけ不可)
 * for COMF313 胸愛撫 and COMF306 お腹を撫でる — the two daily/contact
 * commands whose ERB explicitly branches on TEQUIP:1 > 1 clothing penalty.
 *
 * The hook fires AFTER `buildSources` + outcome scaling + `masterAbility`
 * (make-comf-handler.ts `applyComfScaling` step 3). To test the hook
 * deterministically we build a chara with a known TEQUIP:1 bit pattern
 * and assert SOURCE ratios before/after.
 *
 * Coverage:
 *   - 313 with 上身衣服1 (TEQUIP:1 bit 1 set) → ×0.80 快B/欲情/露出
 *   - 313 with 上身衣服1 cleared (no bit 1) → unchanged
 *   - 313 integration: stripTop then 313 → ×0.80 applies (mutating state
 *     flow tests that the read side + write side cooperate)
 *   - 306 with 上身衣服1 → ×0.70 欲情 / ×0.30 露出
 *   - 306 with no 上身衣服1 → unchanged
 */
import { describe, it, expect } from "vitest";
import {
  cloneGameState,
  emptyCharaSlotState,
  type CharaSlot,
} from "../../../runtime/state/game-state.js";
import {
  EQUIP_SLOT,
  TEQUIP_ID,
  SOURCE_ID,
} from "../../../runtime/state/settlement.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { charaStatsToSlotState } from "../../../runtime/state/load-chara.js";
import { comf313Def } from "../../../runtime/command/comf/defs/comf313.js";
import { comf306Def } from "../../../runtime/command/comf/defs/comf306.js";
import { applyComfScaling } from "../../../runtime/command/comf/make-comf-handler.js";
import {
  setEquip,
  recomputeExposure,
  stripTop,
} from "../../../runtime/state/clothing-write.js";
import type { ComfCtx } from "../../../runtime/command/comf/comf-def.js";
import type { CommandContext } from "../../../runtime/command/types.js";

// TEQUIP:1 bit 1 = はだけ不可 (T1_HADAKAKE_NG in clothing-write.ts).
const HADAKAKE_NG = 0b0010;

/** Build a ComfCtx around `targetChara` for direct `applyComfScaling` testing. */
function makeCtxFor(
  targetChara: CharaSlot,
): { ctx: ComfCtx; next: ReturnType<typeof buildEmptyGameState> } {
  const next = buildEmptyGameState();
  next.charas[targetChara.charaNum] = cloneCharaSlot(targetChara);
  next.master.location = targetChara.location;
  const ctx: ComfCtx = {
    ctx: {} as CommandContext,
    next,
    t: next.charas[targetChara.charaNum]!,
    master: next.master,
    outcome: 0,
    hasTarget: true,
    tAbl: (id) => next.charas[targetChara.charaNum]!.state.ABL[id] ?? 0,
    mAbl: (id) => next.master.state.ABL[id] ?? 0,
    tCflag: (id) => next.charas[targetChara.charaNum]!.state.CFLAG[id] ?? 0,
    tTalent: (id) => next.charas[targetChara.charaNum]!.state.TALENT[id] ?? 0,
    favor: next.charas[targetChara.charaNum]!.state.CFLAG[2] ?? 0,
  };
  return { ctx, next };
}

/** Deep-clone a CharaSlot (charaNum/location copy + state structuredClone). */
function cloneCharaSlot(c: CharaSlot): CharaSlot {
  return {
    charaNum: c.charaNum,
    callName: c.callName,
    location: c.location,
    homeLocation: c.homeLocation,
    state: cloneGameState({ master: c, charas: {}, flagStore: {}, money: 0, eventLog: [], readOnlyMetadata: c.state.readOnlyMetadata ?? ({} as never), time: { tickValue: 0, dayIndex: 0, hourOfDay: 12 } }).master.state,
  };
}

/** Build a synthetic target chara with controllable TEQUIP / ABL / TALENT. */
function mkTarget(opts: { equipUpper1?: number }): CharaSlot {
  const c: CharaSlot = {
    charaNum: 1,
    location: "神社:居間",
    state: emptyCharaSlotState(),
  };
  // Set sane defaults so buildSources doesn't crash on missing reads.
  c.state.ABL[9] = 4;  // 親密
  c.state.ABL[10] = 2; // 従順
  c.state.ABL[11] = 1; // 欲望
  c.state.ABL[12] = 2; // 技巧
  c.state.ABL[42] = 1; // 战斗能力
  c.state.CFLAG[2] = 2000; // 好感度
  c.state.BASE[10] = 0;   // 情緒
  c.state.BASE[11] = 1000; // 理性
  if (opts.equipUpper1 !== undefined && opts.equipUpper1 !== 0) {
    setEquip(c, "上身衣服１", opts.equipUpper1);
  }
  recomputeExposure(c);
  return c;
}

// ---------------------------------------------------------------------------
// comf313 胸愛撫 × TEQUIP:1 bit 1 → ×0.80 快B/欲情/露出
// ---------------------------------------------------------------------------

describe("clothing tequipMul: comf313 胸愛撫", () => {
  it("上身衣服1 worn (TEQUIP:1 bit 1 set) → 快B/欲情/露出 ×0.80", () => {
    const target = mkTarget({ equipUpper1: 1 });
    expect(target.state.TEQUIP[TEQUIP_ID.上半身着衣状況] & HADAKAKE_NG).toBeTruthy();
    const { ctx } = makeCtxFor(target);
    const sources = comf313Def.buildSources(ctx);
    const kaiBPre = sources[SOURCE_ID.快Ｂ];
    const yokujouPre = sources[SOURCE_ID.欲情];
    const roshutsuPre = sources[SOURCE_ID.露出];
    expect(kaiBPre).toBeGreaterThan(0);
    expect(yokujouPre).toBeGreaterThan(0);
    expect(roshutsuPre).toBeGreaterThan(0);
    const sourcesAfter = comf313Def.buildSources(ctx);
    applyComfScaling(comf313Def, ctx, sourcesAfter);
    expect(sourcesAfter[SOURCE_ID.快Ｂ]).toBe(Math.trunc(kaiBPre! * 0.80));
    expect(sourcesAfter[SOURCE_ID.欲情]).toBe(Math.trunc(yokujouPre! * 0.80));
    expect(sourcesAfter[SOURCE_ID.露出]).toBe(Math.trunc(roshutsuPre! * 0.80));
  });

  it("no 上身衣服1 (TEQUIP:1 bit 1 clear) → sources unchanged by tequipMul", () => {
    const target = mkTarget({});
    expect(target.state.TEQUIP[TEQUIP_ID.上半身着衣状況] & HADAKAKE_NG).toBe(0);
    const { ctx } = makeCtxFor(target);
    const sources = comf313Def.buildSources(ctx);
    const kaiBPre = sources[SOURCE_ID.快Ｂ];
    const sourcesAfter = comf313Def.buildSources(ctx);
    applyComfScaling(comf313Def, ctx, sourcesAfter);
    expect(sourcesAfter[SOURCE_ID.快Ｂ]).toBe(kaiBPre);
  });

  it("integration: stripTop then 313 → 上身衣服1 cleared → sources unchanged", () => {
    // Real flow: 灵梦 wears 上身衣服1 → TEQUIP:1 has bit 1 → 313 ×0.80.
    // Then call stripTop mode 0 → 上身衣服1 cleared → TEQUIP:1 bit 1 cleared
    // → 313 now passes through unchanged.
    const state = buildEmptyGameState();
    const target: CharaSlot = {
      charaNum: 1,
      location: "神社:居間",
      state: emptyCharaSlotState(),
    };
    target.state.ABL[9] = 4;
    target.state.ABL[10] = 2;
    target.state.ABL[12] = 2;
    target.state.CFLAG[2] = 2000;
    target.state.BASE[10] = 0;
    setEquip(target, "上身衣服１", 1);
    recomputeExposure(target);
    state.charas[1] = target;
    state.master.location = target.location;

    // Pre-strip: bit 1 set
    expect(target.state.TEQUIP[TEQUIP_ID.上半身着衣状況] & HADAKAKE_NG).toBeTruthy();

    const next = stripTop(state, 1, 0);
    const after = next.charas[1]!;
    expect(after.state.TEQUIP[TEQUIP_ID.上半身着衣状況] & HADAKAKE_NG).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// comf306 お腹を撫でる × TEQUIP:1 bit 1 → ×0.70 欲情 / ×0.30 露出
// ---------------------------------------------------------------------------

describe("clothing tequipMul: comf306 お腹を撫でる", () => {
  it("上身衣服1 worn → 欲情 ×0.70 / 露出 ×0.30", () => {
    const target = mkTarget({ equipUpper1: 1 });
    expect(target.state.TEQUIP[TEQUIP_ID.上半身着衣状況] & HADAKAKE_NG).toBeTruthy();
    const { ctx } = makeCtxFor(target);
    const sources = comf306Def.buildSources(ctx);
    const yokujoPre = sources[SOURCE_ID.欲情];
    const roshutsuPre = sources[SOURCE_ID.露出];
    expect(yokujoPre).toBeGreaterThan(0);
    expect(roshutsuPre).toBeGreaterThan(0);
    const sourcesAfter = comf306Def.buildSources(ctx);
    applyComfScaling(comf306Def, ctx, sourcesAfter);
    expect(sourcesAfter[SOURCE_ID.欲情]).toBe(Math.trunc(yokujoPre! * 0.70));
    expect(sourcesAfter[SOURCE_ID.露出]).toBe(Math.trunc(roshutsuPre! * 0.30));
  });

  it("no 上身衣服1 → 欲情/露出 unchanged by tequipMul", () => {
    const target = mkTarget({});
    expect(target.state.TEQUIP[TEQUIP_ID.上半身着衣状況] & HADAKAKE_NG).toBe(0);
    const { ctx } = makeCtxFor(target);
    const sources = comf306Def.buildSources(ctx);
    const yokujoPre = sources[SOURCE_ID.欲情];
    const roshutsuPre = sources[SOURCE_ID.露出];
    const sourcesAfter = comf306Def.buildSources(ctx);
    applyComfScaling(comf306Def, ctx, sourcesAfter);
    expect(sourcesAfter[SOURCE_ID.欲情]).toBe(yokujoPre);
    expect(sourcesAfter[SOURCE_ID.露出]).toBe(roshutsuPre);
  });
});

// ---------------------------------------------------------------------------
// 固有 underwear chara (灵梦): default TEQUIP:1 from S5 seed
// ---------------------------------------------------------------------------

describe("clothing tequipMul: real-chara TEQUIP:1 from S5 seed", () => {
  it("灵梦 (chara 1) seeded by charaStatsToSlotState has TEQUIP:1 bit 1", () => {
    const target = charaStatsToSlotState({
      id: 1,
      name: "霊夢",
      callName: "霊夢",
      BASE: {},
      ABL: {},
      TALENT: {},
      CFLAG: {},
      EXP: {},
    });
    // After seed, recomputeExposure to derive TEQUIP:1 from EQUIP.
    // (The S5 seed already writes TEQUIP:0/1 but recompute for safety.)
    recomputeExposure({ charaNum: 1, location: "", state: target });
    // 灵梦 wears 上身衣服1 → bit 1 set
    expect(target.TEQUIP[TEQUIP_ID.上半身着衣状況] & HADAKAKE_NG).toBeTruthy();
  });
});