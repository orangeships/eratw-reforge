/**
 * Parity QA S-1/S-2 — the SOURCE_CHECK daily 情緒/理性 block + 欲求不満度上昇
 * that were deferred when P-15 landed only the 反感→憤怒 arm. These are the
 * subsystems the oracle traced to the 302 身体接触 PALAM/BASE divergences
 * (BASE:情緒/理性, CFLAG:溜まってる度, TCVAR:欲求不満度管理):
 *   S-1 情緒上昇 (FAVOR_CALC ERB 200-225): MIN(親密+1,10)*LOCAL/3 →
 *       GET_REVISION3 → sleep gate → BASE:情緒 += MIN(_,200), clamp MAXBASE.
 *   S-1 理性減少 (ERB 237-243): LOCAL:1 * (GETPALAMLV(欲情,10)+1)/10 *
 *       (积攒度+1000)/2000 → BASE:理性 = MAX(− _, 0).
 *   S-2 欲求不満度上昇 (SOURCE.ERB 1200-1234): banks 积攒度 from the settled
 *       欲情 PALAM level, snapshots the level into TCVAR:欲求不満度管理.
 *
 * Driven through `applySourceCheck` with hand-computed SOURCE quanta. All
 * numbers are byte-traced from the ERB (ERA truncating arithmetic).
 */
import { describe, it, expect } from "vitest";
import { applySourceCheck, settleSourcePalam } from "../../../runtime/command/source-check.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  EX_ID,
  FLAG_ID,
  PALAM_ID,
  SOURCE_ID,
  TALENT_ID,
  TCVAR_ID,
} from "../../../runtime/state/settlement.js";
import { getTflag, setTflag, TFLAG_ID, beginKojoExecutionFrame } from "../../../runtime/state/tflag.js";
import { withAiPresentation } from "../../../runtime/state/original-effects.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import type { GameState } from "../../../runtime/state/index.js";

/** A target with seeded MAXBASE caps (so the 情緒/理性/憤怒 arms are active). */
function withTarget(opts: {
  abl?: Record<number, number>;
  talent?: Record<number, number>;
  base?: Record<number, number>;
  maxbase?: Record<number, number>;
  cflag?: Record<number, number>;
  tcvar?: Record<number, number>;
} = {}): GameState {
  const state = buildEmptyGameState();
  state.charas[1] = {
    charaNum: 1,
    location: "0",
    state: {
      ...emptyCharaSlotState(),
      ABL: { ...opts.abl },
      TALENT: { ...opts.talent },
      BASE: { [BASE_ID.理性]: 1000, ...opts.base },
      MAXBASE: { [BASE_ID.情緒]: 1000, [BASE_ID.理性]: 1000, [BASE_ID.憤怒]: 1000, ...opts.maxbase },
      CFLAG: { ...opts.cflag },
      TCVAR: { ...opts.tcvar },
    },
  };
  return state;
}

