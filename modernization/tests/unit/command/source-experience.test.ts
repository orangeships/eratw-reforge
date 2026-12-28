import { describe, expect, it } from "vitest";
import { applySourceModifiers, applyExperienceModifier } from "../../../runtime/command/source-modifiers.js";
import { creditSourceExperience, settleExperienceChecks } from "../../../runtime/command/source-experience.js";
import { settleSourcePalam } from "../../../runtime/command/source-check.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { withAiPresentation } from "../../../runtime/state/original-effects.js";
import { beginKojoExecutionFrame, commandExpGain, setTflag, TFLAG_ID } from "../../../runtime/state/tflag.js";
import { ABL_ID as A, CFLAG_ID as F, EXP_ID as E, FLAG_ID, PALAM_ID as P,
  SOURCE_ID as S, TALENT_ID as T, TCVAR_ID as V } from "../../../runtime/state/settlement.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";

function pair(ai = false) {
  const s = withAiPresentation(buildEmptyGameState(), ai);
  const t = s.charas[1] = { charaNum: 1, location: s.master.location, state: emptyCharaSlotState() };
  t.state.TALENT[T.性別] = s.master.state.TALENT[T.性別] = 1;
  t.state.EXP[E.Ｍ経験] = 57;
  t.state.EXP[E.自慰経験] = 10;
  beginKojoExecutionFrame(s, 0, 1, 1);
  return { s, t, p: s.master };
}

describe("TRACHECK before source conversion", () => {
  it("uses the pair's two separate ability indices and truncates after every pass", () => {
    const { s, t, p } = pair();
    const src = { [S.誘惑]: 101, [S.情愛]: 101, [S.性行動]: 101, [S.達成]: 101, [S.不潔]: 101, [S.快Ｍ]: 101 };
    t.state.ABL[A.百合属性] = 6;
    t.state.ABL[A.百合中毒] = 5;
    p.state.ABL[A.百合属性] = 4;
    p.state.ABL[A.百合中毒] = 7;
    p.state.TALENT[T.自制心] = 1;
    applySourceModifiers(s, t, p, src);
    expect(src).toEqual({ [S.誘惑]: 64, [S.情愛]: 91, [S.性行動]: 60, [S.達成]: 45, [S.不潔]: 126, [S.快Ｍ]: 85 });
  });

  it("skips the preference pass for dissimilar actors but applies each player talent in ERB order", () => {
    const { s, t, p } = pair();
    p.state.TALENT[T.性別] = 2;
    for (const id of [T.自己愛, T.施虐狂, T.小悪魔, T.魅惑, T.謎之魅力]) p.state.TALENT[id] = 1;
    const src = { [S.快Ｃ]: 101, [S.快Ｍ]: 101, [S.恐怖]: 101, [S.露出]: 101, [S.達成]: 101, [S.逸脱]: 101 };
    applySourceModifiers(s, t, p, src);
    expect(src).toEqual({ [S.快Ｃ]: 174, [S.快Ｍ]: 145, [S.恐怖]: 151, [S.露出]: 151, [S.達成]: 151, [S.逸脱]: 25 });
  });

  it("uses a new EXP delta only and keeps the restricted SOURCE ranges", () => {
    const { s, t } = pair();
    const src = { [S.液体]: 100, [S.性行動]: 100, [S.情愛]: 100, [S.屈従]: 100, [S.歓楽]: 100 };
    t.state.ABL[A.自慰中毒] = 5;
    applyExperienceModifier(s, t, src);
    expect(src[S.液体]).toBe(100);
    t.state.EXP[E.自慰経験]!++;
    applyExperienceModifier(s, t, src);
    expect(src).toEqual({ [S.液体]: 225, [S.性行動]: 225, [S.情愛]: 100, [S.屈従]: 225, [S.歓楽]: 100 });
  });
});

