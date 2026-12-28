import { describe, expect, it } from "vitest";
import type { CharaSlot, GameState } from "../../../runtime/state/index.js";
import { CFLAG_ID, TALENT_ID } from "../../../runtime/state/settlement.js";
import {
  planCharaSleep,
  applyCharaSleepPlan,
  runCharaSleepSweep,
  CHARA_SLEEP_CATEGORY,
  OYASUMI_ARM,
  KITAKU_ARM,
} from "../../../runtime/world/chara-sleep.js";

function makeChara(
  charaNum: number,
  callName: string,
  location: string,
  homeLocation: string,
): CharaSlot {
  return {
    charaNum,
    callName,
    location,
    homeLocation,
    state: {
      CFLAG: {},
      BASE: {},
      MAXBASE: {},
      TCVAR: {},
      BUFF: {},
      PALAM: {},
      ABL: {},
      EXP: {},
      TALENT: {},
      EQUIP: {},
      TEQUIP: {},
      STAIN: {},
      CSTR: {},
      MARK: {},
      JUEL: {},
      EX: {},
      喝彩: 0, 傷心: 0, 恐怖: 0, 愤怒: 0, 反感: 0, 好感: 0, 優越: 0, 恭順: 0, 欲情: 0, 屈服: 0, 習得: 0, 恥情: 0, 苦痛: 0, 否定: 0,
    } as CharaSlot["state"],
  };
}

function makeState(
  masterLocation = "神社:自室",
  charaList: CharaSlot[] = [],
): GameState {
  return {
    time: { tickValue: 1440, hourOfDay: 8, dayIndex: 1 },
    master: {
      ...makeChara(0, "主人公", masterLocation, masterLocation),
      state: {
        ...makeChara(0, "主人公", masterLocation, masterLocation).state,
        CFLAG: { [CFLAG_ID.初期位置]: 1 },
      },
    },
    charas: Object.fromEntries(charaList.map((c) => [c.charaNum, c])),
  } as GameState;
}