describe("ordinary SOURCE conversions from 4.980", () => {
  it.each([false, true])("restores missing source arms without stacking them on AI settlement, AI %s", ai => {
    const s = withAiPresentation(withTarget(), ai);
    const target = s.charas[1]!;
    const source = {
      [SOURCE_ID.性行動]: 100, [SOURCE_ID.達成]: 100, [SOURCE_ID.恐怖]: 100,
      [SOURCE_ID.液体]: 100, [SOURCE_ID.恭順]: 100, [SOURCE_ID.露出]: 100, [SOURCE_ID.屈従]: 100,
      [SOURCE_ID.不潔]: 100, [SOURCE_ID.逸脱]: 100, [SOURCE_ID.加虐]: 100,
    };
    const scaled = settleSourcePalam(s, target, s.master, Object.freeze(source));
    const gauges = target.state.PALAM;
    for (const [gauge, offline] of [
      [PALAM_ID.習得, 6], [PALAM_ID.恐怖, 10], [PALAM_ID.潤滑, 100],
      [PALAM_ID.恭順, 51], [PALAM_ID.恥情, 150], [PALAM_ID.屈服, 10],
      [PALAM_ID.不快, 180], [PALAM_ID.反感, 180], [PALAM_ID.優越, 572],
    ] as const) expect(gauges[gauge] ?? 0, "PALAM " + gauge).toBe(ai ? 0 : offline);
    expect(s.master.state.PALAM[PALAM_ID.苦痛] ?? 0).toBe(ai ? 0 : 286);
    expect(scaled[SOURCE_ID.露出]).toBe(ai ? 100 : 150);
    expect(target.state.CUP).toEqual({});
  });

  it("converts combined raw and generated sources once, including fluid and truncation", () => {
    const s = withTarget();
    const target = s.charas[1]!;
    const scaled = settleSourcePalam(s, target, s.master,
      { [SOURCE_ID.液体]: 100, [SOURCE_ID.露出]: 20, [SOURCE_ID.屈従]: 5 },
      { beforeApply: () => ({ [SOURCE_ID.露出]: 30, [SOURCE_ID.屈従]: 5 }) });
    expect(scaled[SOURCE_ID.露出]).toBe(100);
    expect(target.state.PALAM[PALAM_ID.恥情]).toBe(100);
    expect(target.state.PALAM[PALAM_ID.屈服]).toBe(1);
  });

  it.each([[50, 100], [180, 100], [300, 40]])("respects the liquid exception for command %i", (com, value) => {
    const s = withTarget({ talent: { [TALENT_ID.体型]: -3 } });
    beginKojoExecutionFrame(s, 0, 1, com!);
    settleSourcePalam(s, s.charas[1]!, s.master, { [SOURCE_ID.液体]: 100 });
    expect(s.charas[1]!.state.PALAM[PALAM_ID.潤滑]).toBe(value);
  });

  it("keeps a frozen observer from acquiring aversion via 逸脱", () => {
    const s = withTarget({ talent: { [TALENT_ID.反発抑制]: 1 } });
    s.flagStore[FLAG_ID.催眠強度] = 50;
    const t = s.charas[1]!;
    const source = { [SOURCE_ID.逸脱]: 100, [SOURCE_ID.不潔]: 100 };
    settleSourcePalam(s, t, s.master, source, { skipReactiveEffects: true });
    expect(t.state.PALAM[PALAM_ID.反感] ?? 0).toBe(0);
    expect(t.state.PALAM[PALAM_ID.不快] ?? 0).toBe(0);
    settleSourcePalam(s, t, s.master, source);
    expect(t.state.PALAM[PALAM_ID.反感]).toBe(45);
    expect(t.state.PALAM[PALAM_ID.不快]).toBe(45);
  });
});

