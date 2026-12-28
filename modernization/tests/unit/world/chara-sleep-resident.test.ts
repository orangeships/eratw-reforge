import { describe, expect, it } from "vitest";
import type { CharaSlot, GameState } from "../../../runtime/state/index.js";
import { CFLAG_ID, TALENT_ID } from "../../../runtime/state/settlement.js";
import {
  planResidentSleep,
  applyResidentSleep,
  RESIDENT_SLEEP_BRANCH,
} from "../../../runtime/world/chara-sleep-resident.js";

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

function makeState(masterLocation: string, charas: CharaSlot[] = []): GameState {
  return {
    time: { tickValue: 1440, hourOfDay: 8, dayIndex: 1 },
    master: { ...makeChara(0, "主人公", masterLocation, masterLocation) },
    charas: Object.fromEntries(charas.map((c) => [c.charaNum, c])),
  } as GameState;
}

describe("@SLEEP_RESIDENT (P1-#5 Slice C) — port of SLEEP.ERB:300-354", () => {
  describe("branch 1 — 约会中帰", () => {
    it("classifies a mid-date chara", () => {
      const c = makeChara(1, "魔理沙", "人里:酒屋", "魔理沙私室");
      c.state.CFLAG[CFLAG_ID.约会中] = 2;
      const state = makeState("神社:自室", [c]);
      const plan = planResidentSleep(state, 1);
      expect(plan).not.toBeNull();
      expect(plan!.branch).toBe(RESIDENT_SLEEP_BRANCH.DATE_RETURN);
      expect(plan!.moveHome).toBe(true);
      expect(plan!.pendingLoverAsk).toBe(false);
    });
  });

  describe("branch 2 — 衰弱帰", () => {
    it("classifies an exhausted chara with awake master", () => {
      const c = makeChara(1, "魔理沙", "神社:自室", "魔理沙私室");
      c.state.CFLAG[CFLAG_ID.衰弱] = 1;
      const state = makeState("神社:自室", [c]);
      const plan = planResidentSleep(state, 1);
      expect(plan!.branch).toBe(RESIDENT_SLEEP_BRANCH.EXHAUSTED);
      expect(plan!.pendingLoverAsk).toBe(true);
    });
  });

  describe("branch 3 — 帰路 (away from home)", () => {
    it("classifies a chara NOT in their homeLocation", () => {
      const c = makeChara(1, "魔理沙", "人里:鈴奈庵", "魔理沙私室");
      const state = makeState("神社:自室", [c]);
      const plan = planResidentSleep(state, 1);
      expect(plan!.branch).toBe(RESIDENT_SLEEP_BRANCH.RETURN_FROM_AWAY);
      expect(plan!.moveHome).toBe(true);
    });
  });

  describe("branch 4 — 恋慕 ASK_YN", () => {
    it("classifies a 恋慕 chara in master's room (and in their own homeLocation)", () => {
      // Upstream 恋慕 ASK_YN requires:
      //   - chara 恋慕
      //   - chara.location == master.location (same room)
      //   - master at home (AT_HOME(MASTER))
      //   - chara in their 初期位置 (homeLocation == location)
      // So chara must be in their own home AND master in their home AND
      // chara and master in the same room. Use 神社:自室 for both.
      const c = makeChara(1, "魔理沙", "神社:自室", "神社:自室");
      c.state.CFLAG[CFLAG_ID.初期位置] = 100; // any — not relevant to this branch
      c.state.TALENT[TALENT_ID.恋慕] = 1;
      const state = makeState("神社:自室", [c]);
      const plan = planResidentSleep(state, 1);
      expect(plan!.branch).toBe(RESIDENT_SLEEP_BRANCH.LOVER_ASK);
      expect(plan!.pendingLoverAsk).toBe(true);
    });
  });

  describe("branch 5 — 通常帰宅 (CASEELSE)", () => {
    it("classifies a chara already at home, no flags", () => {
      const c = makeChara(1, "魔理沙", "魔理沙私室", "魔理沙私室");
      const state = makeState("神社:自室", [c]);
      const plan = planResidentSleep(state, 1);
      expect(plan!.branch).toBe(RESIDENT_SLEEP_BRANCH.NORMAL_HOME);
      expect(plan!.moveHome).toBe(false);
      expect(plan!.pendingLoverAsk).toBe(false);
    });
  });

  describe("applyResidentSleep", () => {
    it("moves chara home + sets 睡眠 flag", () => {
      const c = makeChara(1, "魔理沙", "人里:鈴奈庵", "魔理沙私室");
      const state = makeState("神社:自室", [c]);
      const plan = planResidentSleep(state, 1)!;
      applyResidentSleep(state, 1, plan);
      expect(c.state.CFLAG[CFLAG_ID.睡眠]).toBe(1);
      expect(c.location).toBe("魔理沙私室");
    });

    it("returns null for master", () => {
      const state = makeState("神社:自室");
      const plan = planResidentSleep(state, 0);
      expect(plan).toBeNull();
    });
  });
});