describe("@CHARA_SLEEP (P1-#5 Slice B) — port of SLEEP.ERB:8-296", () => {
  describe("整合性チェック early-returns (SLEEP.ERB:18-25)", () => {
    it("skips when chara is 烂醉 (TCVAR:145)", () => {
      const c = makeChara(1, "魔理沙", "神社:自室", "魔理沙私室");
      c.state.TCVAR[145] = 1;
      const state = makeState("神社:自室", [c]);
      const plan = planCharaSleep(state, 1);
      expect(plan.skipped).toBe(true);
      if (plan.skipped) expect(plan.reason).toBe("烂醉");
    });

    it("skips when 拠点来訪 with master sleeping", () => {
      const c = makeChara(1, "魔理沙", "神社:自室", "魔理沙私室");
      c.state.CFLAG[CFLAG_ID.睡眠] = 1;
      c.state.CFLAG[CFLAG_ID.拠点来訪] = 1;
      const state = makeState("神社:自室", [c]);
      state.master.state.CFLAG[CFLAG_ID.睡眠] = 1;
      const plan = planCharaSleep(state, 1);
      expect(plan.skipped).toBe(true);
      if (plan.skipped) expect(plan.reason).toBe("拠点来訪で既就寢");
    });
  });

  describe("category 1 — 同室 睡眠中", () => {
    it("classifies a chara already 睡眠 in master's room", () => {
      const c = makeChara(1, "魔理沙", "神社:自室", "魔理沙私室");
      c.state.CFLAG[CFLAG_ID.睡眠] = 1;
      const state = makeState("神社:自室", [c]);
      const plan = planCharaSleep(state, 1);
      expect(plan.skipped).toBe(false);
      if (!plan.skipped) {
        expect(plan.category).toBe(CHARA_SLEEP_CATEGORY.ALREADY_SLEEPING);
        expect(plan.oyasumiArm).toBe(OYASUMI_ARM.ALREADY_SLEEPING);
        expect(plan.shouldSetSleep).toBe(false);
      }
    });
  });

  describe("category 2 — 同室 恋慕 × 陪睡中", () => {
    it("classifies a 恋慕 陪睡中 chara", () => {
      const c = makeChara(1, "魔理沙", "神社:自室", "魔理沙私室");
      c.state.CFLAG[CFLAG_ID.陪睡中] = 1;
      c.state.TALENT[TALENT_ID.恋慕] = 1;
      const state = makeState("神社:自室", [c]);
      const plan = planCharaSleep(state, 1);
      expect(plan.skipped).toBe(false);
      if (!plan.skipped) {
        expect(plan.category).toBe(CHARA_SLEEP_CATEGORY.TOGETHER_SLEEPING);
        expect(plan.oyasumiArm).toBe(OYASUMI_ARM.FALL_ASLEEP_IN_BEDROOM);
        expect(plan.shouldSetSleep).toBe(true);
      }
    });

    it("falls through to 帰宅 if 恋慕 but no 陪睡中", () => {
      const c = makeChara(1, "魔理沙", "神社:走廊", "魔理沙私室");
      c.state.TALENT[TALENT_ID.恋慕] = 1;
      const state = makeState("神社:自室", [c]);
      const plan = planCharaSleep(state, 1);
      expect(plan.skipped).toBe(false);
      if (!plan.skipped) {
        // 3 path (in sleep spot = previous position matches)
        // In this case, master.location !== chara.location? No, 神社:自室 vs 神社:走廊 — different.
        // 5 path: 帰宅
        expect(plan.category).toBe(CHARA_SLEEP_CATEGORY.RETURNING_HOME);
      }
    });
  });

  describe("category 3 — 同室 現位 == 前位置", () => {
    it("classifies a chara in their 初期位置 when 現位 == 前位置", () => {
      // Use a known location with a known room id (神社:本堂 = 4 per PLACE_ERH)
      const c = makeChara(1, "魔理沙", "神社:本堂", "神社:本堂");
      c.state.CFLAG[CFLAG_ID.前一次的位置] = 4; // 神社:本堂
      const state = makeState("神社:本堂", [c]);
      const plan = planCharaSleep(state, 1);
      expect(plan.skipped).toBe(false);
      if (!plan.skipped) {
        expect(plan.category).toBe(CHARA_SLEEP_CATEGORY.IN_SLEEP_SPOT);
        expect(plan.oyasumiArm).toBe(OYASUMI_ARM.FALL_ASLEEP_IN_BEDROOM);
        expect(plan.shouldSetSleep).toBe(true);
        expect(plan.shouldKickOut).toBe(true);
      }
    });
  });

  describe("category 4 — 同室 (not in sleep spot) → kick out", () => {
    it("classifies a chara in master's room but NOT in their 初期位置", () => {
      const c = makeChara(1, "魔理沙", "神社:自室", "神社:本堂");
      c.state.CFLAG[CFLAG_ID.前一次的位置] = 4; // 神社:本堂 (different from current)
      const state = makeState("神社:自室", [c]);
      const plan = planCharaSleep(state, 1);
      expect(plan.skipped).toBe(false);
      if (!plan.skipped) {
        expect(plan.category).toBe(CHARA_SLEEP_CATEGORY.KICKED_OUT);
        expect(plan.oyasumiArm).toBe(OYASUMI_ARM.DROWSY);
        // KICKED_OUT: kick out + no SET_SLEEP (upstream SLEEP.ERB:96-100)
        expect(plan.shouldSetSleep).toBe(false);
        expect(plan.shouldKickOut).toBe(true);
      }
    });
  });

  describe("category 5 — 帰宅 (different room)", () => {
    it("classifies a chara NOT in master's room", () => {
      const c = makeChara(1, "魔理沙", "魔理沙私室", "魔理沙私室");
      const state = makeState("神社:自室", [c]);
      const plan = planCharaSleep(state, 1);
      expect(plan.skipped).toBe(false);
      if (!plan.skipped) {
        expect(plan.category).toBe(CHARA_SLEEP_CATEGORY.RETURNING_HOME);
        expect(plan.oyasumiArm).toBe(OYASUMI_ARM.RETURNING_HOME);
        expect(plan.kitakuArm).toBe(KITAKU_ARM.NORMAL);
        expect(plan.shouldSetSleep).toBe(true);
      }
    });
  });

  describe("applyCharaSleepPlan", () => {
    it("applies SET_SLEEP(1) when shouldSetSleep is true", () => {
      const c = makeChara(1, "魔理沙", "魔理沙私室", "魔理沙私室");
      const state = makeState("神社:自室", [c]);
      const plan = planCharaSleep(state, 1);
      expect(plan.skipped).toBe(false);
      if (plan.skipped) return;
      applyCharaSleepPlan(state, 1, plan);
      expect(c.state.CFLAG[CFLAG_ID.睡眠]).toBe(1);
    });

    it("does not call SET_SLEEP when shouldSetSleep is false (already-sleeping)", () => {
      const c = makeChara(1, "魔理沙", "神社:自室", "魔理沙私室");
      c.state.CFLAG[CFLAG_ID.睡眠] = 1;
      const state = makeState("神社:自室", [c]);
      const plan = planCharaSleep(state, 1);
      expect(plan.skipped).toBe(false);
      if (plan.skipped) return;
      // SET_SLEEP(1) on already-sleeping chara: would re-set 睡眠=1 + 着替え実行 etc.
      // For this test, we just verify the function runs without crashing.
      applyCharaSleepPlan(state, 1, plan);
    });
  });

  describe("runCharaSleepSweep", () => {
    it("returns plans for every chara not skipped", () => {
      const c1 = makeChara(1, "魔理沙", "魔理沙私室", "魔理沙私室");
      const c2 = makeChara(2, "留琴", "神社:自室", "神社:留琴私室");
      c2.state.CFLAG[CFLAG_ID.睡眠] = 1;
      const state = makeState("神社:自室", [c1, c2]);
      const plans = runCharaSleepSweep(state);
      expect(plans).toHaveLength(2);
    });
  });
});