describe("SOURCE_EXP and EXP_GOT_CHECK", () => {
  it("credits only missing channels across multiple passes, leaving explicit COMF grants alone", () => {
    const { s, t } = pair();
    t.state.EXP[E.Ｖ経験] = 24;
    for (let i = 0; i < 2; i++) settleSourcePalam(s, t, s.master, { [S.快Ｍ]: 100, [S.快Ｖ]: 100 });
    expect(commandExpGain(s, t, E.Ｍ経験)).toBe(1);
    expect(t.state.EXP[E.Ｍ経験]).toBe(58);
    expect(t.state.EXP[E.Ｖ経験]).toBe(24);
    beginKojoExecutionFrame(s, 0, 1, 2);
    expect(commandExpGain(s, t, E.Ｍ経験)).toBe(0);
    creditSourceExperience(s, t, { [S.快Ｍ]: 2 });
    expect(t.state.EXP[E.Ｍ経験]).toBe(59);
  });

  it("respects suppression, continuous tools and the master-only gate", () => {
    const { s, t, p } = pair();
    t.state.TALENT[T.処女] = 1;
    t.state.CFLAG[F.跳蛋A挿入] = 1;
    setTflag(s, TFLAG_ID.破瓜抑制FLAG, 1);
    setTflag(s, TFLAG_ID.パール挿入個数, 1);
    const source = { [S.快Ａ]: 50, [S.快Ｖ]: 50 };
    creditSourceExperience(s, t, source);
    creditSourceExperience(s, p, source);
    expect(commandExpGain(s, t, E.Ａ経験)).toBe(0);
    expect(commandExpGain(s, t, E.Ｖ経験)).toBe(0);
    expect(commandExpGain(s, p, E.Ａ経験)).toBe(0);
    t.state.TALENT[T.処女] = -1;
    creditSourceExperience(s, t, source);
    expect(commandExpGain(s, t, E.Ｖ経験)).toBe(1);
  });

  it("distinguishes inclusive service scores and strict dominance scores", () => {
    const { s, t } = pair();
    const { CUP: c, EXP: exp, TCVAR: v } = t.state;
    c[P.快Ｃ] = 12000;
    c[P.欲情] = c[P.優越] = 101;
    c[P.恐怖] = c[P.反感] = 100;
    v[V.奉仕フラグ] = v[V.嗜虐フラグ] = 1;
    settleExperienceChecks(s, t, { [S.加虐]: 1 });
    expect([exp[E.奉仕快楽経験], exp[E.嗜虐快楽経験] ?? 0, c[P.恐怖], c[P.反感]]).toEqual([1, 0, 90, 80]);
    expect(v[V.嗜虐フラグ]).toBe(0);
  });

  it("applies both ordered fear modifiers and attributes the cross-slot reward correctly", () => {
    const { s, t, p } = pair();
    const { CUP: c, EXP: exp, TCVAR: v } = t.state;
    t.state.ABL[A.受虐属性] = 2;
    p.state.ABL[A.施虐属性] = 3;
    c[P.快Ｍ] = 15000;
    c[P.欲情] = 3000;
    c[P.苦痛] = 2000;
    c[P.恐怖] = c[P.反感] = 100;
    v[V.奉仕フラグ] = 1;
    settleExperienceChecks(s, t, {});
    expect([exp[E.奉仕快楽経験], exp[E.苦痛快楽経験], c[P.恐怖], c[P.反感]]).toEqual([8, 16, 48, 50]);
    expect(commandExpGain(s, p, E.嗜虐快楽経験)).toBe(4);
  });

  it.each(["agent", "presentation", "time-stop", "prank"])("keeps the blocked branch inert for %s", mode => {
    const { s, t, p } = pair(mode === "presentation");
    if (mode === "agent") s.agentRuntime = { settings: { masterEnabled: true } } as typeof s.agentRuntime;
    if (mode === "prank") t.state.CFLAG[F.恶作剧] = 1;
    if (mode === "time-stop") s.flagStore[FLAG_ID.時間停止] = 1;
    t.state.CUP[P.欲情] = t.state.CUP[P.苦痛] = 5000;
    t.state.TCVAR[V.嗜虐フラグ] = 1;
    settleExperienceChecks(s, t, {});
    expect(commandExpGain(s, t, E.苦痛快楽経験)).toBe(0);
    expect(t.state.TCVAR[V.嗜虐フラグ]).toBe(1);
    if (mode === "agent" || mode === "presentation") {
      const source = { [S.快Ｍ]: 100 };
      applySourceModifiers(s, t, p, source);
      creditSourceExperience(s, t, source);
      expect(source[S.快Ｍ]).toBe(100);
      expect(commandExpGain(s, t, E.Ｍ経験)).toBe(0);
    }
  });
});
