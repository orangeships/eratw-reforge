/**
 * Phase 7 (Wave 4e) — `family7` handlers. Pins the faithful core of the
 * 11 family-7 H-mode / mode-machine commands (single-target normal branch;
 * multi-target B9 pickers + remaining per-character dialogue deferred — see family7.ts header).
 *
 * Uses the direct-entry pattern from oshitaoshi.test.ts.
 */

import { describe, it, expect } from "vitest";
import { ensureAgentRuntime } from "../../../../runtime/agent/init.js";
import { type CommandContext } from "../../../../runtime/command/types.js";
import { CommandCatalog } from "../../../../runtime/command/catalog.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import {
  comf351HandlerEntry,
  comf353HandlerEntry,
  comf354HandlerEntry,
  comf355HandlerEntry,
  comf356HandlerEntry,
  comf357HandlerEntry,
  comf358HandlerEntry,
  comf360HandlerEntry,
  comf361HandlerEntry,
  comf368HandlerEntry,
  comf850HandlerEntry,
  calculateSexFriendContractJudgement,
} from "../../../../runtime/command/handlers/family7.js";
import { TFLAG_ID, beginTurnContext, getTflag, setTflag } from "../../../../runtime/state/tflag.js";
import {
  BASE_ID,
  CFLAG_ID,
  ABL_ID,
  FLAG_ID,
  EXP_ID,
  MARK_ID,
  PALAM_ID,
  SAVEDATA_KEY,
  TCVAR_ID,
  TEQUIP_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { effectivePortraitCharaNum } from "../../../../runtime/state/portrait-variant.js";
import { omanekiEnter } from "../../../../runtime/world/omaneki.js";
import { JOB_ID } from "../../../../runtime/world/work/work-manifest.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import {
  COMMISSION_DEFS,
  COMMISSION_PROGRESS,
  acceptCommission,
  setNewCommission,
} from "../../../../runtime/state/commission.js";

const rng = { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! };

function ctx(
  state: ReturnType<typeof buildEmptyGameState>,
  commandNo: number,
  target = 1,
  promptAnswer?: CommandContext["promptAnswer"],
): CommandContext {
  return { state, actor: 0, target, commandNo, rng, now: () => 0, ...(promptAnswer ? { promptAnswer } : {}) };
}

/** Seed a consenting, awake, high-情緒 target (reimu-like) at 神社. */
function seedTarget(
  state: ReturnType<typeof buildEmptyGameState>,
  charaNum = 1,
  overrides: Record<string, number> = {},
) {
  state.master.location = "神社";
  state.master.state.BASE[BASE_ID.気力] = 1000;
  state.master.state.BASE[BASE_ID.TSP] = 1000;
  state.charas[charaNum] = {
    charaNum,
    location: "神社",
    state: {
      ...emptyCharaSlotState(),
      CFLAG: {
        [CFLAG_ID.既成事実]: 1 << 1, // 合意_うふふ bit1
        [CFLAG_ID.诶嘿嘿]: 0,
        [CFLAG_ID.睡眠]: 0,
        [CFLAG_ID.同行]: 0,
        ...overrides,
      },
      BASE: { [BASE_ID.情緒]: 1000, [BASE_ID.理性]: 500 },
      MAXBASE: { [BASE_ID.理性]: 2000 },
      TALENT: {},
    },
  };
}

describe("family7 registration", () => {
  it("registerDailyHandlers registers all 11 family-7 cmds", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    for (const n of [351, 353, 354, 355, 356, 357, 358, 360, 361, 368, 850]) {
      expect(cat.has(n)).toBe(true);
    }
  });
});

describe("COMF351 連れ出す (toggle 同行)", () => {
  it("brings target along: 同行=60 both, TIME+1, RETURN 1", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    const r = comf351HandlerEntry.handler(ctx(state, 351));
    expect(r.outcome).toBe("ok");
    expect(r.state.charas[1]!.state.CFLAG[CFLAG_ID.同行]).toBe(59);
    expect(r.state.master.state.CFLAG[CFLAG_ID.同行]).toBe(59);
    expect(r.state.time.tickValue).toBe(1);
    // input not mutated
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.同行] ?? 0).toBe(0);
  });

  it("releases: already 同行 → clear both", () => {
    const state = buildEmptyGameState();
    seedTarget(state, 1, { [CFLAG_ID.同行]: 60 });
    state.master.state.CFLAG[CFLAG_ID.同行] = 60;
    const r = comf351HandlerEntry.handler(ctx(state, 351));
    expect(r.outcome).toBe("ok");
    expect(r.state.charas[1]!.state.CFLAG[CFLAG_ID.同行] ?? 0).toBe(0);
    expect(r.state.master.state.CFLAG[CFLAG_ID.同行] ?? 0).toBe(0);
  });

  it("execCheck rejects sleeping target (not already 同行)", () => {
    const state = buildEmptyGameState();
    seedTarget(state, 1, { [CFLAG_ID.睡眠]: 1 });
    const r = comf351HandlerEntry.execCheck!(ctx(state, 351));
    expect(r.ok).toBe(false);
  });

  it("execCheck allows a zero-態度 target via the ACTIVE canTakeAlong commission branch (问题4)", () => {
    const state = buildEmptyGameState();
    // seedTarget leaves 態度 unset (computeAttitude → 0): without the
    // commission branch COMF351 would reject (COMF351.ERB:304-305).
    seedTarget(state, 1);
    const def = COMMISSION_DEFS.find((entry) => entry.kind === "common" && entry.localId === 5)!;
    setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered);
    acceptCommission(state, 1);
    expect(comf351HandlerEntry.execCheck!(ctx(state, 351)).ok).toBe(true);
  });

  it("execCheck still rejects a zero-態度 target without a take-along commission", () => {
    const state = buildEmptyGameState();
    seedTarget(state, 1);
    expect(comf351HandlerEntry.execCheck!(ctx(state, 351)).ok).toBe(false);
  });
});

