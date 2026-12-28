/**
 * Phase 7 — `comf12 胸揉み` (H foreplay family) tests.
 *
 * Pins the faithful core (ERB `COMF12 胸揉み.ERB` normal ELSE, initial fire):
 *   - 快Ｂ = ABL:PLAYER:指*20 + 30; ×1.5 器用な指
 *   - 情愛 15; 親密>=7 → +親密*10
 *   - 露出 20, 逸脱 30, 反感 50
 *   - 鬱屈 +100 if 自己愛<0 || 抵抗
 */

import { describe, it, expect } from "vitest";
import {
  ABL_ID,
  BASE_ID,
  EXP_ID,
  FLAG_ID,
  SOURCE_ID,
  TALENT_ID,
  TEQUIP_ID,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { comf12Def, comf12HandlerEntry } from "../../../../runtime/command/comf/defs/comf12.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";

describe("comf12 (胸揉み) — H foreplay sibling", () => {
  it("toggles the persistent contact slot and names its removal", () => {
    expect(comf12Def.toggleTequip).toBe(TEQUIP_ID.揉胸);
    expect(comf12Def.toggleOffNarration).toContain("停止揉弄");
  });
  it("settles the first action and same-turn continuation, then stops without further cost", () => {
    const state = buildEmptyGameState();
    state.charas[1] = { charaNum: 1, location: "", state: emptyCharaSlotState() };
    state.charas[1]!.state.BASE[BASE_ID.体力] = 100;
    state.charas[1]!.state.BASE[BASE_ID.気力] = 100;
    const rng = { next: () => 0, int: () => 0, pick: <T>(items: readonly T[]) => items[0]! };
    const first = comf12HandlerEntry.handler({ state, actor: 0, target: 1, commandNo: 12, rng, now: () => 0 });
    expect(first.outcome).toBe("ok");
    expect(first.state.charas[1]!.state.BASE[BASE_ID.体力]).toBe(85);
    expect(first.state.charas[1]!.state.BASE[BASE_ID.気力]).toBe(30);
    expect(first.state.master.state.EXP[EXP_ID.手淫経験]).toBe(1);
    const stopped = comf12HandlerEntry.handler({ state: first.state, actor: 0, target: 1, commandNo: 12, rng, now: () => 1 });
    expect(stopped.state.charas[1]!.state.TEQUIP[TEQUIP_ID.揉胸]).toBe(0);
    expect(stopped.state.charas[1]!.state.BASE[BASE_ID.体力]).toBe(85);
  });
  it("uses the time-stop source and TSP branch", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.指]: 3 } });
    c.next.flagStore[FLAG_ID.時間停止] = 1;
    expect(comf12Def.buildSources(c)).toEqual({ [SOURCE_ID.快Ｂ]: 90 });
    expect(comf12Def.downbase!(c)).toEqual({ [BASE_ID.TSP]: 20 });
    expect(comf12Def.targetDownbase!(c)).toEqual({});
  });
  it("hides the sustained command for breast electrodes or incompatible body shape", () => {
    const c = makeComfCtx();
    c.t.state.TEQUIP[TEQUIP_ID.乳房電極] = 1;
    expect(comf12Def.hModeMenuCheck!(c.ctx).ok).toBe(false);
    c.t.state.TEQUIP[TEQUIP_ID.乳房電極] = 0;
    c.t.state.TALENT[TALENT_ID.胸围] = -2;
    expect(comf12Def.hModeMenuCheck!(c.ctx).ok).toBe(false);
  });
  it("快Ｂ = ABL:PLAYER:指*20 + 30", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.指]: 3 } });
    const s = comf12Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｂ]).toBe(60 + 30);
  });

  it("base tail: 情愛 15, 露出 20, 逸脱 30, 反感 50", () => {
    const c = makeComfCtx();
    const s = comf12Def.buildSources(c);
    expect(s[SOURCE_ID.情愛]).toBe(15);
    expect(s[SOURCE_ID.露出]).toBe(20);
    expect(s[SOURCE_ID.逸脱]).toBe(30);
    expect(s[SOURCE_ID.反感]).toBe(50);
  });

  it("親密 >= 7 → 情愛 += 親密*10", () => {
    const c = makeComfCtx({ abl: { [ABL_ID.親密]: 7 } });
    const s = comf12Def.buildSources(c);
    expect(s[SOURCE_ID.情愛]).toBe(15 + 70);
  });

  it("器用な指 ×1.5 on 快Ｂ", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.指]: 5 } });
    c.master.state.TALENT[TALENT_ID.器用な指] = 1;
    const s = comf12Def.buildSources(c);
    // (5*20 + 30) * 1.5 = 130 * 1.5 = 195
    expect(s[SOURCE_ID.快Ｂ]).toBe(195);
  });

  it("自己愛<0 → 鬱屈 +100", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf12Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(100);
  });
});
