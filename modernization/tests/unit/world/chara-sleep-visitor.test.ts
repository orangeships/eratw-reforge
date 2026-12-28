import { describe, expect, it } from "vitest";
import type { CharaSlot, GameState } from "../../../runtime/state/index.js";
import { CFLAG_ID, TALENT_ID } from "../../../runtime/state/settlement.js";
import { OMANEKI_PLACE } from "../../../runtime/world/omaneki.js";
import {
  planVisitorSleep,
  applyVisitorSleep,
  planReturnHome,
  applyReturnHome,
  VISITOR_SLEEP_BRANCH,
  RETURN_HOME_BRANCH,
} from "../../../runtime/world/chara-sleep-visitor.js";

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
    flagStore: {},
  } as GameState;
}

describe("@SLEEP_VISITOR (P1-#5 Slice D) — port of SLEEP.ERB:359-411", () => {
  describe("branch 1 — 约会中帰宅", () => {
    it("classifies a mid-date visitor", () => {
      const c = makeChara(1, "阿求", "人里:酒屋", "人里:阿求私室");
      c.state.CFLAG[CFLAG_ID.约会中] = 2;
      const state = makeState("人里:酒屋", [c]);
      const plan = planVisitorSleep(state, 1);
      expect(plan!.branch).toBe(VISITOR_SLEEP_BRANCH.DATE_RETURN);
      expect(plan!.kitakuArm).toBe(2);
    });

    it("skips when master in OMANEKI 部屋 (BEFORETRAIN.ERB:362)", () => {
      const c = makeChara(1, "阿求", OMANEKI_PLACE, "人里:阿求私室");
      c.state.CFLAG[CFLAG_ID.约会中] = 2;
      const state = makeState(OMANEKI_PLACE, [c]);
      const plan = planVisitorSleep(state, 1);
      expect(plan!.branch).not.toBe(VISITOR_SLEEP_BRANCH.DATE_RETURN);
    });
  });

  describe("branch 2 — 恋慕疲倦帰", () => {
    it("classifies a 恋慕 visitor at master's home", () => {
      const c = makeChara(1, "阿求", "神社:自室", "人里:阿求私室");
      c.state.TALENT[TALENT_ID.恋慕] = 1;
      const state = makeState("神社:自室", [c]);
      const plan = planVisitorSleep(state, 1);
      expect(plan!.branch).toBe(VISITOR_SLEEP_BRANCH.LOVER_TIRED);
      expect(plan!.shouldAsk).toBe(true);
    });
  });

  describe("branch 3 — OMANEKI 疲倦寝", () => {
    it("classifies when master in OMANEKI 部屋", () => {
      const c = makeChara(1, "阿求", OMANEKI_PLACE, "人里:阿求私室");
      const state = makeState(OMANEKI_PLACE, [c]);
      const plan = planVisitorSleep(state, 1);
      expect(plan!.branch).toBe(VISITOR_SLEEP_BRANCH.OMANEKI_TIRED);
    });
  });

  describe("branch 4 — CASEELSE", () => {
    it("classifies a regular visitor (no flags)", () => {
      const c = makeChara(1, "阿求", "人里:鈴奈庵", "人里:阿求私室");
      const state = makeState("神社:自室", [c]);
      const plan = planVisitorSleep(state, 1);
      expect(plan!.branch).toBe(VISITOR_SLEEP_BRANCH.RETURN_HOME);
    });
  });

  describe("applyVisitorSleep", () => {
    it("mid-date: preserves selected 同行 while clearing date state", () => {
      const c = makeChara(1, "阿求", "人里:酒屋", "人里:阿求私室");
      c.state.CFLAG[CFLAG_ID.约会中] = 2;
      const state = makeState("人里:酒屋", [c]);
      state.master.state.CFLAG[CFLAG_ID.同行] = 1;
      const plan = planVisitorSleep(state, 1)!;
      applyVisitorSleep(state, 1, plan);
      expect(c.state.CFLAG[CFLAG_ID.约会中]).toBe(0);
      expect(state.master.state.CFLAG[CFLAG_ID.同行]).toBe(1);
      expect(c.location).toBe("人里:阿求私室");
    });
  });
});

describe("@拠点から返回 (P1-#5 Slice D) — port of SLEEP.ERB:416-449", () => {
  describe("branch 1 — ALREADY_HOME (IN_HOME)", () => {
    it("classifies a chara already at home", () => {
      const c = makeChara(1, "阿求", "人里:阿求私室", "人里:阿求私室");
      const state = makeState("神社:自室", [c]);
      const plan = planReturnHome(state, 1);
      expect(plan!.branch).toBe(RETURN_HOME_BRANCH.ALREADY_HOME);
      expect(plan!.moveHome).toBe(false);
    });
  });

  describe("branch 2 — VISITOR (拠点来訪 + home)", () => {
    it("classifies a 拠点来訪 chara away from home", () => {
      const c = makeChara(1, "阿求", "神社:自室", "人里:阿求私室");
      c.state.CFLAG[CFLAG_ID.拠点来訪] = 1;
      const state = makeState("神社:自室", [c]);
      const plan = planReturnHome(state, 1);
      expect(plan!.branch).toBe(RETURN_HOME_BRANCH.VISITOR);
      expect(plan!.moveHome).toBe(true);
    });
  });

  describe("branch 3 — CASEELSE", () => {
    it("classifies a chara with no 拠点来訪 flag", () => {
      const c = makeChara(1, "阿求", "神社:走廊", "人里:阿求私室");
      const state = makeState("神社:自室", [c]);
      const plan = planReturnHome(state, 1);
      expect(plan!.branch).toBe(RETURN_HOME_BRANCH.CASEELSE);
      expect(plan!.moveHome).toBe(false);
    });
  });

  describe("applyReturnHome", () => {
    it("clears 拠点来訪 + sets 休憩中 + moves home", () => {
      const c = makeChara(1, "阿求", "神社:自室", "人里:阿求私室");
      c.state.CFLAG[CFLAG_ID.拠点来訪] = 1;
      const state = makeState("神社:自室", [c]);
      const plan = planReturnHome(state, 1)!;
      applyReturnHome(state, 1, plan);
      expect(c.state.CFLAG[CFLAG_ID.拠点来訪]).toBe(0);
      expect(c.state.TCVAR[14]).toBe(1);
      expect(c.location).toBe("人里:阿求私室");
    });
  });
});