describe("COMF353 イタズラする (sleep-prank)", () => {
  it("sets 恶作剧 + floors 睡眠姦 at 1, RETURN 1", () => {
    const state = buildEmptyGameState();
    seedTarget(state, 1, { [CFLAG_ID.睡眠]: 1 });
    const r = comf353HandlerEntry.handler(ctx(state, 353));
    expect(r.outcome).toBe("ok");
    expect(r.state.charas[1]!.state.CFLAG[CFLAG_ID.恶作剧]).toBe(1);
    expect(r.state.charas[1]!.state.CFLAG[CFLAG_ID.睡眠姦]).toBe(1);
  });

  it("execCheck rejects awake target", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    expect(comf353HandlerEntry.execCheck!(ctx(state, 353)).ok).toBe(false);
  });
});

describe("COMF354 添い寝する (sleep-together)", () => {
  it("sets 陪睡中 on sleeping consenting target, RETURN 1", () => {
    const state = buildEmptyGameState();
    seedTarget(state, 1, { [CFLAG_ID.睡眠]: 1 });
    const r = comf354HandlerEntry.handler(ctx(state, 354));
    expect(r.outcome).toBe("ok");
    expect(r.state.charas[1]!.state.CFLAG[CFLAG_ID.陪睡中]).toBe(1);
    expect(r.state.master.state.CFLAG[CFLAG_ID.陪睡中]).toBe(1);
    expect(r.state.charas[1]!.state.CFLAG[CFLAG_ID.睡眠]).toBe(0);
    expect(r.state.charas[1]!.state.CFLAG[CFLAG_ID.延迟]).toBe(60);
  });

  it("execCheck rejects without consent (既成事實 bit1)", () => {
    const state = buildEmptyGameState();
    seedTarget(state, 1, { [CFLAG_ID.睡眠]: 1, [CFLAG_ID.既成事実]: 0 });
    expect(comf354HandlerEntry.execCheck!(ctx(state, 354)).ok).toBe(false);
  });
});

describe("COMF355 時間停止 (time-stop entry)", () => {
  it("sets FLAG:時間停止=1 + clears 同行, RETURN 1", () => {
    const state = buildEmptyGameState();
    seedTarget(state, 1, { [CFLAG_ID.同行]: 60 });
    state.master.state.CFLAG[CFLAG_ID.同行] = 60;
    const r = comf355HandlerEntry.handler(ctx(state, 355));
    expect(r.outcome).toBe("ok");
    expect(r.state.flagStore[FLAG_ID.時間停止]).toBe(1);
    expect(r.state.charas[1]!.state.CFLAG[CFLAG_ID.同行] ?? 0).toBe(0);
    expect(r.state.master.state.CFLAG[CFLAG_ID.同行] ?? 0).toBe(0);
  });

  it("execCheck rejects when already 時停", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    state.flagStore[FLAG_ID.時間停止] = 1;
    expect(comf355HandlerEntry.execCheck!(ctx(state, 355)).ok).toBe(false);
  });

  it("execCheck rejects TSP<=0", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    state.master.state.BASE[BASE_ID.TSP] = 0;
    expect(comf355HandlerEntry.execCheck!(ctx(state, 355)).ok).toBe(false);
  });
});

