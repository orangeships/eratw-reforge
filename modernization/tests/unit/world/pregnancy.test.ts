import { describe, expect, it } from "vitest";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { ABL_ID, CFLAG_ID, EX_ID, EXP_ID, TALENT_ID } from "../../../runtime/state/settlement.js";
import { runPregnancySettlement } from "../../../runtime/world/pregnancy.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";

const now = () => 1;
const zero = { int: () => 0, bool: () => false, pick: <T>(xs: readonly T[]) => xs[0]! };
function state() { const s = buildEmptyGameState(); s.master.state.TALENT[TALENT_ID.性別] = 2; const st = emptyCharaSlotState(); st.TALENT[TALENT_ID.性別] = 1; st.TALENT[TALENT_ID.初潮] = 1; st.CFLAG[CFLAG_ID.生理周期] = 7; s.charas[1] = { charaNum: 1, callName: "灵梦", location: "", state: st }; return s; }

describe("pregnancy lifecycle", () => {
  it("grants the completed parenting book's initial child affection bonus without consuming the book", () => {
    for (const recognized of [true, false]) {
      const s = state();
      s.items = { 407: 1 };
      const m = s.charas[1]!.state;
      m.CFLAG[CFLAG_ID.妊娠経過日数] = 100;
      m.CFLAG[CFLAG_ID.誰の子] = 0;
      m.CFLAG[CFLAG_ID.無自覚妊娠] = recognized ? 0 : 1;
      m.CFLAG[CFLAG_ID.胎児愛情値] = 25;
      runPregnancySettlement(s, { now, rng: zero });
      expect(s.children?.[1]?.[0]?.love).toBe(recognized ? 175 : 25);
      expect(s.items[407]).toBe(1);
    }
  });
  it("conceives from the 2000+ donor ledger and records the father", () => { const s = state(); const m = s.charas[1]!.state; m.EX[EX_ID.膣内精液] = 1000; m.CFLAG[2000] = 1000; runPregnancySettlement(s, { now, rng: zero }); expect(m.CFLAG[CFLAG_ID.妊娠経過日数]).toBe(1); expect(m.CFLAG[CFLAG_ID.誰の子]).toBe(0); });
  it("fails closed before menarche", () => { const s = state(); const m = s.charas[1]!.state; m.TALENT[TALENT_ID.幼稚] = 1; m.TALENT[TALENT_ID.初潮] = 0; m.EX[EX_ID.膣内精液] = 1000; m.CFLAG[2000] = 1000; runPregnancySettlement(s, { now, rng: zero }); expect(m.CFLAG[CFLAG_ID.妊娠経過日数] ?? 0).toBe(0); });
  it("applies recognition and late-pregnancy milestones", () => { const s = state(); const m = s.charas[1]!.state; m.CFLAG[CFLAG_ID.妊娠経過日数] = 19; runPregnancySettlement(s, { now, rng: zero }); expect(m.TALENT[TALENT_ID.妊娠]).toBe(1); expect(m.CFLAG[CFLAG_ID.妊娠自覚状態]).toBe(1); m.CFLAG[CFLAG_ID.妊娠経過日数] = 59; runPregnancySettlement(s, { now, rng: zero }); expect(m.CFLAG[CFLAG_ID.乳ランクアップ]).toBe(1); expect(m.TALENT[TALENT_ID.母乳体質]).toBe(1); m.CFLAG[CFLAG_ID.妊娠経過日数] = 70; expect(runPregnancySettlement(s, { now, rng: zero })[0]?.text).toContain("临产"); });
  it("projects the modeled maternity-leave thresholds and skips it for hyperfertile characters", () => {
    const thirty = state();
    const thirtyState = thirty.charas[1]!.state;
    thirtyState.CFLAG[CFLAG_ID.産休タイプ] = 0;
    thirtyState.CFLAG[CFLAG_ID.妊娠経過日数] = 29;
    runPregnancySettlement(thirty, { now, rng: zero });
    expect(thirtyState.CFLAG[CFLAG_ID.産休中]).toBe(1);

    const sixty = state();
    const sixtyState = sixty.charas[1]!.state;
    sixtyState.CFLAG[CFLAG_ID.産休タイプ] = 2;
    sixtyState.CFLAG[CFLAG_ID.妊娠経過日数] = 59;
    runPregnancySettlement(sixty, { now, rng: zero });
    expect(sixtyState.CFLAG[CFLAG_ID.産休中]).toBe(1);

    const late = state();
    const lateState = late.charas[1]!.state;
    lateState.CFLAG[CFLAG_ID.産休タイプ] = 0;
    lateState.TALENT[TALENT_ID.HYPERFERTILE] = 1;
    lateState.CFLAG[CFLAG_ID.妊娠経過日数] = 70;
    runPregnancySettlement(late, { now, rng: zero });
    expect(lateState.CFLAG[CFLAG_ID.産休中] ?? 0).toBe(0);
  });
  it("birth creates a serializable child and child day 120 releases both parents", () => { const s = state(); const m = s.charas[1]!.state; m.CFLAG[CFLAG_ID.妊娠経過日数] = 100; m.CFLAG[CFLAG_ID.誰の子] = 0; runPregnancySettlement(s, { now, rng: zero }); expect(s.children?.[1]?.[0]).toMatchObject({ mother: 1, father: 0, independent: false }); expect(m.CFLAG[CFLAG_ID.育児人数]).toBe(1); expect(s.master.state.CFLAG[CFLAG_ID.育児人数]).toBe(1); expect(m.EXP[EXP_ID.出産経験]).toBe(1); expect(m.TALENT[TALENT_ID.母性]).toBe(1); s.time.dayIndex = 119; runPregnancySettlement(s, { now, rng: zero }); expect(s.children?.[1]?.[0]?.independent).toBe(true); expect(m.CFLAG[CFLAG_ID.育児人数]).toBe(0); expect(s.master.state.CFLAG[CFLAG_ID.育児人数]).toBe(0); expect(m.CFLAG[CFLAG_ID.出産経過日]).toBe(0); });
  it("advances postpartum recovery and rejects conception through day 59", () => { const s = state(); const m = s.charas[1]!.state; m.CFLAG[CFLAG_ID.妊娠経過日数] = 100; m.CFLAG[CFLAG_ID.誰の子] = 0; runPregnancySettlement(s, { now, rng: zero, settlementDay: 10 }); m.EX[EX_ID.膣内精液] = 1000; m.CFLAG[2000] = 1000; runPregnancySettlement(s, { now, rng: zero, settlementDay: 68 }); expect(m.CFLAG[CFLAG_ID.出産経過日]).toBe(59); expect(m.CFLAG[CFLAG_ID.妊娠経過日数]).toBe(0); runPregnancySettlement(s, { now, rng: zero, settlementDay: 69 }); expect(m.CFLAG[CFLAG_ID.出産経過日]).toBe(60); expect(m.CFLAG[CFLAG_ID.妊娠経過日数]).toBe(1); });
  it("does not strand a pregnancy when a migrated father slot is missing", () => { const s = state(); const m = s.charas[1]!.state; m.CFLAG[CFLAG_ID.妊娠経過日数] = 100; m.CFLAG[CFLAG_ID.誰の子] = 999; const events = runPregnancySettlement(s, { now, rng: zero }); expect(events[0]?.text).toContain("父亲记录已失效"); expect(s.children?.[1]?.[0]).toMatchObject({ father: 999, independent: false }); expect(m.CFLAG[CFLAG_ID.妊娠経過日数]).toBe(0); const second = runPregnancySettlement(s, { now, rng: zero }); expect(second.some((event) => event.text.includes("平安生下了"))).toBe(false); });
});
