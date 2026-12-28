import { describe, expect, it } from "vitest";
import { workHandlerEntry } from "../../../../runtime/command/handlers/work.js";
import type { CommandContext, Rng } from "../../../../runtime/command/types.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  EXP_ID,
  FLAG_ID,
  TALENT_ID,
  TCVAR_ID,
} from "../../../../runtime/state/settlement.js";
import { ITEM_ID } from "../../../../runtime/state/items.js";
import { TFLAG_ID, getTflag, setTflag } from "../../../../runtime/state/tflag.js";
import { getYogore } from "../../../../runtime/state/yogore.js";
import { JOB_ID } from "../../../../runtime/world/work/work-manifest.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";

function sequenceRng(values: number[]): Rng {
  let index = 0;
  return {
    next: () => 0,
    int: (max) => Math.max(0, Math.min(max - 1, values[index++] ?? 0)),
    pick: <T>(items: readonly T[]) => items[0]!,
  };
}

function fixture(job = JOB_ID.会話, target = 1) {
  const state = buildEmptyGameState();
  state.master.location = "神社:本堂";
  state.master.state.BASE[BASE_ID.体力] = 1000;
  state.master.state.BASE[BASE_ID.気力] = 1000;
  state.master.state.BASE[BASE_ID.TSP] = 1000;
  state.charas[target] = {
    charaNum: target,
    callName: `目标${target}`,
    location: "神社:本堂",
    state: {
      ...emptyCharaSlotState(),
      BASE: { [BASE_ID.仕事量]: 500, [BASE_ID.気力]: 1000 },
      CFLAG: { [CFLAG_ID.行动]: 5, [CFLAG_ID.职种]: job },
      TCVAR: { [TCVAR_ID.工资]: 3 },
    },
  };
  return state;
}

function run(state: ReturnType<typeof buildEmptyGameState>, rolls: number[] = [], target = 1) {
  const ctx: CommandContext = {
    state,
    actor: 0,
    target,
    commandNo: 304,
    rng: sequenceRng(rolls),
    now: () => 1234,
  };
  return workHandlerEntry.handler(ctx);
}