describe("COMF356 物陰に誘う (うふふ-into-ambush)", () => {
  const workingAction = 5; // COM_ABLE356:100 行動
  it.each([
    { job: JOB_ID.教養, allowed: false },
    { job: JOB_ID.宴会準備, allowed: false },
    { job: JOB_ID.宴会参加, allowed: true },
    { job: JOB_ID.宴会片づけ, allowed: false },
    { job: JOB_ID.酔いつぶれる, allowed: true },
  ])("checks the active job $job before personal success", ({ job, allowed }) => {
    const state = buildEmptyGameState();
    seedTarget(state, 1, { [CFLAG_ID.职种]: job });
    setTflag(state, TFLAG_ID.口上によるCOM成否判定, 1);
    expect(comf356HandlerEntry.execCheck!(ctx(state, 356)).ok).toBe(true);
    state.charas[1]!.state.CFLAG[CFLAG_ID.行动] = workingAction;
    expect(comf356HandlerEntry.execCheck!(ctx(state, 356)).ok).toBe(allowed);
  });

  it("blocks the guest room even for a banquet participant", () => {
    const state = buildEmptyGameState();
    seedTarget(state, 1, { [CFLAG_ID.行动]: workingAction, [CFLAG_ID.职种]: JOB_ID.宴会参加 });
    expect(omanekiEnter(state, 1).ok).toBe(true);
    expect(comf356HandlerEntry.execCheck!(ctx(state, 356)).ok).toBe(false);
  });

  it.each(["presentation", "agent"])("keeps the existing COM356 gates in %s mode", mode => {
    const state = buildEmptyGameState();
    seedTarget(state, 1, { [CFLAG_ID.行动]: workingAction, [CFLAG_ID.职种]: JOB_ID.教養 });
    if (mode === "agent") ensureAgentRuntime(state).settings.masterEnabled = true;
    else state.aiPresentationActive = true;
    expect(omanekiEnter(state, 1).ok).toBe(true);
    expect(comf356HandlerEntry.execCheck!(ctx(state, 356)).ok).toBe(true);
    state.master.state.BASE[BASE_ID.気力] = 0;
    expect(comf356HandlerEntry.execCheck!(ctx(state, 356)).ok).toBe(false);
  });

  it("success: 诶嘿嘿=1 both + 潜伏 bit0 + 潜伏率=100 + TIME+5, RETURN 1", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    // raise 露出癖 to pass the gate (露出+羞恥心 >= 3)
    state.charas[1]!.state.ABL[14] = 5;
    const r = comf356HandlerEntry.handler(ctx(state, 356));
    expect(r.outcome).toBe("ok");
    expect(r.state.master.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(1);
    expect(r.state.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(1);
    expect(r.state.charas[1]!.state.CFLAG[CFLAG_ID.潜伏状態] & 1).toBe(1);
    expect(r.state.flagStore[FLAG_ID.潜伏] & 1).toBe(1);
    expect(r.state.master.state.BASE[BASE_ID.潜伏率]).toBe(100);
    expect(r.state.time.tickValue).toBe(5);
  });

  it("refuse: 露出+羞恥心<3 and !無知 → RETURN 0 noop, TFLAG:193=-1", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    // 露出癖 0 + 羞恥心 0 < 3
    setTflag(state, TFLAG_ID.COMABLE管理, 2);
    const r = comf356HandlerEntry.handler(ctx(state, 356));
    expect(r.outcome).toBe("noop");
    expect(getTflag(r.state, TFLAG_ID.SELECTCOM的分岐)).toBe(-1);
    expect(getTflag(r.state, TFLAG_ID.COMABLE管理)).toBe(0);
    expect(getTflag(state, TFLAG_ID.COMABLE管理)).toBe(2);
    expect(r.state.flagStore).toEqual(state.flagStore);
    expect(r.state.time.tickValue).toBe(5);
    // 诶嘿嘿 NOT flipped
    expect(r.state.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿] ?? 0).toBe(0);
  });

  it("execCheck rejects without 合意_うふふ and not drunk", () => {
    const state = buildEmptyGameState();
    seedTarget(state, 1, { [CFLAG_ID.既成事実]: 0 });
    expect(comf356HandlerEntry.execCheck!(ctx(state, 356)).ok).toBe(false);
  });
  it("烂醉 target bypasses the conscious refusal and enters H-mode", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    // COMMON.ERB:SHIRAHU returns false while TCVAR:烂醉 is set. COM_ABLE356
    // explicitly permits this state, so the handler must reach the success
    // branch even when 露出癖 + 羞耻心 is below the normal threshold.
    state.charas[1]!.state.TCVAR[TCVAR_ID.泥酔] = 1;
    const r = comf356HandlerEntry.handler(ctx(state, 356));
    expect(r.outcome).toBe("ok");
    expect(r.state.master.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(1);
    expect(r.state.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(1);
    expect(r.state.time.tickValue).toBe(5);
  });
});

