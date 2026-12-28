/**
 * Phase 7 — COMF46 アナルビーズ. Toys family sibling test (toggle-gated).
 *
 * Pins the SOURCE set (快Ａ 150 / 苦痛 200 / 露出 50 / 屈従 50 / 逸脱 60 /
 * 反感 80), the 自己愛<0/抵抗 → 鬱屈 +70 branch, master DOWNBASE
 * (体力60/気力150), the Ａ経験 +1 default (DEFERRED: +2 on removal, +0 on
 * insertion — TEQUIP-toggle state machine not modeled), and the
 * 道具使用経験 grant.
 */
import { describe, it, expect } from "vitest";
import {
  comf46Def,
  comf46HandlerEntry,
} from "../../../../runtime/command/comf/defs/comf46.js";
import {
  BASE_ID,
  EXP_ID,
  SOURCE_ID,
  TALENT_ID,
  TEQUIP_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { buildEmptyGameState, seedHResources } from "../../_helpers/build-game-state.js";

describe("COMF46 アナルビーズ — ComfDef (toys sibling, toggle-gated)", () => {
  it("params: target-directed, no roll, no TIME, master DOWNBASE 体力60/気力150", () => {
    expect(comf46Def.commandNo).toBe(46);
    expect(comf46Def.requiresTarget).toBeUndefined();
    expect(comf46Def.timeCost).toBe(0);
    expect(comf46Def.greatThreshold).toBe(0);
    expect(comf46Def.failThreshold).toBe(101);
    expect(comf46Def.downbase).toEqual({
      [BASE_ID.体力]: 60,
      [BASE_ID.気力]: 150,
    });
  });

  it("buildSources for a normal target: 快Ａ150 / 苦痛200 / 露出50 / 屈従50 / 逸脱60 / 反感80", () => {
    expect(comf46Def.buildSources(makeComfCtx({}))).toEqual({
      [SOURCE_ID.快Ａ]: 150,
      [SOURCE_ID.苦痛]: 200,
      [SOURCE_ID.露出]: 50,
      [SOURCE_ID.屈従]: 50,
      [SOURCE_ID.逸脱]: 60,
      [SOURCE_ID.反感]: 80,
    });
  });

  it("adds 鬱屈 70 when target has 自己愛 < 0", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.自己愛]: -1 } });
    expect(comf46Def.buildSources(c)[SOURCE_ID.鬱屈]).toBe(70);
  });

  it("adds 鬱屈 70 when target has 抵抗", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.抵抗]: 1 } });
    expect(comf46Def.buildSources(c)[SOURCE_ID.鬱屈]).toBe(70);
  });

  it("body grants Ａ経験 +1 default and 道具使用経験 +1 to the master", () => {
    const c = makeComfCtx({});
    comf46Def.body?.(c);
    // +1 default — DEFERRED: upstream gives +2 only on removal, +0 on insert.
    expect(c.t.state.EXP[EXP_ID.Ａ経験]).toBe(1);
    expect(c.master.state.EXP[EXP_ID.道具使用経験]).toBe(1);
  });

  it("equip-toggle: toggleTequip = 後庭拉珠 (15), requires 後庭拉珠 (ITEM 6)", () => {
    expect(comf46Def.toggleTequip).toBe(TEQUIP_ID.後庭拉珠);
    expect(comf46Def.requiresItem).toBe(6);
  });

  it("execCheck: no 後庭拉珠 → blocked; with 後庭拉珠 → allowed", () => {
    const noItem = buildEmptyGameState();
    noItem.charas[1] = { charaNum: 1, location: "", state: emptyCharaSlotState() };
    seedHResources(noItem, 1);
    const rng = { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! };
    expect(comf46HandlerEntry.execCheck!({ state: noItem, actor: 0, target: 1, commandNo: 46, rng, now: () => 0 }).ok).toBe(false);
    const withItem = buildEmptyGameState();
    withItem.items = { 6: 1 };
    withItem.charas[1] = { charaNum: 1, location: "", state: emptyCharaSlotState() };
    seedHResources(withItem, 1);
    expect(comf46HandlerEntry.execCheck!({ state: withItem, actor: 0, target: 1, commandNo: 46, rng, now: () => 0 }).ok).toBe(true);
  });

  it("handler: sets TEQUIP 後庭拉珠 on first use, clears on re-run (noop)", () => {
    const s = buildEmptyGameState();
    s.items = { 6: 1 };
    s.charas[1] = { charaNum: 1, location: "", state: emptyCharaSlotState() };
    seedHResources(s, 1);
    const rng = { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! };
    const first = comf46HandlerEntry.handler({ state: s, actor: 0, target: 1, commandNo: 46, rng, now: () => 0 });
    expect(first.outcome).toBe("ok");
    expect(first.state.charas[1]!.state.TEQUIP[TEQUIP_ID.後庭拉珠]).toBe(1);
    const second = comf46HandlerEntry.handler({ state: first.state, actor: 0, target: 1, commandNo: 46, rng, now: () => 0 });
    expect(second.outcome).toBe("noop");
    expect(second.state.charas[1]!.state.TEQUIP[TEQUIP_ID.後庭拉珠]).toBe(0);
  });
});