describe("COM304 仕事を手伝う", () => {
  it("ports the normal JOB_EFFICIENCY settlement and preserves the input", () => {
    const state = fixture();
    state.master.state.ABL[ABL_ID.話術技能] = 2;
    const result = run(state, [20, 1, 5, 7]);

    // WorkP=50+2*75=200; +RAND80(5)+RAND80(7)+10 = 222.
    expect(result.state.charas[1]!.state.BASE[BASE_ID.仕事量]).toBe(278);
    expect(result.state.charas[1]!.state.TCVAR[TCVAR_ID.帮忙工作量_TARGET]).toBe(222);
    expect(result.state.master.state.TCVAR[TCVAR_ID.帮忙工作量_MASTER]).toBe(666);
    expect(result.state.time.tickValue).toBe(60);
    expect(result.state.master.state.BASE[BASE_ID.体力]).toBe(950);
    expect(result.state.master.state.BASE[BASE_ID.気力]).toBe(850);
    expect(result.state.charas[1]!.state.BASE[BASE_ID.気力]).toBe(990);
    expect(getTflag(result.state, TFLAG_ID.SELECTCOM的分岐)).toBe(0);
    expect(getTflag(result.state, TFLAG_ID.信頼度管理)).toBe(5);
    expect(getTflag(result.state, TFLAG_ID.情緒上昇抑制)).toBe(1);
    expect(result.events.some((event) => event.kind === "NARRATION")).toBe(true);
    expect(state.time.tickValue).toBe(0);
    expect(state.charas[1]!.state.BASE[BASE_ID.仕事量]).toBe(500);
  });

  it("great success doubles WorkP and grants both great and quarter-roll EXP", () => {
    const state = fixture(JOB_ID.清掃);
    state.master.state.ABL[ABL_ID.清扫技能] = 1;
    const result = run(state, [0, 0, 0, 0]);
    // WorkP=(50+75)*2=250; (250+10)/2 for cleaning.
    expect(result.state.charas[1]!.state.BASE[BASE_ID.仕事量]).toBe(370);
    expect(result.state.master.state.EXP[EXP_ID.清掃経験]).toBe(2);
    expect(getTflag(result.state, TFLAG_ID.SELECTCOM的分岐)).toBe(1);
    expect(getTflag(result.state, TFLAG_ID.信頼度管理)).toBe(7);
    expect(result.state.time.tickValue).toBe(30);
  });

  it("failure has zero WorkP but still performs the command with RAND work", () => {
    const state = fixture(JOB_ID.戦闘);
    const result = run(state, [99, 1, 10, 20]);
    expect(result.state.charas[1]!.state.BASE[BASE_ID.仕事量]).toBe(460);
    expect(result.state.master.state.EXP[EXP_ID.戦闘経験]).toBeUndefined();
    expect(getTflag(result.state, TFLAG_ID.SELECTCOM的分岐)).toBe(-1);
    expect(getTflag(result.state, TFLAG_ID.信頼度管理)).toBe(4);
  });

  it("forced end (-2) exits before RNG, EXP, workload, costs, and time", () => {
    const state = fixture(JOB_ID.料理);
    setTflag(state, TFLAG_ID.口上によるCOM成否判定, -2);
    const result = run(state, [0, 0, 0]);
    expect(result.outcome).toBe("noop");
    expect(result.state.time.tickValue).toBe(0);
    expect(result.state.charas[1]!.state.BASE[BASE_ID.仕事量]).toBe(500);
    expect(result.state.master.state.EXP[EXP_ID.料理経験]).toBeUndefined();
    expect(result.state.master.state.BASE[BASE_ID.体力]).toBe(1000);
  });

  it.each([
    [JOB_ID.清掃, EXP_ID.清掃経験],
    [JOB_ID.会話, EXP_ID.会話経験],
    [JOB_ID.戦闘, EXP_ID.戦闘経験],
    [JOB_ID.教養, EXP_ID.学習経験],
    [JOB_ID.料理, EXP_ID.料理経験],
    [JOB_ID.音楽, EXP_ID.演奏経験],
    [JOB_ID.商売, EXP_ID.会話経験],
    [JOB_ID.お酒, EXP_ID.会話経験],
    [JOB_ID.家事, EXP_ID.調合経験],
    [JOB_ID.採集, EXP_ID.採集経験],
    [JOB_ID.釣り, EXP_ID.釣り経験],
    [JOB_ID.調合, EXP_ID.調合経験],
  ])("great success maps job %i to the upstream EXP namespace", (job, expId) => {
    const state = fixture(job);
    const result = run(state, [0, 0, 0, 0]);
    expect(result.state.master.state.EXP[expId]).toBe(2);
  });

  it("遊び uses its separate outcome roll, gives conversation EXP only on great success, and relabels", () => {
    const state = fixture(JOB_ID.遊び);
    const result = run(state, [0, 0, 0]);
    expect(result.state.master.state.EXP[EXP_ID.会話経験]).toBe(1);
    expect(result.state.charas[1]!.state.BASE[BASE_ID.仕事量]).toBe(490);
    expect(result.events.filter((event) => event.kind === "NARRATION")).toHaveLength(0);
    expect(workHandlerEntry.displayCheck!({
      state, actor: 0, target: 1, commandNo: 304, rng: sequenceRng([]), now: () => 0,
    })).toEqual({ shown: true, labelOverride: "遊びに参加する" });
  });

  it("time stop uses TSP, does not advance time or apply DOWNBASE/SOURCE", () => {
    const state = fixture(JOB_ID.戦闘);
    state.flagStore[FLAG_ID.時間停止] = 1;
    const result = run(state, [20, 1, 0, 0]);
    expect(result.outcome).toBe("ok");
    expect(result.state.master.state.BASE[BASE_ID.TSP]).toBe(800);
    expect(result.state.time.tickValue).toBe(0);
    expect(result.state.master.state.BASE[BASE_ID.体力]).toBe(1000);
    expect(result.state.charas[1]!.state.BASE[BASE_ID.気力]).toBe(1000);
    expect(getTflag(result.state, TFLAG_ID.情緒上昇抑制)).toBe(0);
  });

  it("time-stop completion costs only 10 TSP; time-stopped conversation exits before efficiency", () => {
    const complete = fixture(JOB_ID.料理);
    complete.flagStore[FLAG_ID.時間停止] = 1;
    complete.charas[1]!.state.BASE[BASE_ID.仕事量] = 20;
    expect(run(complete, [20, 0, 0, 0]).state.master.state.BASE[BASE_ID.TSP]).toBe(990);

    const conversation = fixture(JOB_ID.会話);
    conversation.flagStore[FLAG_ID.時間停止] = 1;
    const result = run(conversation, [0, 0, 0, 0]);
    expect(result.outcome).toBe("noop");
    expect(result.state.master.state.BASE[BASE_ID.TSP]).toBe(1000);
    expect(result.state.charas[1]!.state.BASE[BASE_ID.仕事量]).toBe(500);
  });

  it("TCVAR:315 distinguishes the target gate (1) from no-workload-reduction mode (2)", () => {
    const blocked = fixture();
    blocked.charas[1]!.state.TCVAR[TCVAR_ID.没法帮忙] = 1;
    expect(workHandlerEntry.execCheck!({
      state: blocked, actor: 0, target: 1, commandNo: 304, rng: sequenceRng([]), now: () => 0,
    }).ok).toBe(false);

    const noReduction = fixture();
    noReduction.charas[1]!.state.TCVAR[TCVAR_ID.没法帮忙] = 2;
    const result = run(noReduction, [20, 1, 0, 0]);
    expect(result.state.charas[1]!.state.BASE[BASE_ID.仕事量]).toBe(500);
    expect(result.state.charas[1]!.state.TCVAR[TCVAR_ID.帮忙工作量_TARGET]).toBe(60);
  });

  it("preserves the banquet workload floor and raw zero wage default", () => {
    const state = fixture(JOB_ID.会話);
    state.charas[1]!.state.BASE[BASE_ID.仕事量] = 5;
    state.charas[1]!.state.CFLAG[CFLAG_ID.宴会参加] = 1;
    delete state.charas[1]!.state.TCVAR[TCVAR_ID.工资];
    const result = run(state, [20, 1, 0, 0]);
    expect(result.state.charas[1]!.state.BASE[BASE_ID.仕事量]).toBe(1);
    expect(result.state.master.state.TCVAR[TCVAR_ID.帮忙工作量_MASTER]).toBe(0);
  });

  it("cleaning at home divides room dirt by the COM304 broom power", () => {
    const state = fixture(JOB_ID.清掃);
    state.yogore = { "神社:本堂": 900 };
    state.items = { [ITEM_ID.特制竹箒]: 2 };
    state.master.state.ABL[ABL_ID.清扫技能] = 1;
    state.master.state.TALENT[TALENT_ID.清掃中毒] = 1;
    // power = 2+1+3+3 = 9.
    const result = run(state, [20, 1, 0, 0]);
    expect(getYogore(result.state, "神社:本堂")).toBe(100);
    expect(result.state.master.state.BASE[BASE_ID.気力]).toBe(950);
  });

  it("ports implicit target preconditions: same room, work state, sleep/date, will, and time-stop Miyoi", () => {
    const base = fixture();
    const check = (state: typeof base, target = 1) => workHandlerEntry.execCheck!({
      state, actor: 0, target, commandNo: 304, rng: sequenceRng([]), now: () => 0,
    }).ok;
    expect(check(base)).toBe(true);

    const away = fixture(); away.charas[1]!.location = "人間之里:広場"; expect(check(away)).toBe(false);
    const idle = fixture(); idle.charas[1]!.state.CFLAG[CFLAG_ID.行动] = 0; expect(check(idle)).toBe(false);
    const asleep = fixture(); asleep.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 1; expect(check(asleep)).toBe(false);
    const date = fixture(); date.dateSession = { partner: 1, source: "command", initialFavor: 0, startedAtTick: 0, mapId: 0, phase: "active" }; expect(check(date)).toBe(false);
    const exhausted = fixture(); exhausted.master.state.BASE[BASE_ID.気力] = 0; expect(check(exhausted)).toBe(false);
    const miyoi = fixture(JOB_ID.料理, 134); miyoi.flagStore[FLAG_ID.時間停止] = 1; expect(check(miyoi, 134)).toBe(false);
  });

  it("uses the original short-shift branches for cleaning, Keine, and Ellen", () => {
    const cleaning = fixture(JOB_ID.清掃);
    expect(run(cleaning, [20, 1, 0, 0]).state.time.tickValue).toBe(30);

    const keine = fixture(JOB_ID.教養, 67);
    keine.time.tickValue = 14 * 60 + 22;
    expect(run(keine, [20, 1, 0, 0], 67).state.time.tickValue).toBe(14 * 60 + 32);

    const ellen = fixture(JOB_ID.商売, 44);
    ellen.charas[44]!.state.TCVAR[354] = 24;
    expect(run(ellen, [20, 1, 0, 0], 44).state.time.tickValue).toBe(30);
  });

  it("ports Reisen Thursday, Ellen workload, Mystia cooking, and time-stop no-help specials", () => {
    const reisen = fixture(JOB_ID.お酒, 52);
    reisen.time.dayIndex = 3; // modern dayIndex 3 => upstream 木曜日
    reisen.master.state.ABL[ABL_ID.教養] = 1;
    expect(run(reisen, [20, 1, 0, 0, 0], 52).state.master.state.EXP[EXP_ID.調合経験]).toBe(3);

    const ellen = fixture(JOB_ID.商売, 44);
    expect(run(ellen, [20, 1, 0, 0], 44).state.charas[44]!.state.TCVAR[TCVAR_ID.帮忙工作量_TARGET]).toBe(30);

    const mystia = fixture(JOB_ID.音楽, 28);
    expect(run(mystia, [20, 0, 0], 28).state.master.state.EXP[EXP_ID.料理経験]).toBe(1);

    const frozen = fixture(JOB_ID.戦闘);
    frozen.flagStore[FLAG_ID.時間停止] = 1;
    frozen.charas[1]!.state.TCVAR[TCVAR_ID.没法帮忙] = 2;
    const result = run(frozen, [20, 1, 0, 0]);
    expect(result.state.charas[1]!.state.BASE[BASE_ID.仕事量]).toBe(500);
    expect(result.state.charas[1]!.state.TCVAR[TCVAR_ID.帮忙工作量_TARGET]).toBe(12);
  });
});
