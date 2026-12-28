import { describe, expect, it } from "vitest";
import { applyOriginalExtra, applyOriginalSensation, finishOriginalSensation, initialSensation, originalDifficulty }
  from "../../../runtime/command/source-extra.js";
import { applySourceCheck, settleSourcePalam, sourceKaikanV } from "../../../runtime/command/source-check.js";
import { applyOriginalDownbase, payBaseCosts } from "../../../runtime/command/source-downbase.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { withAiPresentation } from "../../../runtime/state/original-effects.js";
import { beginKojoExecutionFrame, beginTurnContext, getTflag, setTflag, TFLAG_ID } from "../../../runtime/state/tflag.js";
import {
  ABL_ID as A, BASE_ID as B, CFLAG_ID as F, EXP_ID, FLAG_ID, MARK_ID as M, PALAM_ID as P,
  SOURCE_ID as S, TALENT_ID as T, TCVAR_ID as V, TEQUIP_ID,
} from "../../../runtime/state/settlement.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";

function setup(ai = false) {
  const s = withAiPresentation(buildEmptyGameState(), ai);
  s.master.location = "神社:居間";
  const t = s.charas[1] = { charaNum: 1, location: s.master.location, state: emptyCharaSlotState() };
  t.state.BASE[B.気力] = 1000;
  t.state.TALENT[T.性別] = 1;
  return { s, t };
}

describe("4.980 SOURCE pre-conversion and sensation window", () => {
  it("uses the original difficulty when absent and keeps explicit zero", () => {
    const { s, t } = setup();
    expect(originalDifficulty(s)).toBe(1);
    s.flagStore[FLAG_ID.難易度] = 0;
    expect(originalDifficulty(s)).toBe(0);
    const source: Record<number, number> = {};
    t.state.CUP[P.快Ｃ] = 63;
    finishOriginalSensation(s, t, source);
    expect(t.state.CUP[P.快Ｃ]).toBe(100);
    expect(source[S.液体]).toBeUndefined();
    t.state.CUP[P.快Ｃ] = 64;
    t.state.TALENT[T.濡れやすさ] = 1;
    finishOriginalSensation(s, t, source);
    expect(t.state.CUP[P.快Ｃ]).toBe(102);
    expect(source[S.液体]).toBe(30);
    expect(t.state.BASE[B.勃起]).toBe(40);
  });

  it.each([
    [0, T.Ｃ感度, T.Ｃ鈍感無視, A.Ｃ感覚, 7],
    [1, T.Ｖ感度, T.Ｖ鈍感無視, A.Ｖ感覚, 7],
    [2, T.Ａ感度, T.Ａ鈍感無視, A.Ａ感覚, 6],
    [3, T.Ｂ感度, T.Ｂ鈍感無視, A.Ｂ感覚, 7],
    [4, T.Ｍ感度, T.Ｍ鈍感無視, A.Ｍ感覚, 11],
  ] as const)("applies channel %i weather on the correct side of integer skill scaling", (index, sensitivity, bypass, ability, expected) => {
    const { s, t } = setup();
    t.state.ABL[ability] = 1;
    t.state.TALENT[sensitivity] = -1;
    s.master.state.TALENT[bypass] = 1;
    s.flagStore[FLAG_ID.異常気象] = index + 1;
    expect(initialSensation(t, index, 3, s)).toBe(expected);
    expect(initialSensation(t, index, 3)).toBe(1);
    s.master.state.TALENT[bypass] = 0;
    s.flagStore[FLAG_ID.異常気象] = 0;
    expect(initialSensation(t, index, 3, s)).toBe(1);
  });

  it("preserves the size-dependent split into direct and indirect gains", () => {
    const { s, t } = setup();
    t.state.TALENT[T.体型] = -3;
    sourceKaikanV(t, { [S.快Ｖ]: 10000 }, s);
    expect(t.state.CUP[P.快Ｖ]).toBe(144);
    expect(t.state.CUP[P.欲情]).toBe(90);
  });

  it("uses the actor selected by the command and treats negative as neutral", () => {
    const scale = (actor: number, ai = false) => {
      const { s, t } = setup(ai);
      t.state.TCVAR[V.行為者] = actor;
      t.state.ABL[A.技巧] = 8;
      t.state.BASE[B.理性] = 1000;
      return settleSourcePalam(s, t, s.master, { [S.快Ｃ]: 100 })[S.快Ｃ];
    };
    expect(scale(-1)).toBe(100);
    expect(scale(0)).toBe(84);
    expect(scale(1)).toBe(250);
    expect(scale(1, true)).toBe(84);
  });

  it("distinguishes repeats, changed partners, special commands and exempt actions", () => {
    const outcome = (com: number, previous = 1, special = 2) => {
      const { s, t } = setup();
      const prior = beginTurnContext(s, com);
      beginKojoExecutionFrame(prior, 0, previous, com);
      setTflag(prior, TFLAG_ID.派生コマンド, special);
      setTflag(prior, TFLAG_ID.好感度BONUS, 100);
      const next = beginTurnContext(prior, com);
      beginKojoExecutionFrame(next, 0, 1, com);
      setTflag(next, TFLAG_ID.派生コマンド, 2);
      expect(getTflag(next, TFLAG_ID.好感度BONUS)).toBe(0);
      t.state.CUP[P.快Ｂ] = 100;
      applyOriginalSensation(next, t, {});
      return t.state.CUP[P.快Ｂ];
    };
    expect(outcome(3)).toBe(50);
    expect(outcome(3, 2)).toBe(100);
    expect(outcome(3, 1, 4)).toBe(100);
    expect(outcome(300)).toBe(100);
    expect(outcome(483)).toBe(100);
  });

  it("combines the original pre-orgasm steps in order without duplicating the command correction", () => {
    const { s, t } = setup();
    const v = t.state.TCVAR;
    t.state.CUP[P.快Ｃ] = 101;
    v[V.强行] = v[V.烂醉] = v[V.発情] = v[V.媚薬] = v[V.利尿剤] = 1;
    v[V.指令Ｃ補正] = 25;
    t.state.TEQUIP[TEQUIP_ID.挑逗モード] = 1;
    // 101 → 75 → 67 → 46 → 59 → 41 → 51 → 61.
    settleSourcePalam(s, t, s.master, {});
    expect(t.state.PALAM[P.快Ｃ]).toBe(61);
  });
});

