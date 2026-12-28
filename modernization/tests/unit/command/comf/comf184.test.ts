/**
 * Phase 7 — `comf184 野外プレイ` (特殊 family) tests.
 *
 * Pins the faithful initial-toggle core (ERB `COMF184 野外プレイ.ERB`):
 *   - SOURCE: 恐怖 800, 露出 1300 (scaled by 受虐属性), 逸脱 300, 反感 600
 *   - 鬱屈 600 if 自己愛<0 or 抵抗
 *   - target 気力 -150
 */

import { describe, it, expect } from "vitest";
import {
  ABL_ID,
  BASE_ID,
  SOURCE_ID,
  TALENT_ID,
  TEQUIP_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import {
  comf184Def,
  comf184HandlerEntry,
} from "../../../../runtime/command/comf/defs/comf184.js";

describe("comf184 (野外プレイ) — 特殊 family sibling", () => {
  it("base SOURCE: 恐怖 800, 露出 1300, 逸脱 300, 反感 600 (受虐属性=0)", () => {
    const c = makeComfCtx({ abl: { [ABL_ID.受虐属性]: 0 } });
    const s = comf184Def.buildSources(c);
    expect(s[SOURCE_ID.恐怖]).toBe(800);
    expect(s[SOURCE_ID.露出]).toBe(Math.trunc(1300 * 0.80)); // 1040
    expect(s[SOURCE_ID.逸脱]).toBe(300);
    expect(s[SOURCE_ID.反感]).toBe(600);
  });

  it("受虐属性=3 → 露出 ×1.4 (ERB 50-52)", () => {
    const c = makeComfCtx({ abl: { [ABL_ID.受虐属性]: 3 } });
    const s = comf184Def.buildSources(c);
    expect(s[SOURCE_ID.露出]).toBe(Math.trunc(1300 * 1.40)); // 1820
  });

  it("受虐属性=10+ → 露出 ×3.0 (CASEELSE)", () => {
    const c = makeComfCtx({ abl: { [ABL_ID.受虐属性]: 12 } });
    const s = comf184Def.buildSources(c);
    expect(s[SOURCE_ID.露出]).toBe(Math.trunc(1300 * 3.00)); // 3900
  });

  it("鬱屈 600 if 自己愛<0 or 抵抗 (ERB 31-32)", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.自己愛]: -1 } });
    const s = comf184Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(600);
  });

  it("鬱屈 600 if 抵抗", () => {
    const c = makeComfCtx({ talent: { [TALENT_ID.抵抗]: 1 } });
    const s = comf184Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(600);
  });

  it("no 鬱屈 if neither 自己愛<0 nor 抵抗", () => {
    const c = makeComfCtx();
    const s = comf184Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBeUndefined();
  });

  it("declares target 気力 cost for shared settlement (ERB 19-20)", () => {
    const c = makeComfCtx();
    c.t.state.BASE[BASE_ID.気力] = 1000;
    expect(comf184Def.targetDownbase).toEqual({ [BASE_ID.気力]: 150 });
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(1000);
  });

  it("equip-toggle: toggleTequip = 野外PLAY (29), requires 项圈 (ITEM 22)", () => {
    expect(comf184Def.toggleTequip).toBe(TEQUIP_ID.野外PLAY);
    expect(comf184Def.requiresItem).toBe(22);
  });

  it("execCheck: no 项圈 → blocked; with 项圈 → allowed", () => {
    const noItem = buildEmptyGameState();
    noItem.charas[1] = { charaNum: 1, location: "", state: emptyCharaSlotState() };
    const rng = { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! };
    expect(comf184HandlerEntry.execCheck!({ state: noItem, actor: 0, target: 1, commandNo: 184, rng, now: () => 0 }).ok).toBe(false);
    const withItem = buildEmptyGameState();
    withItem.items = { 22: 1 };
    withItem.charas[1] = { charaNum: 1, location: "", state: emptyCharaSlotState() };
    withItem.charas[1]!.state.BASE[BASE_ID.気力] = 150;
    expect(comf184HandlerEntry.execCheck!({ state: withItem, actor: 0, target: 1, commandNo: 184, rng, now: () => 0 }).ok).toBe(true);
  });

  it("handler: sets TEQUIP 野外PLAY on first use, clears on re-run (noop)", () => {
    const s = buildEmptyGameState();
    s.items = { 22: 1 };
    s.charas[1] = { charaNum: 1, location: "", state: emptyCharaSlotState() };
    s.charas[1]!.state.BASE[BASE_ID.気力] = 150;
    const rng = { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! };
    const first = comf184HandlerEntry.handler({ state: s, actor: 0, target: 1, commandNo: 184, rng, now: () => 0 });
    expect(first.outcome).toBe("ok");
    expect(first.state.charas[1]!.state.TEQUIP[TEQUIP_ID.野外PLAY]).toBe(1);
    const second = comf184HandlerEntry.handler({ state: first.state, actor: 0, target: 1, commandNo: 184, rng, now: () => 0 });
    expect(second.outcome).toBe("noop");
    expect(second.state.charas[1]!.state.TEQUIP[TEQUIP_ID.野外PLAY]).toBe(0);
  });
});