describe("COMF357 セフレ契約", () => {
  it("ports the upstream desire/reason score, caps, and alcohol threshold", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    const target = state.charas[1]!;
    target.state.ABL[ABL_ID.欲望] = 12;
    target.state.ABL[ABL_ID.従順] = 12;
    target.state.EXP[EXP_ID.絶頂経験] = 5010;
    target.state.PALAM[PALAM_ID.欲情] = 800; // shared Runtime PALAMLV ladder => level 2
    target.state.TALENT[TALENT_ID.快感応答] = 2;
    target.state.MARK[MARK_ID.快楽刻印] = 2;
    target.state.MARK[MARK_ID.時姦刻印] = 5;
    target.state.TCVAR[TCVAR_ID.発情] = 1;
    target.state.CFLAG[CFLAG_ID.既成事実] = 0; // no 合意_诶嘿嘿 bit
    state.master.state.BASE[BASE_ID.酒気] = 800; // 80%, doubled to 160
    state.master.state.MAXBASE[BASE_ID.酒気] = 1000;

    expect(calculateSexFriendContractJudgement(state, target)).toMatchObject({
      desireValue: 2600,
      reasonValue: 1390,
      personalReasonModifier: 0,
      resentmentSource: 0,
    });

    target.state.TALENT[TALENT_ID.倒錯的] = 1;
    expect(calculateSexFriendContractJudgement(state, target).reasonValue).toBe(1190);
  });

  it("applies each ordinary reason modifier with its upstream sign and weight", () => {
    const modifiers: Array<[string, (state: ReturnType<typeof buildEmptyGameState>) => void, number]> = [
      ["no consensual-H bit", (s) => { s.charas[1]!.state.CFLAG[CFLAG_ID.既成事実] = 0; }, 300],
      ["ignorance", (s) => { s.charas[1]!.state.TALENT[TALENT_ID.無知] = 1; }, -500],
      ["self-esteem", (s) => { s.charas[1]!.state.TALENT[TALENT_ID.自尊心] = 1; }, 150],
      ["chastity", (s) => { s.charas[1]!.state.TALENT[TALENT_ID.貞操] = 1; }, 200],
      ["indifference to chastity", (s) => { s.charas[1]!.state.TALENT[TALENT_ID.貞操] = -1; }, -200],
      ["rebellion mark", (s) => { s.charas[1]!.state.MARK[MARK_ID.反発刻印] = 1; }, 100],
      ["displeasure", (s) => { s.charas[1]!.state.TALENT[TALENT_ID.心情] = -1; }, 300],
      ["virginity", (s) => { s.charas[1]!.state.TALENT[TALENT_ID.処女] = 1; }, 300],
      ["perversion", (s) => { s.charas[1]!.state.TALENT[TALENT_ID.倒錯的] = 1; }, -200],
      ["mysterious charm", (s) => { s.master.state.TALENT[TALENT_ID.謎之魅力] = 1; }, -150],
      ["charm", (s) => { s.master.state.TALENT[TALENT_ID.魅力] = 1; }, -150],
      ["unwilling to cross the line", (s) => { s.charas[1]!.state.TALENT[TALENT_ID.一線越えない] = 1; }, 200],
      ["male aversion", (s) => { s.charas[1]!.state.TALENT[TALENT_ID.性別嗜好] = 1; }, 300],
      ["body-seeking mark", (s) => { s.charas[1]!.state.CFLAG[CFLAG_ID.体目当て] = 1; }, -400],
    ];

    for (const [label, apply, delta] of modifiers) {
      const state = buildEmptyGameState();
      seedTarget(state);
      apply(state);
      expect(calculateSexFriendContractJudgement(state, state.charas[1]!).reasonValue, label)
        .toBe(1250 + delta);
    }
  });

  it("preserves Eiki's custom refusal/experience branch and Kagerou's added resentment", () => {
    const eiki = buildEmptyGameState();
    seedTarget(eiki, 30);
    eiki.time.dayIndex = 5; // K30_CHECK_HEN_T: DAY % 7 == 5
    eiki.charas[30]!.state.TALENT[TALENT_ID.風騷] = 1;
    expect(calculateSexFriendContractJudgement(eiki, eiki.charas[30]!)).toMatchObject({
      personalReasonModifier: 9999,
      commandBranch: -1,
    });

    eiki.time.dayIndex = 0;
    eiki.charas[30]!.state.TALENT[TALENT_ID.風騷] = 0;
    eiki.charas[30]!.state.EXP[EXP_ID.Ａ経験] = 50;
    expect(calculateSexFriendContractJudgement(eiki, eiki.charas[30]!)).toMatchObject({
      personalReasonModifier: -200,
      commandBranch: 2,
    });

    eiki.charas[30]!.state.EXP[EXP_ID.Ａ経験] = 0;
    eiki.charas[30]!.state.EXP[EXP_ID.無自覚Ａ経験] = 50;
    expect(calculateSexFriendContractJudgement(eiki, eiki.charas[30]!)).toMatchObject({
      personalReasonModifier: -100,
      commandBranch: 1,
    });

    eiki.charas[30]!.state.EXP[EXP_ID.無自覚Ａ経験] = 0;
    eiki.charas[30]!.state.TALENT[TALENT_ID.容易高潮] = 1;
    expect(calculateSexFriendContractJudgement(eiki, eiki.charas[30]!)).toMatchObject({
      personalReasonModifier: -5000,
      commandBranch: 3,
      reasonValue: 0,
    });

    const kagerou = buildEmptyGameState();
    seedTarget(kagerou, 63);
    expect(calculateSexFriendContractJudgement(kagerou, kagerou.charas[63]!)).toMatchObject({
      personalReasonModifier: 5000,
      resentmentSource: 5000,
    });
  });

  it("exposes ASK_YN and blocks settlement when the answer is missing", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    expect(comf357HandlerEntry.prompt!(ctx(state, 357))).toMatchObject({
      kind: "pick_one",
      options: [
        { id: 0, label: "放弃" },
        { id: 1, label: "告白" },
      ],
    });
    const r = comf357HandlerEntry.handler(ctx(state, 357));
    expect(r.outcome).toBe("blocked");
    expect(r.state.time.tickValue).toBe(0);
    expect(r.state.charas[1]!.state.TALENT[TALENT_ID.炮友] ?? 0).toBe(0);
  });

  it("does not spend time or mutate a contract when the player cancels", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    const r = comf357HandlerEntry.handler(ctx(state, 357, 1, { kind: "pick_one", value: 0 }));
    expect(r.outcome).toBe("noop");
    expect(r.state.time.tickValue).toBe(0);
    expect(r.state.charas[1]!.state.TALENT[TALENT_ID.炮友] ?? 0).toBe(0);
  });

  it("commits an accepted contract, clears 思慕 unless route changes are enabled, and folds One-Minute-Man time", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    state.dlcSavedata = { [SAVEDATA_KEY.OneMinuteMan]: 1 };
    state.time.tickValue = 1434;
    const target = state.charas[1]!;
    target.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    target.state.ABL[ABL_ID.欲望] = 10;
    target.state.ABL[ABL_ID.従順] = 10;
    target.state.EXP[EXP_ID.絶頂経験] = 5000;
    target.state.PALAM[PALAM_ID.欲情] = 800;
    target.state.TALENT[TALENT_ID.思慕] = 1;

    const r = comf357HandlerEntry.handler(ctx(state, 357, 1, { kind: "pick_one", value: 1 }));
    expect(r.outcome).toBe("ok");
    expect(r.state.charas[1]!.state.TALENT[TALENT_ID.炮友]).toBe(1);
    expect(r.state.charas[1]!.state.TALENT[TALENT_ID.思慕]).toBe(0);
    expect(r.state.time.tickValue).toBe(1440); // one net +6, crossing midnight once
    expect(r.state.time.dayIndex).toBe(1);

    const retained = buildEmptyGameState();
    seedTarget(retained);
    retained.flagStore[FLAG_ID.陥落路線変化] = 1;
    retained.charas[1]!.state.ABL[ABL_ID.欲望] = 10;
    retained.charas[1]!.state.ABL[ABL_ID.従順] = 10;
    retained.charas[1]!.state.EXP[EXP_ID.絶頂経験] = 5000;
    retained.charas[1]!.state.PALAM[PALAM_ID.欲情] = 800;
    retained.charas[1]!.state.TALENT[TALENT_ID.思慕] = 1;
    const retainedResult = comf357HandlerEntry.handler(ctx(retained, 357, 1, { kind: "pick_one", value: 1 }));
    expect(retainedResult.state.charas[1]!.state.TALENT[TALENT_ID.思慕]).toBe(1);
  });

  it("settles SOURCE:反感 +1000 on refusal and still charges the audited time", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    const target = state.charas[1]!;
    target.state.MAXBASE[BASE_ID.憤怒] = 1000;
    target.state.MAXBASE[BASE_ID.理性] = 2000;
    target.state.BASE[BASE_ID.情緒] = 1000;
    target.state.BASE[BASE_ID.理性] = 500;

    const r = comf357HandlerEntry.handler(ctx(state, 357, 1, { kind: "pick_one", value: 1 }));
    expect(r.outcome).toBe("ok");
    expect(r.state.charas[1]!.state.TALENT[TALENT_ID.炮友] ?? 0).toBe(0);
    expect(r.state.charas[1]!.state.BASE[BASE_ID.憤怒]).toBeGreaterThan(0);
    expect(r.state.time.tickValue).toBe(10);
  });

  it("keeps the sensitive target-139 route hidden and fail-closed", () => {
    const state = buildEmptyGameState();
    seedTarget(state, 139);
    expect(comf357HandlerEntry.displayCheck!(ctx(state, 357, 139))).toMatchObject({ shown: false, tone: "hidden" });
    expect(comf357HandlerEntry.execCheck!(ctx(state, 357, 139)).ok).toBe(false);
    expect(comf357HandlerEntry.handler(ctx(state, 357, 139, { kind: "pick_one", value: 1 })).outcome).toBe("blocked");
  });

  // -- Parity QA P-23: @COM_ABLE357 display gates (the command must NOT show
  //    whenever it likes — body still deferred, gates are the real fix).
  function seedEligible(state: ReturnType<typeof buildEmptyGameState>) {
    seedTarget(state);
    // @COM_ABLE357 line 160 — 亲热強度2. 亲热 is derived on-demand from the
    // target's 態度 (no persisted INFO refresh), so seed 好感度 60000 →
    // 合意判定 +300 → 態度 2 → 亲热 2, rather than a stale master TCVAR:130.
    state.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 60000;
  }

  it("execCheck passes on an eligible target (亲热≥2, not yet contracted)", () => {
    const state = buildEmptyGameState();
    seedEligible(state);
    expect(comf357HandlerEntry.execCheck!(ctx(state, 357)).ok).toBe(true);
  });

  it("execCheck rejects when master 亲热 < 2 (ERB line 160)", () => {
    const state = buildEmptyGameState();
    seedTarget(state); // 亲热 unset → 0
    expect(comf357HandlerEntry.execCheck!(ctx(state, 357)).ok).toBe(false);
  });

  it("execCheck rejects 妄想中 (ERB line 148)", () => {
    const state = buildEmptyGameState();
    seedEligible(state);
    setTflag(state, TFLAG_ID.妄想中, 1);
    expect(comf357HandlerEntry.execCheck!(ctx(state, 357)).ok).toBe(false);
  });

  it("execCheck respects USERCOM phase, ordinary-mode, and stealth gates", () => {
    const notAction = buildEmptyGameState();
    seedEligible(notAction);
    const commandPhase = beginTurnContext(notAction, 357);
    setTflag(commandPhase, TFLAG_ID.调教中COMABLE管理, 0);
    expect(comf357HandlerEntry.execCheck!(ctx(commandPhase, 357)).ok).toBe(false);

    const training = buildEmptyGameState();
    seedEligible(training);
    training.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    training.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    expect(comf357HandlerEntry.execCheck!(ctx(training, 357)).ok).toBe(false);

    const otherMenu = beginTurnContext(buildEmptyGameState(), 357);
    seedEligible(otherMenu);
    setTflag(otherMenu, TFLAG_ID.COMABLE管理, 2);
    expect(comf357HandlerEntry.execCheck!(ctx(otherMenu, 357)).ok).toBe(false);

    const stealth = buildEmptyGameState();
    seedEligible(stealth);
    stealth.flagStore[FLAG_ID.潜伏] = 1;
    expect(comf357HandlerEntry.execCheck!(ctx(stealth, 357)).ok).toBe(false);
  });

  it("execCheck rejects already 炮友/愛欲/恋慕/恋人 (ERB 163-167)", () => {
    for (const tid of [TALENT_ID.炮友, TALENT_ID.愛欲, TALENT_ID.恋慕, TALENT_ID.恋人]) {
      const state = buildEmptyGameState();
      seedEligible(state);
      state.charas[1]!.state.TALENT[tid] = 1;
      expect(comf357HandlerEntry.execCheck!(ctx(state, 357)).ok).toBe(false);
    }
  });

  it("execCheck rejects 路人 (faceless NPC, ERB line 170)", () => {
    const state = buildEmptyGameState();
    seedEligible(state);
    state.charas[1]!.state.TALENT[TALENT_ID.路人] = 1;
    expect(comf357HandlerEntry.execCheck!(ctx(state, 357)).ok).toBe(false);
  });
});

