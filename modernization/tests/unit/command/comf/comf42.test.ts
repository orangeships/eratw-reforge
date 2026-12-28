/**
 * Phase 7 — COMF42 クリキャップ. Toys family sibling test.
 *
 * Pins the SOURCE set (快Ｃ 200 / 露出 20 / 逸脱 30 / 反感 30), the
 * 自己愛<0/抵抗 → 鬱屈 +30 branch, master DOWNBASE (体力10/気力80),
 * and the 道具使用経験 grant.
 */
import { describe, it, expect } from "vitest";
import { emptyCharaSlotState } from "../../../../runtime/state/index.js";
import {
  comf42Def,
  comf42HandlerEntry,
} from "../../../../runtime/command/comf/defs/comf42.js";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
  TEQUIP_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { buildEmptyGameState, seedHResources } from "../../_helpers/build-game-state.js";

describe("COMF42 クリキャップ — ComfDef (toys sibling)", () => {
  it("params: target-directed, no roll, no TIME, master DOWNBASE 体力10/気力80", () => {
    expect(comf42Def.commandNo).toBe(42);
    expect(comf42Def.requiresTarget).toBeUndefined(); // defaults true
    expect(comf42Def.timeCost).toBe(0);
    expect(comf42Def.greatThreshold).toBe(0);
    expect(comf42Def.failThreshold).toBe(101);
    expect(comf42Def.downbase).toEqual({
      [BASE_ID.体力]: 10,
      [BASE_ID.気力]: 80,
    });
  });

  it("buildSources for a normal target: 快Ｃ200 / 露出20 / 逸脱30 / 反感30", () => {
    expect(comf42Def.buildSources(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ｃ]: 200,
      [SOURCE_ID.露出]: 20,
      [SOURCE_ID.逸脱]: 30,
      [SOURCE_ID.反感]: 30,
    });
  });

  it("adds 鬱屈 30 when target has 自己愛 < 0", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.自己愛]: -1 } });
    expect(comf42Def.buildSources(c)[SOURCE_ID.鬱屈]).toBe(30);
  });

  it("adds 鬱屈 30 when target has 抵抗", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.抵抗]: 1 } });
    expect(comf42Def.buildSources(c)[SOURCE_ID.鬱屈]).toBe(30);
  });

  it("no 鬱屈 for a clean target", () => {
    expect(comf42Def.buildSources(makeComfCtx({}))[SOURCE_ID.鬱屈]).toBeUndefined();
  });

  it("body grants 道具使用経験 +1 to the master", () => {
    const c = makeComfCtx({});
    comf42Def.body?.(c);
    expect(c.master.state.EXP[EXP_ID.道具使用経験]).toBe(1);
  });

  it("requiresItem 2 + toggle TEQUIP 陰蒂夾 (Slice C)", () => {
    expect(comf42Def.requiresItem).toBe(2);
    expect(comf42Def.toggleTequip).toBe(TEQUIP_ID.陰蒂夾);
  });

  it("execCheck blocks without 阴蒂夹 (ITEM 2)", () => {
    const s = buildEmptyGameState();
    s.charas[1] = { charaNum: 1, location: "", state: emptyCharaSlotState() };
    seedHResources(s, 1);
    const rng = { next: () => 0, int: () => 0, pick: <T>(items: readonly T[]) => items[0]! };
    expect(comf42HandlerEntry.execCheck!({ state: s, actor: 0, target: 1, commandNo: 42, rng, now: () => 0 }).ok).toBe(false);
  });

  it("handler equips TEQUIP on first use, clears on re-run (toggle)", () => {
    const s = buildEmptyGameState();
    s.charas[1] = { charaNum: 1, location: "", state: emptyCharaSlotState() };
    seedHResources(s, 1);
    s.items = { 2: 1 };
    const rng = { next: () => 0, int: () => 0, pick: <T>(items: readonly T[]) => items[0]! };
    const first = comf42HandlerEntry.handler({ state: s, actor: 0, target: 1, commandNo: 42, rng, now: () => 0 });
    expect(first.outcome).toBe("ok");
    expect(first.state.charas[1]!.state.TEQUIP[TEQUIP_ID.陰蒂夾]).toBe(1);
    expect(first.state.items?.[2]).toBe(1); // 装备型不消耗
    const second = comf42HandlerEntry.handler({ state: first.state, actor: 0, target: 1, commandNo: 42, rng, now: () => 0 });
    expect(second.outcome).toBe("noop");
    expect(second.state.charas[1]!.state.TEQUIP[TEQUIP_ID.陰蒂夾]).toBe(0);
  });
});