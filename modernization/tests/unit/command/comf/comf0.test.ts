/**
 * Phase 7 — `comf0 愛撫` (H foreplay family exemplar) tests.
 *
 * Pins the faithful core (ERB `COMF0 愛撫.ERB` normal ELSE branch):
 *   - target SOURCE 快Ｃ/快Ｂ = 40 + ABL:PLAYER:指*4, ×1.5 if 器用な指
 *   - 情愛 50, ×1.5 if 舌使い
 *   - tail: 性行動 60, 露出 20, 不潔 30, 逸脱 20, 反感 20
 *   - 鬱屈 +20 if 自己愛<0 || 抵抗
 *   - 接吻 (gated on 既成事實 bit 0): target 快Ｍ = 20 + ABL:PLAYER:舌*3,
 *     master 快Ｍ = 20 + ABL:TARGET:舌*3 (B1b dual-write)
 *   - no 接吻: 不潔 = 0, 情愛 /= 4
 *   - body: target 体力 10 / 気力 40 drain, 手淫経験 PLAYER++,
 *     嗜虐快楽経験 PLAYER++ if 猫舌, キス経験 both on 接吻
 */

import { describe, it, expect } from "vitest";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  EX_ID,
  EXP_ID,
  PALAM_ID,
  SOURCE_ID,
  TALENT_ID,
  TEQUIP_ID,
  palamLv,
} from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import { comf0Def, comf0HandlerEntry } from "../../../../runtime/command/comf/defs/comf0.js";
import { beginKojoExecutionFrame } from "../../../../runtime/state/tflag.js";