describe("COMF358 他者変身 (picker, portrait state, RETURN 0)", () => {
  function seedTransformTarget(state: ReturnType<typeof buildEmptyGameState>) {
    seedTarget(state, 1);
    seedTarget(state, 2);
    state.charas[1]!.callName = "目标角色";
    state.charas[2]!.callName = "变身对象";
    state.charas[1]!.state.TALENT[TALENT_ID.変化] = 1;
    state.charas[1]!.state.TALENT[TALENT_ID.恋慕] = 1;
  }

  it("offers the roster plus upstream restore/cancel choices and shows the current shape", () => {
    const state = buildEmptyGameState();
    seedTransformTarget(state);
    state.charas[1]!.state.CFLAG[CFLAG_ID.変化先] = 2;
    const prompt = comf358HandlerEntry.prompt!(ctx(state, 358));
    expect(prompt?.kind).toBe("pick_one");
    expect(prompt?.question).toContain("现在：变身对象");
    expect(prompt?.options).toEqual([
      { id: 1, label: "目标角色" },
      { id: 2, label: "变身对象" },
      { id: 998, label: "变回原样" },
      { id: 999, label: "果然还是算了" },
    ]);
  });

  it("choosing another configured character updates 変化元/変化先 without SOURCE or time", () => {
    const state = buildEmptyGameState();
    seedTransformTarget(state);
    const selected = comf358HandlerEntry.handler(ctx(state, 358, 1, { kind: "pick_one", value: 2 }));
    expect(selected.outcome).toBe("noop");
    expect(selected.state.charas[1]!.state.CFLAG[CFLAG_ID.変化元]).toBe(0);
    expect(selected.state.charas[1]!.state.CFLAG[CFLAG_ID.変化先]).toBe(2);
    expect(effectivePortraitCharaNum(selected.state, 1)).toBe(2);
    expect(selected.state.time.tickValue).toBe(state.time.tickValue);
    expect(selected.state.charas[1]!.state.PALAM).toEqual({});
    expect(selected.state.charas[1]!.state.CUP).toEqual({});
    expect(getTflag(selected.state, TFLAG_ID.COMABLE管理)).toBe(0);
  });

  it("restores the original shape by choosing the target or 998", () => {
    for (const choice of [1, 998]) {
      const state = buildEmptyGameState();
      seedTransformTarget(state);
      state.charas[1]!.state.CFLAG[CFLAG_ID.変化先] = 2;
      const selected = comf358HandlerEntry.handler(ctx(state, 358, 1, { kind: "pick_one", value: choice }));
      expect(selected.outcome).toBe("noop");
      expect(selected.state.charas[1]!.state.CFLAG[CFLAG_ID.変化元]).toBe(2);
      expect(selected.state.charas[1]!.state.CFLAG[CFLAG_ID.変化先]).toBe(0);
      expect(effectivePortraitCharaNum(selected.state, 1)).toBe(1);
    }
  });

  it("cancel and reselecting the current shape leave transformation unchanged", () => {
    for (const choice of [2, 999]) {
      const state = buildEmptyGameState();
      seedTransformTarget(state);
      state.charas[1]!.state.CFLAG[CFLAG_ID.変化先] = 2;
      const selected = comf358HandlerEntry.handler(ctx(state, 358, 1, { kind: "pick_one", value: choice }));
      expect(selected.outcome).toBe("noop");
      expect(selected.state.charas[1]!.state.CFLAG[CFLAG_ID.変化先]).toBe(2);
      expect(getTflag(selected.state, TFLAG_ID.COMABLE管理)).toBe(0);
    }
  });

  it("blocks missing answers and fails closed during insertion without changing shape", () => {
    const missing = buildEmptyGameState();
    seedTransformTarget(missing);
    expect(comf358HandlerEntry.handler(ctx(missing, 358)).outcome).toBe("blocked");

    const inserted = buildEmptyGameState();
    seedTransformTarget(inserted);
    inserted.master.state.TCVAR[TCVAR_ID.V挿入管理] = 1;
    const blocked = comf358HandlerEntry.handler(ctx(inserted, 358, 1, { kind: "pick_one", value: 2 }));
    expect(blocked.outcome).toBe("blocked");
    expect(blocked.state.charas[1]!.state.CFLAG[CFLAG_ID.変化先] ?? 0).toBe(0);
    expect(getTflag(blocked.state, TFLAG_ID.SELECTCOM的分岐)).toBe(-1);
    expect(blocked.events[0]?.text).toContain("体格差判断尚未移植");
  });

  it("execCheck requires action phase and honors the target's time-stop action exception", () => {
    const stopped = buildEmptyGameState();
    seedTransformTarget(stopped);
    stopped.flagStore[FLAG_ID.時間停止] = 1;
    expect(comf358HandlerEntry.execCheck!(ctx(stopped, 358)).ok).toBe(false);
    stopped.charas[1]!.state.CFLAG[CFLAG_ID.時間停止行動] = 1;
    expect(comf358HandlerEntry.execCheck!(ctx(stopped, 358)).ok).toBe(true);

    const outsideAction = beginTurnContext(buildEmptyGameState(), 358);
    seedTransformTarget(outsideAction);
    setTflag(outsideAction, TFLAG_ID.调教中COMABLE管理, 0);
    expect(comf358HandlerEntry.execCheck!(ctx(outsideAction, 358)).ok).toBe(false);
  });

  it("execCheck rejects without 変化 TALENT", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    expect(comf358HandlerEntry.execCheck!(ctx(state, 358)).ok).toBe(false);
  });
});