describe("4.980 relationship settlement", () => {
  const source = { [SOURCE_ID.情愛]: 9000 };
  it.each([[0, 76], [30, 130], [50, 166], [100, 200]])(
    "compresses a dating bonus of %i once (gain %i), preserving the shared TFLAG", (bonus, gain) => {
      const s = withTarget({ abl: { [ABL_ID.親密]: 4 } });
      s.flagStore[FLAG_ID.デート相手] = 1;
      setTflag(s, TFLAG_ID.情緒BONUS, bonus!);
      const ai = withAiPresentation(structuredClone(s), true);
      applySourceCheck(s, 1, source);
      applySourceCheck(ai, 1, source);
      expect(s.charas[1]!.state.BASE[BASE_ID.情緒]).toBe(gain);
      expect(ai.charas[1]!.state.BASE[BASE_ID.情緒]).toBe(76);
      expect(getTflag(s, TFLAG_ID.情緒BONUS)).toBe(bonus);
    },
  );

  it("uses the other partner's undoubled bonus and the strict half-cap suppression gate", () => {
    for (const [initial, expected] of [[500, 524], [501, 501]] as const) {
      const s = withTarget({ abl: { [ABL_ID.親密]: 4 }, base: { [BASE_ID.情緒]: initial } });
      s.flagStore[FLAG_ID.デート相手] = 2;
      setTflag(s, TFLAG_ID.情緒BONUS, 50);
      setTflag(s, TFLAG_ID.情緒上昇抑制, 1);
      applySourceCheck(s, 1, source);
      expect(s.charas[1]!.state.BASE[BASE_ID.情緒]).toBe(expected);
    }
  });

  it("skips the whole daily block in training and settles the witness only in the same room", () => {
    for (const [training, together, ai] of [[true, true, false], [false, false, false], [false, true, true], [false, true, false]] as const) {
      const s = withAiPresentation(withTarget(), ai);
      const witness = s.charas[60] = { charaNum: 60, location: together ? "0" : "1", state: emptyCharaSlotState() };
      witness.state.TALENT[TALENT_ID.思慕] = 1;
      setTflag(s, TFLAG_ID.COMABLE管理, training ? 2 : 1);
      applySourceCheck(s, 1, source);
      expect(witness.state.BASE[BASE_ID.憤怒] ?? 0).toBe(together && !training && !ai ? 27 : 0);
      if (training) {
        expect(s.charas[1]!.state.BASE[BASE_ID.情緒] ?? 0).toBe(0);
        expect(s.charas[1]!.state.BASE[BASE_ID.理性]).toBe(1000);
      }
    }
  });

  it("honors the trust seed once, rate and command gates, and the original favor bonus", () => {
    const resolve = (commandNo: number, bonus: number, rate: number, ai = false) => {
      const s = withAiPresentation(withTarget(), ai);
      beginKojoExecutionFrame(s, 0, 1, commandNo);
      s.flagStore[FLAG_ID.信頼度上昇率] = rate;
      setTflag(s, TFLAG_ID.好感度BONUS, bonus);
      setTflag(s, TFLAG_ID.信頼度管理, 3);
      const result = applySourceCheck(s, 1, source, 0, 3);
      return [result.favorDelta, s.charas[1]!.state.CFLAG[CFLAG_ID.信頼度] ?? 0];
    };
    const [favor, trust] = resolve(300, 0, 1);
    expect(trust).toBeGreaterThan(0);
    expect(resolve(300, 100, 2)).toEqual([favor! * 2, trust! * 4]);
    expect(resolve(300, 100, 2, true)).toEqual([favor, trust]);
    for (const commandNo of [21, 313, 330]) expect(resolve(commandNo, 0, 1)[1]).toBe(0);
    expect(resolve(331, 0, 1)[1]).toBe(trust);
  });

  it("applies the separate synchronized favor multiplier to matching current-turn events only", () => {
    function gain(pair: "both" | "master" | "target", mode = "offline", leading = false) {
      const s = withAiPresentation(withTarget({ cflag: { [CFLAG_ID.诶嘿嘿]: leading ? 2 : 0 } }), mode === "presentation");
      if (mode === "agent") s.agentRuntime = { settings: { masterEnabled: true } } as GameState["agentRuntime"];
      const frame = beginKojoExecutionFrame(s, 0, 1, 300);
      if (pair !== "target") frame.nowExByChara[0] = { [EX_ID.射精]: 1 };
      if (pair !== "master") frame.nowExByChara[1] = { [EX_ID.Ｍ絶頂]: 1 };
      // Lifetime totals cannot substitute for the command-local values.
      s.master.state.EX[EX_ID.射精] = 100;
      s.charas[1]!.state.EX[EX_ID.Ｍ絶頂] = 100;
      return applySourceCheck(s, 1, { [SOURCE_ID.歓楽]: 100 }, 1).favorDelta;
    }
    expect(gain("master")).toBe(5);
    expect(gain("target")).toBe(5);
    expect(gain("both")).toBe(7);
    expect(gain("both", "offline", true)).toBe(8);
    expect(gain("both", "presentation")).toBe(5);
    expect(gain("both", "agent")).toBe(5);
  });

  it("applies the original ear, inheritance, charisma and penalty terms only once", () => {
    const s = withTarget({ talent: { [TALENT_ID.動物耳]: 2 }, cflag: { [CFLAG_ID.继承]: 3 } });
    setTflag(s, TFLAG_ID.耳補正, 2);
    s.master.state.TALENT[TALENT_ID.謎之魅力] = 1;
    const ai = withAiPresentation(structuredClone(s), true);
    const baseline = applySourceCheck(ai, 1, source, 0, 1);
    const result = applySourceCheck(s, 1, source, 0, 1);
    expect(result.favorDelta - baseline.favorDelta).toBe(6);
    expect(s.charas[1]!.state.CFLAG[CFLAG_ID.信頼度]! - ai.charas[1]!.state.CFLAG[CFLAG_ID.信頼度]!).toBe(6);
    expect(s.flagStore[FLAG_ID.本日の累計好感度上昇量]).toBe(result.favorDelta);
    setTflag(s, TFLAG_ID.好感度减少, 2);
    expect(applySourceCheck(s, 1, source).favorDelta).toBe(-2 * result.favorDelta);
  });
});