describe("4.980 DOWNBASE reconciliation", () => {
  function pair(ai = false) {
    const { s, t } = setup(ai);
    t.state.BASE[B.体力] = 1000;
    s.master.state.BASE[B.体力] = s.master.state.BASE[B.気力] = 1000;
    return { s, t };
  }

  it("charges declared costs just once and preserves unrelated recovery", () => {
    const { s, t } = pair();
    const target = payBaseCosts(t, { [B.体力]: 55, [B.気力]: 68 });
    t.state.BASE[B.体力]! += 8;
    applySourceCheck(s, 1, {}, 0, 0, { target });
    expect([t.state.BASE[B.体力], t.state.BASE[B.気力]]).toEqual([953, 932]);
  });

  it.each([
    ["off", 965, 952, 66],
    ["presentation", 945, 932, 100],
    ["agent", 945, 932, 100],
  ] as const)("rounds lover costs in tens before alcohol reduction in %s mode", (mode, sta, will, alcohol) => {
    const { s, t } = pair(mode === "presentation");
    if (mode === "agent") s.agentRuntime = { settings: { masterEnabled: true } } as typeof s.agentRuntime;
    t.state.TALENT[T.恋人] = t.state.CFLAG[F.诶嘿嘿] = t.state.TCVAR[V.烂醉] = 1;
    t.state.TALENT[T.酒耐性] = 1;
    t.state.BASE[B.酒気] = 100;
    const target = payBaseCosts(t, { [B.体力]: 55, [B.気力]: 68 });
    settleSourcePalam(s, t, s.master, {}, { prepaid: { target } });
    expect([t.state.BASE[B.体力], t.state.BASE[B.気力], t.state.BASE[B.酒気]]).toEqual([sta, will, alcohol]);
  });

  it("splits integer thirds before pain and actor-specific bonuses", () => {
    const { s, t } = pair();
    t.state.CFLAG[F.诶嘿嘿] = 2;
    t.state.TCVAR[V.随便] = 1;
    t.state.ABL[A.施虐属性] = 2;
    t.state.ABL[A.受虐属性] = 4;
    t.state.TALENT[T.痛覚] = 1;
    t.state.CUP[P.苦痛] = 1000;
    const costs = payBaseCosts(t, { [B.体力]: 55, [B.気力]: 68 });
    // 50 × 65% → 32, then × 120% → 38.
    applyOriginalDownbase(s, t, costs);
    expect([t.state.BASE[B.体力], t.state.BASE[B.気力]]).toEqual([944, 940]);
    expect([s.master.state.BASE[B.体力], s.master.state.BASE[B.気力]]).toEqual([944, 926]);
    expect(t.state.EXP[EXP_ID.嗜虐快楽経験]).toBe(1);
  });

  it("does not mistake exact payment for prior exhaustion", () => {
    const { s, t } = pair();
    t.state.BASE[B.気力] = 10;
    t.state.CUP[P.恭順] = 100;
    const target = payBaseCosts(t, { [B.体力]: 10, [B.気力]: 10 });
    settleSourcePalam(s, t, s.master, {}, { prepaid: { target } });
    expect(t.state.PALAM[P.恭順]).toBe(100);
    expect(t.state.BASE[B.体力]).toBe(990);
  });

  it.each([[0, 0, 0, 900], [1, 0, 0, 990], [1, 1, 0, 900], [0, 0, 1, 990]])(
    "guards exhaustion under stopped=%i acted=%i prank=%i", (stop, acted, prank, expected) => {
      const { s, t } = pair();
      t.state.BASE[B.気力] = 0;
      s.flagStore[FLAG_ID.時間停止] = stop;
      t.state.CFLAG[F.時間停止行動] = acted;
      t.state.CFLAG[F.恶作剧] = prank;
      const costs = payBaseCosts(t, { [B.体力]: 10 });
      applyOriginalDownbase(s, t, costs);
      expect(t.state.BASE[B.体力]).toBe(expected);
    },
  );

  it("pools continuing contact with the declared payment before rounding", () => {
    const { s, t } = pair();
    t.state.TALENT[T.恋人] = t.state.CFLAG[F.诶嘿嘿] = 1;
    t.state.TEQUIP[TEQUIP_ID.吸乳头] = 1;
    const target = payBaseCosts(t, { [B.体力]: 5, [B.気力]: 11 });
    settleSourcePalam(s, t, s.master, {}, { prepaid: { target } });
    expect([t.state.BASE[B.体力], t.state.BASE[B.気力]]).toEqual([993, 976]);
    expect([s.master.state.BASE[B.体力], s.master.state.BASE[B.気力]]).toEqual([995, 990]);
  });
});