describe("COMF360/361 身を任せる/抵抗 (partner-led counter, TIME+5/+10)", () => {
  it("360: 诶嘿嘿==2 → TIME+5, RETURN 1 (COUNTER nudge defer)", () => {
    const state = buildEmptyGameState();
    seedTarget(state, 1, { [CFLAG_ID.诶嘿嘿]: 2 });
    const r = comf360HandlerEntry.handler(ctx(state, 360));
    expect(r.outcome).toBe("ok");
    expect(r.state.time.tickValue).toBe(5);
  });

  it("361: 诶嘿嘿==2 → TIME+10, RETURN 1", () => {
    const state = buildEmptyGameState();
    seedTarget(state, 1, { [CFLAG_ID.诶嘿嘿]: 2 });
    const r = comf361HandlerEntry.handler(ctx(state, 361));
    expect(r.outcome).toBe("ok");
    expect(r.state.time.tickValue).toBe(10);
  });

  it("360 execCheck rejects when 诶嘿嘿 != 2", () => {
    const state = buildEmptyGameState();
    seedTarget(state, 1, { [CFLAG_ID.诶嘿嘿]: 1 });
    expect(comf360HandlerEntry.execCheck!(ctx(state, 360)).ok).toBe(false);
  });
});

describe("COMF368 自由行動に付き合う", () => {
  it("blocks when the target has no active free action", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    expect(comf368HandlerEntry.execCheck!(ctx(state, 368)).ok).toBe(false);
  });

  it("exposes the authored activity label and advances its authored time", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    state.master.state.BASE[BASE_ID.気力] = 1000;
    state.charas[1]!.state.CFLAG[CFLAG_ID.信頼度] = 999;
    state.freeActions = { 1: { type: 0, remainingMinutes: 20 } };
    expect(comf368HandlerEntry.execCheck!(ctx(state, 368)).ok).toBe(true);
    expect(comf368HandlerEntry.displayCheck!(ctx(state, 368)).labelOverride).toBe("在思考什么");
    const r = comf368HandlerEntry.handler(ctx(state, 368));
    expect(r.outcome).toBe("ok");
    expect(r.events.some((event) => event.text.includes("询问了") && event.text.includes("正在思考的事情"))).toBe(true);
    expect(r.events.some((event) => event.text.includes("陪灵梦在思考什么"))).toBe(false);
    expect(r.state.time.tickValue).toBe(20);
    expect(r.state.freeActions?.[1]?.remainingMinutes).toBe(20);
  });

  it("rejects an orphan sermon when the preacher has already left", () => {
    const state = buildEmptyGameState();
    seedTarget(state);
    state.master.state.BASE[BASE_ID.気力] = 1000;
    state.freeActions = { 1: { type: 15, remainingMinutes: 20 } };
    expect(comf368HandlerEntry.execCheck!(ctx(state, 368)).ok).toBe(false);
  });

  it("exposes dynamic music and pitfall labels and gates malformed pitfall state", () => {
    const state = buildEmptyGameState();
    seedTarget(state, 5);
    state.master.state.BASE[BASE_ID.気力] = 1000;
    state.charas[5]!.state.TALENT[TALENT_ID.音楽知識] = 1;
    state.freeActions = { 5: { type: 8, remainingMinutes: 20 } };
    expect(comf368HandlerEntry.displayCheck!(ctx(state, 368, 5)).labelOverride).toBe("协同合奏");
    expect(comf368HandlerEntry.execCheck!(ctx(state, 368, 5)).ok).toBe(true);

    state.freeActions[5] = { type: 16, remainingMinutes: 20 };
    expect(comf368HandlerEntry.displayCheck!(ctx(state, 368, 5)).labelOverride).toBe("一起恶作剧");
    expect(comf368HandlerEntry.execCheck!(ctx(state, 368, 5)).ok).toBe(false);
    state.freeActionMeta = { pitfall: { dayIndex: state.time.dayIndex, initiator: 5, location: state.master.location, records: { 5: 2 } } };
    expect(comf368HandlerEntry.execCheck!(ctx(state, 368, 5)).ok).toBe(true);
  });
});