describe("S-1 情緒上昇 (FAVOR_CALC daily block)", () => {
  it("情愛 source raises BASE:情緒 via MIN(親密+1,10)*LOCAL/3 → GET_REVISION3", () => {
    // SOURCE:情愛=9000, 親密=4. FAVOR_CALC local = +90 (情愛 100-100000/10000=90)
    //   + 45 (歓楽 baseline 50-10000/2000 at 歓楽=0) = 135.
    // 情緒上昇 = trunc(MIN(4+1,10)*135/3) = trunc(675/3) = 225.
    // GET_REVISION3(225,50,100,200): >200 → 200 + trunc(√25)*2 = 210? No —
    //   the chain compresses at each threshold: 225>50 → 50+trunc(√175)*2=76;
    //   76<100 → stops. BASE:情緒 = MIN(76,200) = 76.
    const s = withTarget({ abl: { [ABL_ID.親密]: 4 } });
    applySourceCheck(s, 1, { [SOURCE_ID.情愛]: 9000 });
    expect(s.charas[1]!.state.BASE[BASE_ID.情緒]).toBe(76);
  });

  it("a sleeping target gains no 情緒 (ERB 221 bug-fix gate)", () => {
    const s = withTarget({ abl: { [ABL_ID.親密]: 4 }, cflag: { [CFLAG_ID.睡眠]: 1 } });
    applySourceCheck(s, 1, { [SOURCE_ID.情愛]: 9000 });
    expect(s.charas[1]!.state.BASE[BASE_ID.情緒] ?? 0).toBe(0);
  });

  it("BASE:情緒 is clamped to MAXBASE:情緒", () => {
    // Tiny cap → the rise overflows and clamps.
    const s = withTarget({ abl: { [ABL_ID.親密]: 4 }, maxbase: { [BASE_ID.情緒]: 30 } });
    applySourceCheck(s, 1, { [SOURCE_ID.情愛]: 9000 });
    expect(s.charas[1]!.state.BASE[BASE_ID.情緒]).toBe(30);
  });

  it("unseeded MAXBASE:情緒 (==0) → the 情緒 arm no-ops (faithful opt-out)", () => {
    const s = withTarget({ abl: { [ABL_ID.親密]: 4 }, maxbase: { [BASE_ID.情緒]: 0 } });
    applySourceCheck(s, 1, { [SOURCE_ID.情愛]: 9000 });
    expect(s.charas[1]!.state.BASE[BASE_ID.情緒] ?? 0).toBe(0);
  });
});

