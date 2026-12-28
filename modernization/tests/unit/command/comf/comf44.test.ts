/**
 * Phase 7 — COMF44 バイブ. Toys family sibling test (insertion-style).
 *
 * Pins the SOURCE set (快Ｖ 250 / 苦痛 50 / 露出 20 / 逸脱 40 / 反感 40),
 * the 自己愛<0/抵抗 → 鬱屈 +40 branch, master DOWNBASE (体力30/気力100),
 * the Ｖ経験 +1 grant, and the 道具使用経験 grant.
 */
import { describe, it, expect } from "vitest";
import { comf44Def } from "../../../../runtime/command/comf/defs/comf44.js";
import { settleSourcePalam } from "../../../../runtime/command/source-check.js";
import { emptyCharaSlotState } from "../../../../runtime/state/index.js";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
  TEQUIP_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";

describe("COMF44 バイブ — ComfDef (toys sibling, insertion)", () => {
  it("params: target-directed, no roll, no TIME, master DOWNBASE 体力30/気力100", () => {
    expect(comf44Def.commandNo).toBe(44);
    expect(comf44Def.requiresTarget).toBeUndefined();
    expect(comf44Def.timeCost).toBe(0);
    expect(comf44Def.greatThreshold).toBe(0);
    expect(comf44Def.failThreshold).toBe(101);
    expect(comf44Def.downbase).toEqual({
      [BASE_ID.体力]: 30,
      [BASE_ID.気力]: 100,
    });
  });

  it("buildSources for a normal target: 快Ｖ250 / 苦痛50 / 露出20 / 逸脱40 / 反感40", () => {
    expect(comf44Def.buildSources(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ｖ]: 250,
      [SOURCE_ID.苦痛]: 50,
      [SOURCE_ID.露出]: 20,
      [SOURCE_ID.逸脱]: 40,
      [SOURCE_ID.反感]: 40,
    });
  });

  it("adds 鬱屈 40 when target has 自己愛 < 0", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.自己愛]: -1 } });
    expect(comf44Def.buildSources(c)[SOURCE_ID.鬱屈]).toBe(40);
  });

  it("adds 鬱屈 40 when target has 抵抗", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.抵抗]: 1 } });
    expect(comf44Def.buildSources(c)[SOURCE_ID.鬱屈]).toBe(40);
  });

  it("body grants Ｖ経験 +1 to the target and 道具使用経験 +1 to the master", () => {
    const c = makeComfCtx({});
    comf44Def.body?.(c);
    expect(c.t.state.EXP[EXP_ID.Ｖ経験]).toBe(1);
    expect(c.master.state.EXP[EXP_ID.道具使用経験]).toBe(1);
  });

  it("requiresItem 4 + toggle TEQUIP 振動棒 (Slice C)", () => {
    expect(comf44Def.requiresItem).toBe(4);
    expect(comf44Def.toggleTequip).toBe(TEQUIP_ID.振動棒);
  });

  it("equipped 振動棒 adds continuous 快Ｖ 125 / 露出 10 in settleSourcePalam", () => {
    const s = buildEmptyGameState();
    const t = emptyCharaSlotState();
    t.TEQUIP[TEQUIP_ID.振動棒] = 1;
    const slot = { charaNum: 1, location: "", state: t };
    const out = settleSourcePalam(s, slot, s.master, {});
    expect(out[SOURCE_ID.快Ｖ]).toBe(125);
    expect(out[SOURCE_ID.露出]).toBe(10);
  });

  it("no continuous SOURCE when 振動棒 not equipped", () => {
    const s = buildEmptyGameState();
    const t = emptyCharaSlotState();
    const slot = { charaNum: 1, location: "", state: t };
    const out = settleSourcePalam(s, slot, s.master, {});
    expect(out[SOURCE_ID.快Ｖ]).toBeUndefined();
  });
});