describe("COMF850 抜け出す (exit partner-led session)", () => {
  it("情緒/=2 + 理性+300 cap on 诶嘿嘿==2 chara, TIME+5, RETURN 1", () => {
    const state = buildEmptyGameState();
    seedTarget(state, 1, { [CFLAG_ID.诶嘿嘿]: 2 });
    state.charas[1]!.state.BASE[BASE_ID.情緒] = 1000;
    state.charas[1]!.state.BASE[BASE_ID.理性] = 500;
    state.master.state.TEQUIP[TEQUIP_ID.Ｖ性交] = 1;
    state.charas[1]!.state.TEQUIP[TEQUIP_ID.Ｖ性交] = 0;
    state.charas[1]!.state.TCVAR[TCVAR_ID.V挿入管理] = 0;
    const r = comf850HandlerEntry.handler(ctx(state, 850));
    expect(r.outcome).toBe("ok");
    // 情緒 1000 / 2 = 500.
    expect(r.state.charas[1]!.state.BASE[BASE_ID.情緒]).toBe(500);
    // 理性 500 + 300 = 800 (cap 2000).
    expect(r.state.charas[1]!.state.BASE[BASE_ID.理性]).toBe(800);
    expect(r.state.time.tickValue).toBe(5);
    expect(r.state.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(0);
    expect(r.state.master.state.TEQUIP[TEQUIP_ID.Ｖ性交]).toBeUndefined();
    expect(r.state.charas[1]!.state.TEQUIP[TEQUIP_ID.Ｖ性交]).toBeUndefined();
    expect(r.state.charas[1]!.state.TCVAR[TCVAR_ID.V挿入管理]).toBe(-1);
  });

  it("理性 capped at MAXBASE", () => {
    const state = buildEmptyGameState();
    seedTarget(state, 1, { [CFLAG_ID.诶嘿嘿]: 2 });
    state.charas[1]!.state.BASE[BASE_ID.情緒] = 100;
    state.charas[1]!.state.BASE[BASE_ID.理性] = 1900; // +300 = 2200 > cap 2000
    const r = comf850HandlerEntry.handler(ctx(state, 850));
    expect(r.state.charas[1]!.state.BASE[BASE_ID.理性]).toBe(2000);
    expect(r.state.charas[1]!.state.BASE[BASE_ID.情緒]).toBe(50); // 100/2
  });
});