describe("S-1 理性減少 (FAVOR_CALC daily block)", () => {
  it("sleep blocks emotion growth, but does not grant immunity to reason loss", () => {
    const s = withTarget({ abl: { [ABL_ID.親密]: 4 }, cflag: { [CFLAG_ID.睡眠]: 1 } });
    applySourceCheck(s, 1, { [SOURCE_ID.情愛]: 9000 });
    expect(s.charas[1]!.state.BASE[BASE_ID.情緒] ?? 0).toBe(0);
    expect(s.charas[1]!.state.BASE[BASE_ID.理性]).toBe(986);
    expect(s.charas[1]!.state.CFLAG[CFLAG_ID.睡眠]).toBe(1);
  });

  it("rage wakes a sleeper and clears sleep lifecycle state without erasing anger", () => {
    const s = withTarget({
      cflag: { [CFLAG_ID.睡眠]: 1, [CFLAG_ID.陪睡中]: 1, [CFLAG_ID.恶作剧]: 2 },
      tcvar: { [TCVAR_ID.睡眠深度]: 2400, [TCVAR_ID.疲労度]: 300 },
      base: { [BASE_ID.憤怒]: 999 },
    });
    s.master.state.CFLAG[CFLAG_ID.陪睡中] = 1;
    const result = applySourceCheck(s, 1, { [SOURCE_ID.反感]: 5000 });
    const t = s.charas[1]!;
    expect(t.state.CFLAG[CFLAG_ID.睡眠]).toBe(0);
    expect(t.state.CFLAG[CFLAG_ID.勃然大怒]).toBe(1);
    expect(t.state.BASE[BASE_ID.憤怒]).toBe(1000);
    expect(t.state.TCVAR[TCVAR_ID.睡眠深度]).toBe(0);
    expect(t.state.TCVAR[TCVAR_ID.疲労度]).toBe(0);
    expect(t.state.CFLAG[CFLAG_ID.恶作剧]).toBe(0);
    expect(s.master.state.CFLAG[CFLAG_ID.陪睡中]).toBe(0);
    expect(result.transitions).toContainEqual({ kind: "woke", charaNum: 1 });
    expect(result.transitions).toContainEqual({ kind: "anger-entered", charaNum: 1 });
  });

  it("time stop prevents an unaware sleeper from registering anger or waking", () => {
    const s = withTarget({ cflag: { [CFLAG_ID.睡眠]: 1 }, base: { [BASE_ID.憤怒]: 999 } });
    s.flagStore[FLAG_ID.時間停止] = 1;
    applySourceCheck(s, 1, { [SOURCE_ID.反感]: 5000 });
    expect(s.charas[1]!.state.CFLAG[CFLAG_ID.睡眠]).toBe(1);
    expect(s.charas[1]!.state.BASE[BASE_ID.憤怒]).toBe(999);
  });

  it("情愛 source lowers BASE:理性 via LOCAL:1 * (欲情Lv+1)/10 * (积攒度+1000)/2000", () => {
    // LOCAL:1 = 情愛(90) + 欲情(0→0) = 90. 欲情 PALAM = 1800 → GETPALAMLV(_,10)=2.
    // 积攒度 after S-2 = 60. 理性減少 = trunc(90*(2+1)/10)=27 →
    //   trunc(27*(60+1000)/2000) = trunc(27*1060/2000) = trunc(14.31) = 14.
    // BASE:理性 = 1000 - 14 = 986.
    const s = withTarget({ abl: { [ABL_ID.親密]: 4 } });
    applySourceCheck(s, 1, { [SOURCE_ID.情愛]: 9000 });
    expect(s.charas[1]!.state.BASE[BASE_ID.理性]).toBe(986);
  });

  it("理性 floors at 0 (never negative)", () => {
    // Start 理性 low so the drop would go negative.
    const s = withTarget({ abl: { [ABL_ID.親密]: 4 }, base: { [BASE_ID.理性]: 5 } });
    applySourceCheck(s, 1, { [SOURCE_ID.情愛]: 9000 });
    expect(s.charas[1]!.state.BASE[BASE_ID.理性]).toBe(0);
  });
});

