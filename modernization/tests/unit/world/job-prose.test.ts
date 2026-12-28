/**
 * `@仕事情景描写` (仕事・宴会描写.ERB:1-59) + 工作量三档
 * (`@CHARA_JOBSTR`, JOB_仕事開始終了処理.ERB:59-101).
 *
 * Pins the per-職種 / per-chara SELECTCASE arms (with the 恋慕 inline
 * ternary), the 女子会 member list (8, no CASEELSE), and the three workload
 * buckets. `buildEmptyGameState` leaves 你起床 unset → NEMUKE irrelevant here;
 * the prose only reads `state.time.tickValue` (minute-of-day) and DAY.
 */
import { describe, it, expect } from "vitest";
import type { CharaSlot, GameState } from "../../../runtime/state/game-state.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { jobSceneProse, workloadRemainingProse, getJobName } from "../../../runtime/world/work/job-prose.js";
import { JOB_ID } from "../../../runtime/world/work/work-manifest.js";
import { TALENT_ID } from "../../../runtime/state/settlement.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";

/** Master + one NPC with the given charaNum/callName in the same room. */
function withChara(num: number, callName: string): { state: GameState; slot: CharaSlot } {
  const state = buildEmptyGameState();
  const slot: CharaSlot = { charaNum: num, location: "", callName, state: emptyCharaSlotState() };
  state.charas[num] = slot;
  return { state, slot };
}

/** Set the NPC's 恋慕 TALENT (id 3). */
function love(slot: CharaSlot, on: boolean): void {
  slot.state.TALENT[TALENT_ID.恋慕] = on ? 1 : 0;
}