describe("4.980 SOURCE_EXTRA and AI separation", () => {
  it("applies relationships then personality then marks, never scaling old PALAM", () => {
    const { s, t } = setup();
    Object.assign(t.state.TALENT, { [T.恋慕]: 1, [T.思慕]: 1, [T.感情缺乏]: 1 });
    Object.assign(t.state.MARK, { [M.不埒刻印]: 1, [M.反発刻印]: 2 });
    t.state.CUP[P.好意] = 100;
    t.state.CUP[P.反感] = 200;
    t.state.PALAM[P.好意] = 500;
    applyOriginalExtra(s, t);
    expect(t.state.CUP[P.好意]).toBe(72);
    expect(t.state.CUP[P.反感]).toBe(24);
    expect(t.state.PALAM[P.好意]).toBe(500);
  });

  it("selects the stronger timed mark and the ordinary mark on ties", () => {
    const { s, t } = setup();
    Object.assign(t.state.MARK, { [M.快楽刻印]: 1, [M.不埒刻印]: 2, [M.時姦刻印]: 2 });
    for (const id of [P.欲情, P.恭順, P.反感, P.好意]) t.state.CUP[id] = 100;
    applyOriginalExtra(s, t);
    expect([P.欲情, P.恭順, P.反感, P.好意].map(id => t.state.CUP[id])).toEqual([120, 125, 60, 120]);
  });

  it.each([
    ["神社:境内", [300, 195, 50, 110]],
    ["神社:居間", [280, 180, 60, 110]],
  ] as const)("selects heat over drug and checks the planted room once at %s", (room, expected) => {
    const { s, t } = setup();
    s.master.location = t.location = room;
    setTflag(s, TFLAG_ID.GG設置位置, 2);
    setTflag(s, TFLAG_ID.仙香玉兎, 60);
    t.state.TCVAR[V.発情] = t.state.TCVAR[V.媚薬] = 1;
    for (const id of [P.欲情, P.恭順, P.反感, P.好意]) t.state.CUP[id] = 100;
    applyOriginalExtra(s, t);
    expect([P.欲情, P.恭順, P.反感, P.好意].map(id => t.state.CUP[id])).toEqual(expected);
  });

  it("uses ear, heat and tool experience in 欲情 and keeps the current AI route", () => {
    const run = (ai: boolean, ears: number, tool: number, heat = 0) => {
      const { s, t } = setup(ai);
      t.state.TALENT[T.動物耳] = ears;
      t.state.TALENT[T.付喪神] = 1;
      t.state.TCVAR[V.発情] = heat;
      s.master.state.EXP[EXP_ID.道具使用経験] = tool;
      applySourceCheck(s, 1, { [S.欲情]: 1000 });
      return t.state.PALAM[P.欲情]!;
    };
    expect(run(false, 1, 0)).toBeLessThan(run(false, 0, 0));
    expect(run(false, 1, 2000)).toBeGreaterThan(run(false, 1, 0));
    expect(run(false, 1, 5000, 1)).toBe(run(false, 0, 2000, 1));
    expect(run(true, 1, 0)).toBe(run(true, 0, 2000, 1));
  });

  it("leaves both AI modes on the established formula even when several new branches match", () => {
    for (const mode of ["presentation", "agent"]) {
      const { s, t } = setup(mode === "presentation");
      if (mode === "agent") s.agentRuntime = { settings: { masterEnabled: true } } as typeof s.agentRuntime;
      t.state.CUP[P.快Ｂ] = t.state.CUP[P.好意] = 101;
      t.state.CFLAG[F.睡眠] = 1;
      t.state.TALENT[T.容易高潮] = t.state.TALENT[T.恋慕] = 1;
      t.state.TCVAR[V.発情] = t.state.TCVAR[V.利尿剤] = 1;
      s.flagStore[FLAG_ID.異常気象] = 4;
      settleSourcePalam(s, t, s.master, {});
      expect(t.state.PALAM[P.快Ｂ]).toBe(101);
      expect(t.state.PALAM[P.好意]).toBe(101);
      expect(t.state.BASE[B.勃起] ?? 0).toBe(0);
    }
  });
});