describe("S-2 欲求不満度上昇 (SOURCE.ERB 1200-1234)", () => {
  it.each([
    // drug, heat, incense, flag, mob, current, expected
    [1, 0, 0, 0, 0, 0, 100],
    [1, 1, 3, 1, 0, 0, 140],
    [0, 1, 3, 1, 0, 0, 160],
    [0, 0, 0, 1, 0, 0, 180],
    [0, 0, 0, 1, 0, 200, 300],
    [0, 0, 0, 1, 0, 500, 560],
    [0, 0, 0, 0, 1, 0, 180],
    [0, 0, 0, 0, 2, 0, 60],
  ])("banks the 4.980 non-DLC modifiers once, case %#", (drug, heat, incense, flag, mob, current, expected) => {
    for (const mode of ["offline", "presentation", "agent"]) {
      const s = withAiPresentation(withTarget({
        cflag: { [CFLAG_ID.溜まってる度]: current },
        talent: { [TALENT_ID.路人]: mob },
        tcvar: { [TCVAR_ID.媚薬]: drug, [TCVAR_ID.発情]: heat },
      }), mode === "presentation");
      if (mode === "agent") s.agentRuntime = { settings: { masterEnabled: true } } as GameState["agentRuntime"];
      setTflag(s, TFLAG_ID.仙香玉兎, incense);
      s.flagStore[FLAG_ID.甲斐性無] = flag;
      const t = s.charas[1]!.state;
      t.PALAM[PALAM_ID.欲情] = 1000;
      for (let repeat = 0; repeat < 2; repeat++) {
        applySourceCheck(s, 1, {});
        expect(t.CFLAG[CFLAG_ID.溜まってる度], mode).toBe(mode === "offline" ? expected : current + 60);
      }
    }
  });

  it("banks 积攒度 from the settled 欲情 level and snapshots the marker", () => {
    // 情愛=9000 → PALAM:欲情=1800 → GETPALAMLV(_,15)=2. marker starts 0 →
    //   rise=(2-0)*30=60. 积攒度 = 0+60 = 60. marker → 2.
    const s = withTarget({ abl: { [ABL_ID.親密]: 4 } });
    applySourceCheck(s, 1, { [SOURCE_ID.情愛]: 9000 });
    const t = s.charas[1]!.state;
    expect(t.CFLAG[CFLAG_ID.溜まってる度]).toBe(60);
    expect(t.TCVAR[TCVAR_ID.欲求不満度管理]).toBe(2);
  });

  it("does NOT re-bank when the level hasn't grown past the marker", () => {
    // marker already at 2; 欲情 settles back to level 2 → no rise.
    const s = withTarget({ abl: { [ABL_ID.親密]: 4 }, tcvar: { [TCVAR_ID.欲求不満度管理]: 2 } });
    applySourceCheck(s, 1, { [SOURCE_ID.情愛]: 9000 });
    expect(s.charas[1]!.state.CFLAG[CFLAG_ID.溜まってる度] ?? 0).toBe(0);
  });

  it("积攒度 is clamped to MAX_积攒度 = 1000", () => {
    // Pre-seed 积攒度 near the cap; even a big rise saturates at 1000.
    const s = withTarget({ abl: { [ABL_ID.親密]: 4 }, cflag: { [CFLAG_ID.溜まってる度]: 990 } });
    applySourceCheck(s, 1, { [SOURCE_ID.情愛]: 9000 });
    expect(s.charas[1]!.state.CFLAG[CFLAG_ID.溜まってる度]).toBe(1000);
  });

  it("自制心 halves the frustration accrual (欲求不満素質補正)", () => {
    // rise 60 → 自制心 /2 = 30.
    const s = withTarget({ abl: { [ABL_ID.親密]: 4 }, talent: { [TALENT_ID.自制心]: 1 } });
    applySourceCheck(s, 1, { [SOURCE_ID.情愛]: 9000 });
    expect(s.charas[1]!.state.CFLAG[CFLAG_ID.溜まってる度]).toBe(30);
  });

  it("the master (PLAYER) gets no frustration accrual", () => {
    // applySourceCheck only settles a real target; master has no 积攒度 path.
    const s = withTarget({ abl: { [ABL_ID.親密]: 4 } });
    applySourceCheck(s, 1, { [SOURCE_ID.情愛]: 9000 });
    expect(s.master.state.CFLAG[CFLAG_ID.溜まってる度] ?? 0).toBe(0);
  });
});