describe("jobSceneProse — @仕事情景描写", () => {
  describe("職種特化 arms (48/50/46)", () => {
    it.each([
      [JOB_ID.宴会準備, "小鈴", true, "小鈴一边牵挂着主人公一边做宴会的准备。"],
      [JOB_ID.宴会準備, "小鈴", false, "小鈴忙碌的做宴会的准备。"],
      [JOB_ID.宴会片づけ, "小鈴", true, "小鈴一边牵挂着主人公一边做宴会的善后工作。"],
      [JOB_ID.宴会片づけ, "小鈴", false, "小鈴默默地做宴会的善后工作。"],
      [JOB_ID.遊び, "小鈴", true, "小鈴一边时不时把视线投向主人公一边玩耍着。"],
      [JOB_ID.遊び, "小鈴", false, "小鈴玩耍着。"],
    ] as const)("job=%d name=%s love=%s", (job, name, loved, expected) => {
      const { state, slot } = withChara(70, name);
      love(slot, loved);
      expect(jobSceneProse(state, slot, job)).toBe(expected);
    });
  });

  describe("52 女子会 (JOB_お酒)", () => {
    const MEMBERS = [4, 26, 32, 55, 66, 72, 102, 124];
    it.each(MEMBERS)("member %d gets the gathering prose", (num) => {
      const { state, slot } = withChara(num, `#${num}`);
      love(slot, true);
      expect(jobSceneProse(state, slot, JOB_ID.お酒)).toBe(`#${num}和主人公相视而笑然后继续和她们一起谈笑着。`);
    });

    it("non-member falls through (小鈴's own SELECTCASE arm, not the gathering)", () => {
      const { state, slot } = withChara(70, "小鈴"); // 小鈴 is not in 女子会
      expect(jobSceneProse(state, slot, JOB_ID.お酒)).toBe("小鈴一边仔细的确认着内容一边饮酒。");
    });

    it("non-member 萃香 (10) keeps the display-only drinking prose (CASEELSE)", () => {
      const { state, slot } = withChara(10, "萃香");
      expect(jobSceneProse(state, slot, JOB_ID.お酒)).toBe("萃香正在喝酒。");
    });
  });

  describe("per-chara SELECTCASE", () => {
    it.each([
      [539, "冷漠地进行着"],
      [540, "安静地进行着"],
      [719, "安静地进行着"],
      [720, "正在进行"],
      [779, "正在进行"],
      [780, "冷漠地进行着"],
    ] as const)("映姫 (30) minute %d", (min, fragment) => {
      const { state, slot } = withChara(30, "映姫");
      state.time.tickValue = min;
      expect(jobSceneProse(state, slot, JOB_ID.教養)).toBe(`映姫${fragment}学习。`);
    });

    it("パチュリー (54) reads a book", () => {
      const { state, slot } = withChara(54, "パチュリー");
      expect(jobSceneProse(state, slot, JOB_ID.教養)).toBe("パチュリー头也不抬的看着书…");
    });

    it("こころ (57) works leisurely", () => {
      const { state, slot } = withChara(57, "こころ");
      expect(jobSceneProse(state, slot, JOB_ID.商売)).toBe("こころ在悠哉地做生意。");
    });

    it.each([67, 160])("慧音/麟 (%d) 720-780 陪孩子们 (恋慕)", (num) => {
      const { state, slot } = withChara(num, `#${num}`);
      love(slot, true);
      state.time.tickValue = 750;
      expect(jobSceneProse(state, slot, JOB_ID.教養)).toBe(`#${num}一边牵挂着主人公一边陪孩子们学习。`);
      state.time.tickValue = 781; // outside window → 做着
      expect(jobSceneProse(state, slot, JOB_ID.教養)).toBe(`#${num}一边牵挂着主人公一边做着学习。`);
    });

    it("慧音 outside 720-780 without 恋慕 → plain 做着", () => {
      const { state, slot } = withChara(67, "慧音");
      state.time.tickValue = 500;
      expect(jobSceneProse(state, slot, JOB_ID.教養)).toBe("慧音做着学习。");
    });

    it.each([
      [2, "小鈴一边读书一边学习。"], // (2+1)%7 == 3
      [3, "小鈴一边读书一边学习。"], // (3+1)%7 == 4
      [4, "小鈴一边仔细的确认着内容一边学习。"],
    ] as const)("小鈴 (70) dayIndex %d", (dayIndex, expected) => {
      const { state, slot } = withChara(70, "小鈴");
      state.time.dayIndex = dayIndex;
      expect(jobSceneProse(state, slot, JOB_ID.教養)).toBe(expected);
    });
  });

  describe("CASEELSE — modern free-action fallback", () => {
    // charaNum 1 (靈夢) is not in the per-chara SELECTCASE → falls through.
    it("清掃 routes to the free-action progress prose", () => {
      const { state, slot } = withChara(1, "靈夢");
      expect(jobSceneProse(state, slot, JOB_ID.清掃)).toBe("靈夢在手脚利落地收拾着房间。");
    });

    it("会話 fallback stays hand-written", () => {
      const { state, slot } = withChara(1, "靈夢");
      expect(jobSceneProse(state, slot, JOB_ID.会話)).toBe("靈夢正在与人交谈。");
    });
  });
});

describe("workloadRemainingProse — 工作量三档", () => {
  it.each([
    [1, JOB_ID.宴会準備, "宴会的准备工作还差一点就可以完成了…"],
    [2, JOB_ID.宴会準備, "距离宴会的准备工作完成还需要一段时间…"],
    [3, JOB_ID.宴会準備, "宴会的准备工作还剩很多没完成的样子…"],
    [3, JOB_ID.宴会片づけ, "宴会的善后工作还剩很多没完成的样子…"],
    [3, JOB_ID.遊び, "埋头于玩耍之中…"],
    [2, JOB_ID.遊び, "好像还没玩够的样子…"],
    [1, JOB_ID.遊び, "玩累了的样子…"],
  ] as const)("bucket=%d job=%d", (bucket, job, expected) => {
    expect(workloadRemainingProse(job, bucket)).toBe(expected);
  });

  it("generic job uses the JOB_LABEL name", () => {
    expect(workloadRemainingProse(JOB_ID.教養, 3)).toBe("学习还剩很多没完成的样子…");
  });

  it("bucket 0 → null (no work remains)", () => {
    expect(workloadRemainingProse(JOB_ID.教養, 0)).toBeNull();
  });
});

describe("getJobName", () => {
  it("maps a known jobType to its JOB_LABEL", () => {
    expect(getJobName(JOB_ID.教養)).toBe("学习");
  });

  it("falls back to 工作 for unknown jobTypes", () => {
    expect(getJobName(999)).toBe("工作");
  });
});