describe("comf0 (愛撫) — H foreplay family exemplar", () => {
  it("target SOURCE: 快Ｃ/快Ｂ = 40 + ABL:PLAYER:指*4", () => {
    const c = makeComfCtx({ masterAbl: { [ABL_ID.指]: 5 } });
    const s = comf0Def.buildSources(c);
    // 40 + 5*4 = 60
    expect(s[SOURCE_ID.快Ｃ]).toBe(60);
    expect(s[SOURCE_ID.快Ｂ]).toBe(60);
  });

  it("器用な指 ×1.5 on 快Ｃ/快Ｂ", () => {
    const c = makeComfCtx({
      masterAbl: { [ABL_ID.指]: 4 },
      talent: { ...{}, [TALENT_ID.器用な指]: 1 },
    });
    // Need to set talent on master — _ctx has no masterTalent option, so
    // patch master after construction. (The test is a smoke test for the
    // 1.5× branch; the talent field is read off master directly.)
    c.master.state.TALENT[TALENT_ID.器用な指] = 1;
    const s = comf0Def.buildSources(c);
    // 40 + 4*4 = 56, ×1.5 = 84
    expect(s[SOURCE_ID.快Ｃ]).toBe(84);
    expect(s[SOURCE_ID.快Ｂ]).toBe(84);
  });

  it("no 接吻 (default): 不潔 = 0, 情愛 = 50/4 = 12", () => {
    const c = makeComfCtx();
    const s = comf0Def.buildSources(c);
    expect(s[SOURCE_ID.不潔]).toBe(0);
    expect(s[SOURCE_ID.情愛]).toBe(12);
  });

  it("接吻 (既成事實 bit 0): target 快Ｍ = 20 + ABL:PLAYER:舌*3, master 快Ｍ = 20 + ABL:TARGET:舌*3", () => {
    const c = makeComfCtx({
      cflag: { [CFLAG_ID.既成事実]: 1 << 0 },
      masterAbl: { [ABL_ID.舌]: 4 },
      abl: { [ABL_ID.舌]: 3 },
    });
    const target = comf0Def.buildSources(c);
    const master = comf0Def.buildMasterSources!(c);
    // target: 20 + 4*3 = 32
    expect(target[SOURCE_ID.快Ｍ]).toBe(32);
    // master: 20 + 3*3 = 29
    expect(master[SOURCE_ID.快Ｍ]).toBe(29);
  });

  // STAIN-driven 不潔 conditional chain (ERB 120-132, slice 2).
  it("接吻 + clean master mouth: 不潔 stays base 30 (no STAIN/talent mods)", () => {
    const c = makeComfCtx({ cflag: { [CFLAG_ID.既成事実]: 1 << 0 } });
    const s = comf0Def.buildSources(c);
    expect(s[SOURCE_ID.不潔]).toBe(30);
  });

  it("接吻 + 汚臭耐性<0 (敏感): 不潔 *= 3 → 90", () => {
    const c = makeComfCtx({
      cflag: { [CFLAG_ID.既成事実]: 1 << 0 },
      talent: { [TALENT_ID.汚臭耐性]: -1 },
    });
    const s = comf0Def.buildSources(c);
    expect(s[SOURCE_ID.不潔]).toBe(90); // 30 * 3
  });

  it("接吻 + 汚臭耐性>0 (鈍感): 不潔 /= 4 → 7", () => {
    const c = makeComfCtx({
      cflag: { [CFLAG_ID.既成事実]: 1 << 0 },
      talent: { [TALENT_ID.汚臭耐性]: 1 },
    });
    const s = comf0Def.buildSources(c);
    expect(s[SOURCE_ID.不潔]).toBe(7); // trunc(30/4)
  });

  it("接吻 + 自尊心>0: 不潔 *= 2 → 60", () => {
    const c = makeComfCtx({
      cflag: { [CFLAG_ID.既成事実]: 1 << 0 },
      talent: { [TALENT_ID.自尊心]: 1 },
    });
    const s = comf0Def.buildSources(c);
    expect(s[SOURCE_ID.不潔]).toBe(60); // 30 * 2
  });

  it("接吻 + soiled master mouth (STAIN:PLAYER:0): 不潔 *= 3/2 → 45", () => {
    const c = makeComfCtx({ cflag: { [CFLAG_ID.既成事実]: 1 << 0 } });
    c.master.state.STAIN[0] = 4; // 口 has 精液 bit
    const s = comf0Def.buildSources(c);
    expect(s[SOURCE_ID.不潔]).toBe(45); // trunc(30 * 3 / 2)
  });

  it("body: 接吻 swaps mouth STAIN (target ⇔ master)", () => {
    const c = makeComfCtx({ cflag: { [CFLAG_ID.既成事実]: 1 << 0 } });
    c.t.state.STAIN[0] = 1; // target mouth 愛液
    c.master.state.STAIN[0] = 4; // master mouth 精液
    comf0Def.body!(c);
    expect(c.t.state.STAIN[0]).toBe(5); // 1 | 4
    expect(c.master.state.STAIN[0]).toBe(5); // 4 | 1
  });

  it("自己愛<0 → 鬱屈 +20 (ERB 106-107)", () => {
    const c = makeComfCtx({ talent: { [TAL_ID]: -1 } as never });
    // We need 自己愛 id 31 with -1; pass it through talent.
    const c2 = makeComfCtx();
    c2.t.state.TALENT[TALENT_ID.自己愛] = -1;
    const s = comf0Def.buildSources(c2);
    expect(s[SOURCE_ID.鬱屈]).toBe(20);
  });

  it("body: target 体力 -10, 気力 -40, 手淫経験 PLAYER++", () => {
    const c = makeComfCtx();
    c.t.state.BASE[BASE_ID.体力] = 1000;
    c.t.state.BASE[BASE_ID.気力] = 1000;
    expect(comf0Def.targetDownbase).toEqual({ [BASE_ID.体力]: 10, [BASE_ID.気力]: 40 });
    comf0Def.body!(c);
    expect(c.t.state.BASE[BASE_ID.体力]).toBe(1000);
    expect(c.t.state.BASE[BASE_ID.気力]).toBe(1000);
    expect(c.master.state.EXP[EXP_ID.手淫経験]).toBe(1);
  });

  it("requires exact master and target BASE costs, then spends each once", () => {
    const state = buildEmptyGameState();
    state.master.state.BASE[BASE_ID.体力] = 20;
    state.master.state.BASE[BASE_ID.気力] = 20;
    state.charas[1] = { charaNum: 1, location: "", state: emptyCharaSlotState() };
    state.charas[1]!.state.BASE[BASE_ID.体力] = 10;
    state.charas[1]!.state.BASE[BASE_ID.気力] = 40;
    const ctx = {
      state,
      actor: 0,
      target: 1,
      commandNo: 0,
      rng: { next: () => 0, int: () => 0, pick: <T,>(items: readonly T[]) => items[0]! },
      now: () => 0,
    };

    expect(comf0HandlerEntry.execCheck?.(ctx)).toEqual({ ok: true });
    const result = comf0HandlerEntry.handler(ctx);
    expect(result.outcome).toBe("ok");
    expect(result.state.master.state.BASE[BASE_ID.体力]).toBe(0);
    expect(result.state.master.state.BASE[BASE_ID.気力]).toBe(0);
    expect(result.state.charas[1]!.state.BASE[BASE_ID.体力]).toBe(0);
    expect(result.state.charas[1]!.state.BASE[BASE_ID.気力]).toBe(0);
  });

  it("body: 猫舌 → 嗜虐快楽経験 PLAYER++", () => {
    const c = makeComfCtx();
    c.master.state.TALENT[TALENT_ID.猫舌] = 1;
    comf0Def.body!(c);
    expect(c.master.state.EXP[EXP_ID.嗜虐快楽経験]).toBe(1);
  });

  it("body: 接吻 → キス経験 both", () => {
    const c = makeComfCtx({ cflag: { [CFLAG_ID.既成事実]: 1 << 0 } });
    comf0Def.body!(c);
    expect(c.t.state.EXP[EXP_ID.キス経験]).toBe(1);
    expect(c.master.state.EXP[EXP_ID.キス経験]).toBe(1);
  });
});

