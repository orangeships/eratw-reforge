/**
 * Phase 7 — `comf11 乳首吸い(継続)` (H foreplay family) tests.
 *
 * Pins the faithful core (ERB `COMF11 乳首吸い.ERB` normal ELSE):
 *   - 快Ｂ 20 + ABL:PLAYER:舌*20, ×1.5 舌使い, ×0.75 猫舌
 *   - 情愛 30 + ABL:PLAYER:舌*5; 親密>=7 → +親密*20
 *   - 反感 100 (heavier than comf10's 30)
 *   - 鬱屈 +100 if 自己愛<0 || 抵抗
 *   - body: 口淫経験 PLAYER++; 嗜虐快楽経験 PLAYER++ if 猫舌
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
import { comf11Def, comf11HandlerEntry } from "../../../../runtime/command/comf/defs/comf11.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";

describe("comf11 (乳首吸い継続) — H foreplay sibling", () => {
  it("toggles the persistent contact slot and names its removal", () => {
    expect(comf11Def.toggleTequip).toBe(TEQUIP_ID.吸乳头);
    expect(comf11Def.toggleOffNarration).toContain("停止吮吸");
    const state = buildEmptyGameState();
    state.charas[1] = { charaNum: 1, location: "", state: emptyCharaSlotState() };
    state.charas[1]!.state.BASE[BASE_ID.体力] = 100;
    state.charas[1]!.state.BASE[BASE_ID.気力] = 100;
    const rng = { next: () => 0, int: () => 0, pick: <T>(items: readonly T[]) => items[0]! };
    const first = comf11HandlerEntry.handler({ state, actor: 0, target: 1, commandNo: 11, rng, now: () => 0 });
    expect(first.outcome).toBe("ok");
    expect(first.state.charas[1]!.state.TEQUIP[TEQUIP_ID.吸乳头]).toBe(1);
    expect(first.state.charas[1]!.state.BASE[BASE_ID.体力]).toBe(90);
    expect(first.state.charas[1]!.state.BASE[BASE_ID.気力]).toBe(30);
    expect(first.state.master.state.EXP[EXP_ID.口淫経験]).toBe(2);
    const second = comf11HandlerEntry.handler({ state: first.state, actor: 0, target: 1, commandNo: 11, rng, now: () => 1 });
    expect(second.outcome).toBe("noop");
    expect(second.state.charas[1]!.state.TEQUIP[TEQUIP_ID.吸乳头]).toBe(0);
    expect(second.state.charas[1]!.state.BASE[BASE_ID.体力]).toBe(90);
    expect(second.events.some((event) => event.kind === "NARRATION" && event.text.includes("停止吮吸"))).toBe(true);
  });
  it("uses the time-stop source and TSP branch", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.舌]: 2 } });
    c.next.flagStore[FLAG_ID.時間停止] = 1;
    expect(comf11Def.buildSources(c)).toEqual({ [SOURCE_ID.快Ｂ]: 60 });
    expect(comf11Def.downbase!(c)).toEqual({ [BASE_ID.TSP]: 20 });
    expect(comf11Def.targetDownbase!(c)).toEqual({});
  });
  it("hides the sustained command when clothing blocks access", () => {
    const c = makeComfCtx();
    c.t.state.TEQUIP[TEQUIP_ID.上半身着衣状況] = 2;
    expect(comf11Def.hModeMenuCheck!(c.ctx).ok).toBe(false);
  });
  it("base sources: 快Ｂ 20, 情愛 30, 反感 100", () => {
    const c = makeComfCtx();
    const s = comf11Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｂ]).toBe(20);
    expect(s[SOURCE_ID.情愛]).toBe(30);
    expect(s[SOURCE_ID.反感]).toBe(100);
  });

  it("ABL:PLAYER:舌 → 快Ｂ +舌*20, 情愛 +舌*5", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.舌]: 3 } });
    const s = comf11Def.buildSources(c);
    expect(s[SOURCE_ID.快Ｂ]).toBe(20 + 60);
    expect(s[SOURCE_ID.情愛]).toBe(30 + 15);
  });

  it("親密 >= 7 → 情愛 += 親密*20", () => {
    const c = makeComfCtx({ abl: { [ABL_ID.親密]: 8 } });
    const s = comf11Def.buildSources(c);
    expect(s[SOURCE_ID.情愛]).toBe(30 + 160);
  });

  it("舌使い ×1.5 on 快Ｂ", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.舌]: 4 } });
    c.master.state.TALENT[TALENT_ID.舌使い] = 1;
    const s = comf11Def.buildSources(c);
    // (20 + 80) * 1.5 = 150
    expect(s[SOURCE_ID.快Ｂ]).toBe(150);
  });

  it("自己愛<0 → 鬱屈 +100", () => {
    const c = makeComfCtx();
    c.t.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf11Def.buildSources(c);
    expect(s[SOURCE_ID.鬱屈]).toBe(100);
  });

  it("body: 口淫経験 PLAYER++; 猫舌 → 嗜虐快楽経験 PLAYER++", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.猫舌] = 1;
    comf11Def.body!(c);
    expect(c.master.state.EXP[EXP_ID.口淫経験]).toBe(1);
    expect(c.master.state.EXP[EXP_ID.嗜虐快楽経験]).toBe(1);
  });
});