describe("COMF0 dual-participant SOURCE order", () => {
  it("returns visible narration when the H command banks an edging", () => {
    const state = buildEmptyGameState();
    state.master.state.BASE[BASE_ID.体力] = 1000;
    state.master.state.BASE[BASE_ID.気力] = 1000;
    state.charas[1] = { charaNum: 1, location: "", state: emptyCharaSlotState() };
    const target = state.charas[1]!;
    target.state.BASE[BASE_ID.体力] = 1000;
    target.state.BASE[BASE_ID.気力] = 1000;
    target.state.PALAM[PALAM_ID.快Ｃ] = palamLv(4);
    target.state.TEQUIP[TEQUIP_ID.挑逗モード] = 1;
    beginKojoExecutionFrame(state, 0, 1, 0);

    const result = comf0HandlerEntry.handler({
      state,
      actor: 0,
      target: 1,
      commandNo: 0,
      rng: { next: () => 0, int: () => 0, pick: <T,>(items: readonly T[]) => items[0]! },
      now: () => 0,
    });

    expect(result.events.some((event) => event.kind === "NARRATION" && event.text.includes("寸止积累已暂存"))).toBe(true);
  });

  it("settles the master's orgasm before the target's synced orgasm SOURCE", () => {
    const state = buildEmptyGameState();
    state.master.state.BASE[BASE_ID.体力] = 1000;
    state.master.state.BASE[BASE_ID.気力] = 1000;
    state.master.state.PALAM[PALAM_ID.快Ｍ] = palamLv(4);
    state.charas[1] = { charaNum: 1, location: "", state: emptyCharaSlotState() };
    const target = state.charas[1]!;
    target.state.BASE[BASE_ID.体力] = 1000;
    target.state.BASE[BASE_ID.気力] = 1000;
    target.state.CFLAG[CFLAG_ID.既成事実] = 1 << 0;
    target.state.PALAM[PALAM_ID.快Ｃ] = palamLv(4);
    beginKojoExecutionFrame(state, 0, 1, 0);

    const ctx = {
      state,
      actor: 0,
      target: 1,
      commandNo: 0,
      rng: { next: () => 0, int: () => 0, pick: <T,>(items: readonly T[]) => items[0]! },
      now: () => 0,
    };
    const result = comf0HandlerEntry.handler(ctx);

    expect(result.outcome).toBe("ok");
    expect(result.state.turnContext?.frame?.nowExByChara[0]?.[EX_ID.Ｍ絶頂]).toBeGreaterThan(0);
    expect(result.state.turnContext?.frame?.nowExByChara[1]?.[EX_ID.Ｃ絶頂]).toBeGreaterThan(0);
    expect(result.state.turnContext?.frame?.sourceByChara[1]?.[SOURCE_ID.屈従]).toBe(240);
  });
});

// Type-only: TAL_ID is unused; suppress lint
const TAL_ID: number = TALENT_ID.自己愛;
